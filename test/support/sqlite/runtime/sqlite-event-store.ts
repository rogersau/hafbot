import { and, asc, desc, eq, inArray, isNull, lte, or } from "drizzle-orm";
import {
  eventSignups,
  eventTeamMemberships,
  eventTeams,
  eventLifecycleHistory,
  events,
} from "../db/app-schema";
import type {
  EventRecord,
  EventLifecycleHistoryRecord,
  EventReminder,
  EventSignup,
  EventSignupGroup,
  EventTeam,
  EventTeamMembership,
} from "../../../../src/types";
import type { EventReminderDue, EventStore } from "../../../../src/runtime/contracts";
import { createD1DrizzleDatabase } from "./drizzle-db";

type EventRow = typeof events.$inferSelect;
type EventSignupRow = typeof eventSignups.$inferSelect;
type EventTeamRow = typeof eventTeams.$inferSelect;
type EventTeamMembershipRow = typeof eventTeamMemberships.$inferSelect;
type EventLifecycleHistoryRow = typeof eventLifecycleHistory.$inferSelect;

const eventStoreCache = new WeakMap<D1Database, EventStore>();

/**
 * SQLite/D1 test-support mirror of the Postgres event store. The invariants
 * formerly enforced by SQLite guard triggers are checked explicitly before
 * each batch: signup/team compatibility and roster capacity are validated
 * against the stored Event, signups, and memberships.
 */
