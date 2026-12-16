/// <reference types="node/assert" />
/// <reference types="node/assert/strict" />

import assert from "node:assert/strict";
// @ts-ignore -- Runtime tests compile under tsconfig.tests.json.
import test from "node:test";

import { createSqliteEventStore } from "./support/sqlite/runtime/sqlite-event-store";
import type {
  EventRecord,
  EventSignup,
  EventLifecycleHistoryRecord,
  EventTeam,
  EventTeamMembership,
} from "../src/types";
import { SqliteD1Database } from "./support/sqlite-d1-database";

test("createSqliteEventStore persists events, signups, reminders, and lifecycle queries", async () => {
  const database = new SqliteD1Database();
  const store = createSqliteEventStore(database as unknown as D1Database);
  const event = createEvent();
  const signup: EventSignup = {
    guildId: "guild-1",
    eventId: "event-1",
    userId: "user-1",
    groupId: "team-red",
    status: "confirmed",
    createdAtMs: 300,
    updatedAtMs: 300,
  };

  await store.createEvent(event);
  await store.upsertSignup(signup);

  assert.deepEqual(await store.readEvent("guild-1", "event-1"), event);
  assert.deepEqual(await store.listEvents("guild-1"), [event]);
  assert.deepEqual(await store.listSignups("guild-1", "event-1"), [signup]);
  assert.deepEqual(await store.listUserSignups("guild-1", "event-1", "user-1"), [signup]);
  assert.deepEqual(await store.listDueReminders(600, 10), [
    { event, reminder: event.reminders[0] },
  ]);
  assert.deepEqual(await store.listDueLifecycleEvents(1_000, 10), [event]);

  await store.updateReminderSentAt({
    guildId: "guild-1",
    eventId: "event-1",
    reminderId: "reminder-1",
    sentAtMs: 500,
  });
  assert.deepEqual(await store.listDueReminders(600, 10), []);

  const updated = {
    ...(await store.readEvent("guild-1", "event-1"))!,
    status: "ended" as const,
    endedAtMs: 1_000,
    updatedAtMs: 1_000,
  };
  await store.upsertEvent(updated);
  assert.deepEqual(await store.readEvent("guild-1", "event-1"), updated);

  await store.deleteSignup({
    guildId: "guild-1",
    eventId: "event-1",
    userId: "user-1",
    groupId: "team-red",
  });
  assert.deepEqual(await store.listSignups("guild-1", "event-1"), []);
  assert.equal(database.execCalls, 0);
});

test("createSqliteEventStore round-trips team Event configuration", async () => {
  const database = new SqliteD1Database();
  const store = createSqliteEventStore(database as unknown as D1Database);
  const event = {
    ...createEvent(),
    participationMode: "team" as const,
    requiredTeamSize: 5,
  };

  await store.createEvent(event);

  const saved = await store.readEvent("guild-1", "event-1");
  assert.deepEqual(
    {
      participationMode: saved?.participationMode,
      requiredTeamSize: saved?.requiredTeamSize,
    },
    { participationMode: "team", requiredTeamSize: 5 },
  );
});

test("createSqliteEventStore persists manual teams and memberships", async () => {
  const database = new SqliteD1Database();
  const store = createSqliteEventStore(database as unknown as D1Database);
  const event = createTeamEvent();
  const team = createTeam();
  await store.createEvent(event);
  await store.upsertSignup(createSignup("captain-1"));
  await store.upsertSignup(createSignup("member-1", 200));
  await store.createEventTeamWithCaptain({
    team,
    membership: createMembership("membership-captain", "captain-1"),
  });
  await store.addEventTeamMembership(createMembership("membership-member", "member-1", 300));

  assert.deepEqual(await store.listEventTeams("guild-1", "event-1"), [team]);
  assert.deepEqual(
    (await store.listActiveEventTeamMemberships("guild-1", "event-1")).map(
      (membership) => membership.userId,
    ),
    ["captain-1", "member-1"],
  );
});

