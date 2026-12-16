import assert from "node:assert/strict";
import test from "node:test";
import { CommunityToolsStore } from "../src/community-tools/store";
import { CommunityToolsService, type CommunityDiscord } from "../src/community-tools/service";
import { automationConfigSchema } from "../src/community-tools/config";
import { createPostgresDatabaseCapabilityFromEnvironment } from "../src/runtime/postgres/postgres-capability";
import { createGatewayEventOperationRunner } from "../src/runtime/gateway-event-idempotency";
import { createPostgresGatewayEventOperationStore } from "../src/runtime/postgres/postgres-gateway-event-operation-store";
import { resetPostgresTestDatabase } from "./support/postgres";

const postgresUrl = process.env.TEST_POSTGRES_URL;
test(
  "community automation persists settings, suppresses duplicate effects, isolates Guilds and revalidates queued deliveries",
  { skip: postgresUrl ? false : "TEST_POSTGRES_URL is not configured" },
  async () => {
    assert.ok(postgresUrl);
    const url = new URL(postgresUrl);
    assert.ok(["127.0.0.1", "localhost"].includes(url.hostname) && url.pathname.endsWith("_test"));
    const database = createPostgresDatabaseCapabilityFromEnvironment({
      DATABASE_URL: postgresUrl,
      NODE_ENV: "test",
      PG_POOL_MAX: "4",
    });
    try {
      await resetPostgresTestDatabase(database);
      let now = Date.now();
      const store = new CommunityToolsStore(database, () => now);
      const receipts = createPostgresGatewayEventOperationStore(database);
      let suspended = false;
      let botUserId = "199";
      let failDelivery = false;
      const sends: Array<{ channelId: string; content: string; roles: string[]; nonce: string }> =
        [];
      const discord: CommunityDiscord = {
        resources: async () => ({
          guildId: "100",
          botUserId,
          channels: [],
          roles: [],
          member: { roles: [] },
        }),
        member: async () => ({ roles: [], bot: false }),
        send: async (channelId, content, roles, nonce) => {
          sends.push({ channelId, content, roles, nonce });
          if (failDelivery && content === "Identity-bound notice")
            throw new Error("Ambiguous send");
        },
        validateChannel: async () => {},
      };
      const ops = (eventKey: string) =>
        createGatewayEventOperationRunner({ eventKey, store: receipts, nowMs: () => now });
      const service = new CommunityToolsService({
        store,
        discordForGuild: async () => discord,
        operationsFor: ops,
        isSuspended: async () => suspended,
        now: () => now,
      });
      const config = automationConfigSchema.parse({
        enabled: true,
        commands: [
          { id: "connect", enabled: true, trigger: "!connect", response: "Join the server" },
        ],
        schedules: [
          {
            id: "notice",
            enabled: true,
            channelId: "101",
            content: "Weekly game",
            intervalMinutes: 10080,
            startsAtMs: now,
          },
        ],
      });
      await service.save("100", "automation", config, 0);
      await assert.rejects(() => service.save("100", "automation", config, 0), /changed/);
      assert.equal((await service.read("200", "automation")).config.enabled, false);
      const message = {
        guildId: "100",
        channelId: "101",
        messageId: "300",
        userId: "102",
        content: "!connect",
        eventKey: "event-1",
        receivedAtMs: now,
      };
      await service.onMessage(message, ops("event-1"));
      await service.onMessage(message, ops("event-1"));
      assert.equal(sends.length, 1);
      await service.onMessage(
        { ...message, eventKey: "event-2", messageId: "301" },
        ops("event-2"),
      );
      assert.equal(sends.length, 1, "cooldown must apply to a different event");
      await Promise.all([service.sweep(), service.sweep()]);
      assert.equal(sends.filter((send) => send.content === "Weekly game").length, 1);
      const active = await service.read("100", "automation");
      await store.enqueue({
        id: "identity-change",
        guildId: "100",
        feature: "automation",
        itemId: "notice",
        channelId: "101",
        content: "Identity-bound notice",
        roleIds: [],
        createdAtMs: now,
        configRevision: active.revision,
      });
      failDelivery = true;
      await service.sweep();
      botUserId = "198";
      failDelivery = false;
      await service.sweep();
      assert.equal(
        sends.filter((send) => send.content === "Identity-bound notice").length,
        1,
        "an uncertain send must not be repeated through another bot identity",
      );
      await store.enqueue({
        id: "obsolete",
        guildId: "100",
        feature: "automation",
        itemId: "notice",
        channelId: "101",
        content: "Must not send",
        roleIds: [],
        createdAtMs: now,
        configRevision: active.revision,
      });
      await service.save("100", "automation", { ...config, enabled: false }, active.revision);
      await service.sweep();
      assert.ok(!sends.some((send) => send.content === "Must not send"));
      const concurrent = await Promise.all([
        store.claim("concurrent", now + 60000, now),
        store.claim("concurrent", now + 60000, now),
      ]);
      assert.equal(concurrent.filter(Boolean).length, 1);
      void suspended;
    } finally {
      await database.close();
    }
  },
);