export function createSqliteEventStore(database: D1Database): EventStore {
  const cached = eventStoreCache.get(database);
  if (cached) return cached;

  const db = createD1DrizzleDatabase(database);

  const readEventRow = async (guildId: string, eventId: string) =>
    db
      .select()
      .from(events)
      .where(and(eq(events.guildId, guildId), eq(events.eventId, eventId)))
      .limit(1)
      .get();

  const activeMembershipsForUser = async (guildId: string, eventId: string, userId: string) =>
    db
      .select()
      .from(eventTeamMemberships)
      .where(
        and(
          eq(eventTeamMemberships.guildId, guildId),
          eq(eventTeamMemberships.eventId, eventId),
          eq(eventTeamMemberships.userId, userId),
          isNull(eventTeamMemberships.leftAtMs),
        ),
      )
      .all()
      .then((rows) => rows.map(rowToMembership));

  const validateActiveMembership = async (
    membership: EventTeamMembership,
    expectedTeam?: Pick<EventTeam, "id" | "guildId" | "eventId" | "groupId">,
  ) => {
    if (membership.leftAtMs !== null) return;
    if (expectedTeam) {
      if (
        expectedTeam.id !== membership.teamId ||
        expectedTeam.groupId !== membership.groupId ||
        expectedTeam.guildId !== membership.guildId ||
        expectedTeam.eventId !== membership.eventId
      ) {
        throw new Error("incompatible Event Team membership");
      }
    } else {
      const teamRow = await db
        .select({ teamId: eventTeams.teamId })
        .from(eventTeams)
        .where(
          and(
            eq(eventTeams.guildId, membership.guildId),
            eq(eventTeams.eventId, membership.eventId),
            eq(eventTeams.teamId, membership.teamId),
            eq(eventTeams.groupId, membership.groupId),
          ),
        )
        .limit(1)
        .get();
      if (!teamRow) throw new Error("incompatible Event Team membership");
    }
    const signupRow = await db
      .select({ userId: eventSignups.userId })
      .from(eventSignups)
      .where(
        and(
          eq(eventSignups.guildId, membership.guildId),
          eq(eventSignups.eventId, membership.eventId),
          eq(eventSignups.userId, membership.userId),
          eq(eventSignups.groupId, membership.groupId),
        ),
      )
      .limit(1)
      .get();
    if (!signupRow) throw new Error("Event Team membership requires a compatible signup");
    const eventRow = await readEventRow(membership.guildId, membership.eventId);
    if (eventRow?.participationMode === "team" && eventRow.requiredTeamSize !== null) {
      const roster = await db
        .select({ membershipId: eventTeamMemberships.membershipId })
        .from(eventTeamMemberships)
        .where(
          and(
            eq(eventTeamMemberships.guildId, membership.guildId),
            eq(eventTeamMemberships.eventId, membership.eventId),
            eq(eventTeamMemberships.teamId, membership.teamId),
            isNull(eventTeamMemberships.leftAtMs),
          ),
        )
        .all();
      if (roster.length >= eventRow.requiredTeamSize) throw new Error("Event Team roster is full");
    }
  };

  const deleteSignupBatchItem = (input: {
    guildId: string;
    eventId: string;
    userId: string;
    groupId: string;
  }) =>
    db
      .delete(eventSignups)
      .where(
        and(
          eq(eventSignups.guildId, input.guildId),
          eq(eventSignups.eventId, input.eventId),
          eq(eventSignups.userId, input.userId),
          eq(eventSignups.groupId, input.groupId),
        ),
      );

  const store: EventStore = {
    async createEvent(event) {
      await db.insert(events).values(eventToRow(event)).run();
    },

    async upsertEvent(event) {
      const values = eventToRow(event);
      await db
        .insert(events)
        .values(values)
        .onConflictDoUpdate({
          target: [events.guildId, events.eventId],
          set: values,
        })
        .run();
    },

    async readEvent(guildId, eventId) {
      const row = await readEventRow(guildId, eventId);
      return row ? rowToEvent(row) : null;
    },

    async listEvents(guildId) {
      const rows = await db
        .select()
        .from(events)
        .where(eq(events.guildId, guildId))
        .orderBy(desc(events.startsAtMs))
        .all();
      return rows.map(rowToEvent);
    },

    async listDueReminders(nowMs, limit = 50) {
      const rows = await db
        .select()
        .from(events)
        .where(inArray(events.status, ["scheduled", "live"]))
        .orderBy(asc(events.startsAtMs))
        .limit(Math.max(1, Math.min(limit * 4, 200)))
        .all();
      const due: EventReminderDue[] = [];
      for (const row of rows) {
        const event = rowToEvent(row);
        for (const reminder of event.reminders) {
          if (reminder.sentAtMs !== null) continue;
          const dueAtMs = event.startsAtMs - reminder.offsetMinutes * 60 * 1000;
          if (dueAtMs <= nowMs) due.push({ event, reminder });
          if (due.length >= limit) return due;
        }
      }
      return due;
    },

    async updateReminderSentAt(input) {
      const event = await this.readEvent(input.guildId, input.eventId);
      if (!event) return;
      await this.upsertEvent({
        ...event,
        reminders: event.reminders.map((reminder) =>
          reminder.id === input.reminderId ? { ...reminder, sentAtMs: input.sentAtMs } : reminder,
        ),
        updatedAtMs: input.sentAtMs,
      });
    },

    async listDueLifecycleEvents(nowMs, limit = 50) {
      const rows = await db
        .select()
        .from(events)
        .where(
          or(
            and(eq(events.status, "scheduled"), lte(events.startsAtMs, nowMs)),
            and(eq(events.status, "live"), lte(events.endsAtMs, nowMs)),
          ),
        )
        .orderBy(asc(events.startsAtMs))
        .limit(Math.max(1, Math.min(limit, 100)))
        .all();
      return rows.map(rowToEvent);
    },

    async upsertSignup(signup) {
      const eventRow = await readEventRow(signup.guildId, signup.eventId);
      if (eventRow) {
        const active = await activeMembershipsForUser(
          signup.guildId,
          signup.eventId,
          signup.userId,
        );
        if (
          active.some((membership: EventTeamMembership) => membership.groupId !== signup.groupId)
        ) {
          throw new Error("Active Event Team membership requires its compatible signup");
        }
      }
      const values = signupToRow(signup);
      await db
        .insert(eventSignups)
        .values(values)
        .onConflictDoUpdate({
          target: [
            eventSignups.guildId,
            eventSignups.eventId,
            eventSignups.userId,
            eventSignups.groupId,
          ],
          set: values,
        })
        .run();
    },

    async deleteSignup(input) {
      const eventRow = await readEventRow(input.guildId, input.eventId);
      if (eventRow) {
        const active = await activeMembershipsForUser(input.guildId, input.eventId, input.userId);
        if (
          active.some((membership: EventTeamMembership) => membership.groupId === input.groupId)
        ) {
          throw new Error("Active Event Team membership requires its compatible signup");
        }
      }
      await deleteSignupBatchItem(input).run();
    },

    async listSignups(guildId, eventId) {
      const rows = await db
        .select()
        .from(eventSignups)
        .where(and(eq(eventSignups.guildId, guildId), eq(eventSignups.eventId, eventId)))
        .orderBy(asc(eventSignups.createdAtMs))
        .all();
      return rows.map(rowToSignup);
    },

    async listUserSignups(guildId, eventId, userId) {
      const rows = await db
        .select()
        .from(eventSignups)
        .where(
          and(
            eq(eventSignups.guildId, guildId),
            eq(eventSignups.eventId, eventId),
            eq(eventSignups.userId, userId),
          ),
        )
        .orderBy(asc(eventSignups.createdAtMs))
        .all();
      return rows.map(rowToSignup);
    },

    async createEventTeamWithCaptain(input) {
      await validateActiveMembership(input.membership, input.team);
      await db.batch([
        db.insert(eventTeams).values(teamToRow(input.team)),
        db.insert(eventTeamMemberships).values(membershipToRow(input.membership)),
      ]);
    },

    async commitEventTeamMutation(input) {
      const batch: unknown[] = [];
      switch (input.mutation.kind) {
        case "create_team":
          await validateActiveMembership(input.mutation.membership, input.mutation.team);
          batch.push(
            db.insert(eventTeams).values(teamToRow(input.mutation.team)),
            db.insert(eventTeamMemberships).values(membershipToRow(input.mutation.membership)),
          );
          break;
        case "add_membership":
          await validateActiveMembership(input.mutation.membership);
          batch.push(
            db.insert(eventTeamMemberships).values(membershipToRow(input.mutation.membership)),
          );
          break;
        case "leave_membership": {
          const values = teamToRow(input.mutation.team);
          batch.push(
            db
              .update(eventTeamMemberships)
              .set({ leftAtMs: input.mutation.leftAtMs })
              .where(
                and(
                  eq(eventTeamMemberships.guildId, input.mutation.team.guildId),
                  eq(eventTeamMemberships.eventId, input.mutation.team.eventId),
                  eq(eventTeamMemberships.membershipId, input.mutation.membershipId),
                  isNull(eventTeamMemberships.leftAtMs),
                ),
              ),
            db
              .insert(eventTeams)
              .values(values)
              .onConflictDoUpdate({
                target: [eventTeams.guildId, eventTeams.eventId, eventTeams.teamId],
                set: values,
              }),
          );
          break;
        }
        case "update_team":
          batch.push(
            db
              .update(eventTeams)
              .set(teamToRow(input.mutation.team))
              .where(
                and(
                  eq(eventTeams.guildId, input.mutation.team.guildId),
                  eq(eventTeams.eventId, input.mutation.team.eventId),
                  eq(eventTeams.teamId, input.mutation.team.id),
                ),
              ),
          );
          break;
      }
      if (input.deleteSignup) batch.push(deleteSignupBatchItem(input.deleteSignup));
      await db.batch(batch as never);
    },

    async commitEventTeamDisband(input) {
      const batch: unknown[] = [
        ...input.membershipIds.map((membershipId) =>
          db
            .update(eventTeamMemberships)
            .set({ leftAtMs: input.leftAtMs })
            .where(
              and(
                eq(eventTeamMemberships.guildId, input.team.guildId),
                eq(eventTeamMemberships.eventId, input.team.eventId),
                eq(eventTeamMemberships.membershipId, membershipId),
                isNull(eventTeamMemberships.leftAtMs),
              ),
            ),
        ),
        db
          .update(eventTeams)
          .set(teamToRow(input.team))
          .where(
            and(
              eq(eventTeams.guildId, input.team.guildId),
              eq(eventTeams.eventId, input.team.eventId),
              eq(eventTeams.teamId, input.team.id),
            ),
          ),
      ];
      if (input.deleteSignup) batch.push(deleteSignupBatchItem(input.deleteSignup));
      await db.batch(batch as never);
    },

    async addEventTeamMembership(membership) {
      await validateActiveMembership(membership);
      await db.insert(eventTeamMemberships).values(membershipToRow(membership)).run();
    },

    async leaveEventTeamMembership(input) {
      const teamValues = teamToRow(input.team);
      await db.batch([
        db
          .update(eventTeamMemberships)
          .set({ leftAtMs: input.leftAtMs })
          .where(
            and(
              eq(eventTeamMemberships.guildId, input.team.guildId),
              eq(eventTeamMemberships.eventId, input.team.eventId),
              eq(eventTeamMemberships.membershipId, input.membershipId),
              isNull(eventTeamMemberships.leftAtMs),
            ),
          ),
        db
          .insert(eventTeams)
          .values(teamValues)
          .onConflictDoUpdate({
            target: [eventTeams.guildId, eventTeams.eventId, eventTeams.teamId],
            set: teamValues,
          }),
      ]);
    },

    async listEventTeams(guildId, eventId) {
      const rows = await db
        .select()
        .from(eventTeams)
        .where(and(eq(eventTeams.guildId, guildId), eq(eventTeams.eventId, eventId)))
        .orderBy(asc(eventTeams.createdAtMs))
        .all();
      return rows.map(rowToTeam);
    },

    async listActiveEventTeamMemberships(guildId, eventId) {
      const rows = await db
        .select()
        .from(eventTeamMemberships)
        .where(
          and(
            eq(eventTeamMemberships.guildId, guildId),
            eq(eventTeamMemberships.eventId, eventId),
            isNull(eventTeamMemberships.leftAtMs),
          ),
        )
        .orderBy(asc(eventTeamMemberships.joinedAtMs))
        .all();
      return rows.map(rowToMembership);
    },

    async updateEventTeam(team) {
      await db
        .update(eventTeams)
        .set(teamToRow(team))
        .where(
          and(
            eq(eventTeams.guildId, team.guildId),
            eq(eventTeams.eventId, team.eventId),
            eq(eventTeams.teamId, team.id),
          ),
        )
        .run();
    },

    async appendEventLifecycleHistory(record) {
      await db.insert(eventLifecycleHistory).values(eventLifecycleHistoryToRow(record)).run();
    },

    async commitEventLifecycleTransition(input) {
      const current = await readEventRow(input.event.guildId, input.event.id);
      if (!current || current.status !== input.expectedStatus) {
        throw new Error("Event lifecycle state or Team roster changed concurrently");
      }
      const values = eventToRow(input.event);
      await db.batch([
        db
          .insert(events)
          .values(values)
          .onConflictDoUpdate({ target: [events.guildId, events.eventId], set: values }),
        db.insert(eventLifecycleHistory).values(eventLifecycleHistoryToRow(input.history)),
      ]);
    },

    async listEventLifecycleHistory(guildId, eventId) {
      const rows = await db
        .select()
        .from(eventLifecycleHistory)
        .where(
          and(
            eq(eventLifecycleHistory.guildId, guildId),
            eq(eventLifecycleHistory.eventId, eventId),
          ),
        )
        .orderBy(asc(eventLifecycleHistory.occurredAtMs))
        .all();
      return rows.map(rowToEventLifecycleHistory);
    },

    async pruneEventLifecycleHistory(nowMs, limit = 500) {
      const rows = await db
        .select({
          guildId: eventLifecycleHistory.guildId,
          eventId: eventLifecycleHistory.eventId,
          historyId: eventLifecycleHistory.historyId,
        })
        .from(eventLifecycleHistory)
        .where(lte(eventLifecycleHistory.retentionExpiresAtMs, nowMs))
        .limit(Math.max(1, Math.min(limit, 500)))
        .all();
      if (rows.length === 0) return 0;
      await db.batch(
        rows.map((row) =>
          db
            .delete(eventLifecycleHistory)
            .where(
              and(
                eq(eventLifecycleHistory.guildId, row.guildId),
                eq(eventLifecycleHistory.eventId, row.eventId),
                eq(eventLifecycleHistory.historyId, row.historyId),
              ),
            ),
        ) as never,
      );
      return rows.length;
    },

    async deleteEventPermanently(input) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const predicates = (table: any) =>
        and(eq(table.guildId, input.guildId), eq(table.eventId, input.eventId));
      await db.batch([
        db.delete(eventTeamMemberships).where(predicates(eventTeamMemberships)),
        db.delete(eventTeams).where(predicates(eventTeams)),
        db.delete(eventSignups).where(predicates(eventSignups)),
        db.delete(eventLifecycleHistory).where(predicates(eventLifecycleHistory)),
        db
          .delete(events)
          .where(and(eq(events.guildId, input.guildId), eq(events.eventId, input.eventId))),
      ]);
    },
  };

  eventStoreCache.set(database, store);
  return store;
}

