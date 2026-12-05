const { createHash } = require("node:crypto");
const {
  loadTodReferenceFiles,
  TOD_REFERENCE_DATASET,
  TOD_REFERENCE_VERSION,
} = require("../atlas/tod-reference");

const ATLAS_PG_MIGRATION_LOCK = 0x41544c4153504731n;

class TodReferenceMigrationError extends Error {}

// Both the standalone upgrade and the SQLite importer call this in their
// locked transaction. The version is immutable, including its display order.
async function installTodReference(client) {
  const payload = JSON.stringify(loadTodReferenceFiles());
  const sha256 = createHash("sha256").update(payload).digest("hex");
  const versionKey = [TOD_REFERENCE_DATASET, TOD_REFERENCE_VERSION];

  await client.query(`CREATE TABLE IF NOT EXISTS atlas.reference_snapshots (
    dataset text NOT NULL,
    version text NOT NULL,
    payload json NOT NULL CHECK (json_typeof(payload) = 'object'),
    source_sha256 text NOT NULL CHECK (source_sha256 ~ '^[0-9a-f]{64}$'),
    PRIMARY KEY (dataset, version)
  )`);
  const inserted = await client.query(
    `INSERT INTO atlas.reference_snapshots (dataset, version, payload, source_sha256)
     VALUES ($1, $2, $3::json, $4)
     ON CONFLICT (dataset, version) DO NOTHING`,
    [...versionKey, payload, sha256],
  );
  const { rows } = await client.query(
    `SELECT payload::text AS payload, source_sha256
       FROM atlas.reference_snapshots
      WHERE dataset = $1 AND version = $2`,
    versionKey,
  );
  if (rows[0]?.payload !== payload || rows[0]?.source_sha256 !== sha256)
    throw new TodReferenceMigrationError(
      "The PostgreSQL ToD snapshot does not match its source for this version. Retain the stored version and import changed data under a new version.",
    );

  return {
    version: TOD_REFERENCE_VERSION,
    sha256,
    inserted: inserted.rowCount === 1,
  };
}

async function migrateTodReferenceToPostgres(client) {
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
      throw new TodReferenceMigrationError(
        "Migrate the Atlas catalogue before installing its ToD snapshot.",
      );
    const result = await installTodReference(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if (error?.code === "3F000" || error?.code === "42P01")
      throw new TodReferenceMigrationError(
        "Migrate the Atlas catalogue before installing its ToD snapshot.",
      );
    throw error;
  }
}

async function main() {
  const connectionString = process.env.ATLAS_POSTGRES_URL;
  let url;
  try {
    url = new URL(connectionString);
  } catch {
    throw new TodReferenceMigrationError(
      "Set ATLAS_POSTGRES_URL to the Atlas PostgreSQL connection URL.",
    );
  }
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.pathname.length < 2
  )
    throw new TodReferenceMigrationError(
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
      throw new TodReferenceMigrationError(
        "Could not connect to the PostgreSQL destination.",
      );
    }
    const result = await migrateTodReferenceToPostgres(client);
    process.stdout.write(
      `${result.inserted ? "Imported and verified" : "Verified existing"} ToD reference snapshot ${result.version} (SHA-256 ${result.sha256}).\n`,
    );
  } finally {
    await client.end().catch(() => {});
  }
}

if (require.main === module)
  main().catch((error) => {
    process.stderr.write(
      (error instanceof TodReferenceMigrationError
        ? error.message
        : "The PostgreSQL ToD reference migration failed.") + "\n",
    );
    process.exitCode = 1;
  });

module.exports = {
  ATLAS_PG_MIGRATION_LOCK,
  installTodReference,
  migrateTodReferenceToPostgres,
};
