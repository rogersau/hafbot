import assert from "node:assert/strict";
import test from "node:test";
import { OperationalIncidentService } from "../src/operations/incidents";
import { createPostgresOperationalIncidentStore } from "../src/runtime/postgres/postgres-operational-incident-store";
import { withFreshPostgres } from "./support/postgres";

test(
  "Player Link permission incidents persist and resolve through the current PostgreSQL store",
  { skip: process.env.TEST_POSTGRES_URL ? false : "TEST_POSTGRES_URL is not configured" },
  async () => {
    await withFreshPostgres(async (database) => {
      const service = new OperationalIncidentService(
        createPostgresOperationalIncidentStore(database),
      );
      const key = {
        feature: "platform-link" as const,
        resourceKind: "platform",
        resourceId: "steam",
        condition: "panel-publish-permission-denied",
      };
      const incident = await service.observeFailure({
        guildId: "guild-1",
        key,
        observationId: "permission-failure-1",
        summaryCode: "platform_link_panel_publish_permission_denied",
        safeArgs: { platform: "steam", panelChannelId: "panel-channel" },
        remediationCode: "operator_intervention_required",
        observedAtMs: 100,
      });

      // Repeated observations of the already-open incident at the same
      // severity update the incident row without appending `observed` events.
      const repeated = await service.observeFailure({
        guildId: "guild-1",
        key,
        observationId: "permission-failure-2",
        summaryCode: "platform_link_panel_publish_permission_denied",
        safeArgs: { platform: "steam", panelChannelId: "panel-channel" },
        remediationCode: "operator_intervention_required",
        observedAtMs: 150,
      });
      assert.equal(repeated.occurrenceCount, 2);
      assert.equal(repeated.lastSeenAtMs, 150);
      assert.deepEqual(
        (await service.listEvents("guild-1", incident.id)).map((event) => event.eventType),
        ["opened"],
      );

      const reconstructed = new OperationalIncidentService(
        createPostgresOperationalIncidentStore(database),
      );
      const [persisted] = await reconstructed.list({ guildId: "guild-1" });
      assert.equal(persisted?.id, incident.id);
      assert.equal(persisted?.feature, "platform-link");
      assert.equal(persisted?.summaryCode, "platform_link_panel_publish_permission_denied");
      assert.deepEqual(persisted?.safeArgs, { platform: "steam", panelChannelId: "panel-channel" });
      assert.deepEqual(await reconstructed.list({ guildId: "guild-2" }), []);

      const resolved = await reconstructed.observeHealthy({
        guildId: "guild-1",
        key,
        observationId: "permission-restored-1",
        observedAtMs: 200,
      });
      assert.equal(resolved?.status, "resolved");
      assert.deepEqual(await reconstructed.list({ guildId: "guild-1" }), []);
      assert.deepEqual(
        (await reconstructed.listEvents("guild-1", incident.id)).map((event) => event.eventType),
        ["resolved", "opened"],
      );

      // Legacy `observed` spam rows can be pruned without touching lifecycle history.
      await reconstructed.recordEvent({
        incidentId: incident.id,
        guildId: "guild-1",
        eventType: "observed",
        observationId: "legacy-observed-1",
        reasonCode: "panel-publish-permission-denied",
        safeArgs: { platform: "steam", panelChannelId: "panel-channel" },
        correlationId: null,
        actorUserId: null,
        createdAtMs: 50,
      });
      assert.equal(await reconstructed.purgeObservedEventsBefore(100, 100), 1);
      assert.deepEqual(
        (await reconstructed.listEvents("guild-1", incident.id)).map((event) => event.eventType),
        ["resolved", "opened"],
      );
    });
  },
);
