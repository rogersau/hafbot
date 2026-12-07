import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-ignore -- Runtime tests compile under tsconfig.tests.json.
import test from "node:test";

const SQLITE_SCHEMA = "test/support/fixtures/sqlite-schema.sql";
const POSTGRES_SCHEMA = "schema/postgres.sql";

/**
 * Production tables that the SQLite adapter fixture intentionally does not
 * include. These features are exercised by the PostgreSQL contract tier or by
 * stores that have no SQLite adapter fixture. A new production table must be
 * added here deliberately (or added to the SQLite fixture), so schema drift
 * cannot be missed.
 */
const POSTGRES_ONLY_TABLES = new Set([
  "community_feed_state",
  "community_moderation_cases",
  "community_tool_claims",
  "community_tool_configs",
  "community_tool_deliveries",
  "discord_ban_appeal_configs",
  "discord_ban_appeal_cooldowns",
  "discord_ban_appeal_operations",
  "discord_ban_appeals",
  "gateway_member_nicks",
  "gateway_member_roles",
  "gateway_message_audit_context",
  "gateway_sessions",
  "gateway_voice_states",
  "guild_object_accounting",
  "guild_object_reconciliation_state",
  "jobs",
  "player_count_streak_reports",
  "reputation_awards",
  "reputation_configs",
  "reputation_cooldowns",
  "reputation_reward_jobs",
  "reputation_scores",
  "scheduler_leases",
  "scheduler_task_state",
  "steam_ban_lookup_cache",
  "webhook_guard_buckets",
  "webhook_guard_counters",
  "webhook_guard_duplicates",
  "webhook_guard_leases",
]);

/**
 * Fixture-only tables kept for SQLite adapter coverage. Production consolidates
 * object storage accounting into `guild_object_accounting` and
 * `guild_object_reconciliation_state`, so these names are not expected in the
 * PostgreSQL schema.
 */
const SQLITE_ONLY_TABLES = new Set(["guild_r2_objects", "guild_r2_reconciliation_state"]);

test("SQLite adapter schema and PostgreSQL schema agree on table names", () => {
  const sqliteTables = extractTableNames(readFileSync(SQLITE_SCHEMA, "utf8"));
  const postgresTables = extractTableNames(readFileSync(POSTGRES_SCHEMA, "utf8"));

  const unexpectedPostgresOnly = [...postgresTables]
    .filter((table) => !sqliteTables.has(table) && !POSTGRES_ONLY_TABLES.has(table))
    .sort();
  const unexpectedSqliteOnly = [...sqliteTables]
    .filter((table) => !postgresTables.has(table) && !SQLITE_ONLY_TABLES.has(table))
    .sort();

  assert.deepEqual(
    unexpectedPostgresOnly,
    [],
    `PostgreSQL tables missing from the SQLite fixture: ${unexpectedPostgresOnly.join(", ")}. ` +
      "Add the table to test/support/fixtures/sqlite-schema.sql or document the divergence in POSTGRES_ONLY_TABLES.",
  );
  assert.deepEqual(
    unexpectedSqliteOnly,
    [],
    `SQLite fixture tables missing from PostgreSQL: ${unexpectedSqliteOnly.join(", ")}. ` +
      "Update the fixture or document the divergence in SQLITE_ONLY_TABLES.",
  );
});

test("schema parity allowlists contain only tables that still exist", () => {
  const sqliteTables = extractTableNames(readFileSync(SQLITE_SCHEMA, "utf8"));
  const postgresTables = extractTableNames(readFileSync(POSTGRES_SCHEMA, "utf8"));

  assert.deepEqual(
    [...POSTGRES_ONLY_TABLES].filter((table) => !postgresTables.has(table)).sort(),
    [],
    "POSTGRES_ONLY_TABLES contains tables that no longer exist in schema/postgres.sql",
  );
  assert.deepEqual(
    [...POSTGRES_ONLY_TABLES].filter((table) => sqliteTables.has(table)).sort(),
    [],
    "POSTGRES_ONLY_TABLES contains tables that now exist in the SQLite fixture",
  );
  assert.deepEqual(
    [...SQLITE_ONLY_TABLES].filter((table) => !sqliteTables.has(table)).sort(),
    [],
    "SQLITE_ONLY_TABLES contains tables that no longer exist in the SQLite fixture",
  );
  assert.deepEqual(
    [...SQLITE_ONLY_TABLES].filter((table) => postgresTables.has(table)).sort(),
    [],
    "SQLITE_ONLY_TABLES contains tables that now exist in schema/postgres.sql",
  );
});

function extractTableNames(sql: string): Set<string> {
  const tableNames = new Set<string>();
  const pattern =
    /\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\s*\.\s*)?(?:"([^"]+)"|([A-Za-z_][A-Za-z0-9_]*))/gi;
  for (const match of sql.matchAll(pattern)) {
    const table = match[1] ?? match[2];
    if (table) tableNames.add(table);
  }
  return tableNames;
}
