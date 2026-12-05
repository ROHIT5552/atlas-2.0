const { AsyncLocalStorage } = require("node:async_hooks");
const { createHash } = require("node:crypto");
const { Pool } = require("pg");
const { loadPostgresReads } = require("./postgres-reads");
const { createPostgresWrites } = require("./postgres-writes");
const { createPostgresAuth } = require("./postgres-auth");
const {
  approveReferenceImport,
  getReferenceImport,
  listReferenceImports,
  publishReferenceImport,
  saveReferenceImport,
} = require("./postgres-reference-imports");
const { REFERENCE_FILES, withReferences } = require("./reference-context");

// Serialize validations and writes together across all Atlas processes.
const WRITE_LOCK = "717641778204594509";
const DATASETS = Object.keys(REFERENCE_FILES);

function referenceDataUnavailable() {
  const error = new Error(
    "Atlas requires verified reference data. Run the PostgreSQL reference publishing migration and check the runtime role permissions.",
  );
  error.code = "ATLAS_REFERENCE_DATA_UNAVAILABLE";
  return error;
}

function createPostgresStore(connectionString) {
  try {
    const url = new URL(connectionString);
    if (
      !["postgresql:", "postgres:"].includes(url.protocol) ||
      !url.pathname.slice(1)
    )
      throw new Error();
  } catch {
    throw new Error("PostgreSQL storage requires a valid ATLAS_POSTGRES_URL.");
  }

  const pool = new Pool({
    connectionString,
    max: 8,
    connectionTimeoutMillis: 5000,
    statement_timeout: 15000,
    idle_in_transaction_session_timeout: 35000,
    application_name: "newra-atlas",
  });
  // Idle client failures are observed by the readiness check and later queries.
  pool.on("error", () => {});
  const current = new AsyncLocalStorage();
  const referenceCache = new Map();

  async function loadReferences(client) {
    try {
      // Every request checks the committed heads in its own transaction.
      // Immutable payloads are fetched and parsed only when their checksums change.
      const { rows } = await client.query(
        `SELECT heads.dataset,
           CASE WHEN heads.active_draft_id IS NULL THEN heads.baseline_sha256
             ELSE drafts.source_sha256 END AS sha256
         FROM atlas.reference_dataset_heads AS heads
         LEFT JOIN atlas.reference_import_drafts AS drafts ON drafts.id = heads.active_draft_id`,
      );
      const digests = new Map(
        rows.map(({ dataset, sha256 }) => [dataset, sha256]),
      );
      if (
        digests.size !== DATASETS.length ||
        DATASETS.some((dataset) => !digests.get(dataset))
      )
        throw referenceDataUnavailable();

      const entries = new Map();
      const changed = DATASETS.filter((dataset) => {
        const previous = referenceCache.get(dataset);
        if (previous?.sha256 !== digests.get(dataset)) return true;
        entries.set(dataset, previous.document);
        return false;
      });
      if (changed.length) {
        const { rows: payloads } = await client.query(
          `SELECT heads.dataset,
             CASE WHEN heads.active_draft_id IS NULL THEN heads.baseline_payload::text
               ELSE drafts.payload::text END AS payload
           FROM atlas.reference_dataset_heads AS heads
           LEFT JOIN atlas.reference_import_drafts AS drafts ON drafts.id = heads.active_draft_id
           WHERE heads.dataset = ANY($1::text[])`,
          [changed],
        );
        if (payloads.length !== changed.length)
          throw referenceDataUnavailable();
        for (const { dataset, payload } of payloads) {
          const sha256 = digests.get(dataset);
          if (
            typeof payload !== "string" ||
            createHash("sha256").update(payload).digest("hex") !== sha256
          )
            throw referenceDataUnavailable();
          const document = JSON.parse(payload);
          if (
            !document ||
            typeof document !== "object" ||
            Array.isArray(document)
          )
            throw referenceDataUnavailable();
          entries.set(dataset, document);
          referenceCache.set(dataset, { sha256, document });
        }
      }
      return Object.fromEntries(
        DATASETS.map((dataset) => [dataset, entries.get(dataset)]),
      );
    } catch (error) {
      if (
        ["42P01", "42501"].includes(error.code) ||
        error instanceof SyntaxError
      )
        throw referenceDataUnavailable();
      throw error;
    }
  }

  async function transaction(write, work) {
    const client = await pool.connect();
    try {
      await client.query(
        write ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
      );
      if (write)
        await client.query("SELECT pg_advisory_xact_lock($1)", [WRITE_LOCK]);
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  function operation(name) {
    return (...args) => {
      const handle = current.getStore()?.methods[name];
      if (!handle)
        throw new Error(`No PostgreSQL request operation for ${name}`);
      return handle(...args);
    };
  }

  const names = [
    "library",
    "records",
    "sources",
    "packages",
    "getPackage",
    "projects",
    "passports",
    "auditLogs",
    "events",
    "cataloguePage",
    "knowledgeDocuments",
    "listReferenceImports",
    "getReferenceImport",
    "authenticate",
    "login",
    "logout",
    "addUser",
    "audit",
    "createRecord",
    "updateRecord",
    "saveSource",
    "reviewSource",
    "createPackage",
    "transition",
    "saveProject",
    "savePassport",
    "saveKnowledgeDocument",
    "saveReferenceImport",
    "approveReferenceImport",
    "publishReferenceImport",
  ];

  return {
    isPostgres: true,
    ...Object.fromEntries(names.map((name) => [name, operation(name)])),
    async withRequest({ write = false, readModel = true }, work) {
      if (current.getStore())
        throw new Error("PostgreSQL request scopes cannot be nested.");
      return transaction(write, async (client) => {
        const references = await loadReferences(client);
        const reads = readModel ? await loadPostgresReads(client) : {};
        const methods = {
          ...reads,
          ...createPostgresAuth(client),
          listReferenceImports: (dataset) =>
            listReferenceImports(client, dataset),
          getReferenceImport: (dataset, id) =>
            getReferenceImport(client, dataset, id),
        };
        if (write) {
          const writes = createPostgresWrites(client, reads);
          Object.assign(methods, writes, {
            saveReferenceImport: (draft) =>
              saveReferenceImport(client, draft, writes.audit),
            approveReferenceImport: (dataset, id, actor) =>
              approveReferenceImport(client, dataset, id, actor, writes.audit),
            publishReferenceImport: (dataset, id, actor) =>
              publishReferenceImport(client, dataset, id, actor, writes.audit),
            saveKnowledgeDocument(binding) {
              return client.query(
                "INSERT INTO atlas.knowledge_documents (source_id, payload) VALUES ($1, $2) ON CONFLICT (source_id) DO UPDATE SET payload = excluded.payload",
                [binding.source_id, JSON.stringify(binding)],
              );
            },
          });
        }
        return current.run({ client, methods }, () =>
          withReferences(references, work),
        );
      });
    },
    async ping() {
      return transaction(false, async (client) => {
        const {
          rows: [row],
        } = await client.query(
          "SELECT EXISTS (SELECT 1 FROM atlas.settings WHERE id = 'seed-imported') AS ready",
        );
        if (row.ready) await loadReferences(client);
        return row.ready;
      });
    },
    async schemaVersion() {
      const connection = current.getStore()?.client ?? pool;
      const {
        rows: [row],
      } = await connection.query(
        "SELECT MAX(version) AS version FROM atlas.migrations",
      );
      return row.version;
    },
    close: () => pool.end(),
  };
}

module.exports = { createPostgresStore };
