import assert from "node:assert/strict";
import test from "node:test";
import { createPostgresEventStore } from "../src/runtime/postgres/postgres-event-store";
import type {
  EventLifecycleHistoryRecord,
  EventRecord,
  EventSignup,
  EventTeam,
  EventTeamMembership,
} from "../src/types";
import { withFreshPostgres } from "./support/postgres";

const postgresOnly = {
  skip: process.env.TEST_POSTGRES_URL ? false : "TEST_POSTGRES_URL is not configured",
};

test(
  "PostgreSQL Event Team mutations validate signup, group, and roster size under the event row lock",
  postgresOnly,
  async () => {
    await withFreshPostgres(async (database) => {
      const store = createPostgresEventStore(database);
      const guildId = "guild-p04-team";
      const eventId = "event-p04-team";
      const event = createTeamEvent(guildId, eventId, { requiredTeamSize: 2 });
      await store.createEvent(event);
      for (const userId of ["captain-1", "member-1", "member-2"])
        await store.upsertSignup(createSignup(guildId, eventId, userId));

      const team = createTeam(guildId, eventId);
      // A membership whose captain has no compatible signup in the team group
      // rolls back the whole team creation.
      await assert.rejects(
        store.commitEventTeamMutation({
          mutation: {
            kind: "create_team",
            team: { ...team, captainUserId: "ghost-1" },
            membership: createMembership(guildId, eventId, {
              id: "membership-ghost",
              teamId: team.id,
              userId: "ghost-1",
            }),
          },
        }),
        matchesError(/requires a compatible signup/),
      );
      assert.deepEqual(await store.listEventTeams(guildId, eventId), []);

      await store.commitEventTeamMutation({
        mutation: {
          kind: "create_team",
          team,
          membership: createMembership(guildId, eventId, {
            id: "membership-captain",
            teamId: team.id,
            userId: "captain-1",
          }),
        },
      });

      // Wrong-group memberships are incompatible with the team.
      await assert.rejects(
        store.addEventTeamMembership(
          createMembership(guildId, eventId, {
            id: "membership-wrong-group",
            teamId: team.id,
            userId: "member-1",
            groupId: "other",
          }),
        ),
        matchesError(/incompatible Event Team membership/),
      );

      await store.addEventTeamMembership(
        createMembership(guildId, eventId, {
          id: "membership-member",
          teamId: team.id,
          userId: "member-1",
        }),
      );
      // The roster is now at the required size.
      await assert.rejects(
        store.addEventTeamMembership(
          createMembership(guildId, eventId, {
            id: "membership-extra",
            teamId: team.id,
            userId: "member-2",
          }),
        ),
        matchesError(/roster is full/),
      );
      assert.deepEqual(
        (await store.listActiveEventTeamMemberships(guildId, eventId)).map(
          (membership) => membership.userId,
        ),
        ["captain-1", "member-1"],
      );
    });
  },
);

test(
  "PostgreSQL signup mutations conflict with active Event Team memberships",
  postgresOnly,
  async () => {
    await withFreshPostgres(async (database) => {
      const store = createPostgresEventStore(database);
      const guildId = "guild-p04-signup";
      const eventId = "event-p04-signup";
      await store.createEvent(createTeamEvent(guildId, eventId));
      await store.upsertSignup(createSignup(guildId, eventId, "captain-1"));
      await store.createEventTeamWithCaptain({
        team: createTeam(guildId, eventId),
        membership: createMembership(guildId, eventId, {
          id: "membership-captain",
          teamId: "team-1",
          userId: "captain-1",
        }),
      });

      await assert.rejects(
        store.deleteSignup({ guildId, eventId, userId: "captain-1", groupId: "team-red" }),
        matchesError(/Active Event Team membership requires its compatible signup/),
      );
      await assert.rejects(
        store.upsertSignup({
          ...createSignup(guildId, eventId, "captain-1"),
          groupId: "other",
        }),
        matchesError(/Active Event Team membership requires its compatible signup/),
      );
      assert.deepEqual(await store.listSignups(guildId, eventId), [
        createSignup(guildId, eventId, "captain-1"),
      ]);
    });
  },
);

test(
  "PostgreSQL lifecycle transitions revalidate the expected status in the write transaction",
  postgresOnly,
  async () => {
    await withFreshPostgres(async (database) => {
      const store = createPostgresEventStore(database);
      const guildId = "guild-p04-lifecycle";
      const eventId = "event-p04-lifecycle";
      const event = createTeamEvent(guildId, eventId);
      await store.createEvent(event);
      const history = createHistory(guildId, eventId, {
        id: "history-1",
        fromStatus: "scheduled",
        toStatus: "live",
        occurredAtMs: 2_000_000,
      });
      const live = { ...event, status: "live" as const, updatedAtMs: 2_000_000 };

      await assert.rejects(
        store.commitEventLifecycleTransition({
          event: live,
          history,
          expectedStatus: "draft",
        }),
        matchesError(/Event lifecycle state or Team roster changed concurrently/),
      );
      assert.equal((await store.readEvent(guildId, eventId))?.status, "scheduled");
      assert.deepEqual(await store.listEventLifecycleHistory(guildId, eventId), []);

      await store.commitEventLifecycleTransition({
        event: live,
        history,
        expectedStatus: "scheduled",
      });
      assert.equal((await store.readEvent(guildId, eventId))?.status, "live");
      assert.deepEqual(await store.listEventLifecycleHistory(guildId, eventId), [history]);
    });
  },
);

