/// <reference types="node/assert" />
/// <reference types="node/assert/strict" />

import assert from "node:assert/strict";
// @ts-ignore -- Test compiled via tsconfig.tests.json.
import test from "node:test";

import { createMentionProtectionBurstWindow } from "../src/runtime/mention-protection-burst-window";
import { createDefaultMentionProtectionConfig } from "../src/services/mention-protection/message-handler";
import { SqliteD1Database } from "./support/sqlite-d1-database";
import { createSqliteMentionProtectionStore } from "./support/sqlite/runtime/sqlite-mention-protection-store";

const record = (
  window: ReturnType<typeof createMentionProtectionBurstWindow>,
  overrides: Partial<Parameters<typeof window.recordBurstMessage>[0]> = {},
): number =>
  window.recordBurstMessage({
    guildId: "guild-1",
    userId: "user-1",
    messageId: "message-1",
    messageTimestampMs: 1_000,
    windowMs: 1_000,
    ...overrides,
  });

test("burst window counts distinct messages inside the inclusive window only", () => {
  const window = createMentionProtectionBurstWindow();
  assert.equal(record(window, { messageId: "future", messageTimestampMs: 200, windowMs: 50 }), 1);
  // Out-of-order older message counts only itself; the future entry is excluded but retained.
  assert.equal(record(window, { messageId: "older", messageTimestampMs: 100, windowMs: 50 }), 1);
  assert.equal(record(window, { messageId: "boundary", messageTimestampMs: 150, windowMs: 50 }), 2);
  assert.equal(record(window, { messageId: "now", messageTimestampMs: 200, windowMs: 50 }), 3);
});

test("burst window deduplicates repeated recordings of the same message", () => {
  const window = createMentionProtectionBurstWindow();
  assert.equal(
    record(window, { messageId: "message-1", messageTimestampMs: 100, windowMs: 50 }),
    1,
  );
  assert.equal(
    record(window, { messageId: "message-1", messageTimestampMs: 100, windowMs: 50 }),
    1,
  );
  // A repeat with a later timestamp keeps the original entry and does not double count.
  assert.equal(
    record(window, { messageId: "message-1", messageTimestampMs: 120, windowMs: 50 }),
    1,
  );
  assert.equal(
    record(window, { messageId: "message-2", messageTimestampMs: 120, windowMs: 50 }),
    2,
  );
});

test("burst window expires messages on later recordings", () => {
  const window = createMentionProtectionBurstWindow();
  assert.equal(
    record(window, { messageId: "message-1", messageTimestampMs: 1_000, windowMs: 1_000 }),
    1,
  );
  assert.equal(
    record(window, { messageId: "message-2", messageTimestampMs: 1_500, windowMs: 1_000 }),
    2,
  );
  // Boundary is inclusive; message-1 expires only once the cutoff passes it.
  assert.equal(
    record(window, { messageId: "message-3", messageTimestampMs: 2_000, windowMs: 1_000 }),
    3,
  );
  assert.equal(
    record(window, { messageId: "message-4", messageTimestampMs: 2_001, windowMs: 1_000 }),
    3,
  );
  // Expired messages can be recorded again after pruning; message-3 sits
  // exactly on the new cutoff and is still counted.
  assert.equal(
    record(window, { messageId: "message-1", messageTimestampMs: 3_000, windowMs: 1_000 }),
    3,
  );
});

test("burst window isolates guilds and members", () => {
  const window = createMentionProtectionBurstWindow();
  assert.equal(record(window, { messageId: "message-1" }), 1);
  assert.equal(record(window, { userId: "user-2", messageId: "message-1" }), 1);
  assert.equal(record(window, { guildId: "guild-2", messageId: "message-1" }), 1);
  assert.equal(record(window, { messageId: "message-2", messageTimestampMs: 1_100 }), 2);
  assert.equal(
    record(window, { userId: "user-2", messageId: "message-2", messageTimestampMs: 1_100 }),
    2,
  );
});

test("burst window counts concurrent recordings sequentially per member", async () => {
  const window = createMentionProtectionBurstWindow();
  const counts = await Promise.all(
    Array.from({ length: 5 }, (_, index) =>
      Promise.resolve().then(() =>
        record(window, { guildId: "guild-concurrent", messageId: `message-${index}` }),
      ),
    ),
  );
  assert.deepEqual(
    [...counts].sort((left, right) => left - right),
    [1, 2, 3, 4, 5],
  );

  const direct = await Promise.all(
    Array.from({ length: 5 }, (_, index) =>
      window.recordBurstMessage({
        guildId: "guild-direct",
        userId: "user-1",
        messageId: `message-${index}`,
        messageTimestampMs: 1_000,
        windowMs: 1_000,
      }),
    ),
  );
  assert.deepEqual(
    [...direct].sort((left, right) => left - right),
    [1, 2, 3, 4, 5],
  );
});