test("createSqliteEventStore rejects Event Team membership from another Signup Group", async () => {
  const database = new SqliteD1Database();
  const store = createSqliteEventStore(database as unknown as D1Database);
  const team = createTeam();
  await store.createEvent(createTeamEvent());
  await store.upsertSignup(createSignup("captain-1"));
  await store.upsertSignup({
    guildId: "guild-1",
    eventId: "event-1",
    userId: "member-1",
    groupId: "other",
    status: "confirmed",
    createdAtMs: 90,
    updatedAtMs: 90,
  });
  await store.createEventTeamWithCaptain({
    team,
    membership: createMembership("membership-1", "captain-1"),
  });

  await assert.rejects(
    store.addEventTeamMembership({
      guildId: "guild-1",
      eventId: "event-1",
      id: "membership-2",
      teamId: "team-1",
      groupId: "other",
      userId: "member-1",
      joinedAtMs: 200,
      leftAtMs: null,
    }),
    /incompatible Event Team membership/,
  );
});

test("createSqliteEventStore rejects membership without a compatible signup and a full roster", async () => {
  const database = new SqliteD1Database();
  const store = createSqliteEventStore(database as unknown as D1Database);
  await store.createEvent(createTeamEvent());
  await store.upsertSignup(createSignup("captain-1"));
  await store.upsertSignup(createSignup("member-1", 200));
  await store.upsertSignup(createSignup("member-2", 300));
  await store.createEventTeamWithCaptain({
    team: createTeam(),
    membership: createMembership("membership-captain", "captain-1"),
  });

  await assert.rejects(
    store.addEventTeamMembership(createMembership("membership-ghost", "ghost-1", 400)),
    /requires a compatible signup/,
  );

  await store.addEventTeamMembership(createMembership("membership-member", "member-1", 300));
  await assert.rejects(
    store.addEventTeamMembership(createMembership("membership-extra", "member-2", 400)),
    /roster is full/,
  );
});

test("createSqliteEventStore rejects signup changes that conflict with an active membership", async () => {
  const database = new SqliteD1Database();
  const store = createSqliteEventStore(database as unknown as D1Database);
  await store.createEvent(createTeamEvent());
  await store.upsertSignup(createSignup("captain-1"));
  await store.createEventTeamWithCaptain({
    team: createTeam(),
    membership: createMembership("membership-captain", "captain-1"),
  });

  await assert.rejects(
    store.deleteSignup({
      guildId: "guild-1",
      eventId: "event-1",
      userId: "captain-1",
      groupId: "open",
    }),
    /Active Event Team membership requires its compatible signup/,
  );
  await assert.rejects(
    store.upsertSignup({
      ...createSignup("captain-1"),
      groupId: "other",
    }),
    /Active Event Team membership requires its compatible signup/,
  );
  assert.deepEqual(await store.listSignups("guild-1", "event-1"), [createSignup("captain-1")]);
});

test("createSqliteEventStore commits lifecycle transitions only from the expected status", async () => {
  const database = new SqliteD1Database();
  const store = createSqliteEventStore(database as unknown as D1Database);
  const event = createTeamEvent();
  await store.createEvent(event);
  const history: EventLifecycleHistoryRecord = {
    guildId: "guild-1",
    eventId: "event-1",
    id: "history-1",
    fromStatus: "scheduled",
    toStatus: "live",
    occurredAtMs: 500,
    retentionExpiresAtMs: null,
  };
  const live = { ...event, status: "live" as const, updatedAtMs: 500 };

  await assert.rejects(
    store.commitEventLifecycleTransition({
      event: live,
      history,
      expectedStatus: "draft",
    }),
    /Event lifecycle state or Team roster changed concurrently/,
  );
  assert.equal((await store.readEvent("guild-1", "event-1"))?.status, "scheduled");
  assert.deepEqual(await store.listEventLifecycleHistory("guild-1", "event-1"), []);

  await store.commitEventLifecycleTransition({
    event: live,
    history,
    expectedStatus: "scheduled",
  });
  assert.equal((await store.readEvent("guild-1", "event-1"))?.status, "live");
  assert.deepEqual(await store.listEventLifecycleHistory("guild-1", "event-1"), [history]);
});

