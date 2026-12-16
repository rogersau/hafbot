import assert from "node:assert/strict";
import test from "node:test";
import { createSqliteOperationalIncidentStore } from "./support/sqlite/runtime/sqlite-operational-incident-store";
import { SqliteD1Database } from "./support/sqlite-d1-database";
import { OperationalIncidentService } from "../src/operations/incidents";

const key = {
  feature: "player-count" as const,
  resourceKind: "server",
  resourceId: "server_1",
  condition: "offline",
};

function failure(
  service: OperationalIncidentService,
  observationId: string,
  now: number,
  severity?: "warning" | "error" | "critical",
) {
  return service.observeFailure({
    guildId: "guild_1",
    key,
    observationId,
    severity,
    summaryCode: "player_count_server_offline",
    safeArgs: {
      serverId: "server_1",
      consecutiveFailureCount: 3,
      lastSuccessfulFetchAtMs: null,
      providerErrorCategory: "provider_unavailable",
    },
    remediationCode: "refresh_player_count_server",
    observedAtMs: now,
  });
}

test("operational incidents deduplicate observations and preserve history across recovery", async (t) => {
  const database = new SqliteD1Database();
  t.after(() => database.close());
  const service = new OperationalIncidentService(createSqliteOperationalIncidentStore(database.d1));
  const first = await failure(service, "attempt-1", 100);
  const duplicate = await failure(service, "attempt-1", 200);
  assert.equal(duplicate.occurrenceCount, 1);
  assert.equal(first.id, duplicate.id);

  const second = await failure(service, "attempt-2", 300);
  assert.equal(second.occurrenceCount, 2);
  assert.equal(second.lastSeenAtMs, 300);
  assert.equal((await service.list({ guildId: "guild_1" })).length, 1);
  // A repeated observation of the already-open incident updates the incident
  // row but must not append a redundant `observed` history row.
  assert.deepEqual(
    (await service.listEvents("guild_1", first.id)).map((event) => event.eventType),
    ["opened"],
  );

  const resolved = await service.observeHealthy({ guildId: "guild_1", key, observedAtMs: 400 });
  assert.equal(resolved?.status, "resolved");
  assert.equal((await service.list({ guildId: "guild_1" })).length, 0);
  assert.equal((await service.list({ guildId: "guild_1", status: "resolved" })).length, 1);

  const reopened = await failure(service, "attempt-3", 500);
  assert.equal(reopened.status, "open");
  assert.equal(reopened.openSinceMs, 500);
  assert.equal(reopened.firstSeenAtMs, 100);
});

test("incident definitions reject arbitrary or secret-bearing safe arguments", async (t) => {
  const database = new SqliteD1Database();
  t.after(() => database.close());
  const service = new OperationalIncidentService(createSqliteOperationalIncidentStore(database.d1));
  await assert.rejects(
    service.observeFailure({
      guildId: "guild_1",
      key: {
        feature: "webhooks",
        resourceKind: "destination",
        resourceId: "destination_1",
        condition: "delivery-failing",
      },
      summaryCode: "webhook_destination_delivery_failing",
      safeArgs: {
        publicId: "proxy_1",
        destinationId: "destination_1",
        failureReasonCode: "provider_rejected",
        consecutiveFailureCount: 3,
        lastStatusFamily: "4xx",
        token: "should-not-be-accepted",
      } as never,
      remediationCode: "review_webhook_destination",
    }),
  );
});

test("durable incident history survives service reconstruction and duplicate failure after resolution", async (t) => {
  const database = new SqliteD1Database();
  t.after(() => database.close());
  const store = createSqliteOperationalIncidentStore(database.d1);
  const first = await failure(new OperationalIncidentService(store), "failure-1", 100);
  const recovered = new OperationalIncidentService(store);
  await recovered.observeHealthy({
    guildId: "guild_1",
    key,
    observationId: "healthy-1",
    observedAtMs: 200,
  });
  const duplicate = await failure(recovered, "failure-1", 300);
  assert.equal(duplicate.status, "resolved");
  assert.equal(duplicate.occurrenceCount, 1);
  assert.equal(duplicate.version, 2);
  const reopened = await failure(recovered, "failure-2", 400);
  assert.equal(reopened.id, first.id);
  assert.equal(reopened.status, "open");
  assert.equal(reopened.firstSeenAtMs, 100);
  assert.equal(reopened.openSinceMs, 400);
  assert.equal(reopened.occurrenceCount, 2);
  assert.equal(reopened.version, 3);
  assert.deepEqual(
    (await recovered.listEvents("guild_1", first.id)).map((event) => event.eventType),
    ["reopened", "resolved", "opened"],
  );
});

