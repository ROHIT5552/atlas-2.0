const { readFileSync, statSync } = require("node:fs");
const { join, resolve } = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const {
  ATLAS_PG_MIGRATION_LOCK,
  installTodReference,
} = require("./migrate-tod-reference-to-postgres");
const {
  installReferenceImportStorage,
} = require("./migrate-reference-imports-to-postgres");
const {
  installReferencePublishing,
} = require("./migrate-reference-publishing-to-postgres");

const TABLES = [
  { name: "migrations", columns: ["version", "applied_at"] },
  {
    name: "records",
    columns: ["kind", "id", "payload", "revision"],
    ordered: true,
  },
  { name: "sources", columns: ["id", "payload"], ordered: true },
  {
    name: "packages",
    columns: [
      "version",
      "state",
      "payload",
      "created_by",
      "reviewed_by",
      "created_at",
    ],
    ordered: true,
  },
  { name: "projects", columns: ["id", "revision", "payload"], ordered: true },
  {
    name: "passports",
    columns: ["id", "project_id", "package_version", "payload", "created_at"],
    ordered: true,
  },
  {
    name: "audit",
    columns: ["id", "actor", "action", "entity_id", "payload", "created_at"],
    ordered: true,
  },
  { name: "users", columns: ["username", "role", "salt", "hash"] },
  {
    name: "sessions",
    columns: ["token_hash", "username", "expires_at"],
    skip: true,
  },
  { name: "events", columns: ["id", "payload", "created_at"], ordered: true },
  { name: "settings", columns: ["id", "payload"] },
  {
    name: "knowledge_documents",
    columns: ["source_id", "payload"],
    optional: true,
  },
];
const MAX_ROW_ID = (1n << 63n) - 1n;
const BATCH_ROWS = 200;
const BATCH_BYTES = 4 * 1024 * 1024;

class MigrationError extends Error {}

function sqliteTables(sqlite) {
  const present = new Set(
    sqlite
      .prepare("SELECT name FROM sqlite_schema WHERE type = 'table'")
      .all()
      .map(({ name }) => name),
  );
  const known = new Set(TABLES.map(({ name }) => name));
  if (
    [...present].some((name) => !known.has(name) && !name.startsWith("sqlite_"))
  )
    throw new MigrationError(
      "The source has tables outside the supported Atlas schema.",
    );
  for (const table of TABLES) {
    if (table.optional && !present.has(table.name)) continue;
    if (!present.has(table.name))
      throw new MigrationError(
        "The SQLite source is missing the Atlas table " + table.name + ".",
      );
    const actual = sqlite
      .prepare("PRAGMA table_info(" + table.name + ")")
      .all()
      .map(({ name }) => name);
    if (
      actual.length !== table.columns.length ||
      !table.columns.every((column) => actual.includes(column))
    )
      throw new MigrationError(
        "The SQLite source has an unsupported structure for " +
          table.name +
          ".",
      );
  }
  if (!sqlite.prepare("SELECT 1 FROM migrations WHERE version = 1").get())
    throw new MigrationError("The SQLite source has no Atlas schema baseline.");
  return present;
}

function rowValues(row, columns) {
  return columns.map((column) =>
    row[column] === null ? null : String(row[column]),
  );
}

async function insertBatch(client, tableName, columns, batch) {
  const placeholders = batch
    .map(
      (row, index) =>
        "(" +
        row
          .map((_, column) => "$" + (index * columns.length + column + 1))
          .join(", ") +
        ")",
    )
    .join(", ");
  const list = columns.join(", ");
  const { rows } = await client.query(
    "INSERT INTO atlas." +
      tableName +
      " (" +
      list +
      ") VALUES " +
      placeholders +
      " RETURNING " +
      list,
    batch.flat(),
  );
  const expected = batch.map((row) => JSON.stringify(row)).sort();
  const actual = rows
    .map((row) => JSON.stringify(rowValues(row, columns)))
    .sort();
  if (
    actual.length !== expected.length ||
    actual.some((row, index) => row !== expected[index])
  )
    throw new MigrationError(
      "PostgreSQL row verification failed for " + tableName + ".",
    );
}

async function copyTable(sqlite, client, table) {
  const columns = table.ordered ? [...table.columns, "rowid"] : table.columns;
  const read = sqlite.prepare(
    "SELECT " + columns.join(", ") + " FROM " + table.name,
  );
  read.setReadBigInts(true);
  let batch = [];
  let bytes = 0;
  let count = 0n;
  let nextRowId = 1n;
  for (const row of read.iterate()) {
    const values = rowValues(row, columns);
    const size = values.reduce(
      (sum, value) => sum + Buffer.byteLength(value ?? ""),
      0,
    );
    if (
      batch.length &&
      (batch.length === BATCH_ROWS || bytes + size > BATCH_BYTES)
    ) {
      await insertBatch(client, table.name, columns, batch);
      batch = [];
      bytes = 0;
    }
    batch.push(values);
    bytes += size;
    count++;
    if (table.ordered && row.rowid >= nextRowId) nextRowId = row.rowid + 1n;
  }
  if (batch.length) await insertBatch(client, table.name, columns, batch);
  if (table.ordered) {
    if (nextRowId > MAX_ROW_ID)
      throw new MigrationError(
        "The Atlas row order exceeds PostgreSQL identity capacity in " +
          table.name +
          ".",
      );
    // The trusted SQL identifier and computed bigint are separate from source values.
    // RESTART WITH rolls back with the other migration changes.
    await client.query(
      "ALTER TABLE atlas." +
        table.name +
        " ALTER COLUMN rowid RESTART WITH " +
        nextRowId.toString(),
    );
  }
  return count;
}