function eventToRow(event: EventRecord): typeof events.$inferInsert {
  return {
    guildId: event.guildId,
    eventId: event.id,
    title: event.title,
    description: event.description,
    status: event.status,
    channelId: event.channelId,
    messageId: event.messageId,
    threadId: event.threadId,
    startsAtMs: event.startsAtMs,
    endsAtMs: event.endsAtMs,
    signupCutoffAtMs: event.signupCutoffAtMs,
    signupMode: event.signupMode,
    participationMode: event.participationMode,
    requiredTeamSize: event.requiredTeamSize,
    threadEnabled: event.threadEnabled ? 1 : 0,
    waitlistedMembersJoinThread: event.waitlistedMembersJoinThread ? 1 : 0,
    groupsJson: JSON.stringify(event.groups),
    remindersJson: JSON.stringify(event.reminders),
    createdAtMs: event.createdAtMs,
    updatedAtMs: event.updatedAtMs,
    publishedAtMs: event.publishedAtMs,
    cancelledAtMs: event.cancelledAtMs,
    endedAtMs: event.endedAtMs,
    archivedAtMs: event.archivedAtMs,
  };
}

function rowToEvent(row: EventRow): EventRecord {
  return {
    guildId: row.guildId,
    id: row.eventId,
    title: row.title,
    description: row.description,
    status: row.status as EventRecord["status"],
    channelId: row.channelId,
    messageId: row.messageId,
    threadId: row.threadId,
    startsAtMs: row.startsAtMs,
    endsAtMs: row.endsAtMs,
    signupCutoffAtMs: row.signupCutoffAtMs,
    signupMode: row.signupMode as EventRecord["signupMode"],
    participationMode: row.participationMode as EventRecord["participationMode"],
    requiredTeamSize: row.requiredTeamSize,
    threadEnabled: row.threadEnabled === 1,
    waitlistedMembersJoinThread: row.waitlistedMembersJoinThread === 1,
    groups: parseJson<EventSignupGroup[]>(row.groupsJson, []),
    reminders: parseJson<EventReminder[]>(row.remindersJson, []),
    createdAtMs: row.createdAtMs,
    updatedAtMs: row.updatedAtMs,
    publishedAtMs: row.publishedAtMs,
    cancelledAtMs: row.cancelledAtMs,
    endedAtMs: row.endedAtMs,
    archivedAtMs: row.archivedAtMs,
  };
}