test("failed incident history checkpoint leaves committed failure and replay counts another occurrence", async (t) => {
  const database = new SqliteD1Database();
  t.after(() => database.close());
  database.execRaw(`CREATE TRIGGER fail_incident_history BEFORE INSERT ON operational_incident_events
    BEGIN SELECT RAISE(ABORT, 'history unavailable'); END;`);
  const store = createSqliteOperationalIncidentStore(database.d1);
  const service = new OperationalIncidentService(store);
  await assert.rejects(failure(service, "failure-1", 100));
  const [committed] = await service.list({ guildId: "guild_1" });
  assert.equal(committed.status, "open");
  assert.equal(committed.occurrenceCount, 1);
  assert.equal((await service.listEvents("guild_1", committed.id)).length, 0);

  database.execRaw("DROP TRIGGER fail_incident_history");
  const recovered = new OperationalIncidentService(store);
  const replayed = await failure(recovered, "failure-1", 200);
  assert.equal(replayed.id, committed.id);
  assert.equal(replayed.occurrenceCount, 2);
  assert.equal(replayed.version, 2);
  // The replay is a repeated observation of an already-open incident at the
  // same severity, so no `observed` history row is appended (and the failed
  // `opened` checkpoint is not repaired, matching the healthy-retry path).
  assert.deepEqual(
    (await recovered.listEvents("guild_1", committed.id)).map((event) => event.eventType),
    [],
  );
});

test("failed resolution history checkpoint leaves resolved state and healthy retry does not repair history", async (t) => {
  const database = new SqliteD1Database();
  t.after(() => database.close());
  const store = createSqliteOperationalIncidentStore(database.d1);
  const service = new OperationalIncidentService(store);
  const first = await failure(service, "failure-1", 100);
  database.execRaw(`CREATE TRIGGER fail_incident_history BEFORE INSERT ON operational_incident_events
    BEGIN SELECT RAISE(ABORT, 'history unavailable'); END;`);
  await assert.rejects(
    service.observeHealthy({
      guildId: "guild_1",
      key,
      observationId: "healthy-1",
      observedAtMs: 200,
    }),
  );
  database.execRaw("DROP TRIGGER fail_incident_history");
  const recovered = new OperationalIncidentService(store);
  const resolved = await recovered.observeHealthy({
    guildId: "guild_1",
    key,
    observationId: "healthy-1",
    observedAtMs: 300,
  });
  assert.equal(resolved?.status, "resolved");
  assert.equal(resolved?.resolvedAtMs, 200);
  assert.equal(resolved?.version, 2);
  assert.deepEqual(
    (await recovered.listEvents("guild_1", first.id)).map((event) => event.eventType),
    ["opened"],
  );
});

test("only genuine transitions append history; repeated observations do not", async (t) => {
  const database = new SqliteD1Database();
  t.after(() => database.close());
  const service = new OperationalIncidentService(createSqliteOperationalIncidentStore(database.d1));

  const opened = await failure(service, "poll-1", 100);
  // Same severity, fresh observation ids (the per-minute poll): counts and
  // last-seen move, but no `observed` rows are written.
  await failure(service, "poll-2", 200);
  const repeated = await failure(service, "poll-3", 300);
  assert.equal(repeated.occurrenceCount, 3);
  assert.equal(repeated.lastSeenAtMs, 300);
  assert.deepEqual(
    (await service.listEvents("guild_1", opened.id)).map((e) => e.eventType),
    ["opened"],
  );

  // A severity change is a genuine transition and is recorded exactly once;
  // repeating at the new severity is not.
  await failure(service, "poll-4", 400, "error");
  await failure(service, "poll-5", 500, "error");
  assert.deepEqual(
    (await service.listEvents("guild_1", opened.id)).map((e) => e.eventType),
    ["severity_changed", "opened"],
  );

  await service.observeHealthy({ guildId: "guild_1", key, observedAtMs: 600 });
  const reopened = await failure(service, "poll-6", 700, "error");
  assert.equal(reopened.status, "open");
  assert.deepEqual(
    (await service.listEvents("guild_1", opened.id)).map((e) => e.eventType),
    ["reopened", "resolved", "severity_changed", "opened"],
  );
});

test("purgeObservedEventsBefore removes legacy observed spam but keeps lifecycle history", async (t) => {
  const database = new SqliteD1Database();
  t.after(() => database.close());
  const service = new OperationalIncidentService(createSqliteOperationalIncidentStore(database.d1));
  const incident = await failure(service, "poll-1", 100);
  // Simulate legacy spam rows written by the old upsert behavior.
  for (const createdAtMs of [200, 300, 400]) {
    await service.recordEvent({
      incidentId: incident.id,
      guildId: "guild_1",
      eventType: "observed",
      observationId: `legacy-${createdAtMs}`,
      reasonCode: "offline",
      safeArgs: incident.safeArgs,
      correlationId: null,
      actorUserId: null,
      createdAtMs,
    });
  }

  assert.equal(await service.purgeObservedEventsBefore(350, 100), 2);
  assert.deepEqual(
    (await service.listEvents("guild_1", incident.id)).map((event) => event.eventType),
    ["observed", "opened"],
  );
  // The open incident itself is untouched by the observed-event purge.
  assert.equal((await service.list({ guildId: "guild_1" })).length, 1);
  assert.equal(await service.purgeObservedEventsBefore(350, 100), 0);
});
