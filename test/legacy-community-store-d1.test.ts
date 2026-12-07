/// <reference types="node/assert" />
/// <reference types="node/assert/strict" />

import assert from "node:assert/strict";
// @ts-ignore -- Runtime tests compile under tsconfig.tests.json.
import test from "node:test";

import { createLegacyCommunityStoreDatabase } from "./helpers/legacy-community-store-d1";

test("legacy community store rejects unexpected row queries", async () => {
  const database = createLegacyCommunityStoreDatabase();

  await assert.rejects(
    database.prepare("SELECT * FROM unexpected_table WHERE guild_id = ?").bind("guild-1").first(),
    /Unexpected legacy community store first\(\)/,
  );
});

test("legacy community store rejects unexpected collection queries", async () => {
  const database = createLegacyCommunityStoreDatabase();

  await assert.rejects(
    database.prepare("SELECT * FROM unexpected_table WHERE guild_id = ?").bind("guild-1").all(),
    /Unexpected legacy community store all\(\)/,
  );
});

test("legacy community store rejects unexpected writes", async () => {
  const database = createLegacyCommunityStoreDatabase();

  await assert.rejects(
    database
      .prepare("UPDATE unexpected_table SET value = ? WHERE guild_id = ?")
      .bind(1, "guild-1")
      .run(),
    /Unexpected legacy community store run\(\)/,
  );
});
