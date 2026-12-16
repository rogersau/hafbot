import { and, asc, desc, eq, inArray, isNull, lte, or } from "drizzle-orm";
import {
  eventSignups,
  eventTeamMemberships,
  eventTeams,
  eventLifecycleHistory,
  events,
} from "../../db/postgres/app-schema";
import type {
  EventRecord,
  EventLifecycleHistoryRecord,
  EventReminder,
  EventSignup,
  EventSignupGroup,
  EventTeam,
  EventTeamMembership,
} from "../../types";
import type { EventReminderDue, EventStore } from "../contracts";
import type { PostgresDatabaseCapability } from "./postgres-capability";

type EventRow = typeof events.$inferSelect;
type EventSignupRow = typeof eventSignups.$inferSelect;
type EventTeamRow = typeof eventTeams.$inferSelect;
type EventTeamMembershipRow = typeof eventTeamMemberships.$inferSelect;
type EventLifecycleHistoryRow = typeof eventLifecycleHistory.$inferSelect;

/**
 * Postgres event store.
 *
 * Invariants that used to be enforced by PL/pgSQL guard triggers are now
 * checked in the same transaction that writes, after taking a row lock on the
 * parent `events` row with `SELECT ... FOR UPDATE`. Concurrent writers for
 * one Event therefore serialize on that row, and a failed check rolls the
 * whole mutation back.
 */
