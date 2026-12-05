const { DatabaseSync } = require("node:sqlite");
const { isDeepStrictEqual } = require("node:util");
const { TABLES } = require("../atlas/store");
const { directory } = require("../atlas/directory");
const { regulatoryOverview } = require("../atlas/regulatory-overview");
const { createService } = require("../atlas/service");
const { version } = require("../package.json");

// Fixed SQL shared by the two read-only snapshots. The imported rowid
// preserves the ordering and event limit used by the SQLite store.
const PROJECTION_TABLES = {
  records: ["kind, id, payload, revision, rowid", "rowid ASC"],
  sources: ["id, payload, rowid", "rowid DESC"],
  packages: [
    "version, state, payload, created_by, reviewed_by, rowid",
    "rowid DESC",
  ],
  events: ["id, payload, rowid", "rowid DESC LIMIT 1000"],
};

class VerificationError extends Error {}

function select(table, schema = "") {
  const [columns, order] = PROJECTION_TABLES[table];
  return `SELECT ${columns} FROM ${schema}${table} ORDER BY ${order}`;
}

function readSqlite(file) {
  const sqlite = new DatabaseSync(file, { readOnly: true });
  try {
    sqlite.exec("BEGIN");
    const snapshot = Object.fromEntries(
      Object.keys(PROJECTION_TABLES).map((table) => {
        const statement = sqlite.prepare(select(table));
        statement.setReadBigInts(true);
        return [table, statement.all()];
      }),
    );
    sqlite.exec("COMMIT");
    return snapshot;
  } finally {
    sqlite.close();
  }
}

async function readPostgres(connectionString) {
  let Pool;
  try {
    ({ Pool } = require("pg"));
  } catch {
    throw new VerificationError(
      "Install the Atlas server dependencies before verifying.",
    );
  }
  const pool = new Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 30_000,
  });
  // Errors on an idle connection should never print connection information.
  pool.on("error", () => {});
  try {
    const client = await pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ, READ ONLY");
      const snapshot = {};
      for (const table of Object.keys(PROJECTION_TABLES)) {
        snapshot[table] = (await client.query(select(table, "atlas."))).rows;
      }
      await client.query("COMMIT");
      return snapshot;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

function readModel(snapshot) {
  const library = Object.fromEntries(TABLES.map((kind) => [kind, []]));
  for (const { kind, payload } of snapshot.records) {
    if (Object.hasOwn(library, kind)) library[kind].push(JSON.parse(payload));
  }
  const sources = snapshot.sources.map(({ payload }) => JSON.parse(payload));
  const packages = new Map(
    snapshot.packages.map(
      ({ version, state, payload, created_by, reviewed_by }) => [
        version,
        {
          ...JSON.parse(payload),
          publication_status: state,
          created_by,
          reviewed_by,
        },
      ],
    ),
  );
  const events = snapshot.events.map(({ payload }) => JSON.parse(payload));
  return {
    library: () => library,
    sources: () => sources,
    packages: () => [...packages.values()],
    getPackage: (version) => packages.get(version) ?? null,
    events: () => events,
  };
}

function verifyEqual(label, actual, expected) {
  if (!isDeepStrictEqual(actual, expected))
    throw new VerificationError(`Atlas parity failed for ${label}.`);
}

function verifySnapshotRows(postgres, sqlite) {
  for (const [table, [fields]] of Object.entries(PROJECTION_TABLES)) {
    const columns = fields.split(", ");
    // pg returns bigint rowids as strings, while SQLite can return BigInts.
    const values = (rows) =>
      rows.map((row) =>
        columns.map((column) =>
          row[column] === null ? null : String(row[column]),
        ),
      );
    verifyEqual(table, values(postgres[table]), values(sqlite[table]));
  }
}

function bootstrap(store, coverage) {
  const library = store.library();
  const { states, discoms, complete, note } = directory(library);
  return {
    version,
    states,
    discoms,
    directory: { complete, note },
    categories: library.consumerCategories,
    voltages: library.voltageLevels,
    coverage,
  };
}

function overview(store, context) {
  const result = regulatoryOverview(store, context);
  delete result.generated_at; // The wall clock is not projected database state.
  return result;
}

function verifyProjections(postgres, sqlite) {
  const expectedCoverage = createService(sqlite).coverage();
  const actualCoverage = createService(postgres).coverage();
  verifyEqual("/coverage", actualCoverage, expectedCoverage);

  const expectedBootstrap = bootstrap(sqlite, expectedCoverage);
  verifyEqual(
    "/bootstrap",
    bootstrap(postgres, actualCoverage),
    expectedBootstrap,
  );

  const utility =
    expectedBootstrap.discoms.find(({ id }) => id === "msedcl") ??
    expectedBootstrap.discoms[0];
  const stateId = utility?.state_id ?? expectedBootstrap.states[0].id;
  const scope = { state_id: stateId, assessment_date: "2025-04-01" };
  const contexts = [scope];
  if (utility) contexts.push({ ...scope, discom_id: utility.id });
  const published = sqlite
    .packages()
    .find(
      (item) =>
        item.publication_status === "published" &&
        expectedBootstrap.states.some(
          ({ id }) => id === item.context?.state_id,
        ) &&
        expectedBootstrap.discoms.some(
          ({ id, state_id }) =>
            id === item.context?.discom_id &&
            state_id === item.context.state_id,
        ),
    );
  if (published) {
    contexts.push({
      state_id: published.context.state_id,
      discom_id: published.context.discom_id,
      assessment_date: published.effective_from,
    });
  }
  for (const context of contexts) {
    verifyEqual(
      "/regulatory-overview",
      overview(postgres, context),
      overview(sqlite, context),
    );
  }
}

async function main() {
  const [snapshotFile, ...extra] = process.argv.slice(2);
  if (!snapshotFile || extra.length)
    throw new VerificationError(
      "Usage: node server/platform/verify-postgres-cutover.js <snapshot.sqlite>",
    );
  const connectionString = process.env.ATLAS_POSTGRES_URL;
  if (!/^postgres(?:ql)?:\/\//i.test(connectionString ?? ""))
    throw new VerificationError(
      "Set ATLAS_POSTGRES_URL to the PostgreSQL connection URL.",
    );

  let sqlite, postgres;
  try {
    sqlite = readSqlite(snapshotFile);
  } catch {
    throw new VerificationError("Could not read the SQLite Atlas snapshot.");
  }
  try {
    postgres = await readPostgres(connectionString);
  } catch (error) {
    if (error instanceof VerificationError) throw error;
    throw new VerificationError(
      "Could not read the PostgreSQL Atlas snapshot.",
    );
  }
  verifySnapshotRows(postgres, sqlite);
  verifyProjections(readModel(postgres), readModel(sqlite));
  console.log(
    "Atlas PostgreSQL parity verified for /bootstrap, /coverage and /regulatory-overview.",
  );
}

main().catch((error) => {
  console.error(
    error instanceof VerificationError
      ? error.message
      : "Could not verify the Atlas data projections.",
  );
  process.exitCode = 1;
});