test("createSqliteEventStore deletes an Event and all owned rows permanently", async () => {
  const database = new SqliteD1Database();
  const store = createSqliteEventStore(database as unknown as D1Database);
  await store.createEvent(createTeamEvent());
  await store.upsertSignup(createSignup("captain-1"));
  await store.createEventTeamWithCaptain({
    team: createTeam(),
    membership: createMembership("membership-captain", "captain-1"),
  });
  await store.appendEventLifecycleHistory({
    guildId: "guild-1",
    eventId: "event-1",
    id: "history-1",
    fromStatus: "draft",
    toStatus: "scheduled",
    occurredAtMs: 100,
    retentionExpiresAtMs: null,
  });

  await store.deleteEventPermanently({ guildId: "guild-1", eventId: "event-1" });

  assert.equal(await store.readEvent("guild-1", "event-1"), null);
  assert.deepEqual(await store.listSignups("guild-1", "event-1"), []);
  assert.deepEqual(await store.listEventTeams("guild-1", "event-1"), []);
  assert.deepEqual(await store.listActiveEventTeamMemberships("guild-1", "event-1"), []);
  assert.deepEqual(await store.listEventLifecycleHistory("guild-1", "event-1"), []);
});

function createEvent(overrides: Partial<EventRecord> = {}): EventRecord {
  return {
    guildId: "guild-1",
    id: "event-1",
    title: "Scrim",
    description: "desc",
    status: "scheduled",
    channelId: "channel-1",
    messageId: null,
    threadId: null,
    startsAtMs: 1_000,
    endsAtMs: 2_000,
    signupCutoffAtMs: 900,
    signupMode: "single_choice",
    participationMode: "individual",
    requiredTeamSize: null,
    threadEnabled: false,
    waitlistedMembersJoinThread: false,
    groups: [
      {
        id: "team-red",
        label: "Red",
        emoji: null,
        capacity: null,
        waitlistEnabled: true,
        allowedRoleIds: [],
        blockedRoleIds: [],
        grantRoleId: null,
      },
    ],
    reminders: [
      {
        id: "reminder-1",
        offsetMinutes: 10,
        audience: "signed_up",
        signupGroupIds: [],
        message: "",
        sentAtMs: null,
      },
    ],
    createdAtMs: 100,
    updatedAtMs: 100,
    publishedAtMs: 100,
    cancelledAtMs: null,
    endedAtMs: null,
    archivedAtMs: null,
    ...overrides,
  };
}

function createTeamEvent(): EventRecord {
  return createEvent({
    participationMode: "team",
    requiredTeamSize: 2,
    groups: [
      {
        id: "open",
        label: "Open",
        emoji: null,
        capacity: 20,
        waitlistEnabled: true,
        allowedRoleIds: [],
        blockedRoleIds: [],
        grantRoleId: null,
      },
    ],
  });
}

function createTeam(): EventTeam {
  return {
    guildId: "guild-1",
    eventId: "event-1",
    id: "team-1",
    groupId: "open",
    name: "Night Owls",
    normalizedName: "night owls",
    captainUserId: "captain-1",
    status: "active",
    createdByUserId: "captain-1",
    createdAtMs: 100,
    updatedAtMs: 100,
    disbandedAtMs: null,
  };
}

function createSignup(userId: string, atMs = 100): EventSignup {
  return {
    guildId: "guild-1",
    eventId: "event-1",
    userId,
    groupId: "open",
    status: "confirmed",
    createdAtMs: atMs,
    updatedAtMs: atMs,
  };
}

function createMembership(id: string, userId: string, joinedAtMs = 100): EventTeamMembership {
  return {
    guildId: "guild-1",
    eventId: "event-1",
    id,
    teamId: "team-1",
    groupId: "open",
    userId,
    joinedAtMs,
    leftAtMs: null,
  };
}
