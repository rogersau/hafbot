// @ts-ignore -- node:sqlite is available in the Node runtime used by these tests.
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, readFileSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SQLITE_SCHEMA = readFileSync("test/support/fixtures/sqlite-schema.sql", "utf8");
const SQLITE_SCHEMA_HASH = createHash("sha256").update(SQLITE_SCHEMA).digest("hex").slice(0, 16);

type SerializableDatabaseSync = DatabaseSync & {
  serialize?: () => Uint8Array;
  deserialize?: (buffer: Uint8Array) => void;
};

let serializedSchemaSnapshot: Uint8Array | null = null;
let templateFilePath: string | null = null;
let instanceCounter = 0;
const tempDatabaseFiles = new Set<string>();
let cleanupRegistered = false;

function registerTempCleanup(): void {
  if (cleanupRegistered) return;
  cleanupRegistered = true;
  process.once("exit", () => {
    for (const file of tempDatabaseFiles) {
      try {
        rmSync(file, { force: true });
      } catch {
        // Ignore best-effort cleanup errors at process exit.
      }
    }
    tempDatabaseFiles.clear();
  });
}

function ensureTemplateDatabaseFile(): string {
  if (templateFilePath && existsSync(templateFilePath)) return templateFilePath;
  const dir = tmpdir();
  const target = join(dir, `haf-sqlite-schema-${SQLITE_SCHEMA_HASH}.sqlite`);
  if (!existsSync(target)) {
    const staging = join(
      dir,
      `haf-sqlite-schema-${SQLITE_SCHEMA_HASH}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`,
    );
    const db = new DatabaseSync(staging);
    try {
      db.exec(`PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; BEGIN;\n${SQLITE_SCHEMA}\nCOMMIT;`);
    } finally {
      db.close();
    }
    try {
      renameSync(staging, target);
    } catch {
      rmSync(staging, { force: true });
    }
  }
  templateFilePath = target;
  return target;
}

function createInitializedSqlite(): { sqlite: DatabaseSync; filePath: string | null } {
  const proto = DatabaseSync.prototype as SerializableDatabaseSync;
  if (typeof proto.serialize === "function" && typeof proto.deserialize === "function") {
    if (!serializedSchemaSnapshot) {
      const template = new DatabaseSync(":memory:") as SerializableDatabaseSync;
      try {
        template.exec(`BEGIN;\n${SQLITE_SCHEMA}\nCOMMIT;`);
        serializedSchemaSnapshot = template.serialize!();
      } finally {
        template.close();
      }
    }
    const sqlite = new DatabaseSync(":memory:") as SerializableDatabaseSync;
    sqlite.deserialize!(serializedSchemaSnapshot);
    return { sqlite, filePath: null };
  }

  try {
    registerTempCleanup();
    const templatePath = ensureTemplateDatabaseFile();
    const copyPath = join(tmpdir(), `haf-sqlite-test-${process.pid}-${++instanceCounter}.sqlite`);
    copyFileSync(templatePath, copyPath);
    tempDatabaseFiles.add(copyPath);
    const sqlite = new DatabaseSync(copyPath);
    sqlite.exec("PRAGMA synchronous=OFF; PRAGMA journal_mode=MEMORY;");
    return { sqlite, filePath: copyPath };
  } catch {
    const sqlite = new DatabaseSync(":memory:");
    sqlite.exec(`BEGIN;\n${SQLITE_SCHEMA}\nCOMMIT;`);
    return { sqlite, filePath: null };
  }
}

export interface CanonicalSchemaRow {
  type: string;
  name: string;
  tableName: string;
  sql: string | null;
}
export interface TestDatabase {
  readonly d1: D1Database;
  query<T>(sql: string, ...params: unknown[]): T[];
  execRaw(sql: string): void;
  snapshotSchema(): CanonicalSchemaRow[];
  close(): void;
}

export async function createTestDatabase(
  options: { seed?: (db: D1Database) => Promise<void> } = {},
): Promise<TestDatabase> {
  const adapter = new SqliteD1Database();
  if (options.seed) await options.seed(adapter.d1);
  return adapter;
}

