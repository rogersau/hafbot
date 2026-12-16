/// <reference types="node/assert" />
/// <reference types="node/assert/strict" />

import assert from "node:assert/strict";
// @ts-ignore -- Test compiled via tsconfig.tests.json.
import test from "node:test";

import { createBotDefenseRateWindow } from "../src/runtime/bot-defense-rate-window";
import { SqliteD1Database } from "./support/sqlite-d1-database";
import { createSqliteBotDefenseStore } from "./support/sqlite/runtime/sqlite-bot-defense-store";

test("rate window returns distinct matching channels inside the inclusive window only", () => {
  const window = createBotDefenseRateWindow();
  window.recordRateMessage("guild-1", "user-1", "old", "images", 999);
  window.recordRateMessage("guild-1", "user-1", "boundary", "images", 1_000);
  window.recordRateMessage("guild-1", "user-1", "boundary", "images", 1_500);
  window.recordRateMessage("guild-1", "user-1", "now", "images", 2_000);
  window.recordRateMessage("guild-1", "user-1", "future", "images", 2_001);
  window.recordRateMessage("guild-1", "user-1", "other-fingerprint", "text", 1_500);
  window.recordRateMessage("guild-1", "user-2", "other-user", "images", 1_500);
  window.recordRateMessage("guild-2", "user-1", "other-guild", "images", 1_500);

  assert.deepEqual(
    new Set(
      window.listMatchingMessageChannelsInWindow("guild-1", "user-1", "images", 1_000, 2_000),
    ),
    new Set(["boundary", "now"]),
  );
  assert.deepEqual(
    window.listMatchingMessageChannelsInWindow("guild-1", "user-1", "text", 1_000, 2_000),
    ["other-fingerprint"],
  );
  assert.deepEqual(
    window.listMatchingMessageChannelsInWindow("guild-1", "user-2", "images", 1_000, 2_000),
    ["other-user"],
  );
  assert.deepEqual(
    window.listMatchingMessageChannelsInWindow("guild-2", "user-1", "images", 1_000, 2_000),
    ["other-guild"],
  );
  assert.deepEqual(
    window.listMatchingMessageChannelsInWindow("guild-1", "user-unknown", "images", 1_000, 2_000),
    [],
  );
});

test("rate window prunes expired entries on read so they cannot reappear", () => {
  const window = createBotDefenseRateWindow();
  window.recordRateMessage("guild-1", "user-1", "old", "same", 1_000);
  window.recordRateMessage("guild-1", "user-1", "recent", "same", 5_500);
  window.recordRateMessage("guild-2", "user-1", "foreign", "same", 1_000);

  assert.deepEqual(
    new Set(window.listMatchingMessageChannelsInWindow("guild-1", "user-1", "same", 500, 6_000)),
    new Set(["recent"]),
  );
  // The expired entry was deleted by the read above; an earlier query cannot resurrect it.
  assert.deepEqual(
    window.listMatchingMessageChannelsInWindow("guild-1", "user-1", "same", 10_000, 2_000),
    [],
  );
  // Pruning is scoped to the queried member: the other guild is untouched.
  assert.deepEqual(
    window.listMatchingMessageChannelsInWindow("guild-2", "user-1", "same", 10_000, 2_000),
    ["foreign"],
  );
});

test("rate window prunes expired entries on write using the last queried window", () => {
  const window = createBotDefenseRateWindow();
  window.recordRateMessage("guild-1", "user-1", "first", "same", 1_000);
  assert.deepEqual(
    window.listMatchingMessageChannelsInWindow("guild-1", "user-1", "same", 1_000, 2_000),
    ["first"],
  );

  window.recordRateMessage("guild-1", "user-1", "second", "same", 10_000);

  assert.deepEqual(
    window.listMatchingMessageChannelsInWindow("guild-1", "user-1", "same", 20_000, 10_000),
    ["second"],
  );
});

test("rate window keeps future entries for later queries but excludes them from earlier ones", () => {
  const window = createBotDefenseRateWindow();
  window.recordRateMessage("guild-1", "user-1", "future", "same", 5_000);
  window.recordRateMessage("guild-1", "user-1", "present", "same", 1_000);

  assert.deepEqual(
    window.listMatchingMessageChannelsInWindow("guild-1", "user-1", "same", 1_000, 2_000),
    ["present"],
  );
  assert.deepEqual(
    new Set(window.listMatchingMessageChannelsInWindow("guild-1", "user-1", "same", 10_000, 5_000)),
    new Set(["future", "present"]),
  );
});

