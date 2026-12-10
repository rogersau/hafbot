import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  createPostgresDatabaseCapabilityFromEnvironment,
  type PostgresDatabaseCapability,
} from "../../src/runtime/postgres/postgres-capability";
import { initializePostgresSchema } from "../../src/runtime/postgres/postgres-schema";

const POSTGRES_SCHEMA = readFileSync(resolve("schema/postgres.sql"), "utf8");
const EXPECTED_TABLES = [
  ...POSTGRES_SCHEMA.matchAll(/^CREATE TABLE public\.(?:"([^"]+)"|([^\s(]+))/gm),
]
  .map(([, quoted, unquoted]) => quoted ?? unquoted!)
  .sort();
const EXPECTED_FUNCTIONS = [
  ...POSTGRES_SCHEMA.matchAll(/^CREATE FUNCTION public\.(?:"([^"]+)"|([^\s(]+))/gm),
]
  .map(([, quoted, unquoted]) => quoted ?? unquoted!)
  .sort();
const EXPECTED_TRIGGERS = [...POSTGRES_SCHEMA.matchAll(/^CREATE TRIGGER (?:"([^"]+)"|([^\s]+))/gm)]
  .map(([, quoted, unquoted]) => quoted ?? unquoted!)
  .sort();
const EXPECTED_SIGNATURE = JSON.stringify({
  tables: EXPECTED_TABLES,
  functions: EXPECTED_FUNCTIONS,
  triggers: EXPECTED_TRIGGERS,
});
const SEED_STATEMENTS = [...POSTGRES_SCHEMA.matchAll(/^INSERT INTO public\.[\s\S]*?;/gm)].map(
  ([statement]) => statement,
);
const SEED_TABLES = [
  ...new Set(
    SEED_STATEMENTS.map((statement) =>
      statement
        .match(/^INSERT INTO public\.(?:"([^"]+)"|([^\s(]+))/)
        ?.slice(1)
        .find(Boolean),
    ).filter((name): name is string => Boolean(name)),
  ),
];
const SEED_SQL = SEED_STATEMENTS.join("\n");

export async function resetPostgresTestDatabase(
  database: PostgresDatabaseCapability,
): Promise<void> {
  const [tables, functions, triggers] = await Promise.all([
    database.query<{ name: string }>(
      "SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename",
    ),
    database.query<{ name: string }>(
      "SELECT p.proname AS name FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' ORDER BY p.proname",
    ),
    database.query<{ name: string }>(
      "SELECT t.tgname AS name FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND NOT t.tgisinternal ORDER BY t.tgname",
    ),
  ]);
  const liveSignature = JSON.stringify({
    tables: tables.map(({ name }) => name).sort(),
    functions: functions.map(({ name }) => name).sort(),
    triggers: triggers.map(({ name }) => name).sort(),
  });
  if (liveSignature === EXPECTED_SIGNATURE) {
    const dirtyTables = await database.query<{ name: string }>(
      "SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' AND pg_relation_size(c.oid) > 0",
    );
    const tablesToTruncate = [...new Set([...dirtyTables.map(({ name }) => name), ...SEED_TABLES])];
    if (tablesToTruncate.length > 0) {
      const tableList = tablesToTruncate
        .map((name) => `public."${name.replace(/"/g, '""')}"`)
        .join(", ");
      await database.execute(`TRUNCATE TABLE ${tableList} RESTART IDENTITY CASCADE`);
      if (SEED_SQL) await database.execute(SEED_SQL);
    }
    await database.query(
      "SELECT setval(format('%I.%I', schemaname, sequencename), start_value, false) FROM pg_sequences WHERE schemaname = 'public' AND last_value IS NOT NULL",
    );
    return;
  }
  await database.execute("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
  await initializePostgresSchema(database);
}

export async function withFreshPostgres(
  operation: (database: PostgresDatabaseCapability) => Promise<void>,
) {
  const address = process.env.TEST_POSTGRES_URL;
  if (!address) throw new Error("TEST_POSTGRES_URL is required.");
  const url = new URL(address);
  if (!["localhost", "127.0.0.1"].includes(url.hostname) || !url.pathname.endsWith("_test"))
    throw new Error("PostgreSQL tests require a local database ending in _test.");
  const database = createPostgresDatabaseCapabilityFromEnvironment({
    DATABASE_URL: address,
    NODE_ENV: "test",
    PG_POOL_MAX: "8",
  });
  try {
    await resetPostgresTestDatabase(database);
    await operation(database);
  } finally {
    await database.close();
  }
}
