const { TABLES } = require("./store");

const PROJECTIONS = {
  records:
    "SELECT kind, id, payload, revision FROM atlas.records ORDER BY rowid",
  sources: "SELECT payload FROM atlas.sources ORDER BY rowid DESC",
  packages:
    "SELECT version, state, payload, created_by, reviewed_by FROM atlas.packages ORDER BY rowid DESC",
  projects: "SELECT payload FROM atlas.projects ORDER BY rowid DESC",
  passports:
    "SELECT project_id, payload FROM atlas.passports ORDER BY rowid DESC",
  audit: "SELECT payload FROM atlas.audit ORDER BY rowid DESC LIMIT 1000",
  events: "SELECT payload FROM atlas.events ORDER BY rowid DESC LIMIT 1000",
  knowledgeDocuments:
    'SELECT payload FROM atlas.knowledge_documents ORDER BY source_id COLLATE "C"',
};

const parsePayload = ({ payload }) => JSON.parse(payload);
const versionedRecord = (row) => ({
  ...parsePayload(row),
  revision: row.revision,
});
const asciiLower = (text) => text.replace(/[A-Z]/g, (ch) => ch.toLowerCase());

function freeze(value) {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

function sqliteExtract(value) {
  if (value == null) return null;
  if (typeof value === "boolean") return Number(value);
  return typeof value === "object" ? JSON.stringify(value) : value;
}

function compareBinary(left, right) {
  return Buffer.compare(Buffer.from(left), Buffer.from(right));
}

function compareSqliteValues(left, right) {
  if (left === right) return 0;
  if (left === null) return -1;
  if (right === null) return 1;
  if (typeof left === "number")
    return typeof right === "number" ? left - right : -1;
  if (typeof right === "number") return 1;
  return compareBinary(left, right);
}

function packagePayload(row) {
  return {
    ...parsePayload(row),
    publication_status: row.state,
    created_by: row.created_by,
    reviewed_by: row.reviewed_by,
  };
}

// The input rows must be supplied in each method's SQLite order. The same model
// can also project the migration verifier's ordered snapshots.
function createPostgresReadModel(snapshot) {
  const rowsByKind = Object.fromEntries(TABLES.map((kind) => [kind, []]));
  for (const row of snapshot.records) {
    if (!Object.hasOwn(rowsByKind, row.kind)) continue;
    const record = parsePayload(row);
    rowsByKind[row.kind].push({
      ...row,
      record,
      state_id: sqliteExtract(record.state_id),
      discom_id: sqliteExtract(record.discom_id),
      review_status: sqliteExtract(record.review_status),
    });
  }
  const library = freeze(
    Object.fromEntries(
      TABLES.map((kind) => [kind, rowsByKind[kind].map((row) => row.record)]),
    ),
  );
  // The SQLite records(kind) scan uses records_context. Its equal scope keys
  // retain the original rowid order, while library() explicitly uses rowid.
  for (const rows of Object.values(rowsByKind)) {
    rows.sort(
      (left, right) =>
        compareSqliteValues(left.state_id, right.state_id) ||
        compareSqliteValues(left.discom_id, right.discom_id),
    );
  }
  const packagesByVersion = new Map(
    snapshot.packages.map((row) => [row.version, row]),
  );
  const passports = snapshot.passports ?? [];

  function recordsFor(kind) {
    return Object.hasOwn(rowsByKind, kind) ? rowsByKind[kind] : [];
  }

  return {
    library: () => library,
    records: (kind) => recordsFor(kind).map(versionedRecord),
    sources: () => snapshot.sources.map(parsePayload),
    packages: () => snapshot.packages.map(packagePayload),
    getPackage(version) {
      const row = packagesByVersion.get(version);
      return row ? packagePayload(row) : null;
    },
    projects: () => (snapshot.projects ?? []).map(parsePayload),
    passports: (projectId) =>
      (projectId
        ? passports.filter((row) => row.project_id === projectId)
        : passports
      ).map(parsePayload),
    auditLogs: () => (snapshot.audit ?? []).map(parsePayload),
    events: () => snapshot.events.map(parsePayload),
    knowledgeDocuments: () =>
      (snapshot.knowledgeDocuments ?? []).map(parsePayload),
    cataloguePage(
      kind,
      { q, state_id, discom_id, review_status, limit, offset },
    ) {
      const scope = Object.entries({
        state_id,
        discom_id,
        review_status,
      }).filter(([, value]) => value);
      const matching = recordsFor(kind).filter(
        (row) =>
          scope.every(([key, value]) => {
            if (
              (kind === "states" && key === "state_id") ||
              (kind === "discoms" && key === "discom_id")
            ) {
              return row.id === value;
            }
            return row[key] === null || row[key] === value;
          }) &&
          (!q || asciiLower(row.payload).includes(q)),
      );
      // SQLite NOCASE folds ASCII, while instr performs a literal substring search.
      matching.sort((a, b) =>
        compareBinary(asciiLower(a.id), asciiLower(b.id)),
      );
      const records = matching
        .slice(offset, offset + limit)
        .map(versionedRecord);
      return {
        records,
        pagination: {
          total: matching.length,
          limit,
          offset,
          has_more: offset + records.length < matching.length,
        },
      };
    },
  };
}

// The request owns the connection and its REPEATABLE READ transaction.
async function loadPostgresReads(client) {
  const snapshot = {};
  for (const [table, statement] of Object.entries(PROJECTIONS)) {
    snapshot[table] = (await client.query(statement)).rows;
  }
  return createPostgresReadModel(snapshot);
}

module.exports = { createPostgresReadModel, loadPostgresReads };