export function createPostgresEventStore(database: PostgresDatabaseCapability): EventStore {
  const db = database.drizzle;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const lockEventRow = async (tx: any, guildId: string, eventId: string) => {
    const rows = await tx
      .select({
        guildId: events.guildId,
        eventId: events.eventId,
        status: events.status,
        participationMode: events.participationMode,
        requiredTeamSize: events.requiredTeamSize,
      })
      .from(events)
      .where(and(eq(events.guildId, guildId), eq(events.eventId, eventId)))
      .for("update");
    return rows[0] ?? null;
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const activeMembershipsForUser = async (
    tx: any,
    guildId: string,
    eventId: string,
    userId: string,
  ) => {
    const rows = await tx
      .select()
      .from(eventTeamMemberships)
      .where(
        and(
          eq(eventTeamMemberships.guildId, guildId),
          eq(eventTeamMemberships.eventId, eventId),
          eq(eventTeamMemberships.userId, userId),
          isNull(eventTeamMemberships.leftAtMs),
        ),
      );
    return rows.map(rowToMembership);
  };

  /**
   * Validates a new active membership against the locked Event row:
   * team/group compatibility, a compatible signup, and roster capacity.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const validateActiveMembership = async (
    tx: any,
    lockedEvent: { participationMode: string; requiredTeamSize: number | null } | null,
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
      const teamRows = await tx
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
        .limit(1);
      if (!teamRows[0]) throw new Error("incompatible Event Team membership");
    }
    const signupRows = await tx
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
      .limit(1);
    if (!signupRows[0]) {
      throw new Error("Event Team membership requires a compatible signup");
    }
    if (lockedEvent?.participationMode === "team" && lockedEvent.requiredTeamSize !== null) {
      const rosterRows = await tx
        .select({ membershipId: eventTeamMemberships.membershipId })
        .from(eventTeamMemberships)
        .where(
          and(
            eq(eventTeamMemberships.guildId, membership.guildId),
            eq(eventTeamMemberships.eventId, membership.eventId),
            eq(eventTeamMemberships.teamId, membership.teamId),
            isNull(eventTeamMemberships.leftAtMs),
          ),
        );
      if (rosterRows.length >= lockedEvent.requiredTeamSize) {
        throw new Error("Event Team roster is full");
      }
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const deleteSignupStatement = (
    tx: any,
    input: { guildId: string; eventId: string; userId: string; groupId: string },
  ) =>
    tx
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
      await db.insert(events).values(eventToRow(event)).execute();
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
        .execute();
    },

    async readEvent(guildId, eventId) {
      const row = await db
        .select()
        .from(events)
        .where(and(eq(events.guildId, guildId), eq(events.eventId, eventId)))
        .limit(1)
        .then((rows) => rows[0]);
      return row ? rowToEvent(row) : null;
    },

    async listEvents(guildId) {
      const rows = await db
        .select()
        .from(events)
        .where(eq(events.guildId, guildId))
        .orderBy(desc(events.startsAtMs))
        .execute();
      return rows.map(rowToEvent);
    },

    async listDueReminders(nowMs, limit = 50) {
      const rows = await db
        .select()
        .from(events)
        .where(inArray(events.status, ["scheduled", "live"]))
        .orderBy(asc(events.startsAtMs))
        .limit(Math.max(1, Math.min(limit * 4, 200)))
        .execute();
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
        .execute();
      return rows.map(rowToEvent);
    },

    async upsertSignup(signup) {
      await db.transaction(async (tx) => {
        const locked = await lockEventRow(tx, signup.guildId, signup.eventId);
        if (locked) {
          const active = await activeMembershipsForUser(
            tx,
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
        await tx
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
          });
      });
    },

    async deleteSignup(input) {
      await db.transaction(async (tx) => {
        const locked = await lockEventRow(tx, input.guildId, input.eventId);
        if (locked) {
          const active = await activeMembershipsForUser(
            tx,
            input.guildId,
            input.eventId,
            input.userId,
          );
          if (
            active.some((membership: EventTeamMembership) => membership.groupId === input.groupId)
          ) {
            throw new Error("Active Event Team membership requires its compatible signup");
          }
        }
        await deleteSignupStatement(tx, input);
      });
    },

    async listSignups(guildId, eventId) {
      const rows = await db
        .select()
        .from(eventSignups)
        .where(and(eq(eventSignups.guildId, guildId), eq(eventSignups.eventId, eventId)))
        .orderBy(asc(eventSignups.createdAtMs))
        .execute();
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
        .execute();
      return rows.map(rowToSignup);
    },

    async createEventTeamWithCaptain(input) {
      await db.transaction(async (tx) => {
        const locked = await lockEventRow(tx, input.team.guildId, input.team.eventId);
        await validateActiveMembership(tx, locked, input.membership, input.team);
        await tx.insert(eventTeams).values(teamToRow(input.team));
        await tx.insert(eventTeamMemberships).values(membershipToRow(input.membership));
      });
    },

    async commitEventTeamMutation(input) {
      await db.transaction(async (tx) => {
        const mutation = input.mutation;
        const scope =
          mutation.kind === "add_membership"
            ? { guildId: mutation.membership.guildId, eventId: mutation.membership.eventId }
            : { guildId: mutation.team.guildId, eventId: mutation.team.eventId };
        const locked = await lockEventRow(tx, scope.guildId, scope.eventId);
        switch (mutation.kind) {
          case "create_team":
            await validateActiveMembership(tx, locked, mutation.membership, mutation.team);
            await tx.insert(eventTeams).values(teamToRow(mutation.team));
            await tx.insert(eventTeamMemberships).values(membershipToRow(mutation.membership));
            break;
          case "add_membership":
            await validateActiveMembership(tx, locked, mutation.membership);
            await tx.insert(eventTeamMemberships).values(membershipToRow(mutation.membership));
            break;
          case "leave_membership": {
            const values = teamToRow(mutation.team);
            await tx
              .update(eventTeamMemberships)
              .set({ leftAtMs: mutation.leftAtMs })
              .where(
                and(
                  eq(eventTeamMemberships.guildId, mutation.team.guildId),
                  eq(eventTeamMemberships.eventId, mutation.team.eventId),
                  eq(eventTeamMemberships.membershipId, mutation.membershipId),
                  isNull(eventTeamMemberships.leftAtMs),
                ),
              );
            await tx
              .insert(eventTeams)
              .values(values)
              .onConflictDoUpdate({
                target: [eventTeams.guildId, eventTeams.eventId, eventTeams.teamId],
                set: values,
              });
            break;
          }
          case "update_team":
            await tx
              .update(eventTeams)
              .set(teamToRow(mutation.team))
              .where(
                and(
                  eq(eventTeams.guildId, mutation.team.guildId),
                  eq(eventTeams.eventId, mutation.team.eventId),
                  eq(eventTeams.teamId, mutation.team.id),
                ),
              );
            break;
        }
        if (input.deleteSignup) {
          await deleteSignupStatement(tx, input.deleteSignup);
        }
      });
    },

    async commitEventTeamDisband(input) {
      await db.transaction(async (tx) => {
        await lockEventRow(tx, input.team.guildId, input.team.eventId);
        for (const membershipId of input.membershipIds) {
          await tx
            .update(eventTeamMemberships)
            .set({ leftAtMs: input.leftAtMs })
            .where(
              and(
                eq(eventTeamMemberships.guildId, input.team.guildId),
                eq(eventTeamMemberships.eventId, input.team.eventId),
                eq(eventTeamMemberships.membershipId, membershipId),
                isNull(eventTeamMemberships.leftAtMs),
              ),
            );
        }
        await tx
          .update(eventTeams)
          .set(teamToRow(input.team))
          .where(
            and(
              eq(eventTeams.guildId, input.team.guildId),
              eq(eventTeams.eventId, input.team.eventId),
              eq(eventTeams.teamId, input.team.id),
            ),
          );
        if (input.deleteSignup) {
          await deleteSignupStatement(tx, input.deleteSignup);
        }
      });
    },

    async addEventTeamMembership(membership) {
      try {
        await db.transaction(async (tx) => {
          const locked = await lockEventRow(tx, membership.guildId, membership.eventId);
          await validateActiveMembership(tx, locked, membership);
          await tx.insert(eventTeamMemberships).values(membershipToRow(membership));
        });
      } catch (error) {
        if (error instanceof Error && error.cause instanceof Error) throw error.cause;
        throw error;
      }
    },

    async leaveEventTeamMembership(input) {
      const teamValues = teamToRow(input.team);
      await db.transaction(async (tx) => {
        await lockEventRow(tx, input.team.guildId, input.team.eventId);
        await tx
          .update(eventTeamMemberships)
          .set({ leftAtMs: input.leftAtMs })
          .where(
            and(
              eq(eventTeamMemberships.guildId, input.team.guildId),
              eq(eventTeamMemberships.eventId, input.team.eventId),
              eq(eventTeamMemberships.membershipId, input.membershipId),
              isNull(eventTeamMemberships.leftAtMs),
            ),
          );
        await tx
          .insert(eventTeams)
          .values(teamValues)
          .onConflictDoUpdate({
            target: [eventTeams.guildId, eventTeams.eventId, eventTeams.teamId],
            set: teamValues,
          });
      });
    },

    async listEventTeams(guildId, eventId) {
      const rows = await db
        .select()
        .from(eventTeams)
        .where(and(eq(eventTeams.guildId, guildId), eq(eventTeams.eventId, eventId)))
        .orderBy(asc(eventTeams.createdAtMs))
        .execute();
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
        .execute();
      return rows.map(rowToMembership);
    },

    async updateEventTeam(team) {
      const values = teamToRow(team);
      await db.transaction(async (tx) => {
        await lockEventRow(tx, team.guildId, team.eventId);
        await tx
          .update(eventTeams)
          .set(values)
          .where(
            and(
              eq(eventTeams.guildId, team.guildId),
              eq(eventTeams.eventId, team.eventId),
              eq(eventTeams.teamId, team.id),
            ),
          );
      });
    },

    async appendEventLifecycleHistory(record) {
      await db.insert(eventLifecycleHistory).values(eventLifecycleHistoryToRow(record)).execute();
    },

    async commitEventLifecycleTransition(input) {
      const values = eventToRow(input.event);
      await db.transaction(async (tx) => {
        const locked = await lockEventRow(tx, input.event.guildId, input.event.id);
        if (!locked || locked.status !== input.expectedStatus) {
          throw new Error("Event lifecycle state or Team roster changed concurrently");
        }
        await tx
          .insert(events)
          .values(values)
          .onConflictDoUpdate({ target: [events.guildId, events.eventId], set: values });
        await tx.insert(eventLifecycleHistory).values(eventLifecycleHistoryToRow(input.history));
      });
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
        .execute();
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
        .execute();
      if (rows.length === 0) return 0;
      await db.transaction(async (tx) => {
        for (const row of rows) {
          await tx
            .delete(eventLifecycleHistory)
            .where(
              and(
                eq(eventLifecycleHistory.guildId, row.guildId),
                eq(eventLifecycleHistory.eventId, row.eventId),
                eq(eventLifecycleHistory.historyId, row.historyId),
              ),
            );
        }
      });
      return rows.length;
    },

    async deleteEventPermanently(input) {
      await db.transaction(async (tx) => {
        await lockEventRow(tx, input.guildId, input.eventId);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const predicates = (table: any) =>
          and(eq(table.guildId, input.guildId), eq(table.eventId, input.eventId));
        await tx.delete(eventTeamMemberships).where(predicates(eventTeamMemberships));
        await tx.delete(eventTeams).where(predicates(eventTeams));
        await tx.delete(eventSignups).where(predicates(eventSignups));
        await tx.delete(eventLifecycleHistory).where(predicates(eventLifecycleHistory));
        await tx
          .delete(events)
          .where(and(eq(events.guildId, input.guildId), eq(events.eventId, input.eventId)));
      });
    },
  };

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