test("clearing a burst window only clears the targeted guild", () => {
  const window = createMentionProtectionBurstWindow();
  assert.equal(record(window, { messageId: "message-1" }), 1);
  assert.equal(record(window, { guildId: "guild-2", messageId: "message-1" }), 1);

  window.clearBurstWindow("guild-1");

  assert.equal(record(window, { messageId: "message-2", messageTimestampMs: 1_100 }), 1);
  assert.equal(
    record(window, { guildId: "guild-2", messageId: "message-2", messageTimestampMs: 1_100 }),
    2,
  );
  // Prefix-sharing guild ids are distinct members of the map key.
  assert.equal(record(window, { guildId: "guild-12", messageId: "message-1" }), 1);
  window.clearBurstWindow("guild-1");
  assert.equal(
    record(window, { guildId: "guild-12", messageId: "message-2", messageTimestampMs: 1_100 }),
    2,
  );
});

test("burst window bounds entries per member by dropping the oldest entries", () => {
  const window = createMentionProtectionBurstWindow({ maxEntriesPerKey: 3 });
  assert.equal(
    record(window, { messageId: "message-1", messageTimestampMs: 1_000, windowMs: 100_000 }),
    1,
  );
  assert.equal(
    record(window, { messageId: "message-2", messageTimestampMs: 2_000, windowMs: 100_000 }),
    2,
  );
  assert.equal(
    record(window, { messageId: "message-3", messageTimestampMs: 3_000, windowMs: 100_000 }),
    3,
  );
  assert.equal(
    record(window, { messageId: "message-4", messageTimestampMs: 4_000, windowMs: 100_000 }),
    3,
  );
});

test("burst window bounds tracked members with least-recently-used eviction", () => {
  const window = createMentionProtectionBurstWindow({ maxKeys: 2 });
  assert.equal(record(window, { userId: "user-1", messageId: "message-1" }), 1);
  assert.equal(record(window, { userId: "user-2", messageId: "message-1" }), 1);
  // Touch user-1 so user-2 becomes the least recently used member.
  assert.equal(record(window, { userId: "user-1", messageId: "message-1" }), 1);
  assert.equal(record(window, { userId: "user-3", messageId: "message-1" }), 1);

  assert.equal(
    record(window, { userId: "user-1", messageId: "message-2", messageTimestampMs: 1_100 }),
    2,
  );
  assert.equal(
    record(window, { userId: "user-2", messageId: "message-2", messageTimestampMs: 1_100 }),
    1,
  );
});

test("burst window bounds total entries across members", () => {
  const window = createMentionProtectionBurstWindow({ maxEntries: 3 });
  assert.equal(record(window, { userId: "user-1", messageId: "message-1" }), 1);
  assert.equal(record(window, { userId: "user-2", messageId: "message-1" }), 1);
  assert.equal(record(window, { userId: "user-3", messageId: "message-1" }), 1);
  assert.equal(record(window, { userId: "user-4", messageId: "message-1" }), 1);

  assert.equal(
    record(window, { userId: "user-1", messageId: "message-2", messageTimestampMs: 1_100 }),
    1,
  );
  assert.equal(
    record(window, { userId: "user-4", messageId: "message-2", messageTimestampMs: 1_100 }),
    2,
  );
});

test("burst window rejects invalid bounds", () => {
  assert.throws(
    () => createMentionProtectionBurstWindow({ maxKeys: 0 }),
    /maxKeys must be a positive integer/,
  );
  assert.throws(
    () => createMentionProtectionBurstWindow({ maxEntries: 0 }),
    /maxEntries must be a positive integer/,
  );
  assert.throws(
    () => createMentionProtectionBurstWindow({ maxEntriesPerKey: 1.5 }),
    /maxEntriesPerKey must be a positive integer/,
  );
});

test("SQLite Mention Protection store clears burst windows on burst config changes and deletion", async (t) => {
  const database = new SqliteD1Database();
  t.after(() => database.close());
  const store = createSqliteMentionProtectionStore(database.d1);
  const config = createDefaultMentionProtectionConfig("guild-1", 100);
  config.spamEnabled = true;
  await store.upsertConfig(config);

  const recordBurst = (messageId: string, messageTimestampMs: number) =>
    store.recordBurstMessage({
      guildId: "guild-1",
      userId: "user-1",
      messageId,
      messageTimestampMs,
      windowMs: 10_000,
    });

  assert.equal(await recordBurst("message-1", 1_000), 1);
  assert.equal(await recordBurst("message-2", 1_100), 2);

  // A non-burst configuration change keeps the window.
  await store.upsertConfig({
    ...config,
    adminInitialResponse: { reply: false, delete: true, restriction: { type: "none" } },
    updatedAtMs: 200,
  });
  assert.equal(await recordBurst("message-3", 1_200), 3);

  // A burst configuration change clears the window for this guild only.
  await store.recordBurstMessage({
    guildId: "guild-2",
    userId: "user-1",
    messageId: "message-1",
    messageTimestampMs: 1_000,
    windowMs: 10_000,
  });
  await store.upsertConfig({ ...config, burstMessageThreshold: 9, updatedAtMs: 300 });
  assert.equal(await recordBurst("message-4", 1_300), 1);
  assert.equal(
    await store.recordBurstMessage({
      guildId: "guild-2",
      userId: "user-1",
      messageId: "message-2",
      messageTimestampMs: 1_100,
      windowMs: 10_000,
    }),
    2,
  );

  await store.clearBurstWindow("guild-1");
  assert.equal(await recordBurst("message-5", 1_400), 1);

  assert.equal(await recordBurst("message-6", 1_500), 2);
  await store.deleteConfig("guild-1");
  assert.equal(await recordBurst("message-7", 1_600), 1);
});