test(
  "PostgreSQL disband commits membership leaves and deletion cascades owned rows",
  postgresOnly,
  async () => {
    await withFreshPostgres(async (database) => {
      const store = createPostgresEventStore(database);
      const guildId = "guild-p04-disband";
      const eventId = "event-p04-disband";
      await store.createEvent(createTeamEvent(guildId, eventId));
      await store.upsertSignup(createSignup(guildId, eventId, "captain-1"));
      const team = createTeam(guildId, eventId);
      await store.createEventTeamWithCaptain({
        team,
        membership: createMembership(guildId, eventId, {
          id: "membership-captain",
          teamId: team.id,
          userId: "captain-1",
        }),
      });

      const disbanded: EventTeam = {
        ...team,
        status: "disbanded",
        updatedAtMs: 3_000_000,
        disbandedAtMs: 3_000_000,
      };
      await store.commitEventTeamDisband({
        team: disbanded,
        membershipIds: ["membership-captain"],
        leftAtMs: 3_000_000,
      });
      assert.deepEqual(await store.listActiveEventTeamMemberships(guildId, eventId), []);
      assert.equal((await store.listEventTeams(guildId, eventId))[0]?.status, "disbanded");

      await store.deleteEventPermanently({ guildId, eventId });
      assert.equal(await store.readEvent(guildId, eventId), null);
      assert.deepEqual(await store.listSignups(guildId, eventId), []);
      assert.deepEqual(await store.listEventTeams(guildId, eventId), []);
    });
  },
);

function matchesError(pattern: RegExp): (error: unknown) => boolean {
  const search = (error: unknown): boolean => {
    if (!(error instanceof Error)) return false;
    if (pattern.test(error.message)) return true;
    return error.cause instanceof Error ? search(error.cause) : false;
  };
  return search;
}

function createTeamEvent(
  guildId: string,
  eventId: string,
  overrides: Partial<EventRecord> = {},
): EventRecord {
  const startsAtMs = 1_000_000;
  return {
    guildId,
    id: eventId,
    title: `Event ${eventId}`,
    description: "Team practice.",
    status: "scheduled",
    channelId: "channel-1",
    messageId: null,
    threadId: null,
    startsAtMs,
    endsAtMs: startsAtMs + 3_600_000,
    signupCutoffAtMs: startsAtMs,
    signupMode: "single_choice",
    participationMode: "team",
    requiredTeamSize: 2,
    threadEnabled: false,
    waitlistedMembersJoinThread: false,
    groups: [
      {
        id: "team-red",
        label: "Team Red",
        emoji: null,
        capacity: null,
        waitlistEnabled: false,
        allowedRoleIds: [],
        blockedRoleIds: [],
        grantRoleId: null,
      },
    ],
    reminders: [],
    createdAtMs: 500,
    updatedAtMs: 500,
    publishedAtMs: null,
    cancelledAtMs: null,
    endedAtMs: null,
    archivedAtMs: null,
    ...overrides,
  };
}

function createSignup(
  guildId: string,
  eventId: string,
  userId: string,
  createdAtMs = 100,
): EventSignup {
  return {
    guildId,
    eventId,
    userId,
    groupId: "team-red",
    status: "confirmed",
    createdAtMs,
    updatedAtMs: createdAtMs,
  };
}

function createTeam(
  guildId: string,
  eventId: string,
  overrides: Partial<EventTeam> = {},
): EventTeam {
  return {
    guildId,
    eventId,
    id: "team-1",
    groupId: "team-red",
    name: "Night Owls",
    normalizedName: "night owls",
    captainUserId: "captain-1",
    status: "active",
    createdByUserId: "captain-1",
    createdAtMs: 600,
    updatedAtMs: 600,
    disbandedAtMs: null,
    ...overrides,
  };
}

function createMembership(
  guildId: string,
  eventId: string,
  input: {
    id: string;
    teamId: string;
    userId: string;
    groupId?: string;
    joinedAtMs?: number;
    leftAtMs?: number | null;
  },
): EventTeamMembership {
  return {
    guildId,
    eventId,
    id: input.id,
    teamId: input.teamId,
    groupId: input.groupId ?? "team-red",
    userId: input.userId,
    joinedAtMs: input.joinedAtMs ?? 600,
    leftAtMs: input.leftAtMs ?? null,
  };
}

function createHistory(
  guildId: string,
  eventId: string,
  input: {
    id: string;
    fromStatus: EventLifecycleHistoryRecord["fromStatus"];
    toStatus: EventLifecycleHistoryRecord["toStatus"];
    occurredAtMs: number;
  },
): EventLifecycleHistoryRecord {
  return {
    guildId,
    eventId,
    id: input.id,
    fromStatus: input.fromStatus,
    toStatus: input.toStatus,
    occurredAtMs: input.occurredAtMs,
    retentionExpiresAtMs: input.occurredAtMs + 365 * 24 * 60 * 60 * 1000,
  };
}