async function migrateSqliteToPostgres({ sourcePath, client }) {
  let sqlite;
  let inTransaction = false;
  let stage = "opening the SQLite snapshot";
  try {
    if (
      !sourcePath ||
      !statSync(sourcePath, { throwIfNoEntry: false })?.isFile()
    )
      throw new MigrationError("Supply an existing SQLite snapshot file.");
    sqlite = new DatabaseSync(sourcePath, { readOnly: true });
    sqlite.exec("PRAGMA query_only = ON; PRAGMA busy_timeout = 5000; BEGIN;");
    const present = sqliteTables(sqlite);

    stage = "locking the Atlas destination";
    await client.query("BEGIN");
    inTransaction = true;
    await client.query("SET LOCAL lock_timeout = '15s'");
    await client.query("SET LOCAL search_path TO pg_catalog");
    await client.query("SELECT pg_advisory_xact_lock($1::bigint)", [
      ATLAS_PG_MIGRATION_LOCK.toString(),
    ]);
    await client.query(
      readFileSync(join(__dirname, "postgres-schema.sql"), "utf8"),
    );
    await client.query(
      "LOCK TABLE " +
        TABLES.map(({ name }) => "atlas." + name).join(", ") +
        " IN ACCESS EXCLUSIVE MODE",
    );
    for (const { name } of TABLES) {
      const occupied = await client.query(
        "SELECT 1 FROM atlas." + name + " LIMIT 1",
      );
      if (occupied.rowCount)
        throw new MigrationError(
          "The PostgreSQL Atlas schema already has data. Use an empty destination.",
        );
    }

    let copied = 0n;
    for (const table of TABLES) {
      stage = "copying " + table.name;
      const expected =
        table.skip || !present.has(table.name)
          ? 0n
          : await copyTable(sqlite, client, table);
      const { rows } = await client.query(
        "SELECT count(*) AS total FROM atlas." + table.name,
      );
      if (BigInt(rows[0].total) !== expected)
        throw new MigrationError(
          "PostgreSQL row count verification failed for " + table.name + ".",
        );
      copied += expected;
    }

    stage = "installing the ToD reference snapshot";
    await installTodReference(client);

    stage = "installing reference import storage";
    await installReferenceImportStorage(client);

    stage = "installing reference publishing";
    await installReferencePublishing(client);

    stage = "committing the PostgreSQL transaction";
    await client.query("COMMIT");
    inTransaction = false;
    return copied;
  } catch (error) {
    if (inTransaction) await client.query("ROLLBACK").catch(() => {});
    if (error instanceof MigrationError) throw error;
    throw new MigrationError("Atlas migration failed while " + stage + ".");
  } finally {
    sqlite?.close();
  }
}

async function main() {
  if (process.argv.length !== 3)
    throw new MigrationError(
      "Usage: node --env-file-if-exists=.env server/platform/migrate-sqlite-to-postgres.js <sqlite-snapshot-file>",
    );
  const connectionString = process.env.ATLAS_POSTGRES_URL;
  let url;
  try {
    url = new URL(connectionString);
  } catch {
    throw new MigrationError(
      "Set ATLAS_POSTGRES_URL to the Atlas PostgreSQL connection URL.",
    );
  }
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.pathname.length < 2
  )
    throw new MigrationError(
      "ATLAS_POSTGRES_URL must identify a PostgreSQL database.",
    );
  const { Client } = require("pg");
  const client = new Client({
    connectionString,
    connectionTimeoutMillis: 10000,
  });
  try {
    try {
      await client.connect();
    } catch {
      throw new MigrationError(
        "Could not connect to the PostgreSQL destination.",
      );
    }
    const copied = await migrateSqliteToPostgres({
      sourcePath: resolve(process.argv[2]),
      client,
    });
    process.stdout.write(
      "Atlas migrated and verified " +
        copied +
        " rows. Users sign in again. Transfer evidence PDFs separately.\n",
    );
  } finally {
    await client.end().catch(() => {});
  }
}

if (require.main === module)
  main().catch((error) => {
    const message =
      error instanceof MigrationError
        ? error.message
        : "Atlas migration could not run.";
    process.stderr.write(message + "\n");
    process.exitCode = 1;
  });

module.exports = { migrateSqliteToPostgres };
