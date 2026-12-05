const {
  ATLAS_PG_MIGRATION_LOCK,
} = require("./migrate-tod-reference-to-postgres");

class ReferenceImportsMigrationError extends Error {}

async function installReferenceImportStorage(client) {
  await client.query(`CREATE TABLE IF NOT EXISTS atlas.reference_import_drafts (
    id uuid PRIMARY KEY,
    dataset text NOT NULL CHECK (dataset ~ '^[a-z][a-z0-9-]{0,63}$'),
    payload json NOT NULL CHECK (json_typeof(payload) = 'object'),
    source_sha256 text NOT NULL CHECK (source_sha256 ~ '^[0-9a-f]{64}$'),
    uploaded_by text NOT NULL REFERENCES atlas.users(username),
    uploaded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (dataset, source_sha256)
  )`);
  await client.query(
    "CREATE INDEX IF NOT EXISTS reference_import_drafts_by_dataset ON atlas.reference_import_drafts (dataset, uploaded_at DESC, id DESC)",
  );
}

async function migrateReferenceImportsToPostgres(client) {
  await client.query("BEGIN");
  try {
    await client.query("SET LOCAL lock_timeout = '15s'");
    await client.query("SET LOCAL search_path TO pg_catalog");
    await client.query("SELECT pg_advisory_xact_lock($1::bigint)", [
      ATLAS_PG_MIGRATION_LOCK.toString(),
    ]);
    const { rowCount } = await client.query(
      "SELECT 1 FROM atlas.settings WHERE id = 'seed-imported'",
    );
    if (rowCount !== 1)
      throw new ReferenceImportsMigrationError(
        "Migrate the Atlas catalogue before installing reference imports.",
      );
    await installReferenceImportStorage(client);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if (["3F000", "42P01"].includes(error.code))
      throw new ReferenceImportsMigrationError(
        "Migrate the Atlas catalogue before installing reference imports.",
      );
    throw error;
  }
}

async function main() {
  const connectionString = process.env.ATLAS_POSTGRES_URL;
  try {
    const url = new URL(connectionString);
    if (
      !["postgresql:", "postgres:"].includes(url.protocol) ||
      url.pathname.length < 2
    )
      throw new Error();
  } catch {
    throw new ReferenceImportsMigrationError(
      "Set ATLAS_POSTGRES_URL to the Atlas PostgreSQL connection URL.",
    );
  }

  const { Client } = require("pg");
  const client = new Client({
    connectionString,
    connectionTimeoutMillis: 10000,
  });
  try {
    try {
      await client.connect();
    } catch {
      throw new ReferenceImportsMigrationError(
        "Could not connect to the PostgreSQL destination.",
      );
    }
    await migrateReferenceImportsToPostgres(client);
    process.stdout.write("PostgreSQL reference import storage is ready.\n");
  } finally {
    await client.end().catch(() => {});
  }
}

if (require.main === module)
  main().catch((error) => {
    process.stderr.write(
      (error instanceof ReferenceImportsMigrationError
        ? error.message
        : "The PostgreSQL reference import migration failed.") + "\n",
    );
    process.exitCode = 1;
  });

module.exports = {
  installReferenceImportStorage,
  migrateReferenceImportsToPostgres,
};