function signupToRow(signup: EventSignup): typeof eventSignups.$inferInsert {
  return signup;
}

function rowToSignup(row: EventSignupRow): EventSignup {
  return {
    guildId: row.guildId,
    eventId: row.eventId,
    userId: row.userId,
    groupId: row.groupId,
    status: row.status as EventSignup["status"],
    createdAtMs: row.createdAtMs,
    updatedAtMs: row.updatedAtMs,
  };
}

function teamToRow(team: EventTeam): typeof eventTeams.$inferInsert {
  return {
    guildId: team.guildId,
    eventId: team.eventId,
    teamId: team.id,
    groupId: team.groupId,
    name: team.name,
    normalizedName: team.normalizedName,
    captainUserId: team.captainUserId,
    status: team.status,
    createdByUserId: team.createdByUserId,
    createdAtMs: team.createdAtMs,
    updatedAtMs: team.updatedAtMs,
    disbandedAtMs: team.disbandedAtMs,
  };
}

function rowToTeam(row: EventTeamRow): EventTeam {
  return {
    guildId: row.guildId,
    eventId: row.eventId,
    id: row.teamId,
    groupId: row.groupId,
    name: row.name,
    normalizedName: row.normalizedName,
    captainUserId: row.captainUserId,
    status: row.status as EventTeam["status"],
    createdByUserId: row.createdByUserId,
    createdAtMs: row.createdAtMs,
    updatedAtMs: row.updatedAtMs,
    disbandedAtMs: row.disbandedAtMs,
  };
}