test("rate window bounds entries per member by dropping the oldest entries", () => {
  const window = createBotDefenseRateWindow({ maxEntriesPerKey: 3 });
  window.recordRateMessage("guild-1", "user-1", "channel-1", "same", 1_000);
  window.recordRateMessage("guild-1", "user-1", "channel-2", "same", 2_000);
  window.recordRateMessage("guild-1", "user-1", "channel-3", "same", 3_000);
  window.recordRateMessage("guild-1", "user-1", "channel-4", "same", 4_000);

  assert.deepEqual(
    new Set(
      window.listMatchingMessageChannelsInWindow("guild-1", "user-1", "same", 100_000, 4_000),
    ),
    new Set(["channel-2", "channel-3", "channel-4"]),
  );
});

test("rate window bounds tracked members with least-recently-used eviction", () => {
  const window = createBotDefenseRateWindow({ maxKeys: 2 });
  window.recordRateMessage("guild-1", "user-1", "channel-1", "same", 1_000);
  window.recordRateMessage("guild-1", "user-2", "channel-2", "same", 1_000);
  // Touch user-1 so user-2 becomes the least recently used member.
  assert.deepEqual(
    window.listMatchingMessageChannelsInWindow("guild-1", "user-1", "same", 1_000, 1_000),
    ["channel-1"],
  );
  window.recordRateMessage("guild-1", "user-3", "channel-3", "same", 1_000);

  assert.deepEqual(
    window.listMatchingMessageChannelsInWindow("guild-1", "user-2", "same", 1_000, 1_000),
    [],
  );
  assert.deepEqual(
    window.listMatchingMessageChannelsInWindow("guild-1", "user-1", "same", 1_000, 1_000),
    ["channel-1"],
  );
  assert.deepEqual(
    window.listMatchingMessageChannelsInWindow("guild-1", "user-3", "same", 1_000, 1_000),
    ["channel-3"],
  );
});

test("rate window bounds total entries across members", () => {
  const window = createBotDefenseRateWindow({ maxEntries: 3 });
  window.recordRateMessage("guild-1", "user-1", "channel-1", "same", 1_000);
  window.recordRateMessage("guild-1", "user-2", "channel-2", "same", 1_000);
  window.recordRateMessage("guild-1", "user-3", "channel-3", "same", 1_000);
  window.recordRateMessage("guild-1", "user-4", "channel-4", "same", 1_000);

  assert.deepEqual(
    window.listMatchingMessageChannelsInWindow("guild-1", "user-1", "same", 1_000, 1_000),
    [],
  );
  assert.deepEqual(
    window.listMatchingMessageChannelsInWindow("guild-1", "user-4", "same", 1_000, 1_000),
    ["channel-4"],
  );
});

test("rate window rejects invalid bounds", () => {
  assert.throws(
    () => createBotDefenseRateWindow({ maxKeys: 0 }),
    /maxKeys must be a positive integer/,
  );
  assert.throws(
    () => createBotDefenseRateWindow({ maxEntries: 0 }),
    /maxEntries must be a positive integer/,
  );
  assert.throws(
    () => createBotDefenseRateWindow({ maxEntriesPerKey: 1.5 }),
    /maxEntriesPerKey must be a positive integer/,
  );
});

test("SQLite Bot Defense store shares one in-memory rate window per database", async (t) => {
  const database = new SqliteD1Database();
  t.after(() => database.close());
  const first = createSqliteBotDefenseStore(database.d1);
  const second = createSqliteBotDefenseStore(database.d1);

  await first.recordRateMessage("guild-1", "user-1", "channel-1", "same", 1_000);
  assert.deepEqual(
    await second.listMatchingMessageChannelsInWindow("guild-1", "user-1", "same", 1_000, 2_000),
    ["channel-1"],
  );
  assert.deepEqual(
    await second.listMatchingMessageChannelsInWindow("guild-1", "user-1", "same", 100, 2_000),
    [],
  );
});