export class SqliteD1Database {
  public execCalls = 0;
  public readonly prepareCalls: string[] = [];
  private readonly sqlite: DatabaseSync;
  private readonly tempFilePath: string | null;

  readonly d1: D1Database;

  constructor() {
    const initialized = createInitializedSqlite();
    this.sqlite = initialized.sqlite;
    this.tempFilePath = initialized.filePath;
    this.d1 = {
      prepare: (query: string) => this.prepare(query),
      batch: (statements: SqliteD1PreparedStatement[]) => this.batch(statements),
      exec: (query: string) => this.exec(query),
      withSession: () => this.withSession(),
    } as never;
  }

  query<T>(sql: string, ...params: unknown[]): T[] {
    return this.sqlite
      .prepare(sql)
      .all(...(params as never[]))
      .map(normalizeRow) as T[];
  }
  execRaw(sql: string): void {
    this.sqlite.exec(sql);
  }
  snapshotSchema(): CanonicalSchemaRow[] {
    return this.query<CanonicalSchemaRow>(
      "SELECT type, name, tbl_name AS tableName, sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name",
    );
  }
  close(): void {
    this.sqlite.close();
    if (this.tempFilePath) {
      tempDatabaseFiles.delete(this.tempFilePath);
      try {
        rmSync(this.tempFilePath, { force: true });
      } catch {
        // Ignore cleanup errors if the file was already removed.
      }
    }
  }

  async exec(query: string): Promise<{ count: number; duration: number }> {
    this.execCalls += 1;
    this.sqlite.exec(query);
    return { count: 0, duration: 0 };
  }

  prepare(query: string): SqliteD1PreparedStatement {
    this.prepareCalls.push(query);
    return new SqliteD1PreparedStatement(this.sqlite.prepare(query));
  }

  async batch(
    statements: SqliteD1PreparedStatement[],
  ): Promise<Array<{ results: unknown[]; success: true; meta: { changes: number } }>> {
    this.sqlite.exec("BEGIN IMMEDIATE");
    try {
      const results = statements.map((statement) => statement.runSync());
      this.sqlite.exec("COMMIT");
      return results;
    } catch (error) {
      this.sqlite.exec("ROLLBACK");
      throw error;
    }
  }

  withSession(): SqliteD1Database {
    return this;
  }
}

class SqliteD1PreparedStatement {
  constructor(
    private readonly statement: SqliteStatement,
    private readonly values: readonly unknown[] = [],
  ) {}

  bind(...values: unknown[]): SqliteD1PreparedStatement {
    return new SqliteD1PreparedStatement(this.statement, values);
  }

  async first<T>(): Promise<T | null> {
    const row = this.statement.get(...this.values);
    return row ? (normalizeRow(row) as T) : null;
  }

  async all<T>(): Promise<{ results: T[] }> {
    return { results: this.statement.all(...this.values).map((row) => normalizeRow(row) as T) };
  }

  async raw(): Promise<unknown[][]> {
    return this.statement
      .all(...this.values)
      .map((row) => Object.values(row as Record<string, unknown>));
  }

  async run(): Promise<{ success: true; meta: { changes: number } }> {
    const result = this.statement.run(...this.values) as { changes?: number };
    return { success: true, meta: { changes: result.changes ?? 0 } };
  }

  runSync(): { results: unknown[]; success: true; meta: { changes: number } } {
    const result = this.statement.run(...this.values) as {
      changes?: number;
      lastInsertRowid?: unknown;
    };
    const changes = result.changes ?? 0;
    return {
      results: [{ changes, last_insert_rowid: result.lastInsertRowid }],
      success: true,
      meta: { changes },
    };
  }
}

type SqliteStatement = {
  get(...values: unknown[]): unknown;
  all(...values: unknown[]): unknown[];
  run(...values: unknown[]): unknown;
  columns(): Array<{ name: string }>;
};

function normalizeRow(row: unknown): Record<string, unknown> {
  return { ...(row as Record<string, unknown>) };
}