function membershipToRow(
  membership: EventTeamMembership,
): typeof eventTeamMemberships.$inferInsert {
  return {
    guildId: membership.guildId,
    eventId: membership.eventId,
    membershipId: membership.id,
    teamId: membership.teamId,
    groupId: membership.groupId,
    userId: membership.userId,
    joinedAtMs: membership.joinedAtMs,
    leftAtMs: membership.leftAtMs,
  };
}

function rowToMembership(row: EventTeamMembershipRow): EventTeamMembership {
  return {
    guildId: row.guildId,
    eventId: row.eventId,
    id: row.membershipId,
    teamId: row.teamId,
    groupId: row.groupId,
    userId: row.userId,
    joinedAtMs: row.joinedAtMs,
    leftAtMs: row.leftAtMs,
  };
}

function eventLifecycleHistoryToRow(
  record: EventLifecycleHistoryRecord,
): typeof eventLifecycleHistory.$inferInsert {
  return {
    guildId: record.guildId,
    eventId: record.eventId,
    historyId: record.id,
    fromStatus: record.fromStatus,
    toStatus: record.toStatus,
    occurredAtMs: record.occurredAtMs,
    retentionExpiresAtMs: record.retentionExpiresAtMs,
  };
}

function rowToEventLifecycleHistory(row: EventLifecycleHistoryRow): EventLifecycleHistoryRecord {
  return {
    guildId: row.guildId,
    eventId: row.eventId,
    id: row.historyId,
    fromStatus: row.fromStatus as EventLifecycleHistoryRecord["fromStatus"],
    toStatus: row.toStatus as EventLifecycleHistoryRecord["toStatus"],
    occurredAtMs: row.occurredAtMs,
    retentionExpiresAtMs: row.retentionExpiresAtMs,
  };
}

function parseJson<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}
