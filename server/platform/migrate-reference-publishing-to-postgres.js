const { createHash } = require("node:crypto");
const {
  REFERENCE_FILES,
  loadReferenceFile,
} = require("../atlas/reference-context");
const {
  TOD_REFERENCE_DATASET,
  TOD_REFERENCE_VERSION,
} = require("../atlas/tod-reference");
const {
  ATLAS_PG_MIGRATION_LOCK,
} = require("./migrate-tod-reference-to-postgres");
const {
  installReferenceImportStorage,
} = require("./migrate-reference-imports-to-postgres");

class ReferencePublishingMigrationError extends Error {}

function sha256(payload) {
  return createHash("sha256").update(payload).digest("hex");
}

async function readMigratedTod(client) {
  const {
    rows: [row],
  } = await client.query(
    "SELECT payload::text AS payload, source_sha256 FROM atlas.reference_snapshots WHERE dataset = $1 AND version = $2",
    [TOD_REFERENCE_DATASET, TOD_REFERENCE_VERSION],
  );
  if (!row || sha256(row.payload) !== row.source_sha256)
    throw new ReferencePublishingMigrationError(
      "Install and verify the migrated PostgreSQL ToD snapshot first.",
    );
  const { snapshot } = JSON.parse(row.payload);
  return snapshot;
}

async function installReferencePublishing(client) {
  await client.query(
    "CREATE UNIQUE INDEX IF NOT EXISTS reference_import_draft_id_dataset ON atlas.reference_import_drafts (id, dataset)",
  );
  await client.query(`CREATE TABLE IF NOT EXISTS atlas.reference_import_reviews (
    draft_id uuid PRIMARY KEY REFERENCES atlas.reference_import_drafts(id),
    approved_by text NOT NULL REFERENCES atlas.users(username),
    approved_at timestamptz NOT NULL DEFAULT clock_timestamp()
  )`);
  await client.query(`CREATE TABLE IF NOT EXISTS atlas.reference_import_publications (
    draft_id uuid PRIMARY KEY REFERENCES atlas.reference_import_reviews(draft_id),
    published_by text NOT NULL REFERENCES atlas.users(username),
    published_at timestamptz NOT NULL DEFAULT clock_timestamp()
  )`);
  await client.query(`CREATE TABLE IF NOT EXISTS atlas.reference_dataset_heads (
    dataset text PRIMARY KEY,
    baseline_payload json NOT NULL CHECK (json_typeof(baseline_payload) = 'object'),
    baseline_sha256 text NOT NULL CHECK (baseline_sha256 ~ '^[a-f0-9]{64}$'),
    active_draft_id uuid REFERENCES atlas.reference_import_publications(draft_id),
    FOREIGN KEY (active_draft_id, dataset) REFERENCES atlas.reference_import_drafts(id, dataset)
  )`);

  const { rows } = await client.query(
    "SELECT dataset, baseline_payload::text AS payload, baseline_sha256 FROM atlas.reference_dataset_heads",
  );
  const existing = new Map(rows.map((row) => [row.dataset, row]));
  if (rows.some(({ dataset }) => !Object.hasOwn(REFERENCE_FILES, dataset)))
    throw new ReferencePublishingMigrationError(
      "PostgreSQL contains unsupported Atlas reference datasets.",
    );
  for (const dataset of Object.keys(REFERENCE_FILES)) {
    const previous = existing.get(dataset);
    if (previous) {
      if (sha256(previous.payload) !== previous.baseline_sha256)
        throw new ReferencePublishingMigrationError(
          "A stored baseline Atlas reference checksum does not match.",
        );
      continue;
    }
    const document =
      dataset === TOD_REFERENCE_DATASET
        ? await readMigratedTod(client)
        : loadReferenceFile(dataset);
    const payload = JSON.stringify(document);
    if (!payload)
      throw new ReferencePublishingMigrationError(
        "An Atlas reference baseline could not be read.",
      );
    await client.query(
      "INSERT INTO atlas.reference_dataset_heads (dataset, baseline_payload, baseline_sha256) VALUES ($1, $2::json, $3)",
      [dataset, payload, sha256(payload)],
    );
  }
}

async function migrateReferencePublishingToPostgres(client) {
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
      throw new ReferencePublishingMigrationError(
        "Migrate the Atlas catalogue before enabling reference publishing.",
      );
    await installReferenceImportStorage(client);
    await installReferencePublishing(client);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if (["3F000", "42P01"].includes(error?.code))
      throw new ReferencePublishingMigrationError(
        "Install the Atlas catalogue and ToD PostgreSQL migrations before enabling reference publishing.",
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
    throw new ReferencePublishingMigrationError(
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
      throw new ReferencePublishingMigrationError(
        "Could not connect to the PostgreSQL destination.",
      );
    }
    await migrateReferencePublishingToPostgres(client);
    process.stdout.write("PostgreSQL reference publishing is ready.\n");
  } finally {
    await client.end().catch(() => {});
  }
}

if (require.main === module)
  main().catch((error) => {
    process.stderr.write(
      (error instanceof ReferencePublishingMigrationError
        ? error.message
        : "The PostgreSQL reference publishing migration failed.") + "\n",
    );
    process.exitCode = 1;
  });

module.exports = {
  installReferencePublishing,
  migrateReferencePublishingToPostgres,
};
