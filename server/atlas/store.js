const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync, backup } = require("node:sqlite");
const {
  randomUUID,
  randomBytes,
  scryptSync,
  timingSafeEqual,
  createHash,
} = require("node:crypto");
const { AtlasError, text, digest, date } = require("./validation");

const TABLES = [
  "states",
  "discoms",
  "consumerCategories",
  "connectionTypes",
  "voltageLevels",
  "tariffs",
  "todProfiles",
  "openAccessRules",
  "oaCharges",
  "lossRules",
  "bankingRules",
  "captiveRules",
  "meteringRules",
  "schedulingRules",
  "dsmRules",
  "regulatoryDocuments",
];
function createStore(
  filename = process.env.ATLAS_DB_PATH ||
    path.join(__dirname, "../data/atlas.sqlite"),
) {
  if (filename !== ":memory:")
    fs.mkdirSync(path.dirname(filename), { recursive: true });
  const sql = new DatabaseSync(filename);
  sql.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS records (kind TEXT NOT NULL, id TEXT NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)), revision INTEGER NOT NULL DEFAULT 1, PRIMARY KEY(kind,id));
    CREATE TABLE IF NOT EXISTS sources (id TEXT PRIMARY KEY, payload TEXT NOT NULL CHECK(json_valid(payload)));
    CREATE TABLE IF NOT EXISTS packages (version TEXT PRIMARY KEY, state TEXT NOT NULL CHECK(state IN ('draft','reviewed','published','withdrawn')), payload TEXT NOT NULL CHECK(json_valid(payload)), created_by TEXT NOT NULL, reviewed_by TEXT, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, revision INTEGER NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)));
    CREATE TABLE IF NOT EXISTS passports (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), package_version TEXT REFERENCES packages(version), payload TEXT NOT NULL CHECK(json_valid(payload)), created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS audit (id TEXT PRIMARY KEY, actor TEXT NOT NULL, action TEXT NOT NULL, entity_id TEXT NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)), created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS users (username TEXT PRIMARY KEY, role TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, username TEXT NOT NULL REFERENCES users(username), expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, payload TEXT NOT NULL CHECK(json_valid(payload)), created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS settings (id TEXT PRIMARY KEY, payload TEXT NOT NULL CHECK(json_valid(payload)));
    INSERT OR IGNORE INTO migrations VALUES (1, datetime('now'));`);
  const transaction = (fn) => {
    sql.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      sql.exec("COMMIT");
      return result;
    } catch (e) {
      sql.exec("ROLLBACK");
      throw e;
    }
  };
  const audit = (actor, action, entity, payload = {}) => {
    const entry = {
      id: randomUUID(),
      user: actor,
      action,
      entity_id: entity,
      ...payload,
      timestamp: new Date().toISOString(),
    };
    sql
      .prepare("INSERT INTO audit VALUES (?,?,?,?,?,?)")
      .run(
        entry.id,
        actor,
        action,
        entity,
        JSON.stringify(entry),
        entry.timestamp,
      );
    return entry;
  };
  if (!sql.prepare("SELECT 1 FROM settings WHERE id=?").get("seed-imported")) {
    transaction(() => {
      const insert = sql.prepare(
        "INSERT INTO records(kind,id,payload) VALUES(?,?,?)",
      );
      for (const kind of TABLES) {
        const file = path.join(__dirname, "../db/seedData", `${kind}.json`);
        for (const row of JSON.parse(fs.readFileSync(file, "utf8"))) {
          const record = {
            ...row,
            verification_status: "Example data",
            review_status: "example",
            data_origin: "generated-template",
            ...(kind === "states" || kind === "discoms"
              ? { status: "Example data" }
              : {}),
            ...(kind === "regulatoryDocuments"
              ? {
                  verification_badge: "Example data",
                  download_url: null,
                  template_url: row.template_url || row.download_url,
                }
              : {}),
          };
          insert.run(kind, row.id, JSON.stringify(record));
        }
      }
      sql.prepare("INSERT INTO settings VALUES(?,?)").run(
        "seed-imported",
        JSON.stringify({
          at: new Date().toISOString(),
          origin: "generated templates",
        }),
      );
      audit("system", "SEED_IMPORT", "library", {
        details:
          "Imported generated records as examples. No regulatory verification is implied.",
      });
    });
  }
  function addUser(username, password, role = "publisher") {
    text(username, "Username", 100);
    text(password, "Password", 200);
    if (password.length < 12)
      throw new AtlasError("Use a password of at least 12 characters");
    if (sql.prepare("SELECT 1 FROM users WHERE username=?").get(username))
      throw new AtlasError(
        "This account already exists. Use a different username.",
        409,
        "account_exists",
      );
    if (!["editor", "reviewer", "publisher", "reader"].includes(role))
      throw new AtlasError("Invalid user role");
    const salt = randomBytes(16).toString("hex"),
      hash = scryptSync(password, salt, 64).toString("hex");
    sql
      .prepare(
        "INSERT INTO users VALUES(?,?,?,?) ON CONFLICT(username) DO UPDATE SET role=excluded.role,salt=excluded.salt,hash=excluded.hash",
      )
      .run(username, role, salt, hash);
  }
  if (
    !sql.prepare("SELECT 1 FROM users LIMIT 1").get() &&
    filename !== ":memory:"
  ) {
    const password =
      process.env.ATLAS_ADMIN_PASSWORD || randomBytes(24).toString("base64url");
    addUser("admin", password);
    if (!process.env.ATLAS_ADMIN_PASSWORD)
      fs.writeFileSync(
        path.join(path.dirname(filename), "local-admin.txt"),
        `NewRa Atlas local review account\nUsername: admin\nPassword: ${password}\nKeep this file private. Configure ATLAS_ADMIN_PASSWORD before first startup for managed deployments.\n`,
        { mode: 0o600 },
      );
  }
  let cachedLibrary, cachedStamp;
  // Correct untouched generated examples only. Preserve edited records and all packages.
  if (!sql.prepare("SELECT 1 FROM migrations WHERE version=4").get()) {
    transaction(() => {
      let corrected = 0;
      for (const kind of ["openAccessRules", "lossRules", "oaCharges"]) {
        const seeds = JSON.parse(
          fs.readFileSync(
            path.join(__dirname, "../db/seedData", `${kind}.json`),
            "utf8",
          ),
        );
        for (const seed of seeds) {
          const row = sql
            .prepare(
              "SELECT payload,revision FROM records WHERE kind=? AND id=?",
            )
            .get(kind, seed.id);
          if (!row || row.revision !== 1) continue;
          const old = JSON.parse(row.payload);
          if (
            old.data_origin !== "generated-template" ||
            old.review_status !== "example"
          )
            continue;
          if (
            Object.keys(seed).every(
              (key) =>
                digest({ value: old[key] }) === digest({ value: seed[key] }),
            )
          )
            continue;
          sql
            .prepare(
              "UPDATE records SET payload=?,revision=revision+1 WHERE kind=? AND id=?",
            )
            .run(JSON.stringify({ ...old, ...seed }), kind, seed.id);
          corrected++;
        }
      }
      sql.prepare("INSERT INTO migrations VALUES (4, datetime('now'))").run();
      audit("system", "CORRECT_GENERATED_OA_EXAMPLES", "library", {
        corrected,
        details:
          "Removed unverified shared OA assumptions and corrected sequential loss totals. Edited records and published packages are unchanged.",
      });
    });
  }
  if (!sql.prepare("SELECT 1 FROM migrations WHERE version=5").get()) {
    transaction(() => {
      let corrected = 0;
      for (const kind of ["tariffs", "todProfiles"]) {
        const seeds = JSON.parse(
          fs.readFileSync(
            path.join(__dirname, "../db/seedData", `${kind}.json`),
            "utf8",
          ),
        );
        for (const seed of seeds) {
          const row = sql
            .prepare(
              "SELECT payload,revision FROM records WHERE kind=? AND id=?",
            )
            .get(kind, seed.id);
          if (!row || row.revision !== 1) continue;
          const old = JSON.parse(row.payload);
          if (
            old.data_origin !== "generated-template" ||
            old.review_status !== "example"
          )
            continue;
          if (
            Object.keys(seed).every(
              (key) =>
                digest({ value: old[key] }) === digest({ value: seed[key] }),
            )
          )
            continue;
          sql
            .prepare(
              "UPDATE records SET payload=?,revision=revision+1 WHERE kind=? AND id=?",
            )
            .run(JSON.stringify({ ...old, ...seed }), kind, seed.id);
          corrected++;
        }
      }
      sql.prepare("INSERT INTO migrations VALUES (5, datetime('now'))").run();
      audit("system", "CORRECT_GENERATED_TOD_EXAMPLES", "library", {
        corrected,
        details:
          "Matched synthetic ToD units to kVAh, added exact voltage scope and closed example time gaps. Removed unsupported category-wide applicability. Edited records and packages are preserved.",
      });
    });
  }
  const freeze = (value) => {
    if (value && typeof value === "object" && !Object.isFrozen(value)) {
      for (const child of Object.values(value)) freeze(child);
      Object.freeze(value);
    }
    return value;
  };
  const library = () => {
    // total_changes catches this connection; data_version catches other connections.
    const stamp = `${sql.prepare("SELECT total_changes() AS n").get().n}:${sql.prepare("PRAGMA data_version").get().data_version}`;
    if (!cachedLibrary || stamp !== cachedStamp) {
      cachedLibrary = freeze(
        Object.fromEntries(
          TABLES.map((kind) => [
            kind,
            sql
              .prepare(
                "SELECT payload FROM records WHERE kind=? ORDER BY rowid",
              )
              .all(kind)
              .map((row) => JSON.parse(row.payload)),
          ]),
        ),
      );
      cachedStamp = stamp;
    }
    return cachedLibrary;
  };
  sql.exec(`CREATE INDEX IF NOT EXISTS records_context ON records(kind,json_extract(payload,'$.state_id'),json_extract(payload,'$.discom_id'));
    CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires_at);
    CREATE INDEX IF NOT EXISTS passport_project ON passports(project_id);
    INSERT OR IGNORE INTO migrations VALUES (2, datetime('now'));`);
  return {
    sql,
    filename,
    transaction,
    audit,
    addUser,
    library,
    updateRecord(kind, recordId, fields, actor, expectedRevision) {
      if (!TABLES.includes(kind))
        throw new AtlasError("Unsupported record type");
      if (!fields || Array.isArray(fields) || typeof fields !== "object")
        throw new AtlasError("fields must be a record object");
      return transaction(() => {
        const row = sql
          .prepare("SELECT * FROM records WHERE kind=? AND id=?")
          .get(kind, recordId);
        if (!row) throw new AtlasError("Record not found", 404);
        if (expectedRevision !== row.revision)
          throw new AtlasError(
            "Record changed. Reload before saving.",
            409,
            "stale_revision",
          );
        const old = JSON.parse(row.payload),
          updated = {
            ...old,
            ...fields,
            id: old.id,
            review_status: "extracted",
            verification_status: "Pending review",
            updated_at: new Date().toISOString(),
          };
        delete updated.verification_badge;
        sql
          .prepare(
            "UPDATE records SET payload=?,revision=revision+1 WHERE kind=? AND id=?",
          )
          .run(JSON.stringify(updated), kind, recordId);
        audit(actor, "EDIT_RECORD", recordId, {
          entity_type: kind,
          old_data: old,
          new_data: updated,
        });
        return { success: true, record: updated, revision: row.revision + 1 };
      });
    },
    createRecord(kind, input, actor) {
      if (!TABLES.includes(kind))
        throw new AtlasError("Unsupported record type");
      const recordId = text(input.id, "Record ID", 150);
      if (!/^[a-z0-9][a-z0-9-]*$/.test(recordId))
        throw new AtlasError(
          "Record IDs use lowercase letters, numbers and hyphens",
        );
      return transaction(() => {
        if (
          sql
            .prepare("SELECT 1 FROM records WHERE kind=? AND id=?")
            .get(kind, recordId)
        )
          throw new AtlasError("Record ID already exists", 409);
        if (
          kind === "discoms" &&
          !sql
            .prepare("SELECT 1 FROM records WHERE kind=? AND id=?")
            .get("states", input.state_id)
        )
          throw new AtlasError("Create the state before its DISCOM");
        const record = {
          ...input,
          id: recordId,
          review_status: "extracted",
          verification_status: "Pending review",
          data_origin: "manual-extraction",
          recorded_at: new Date().toISOString(),
        };
        delete record.verification_badge;
        sql
          .prepare("INSERT INTO records(kind,id,payload) VALUES(?,?,?)")
          .run(kind, recordId, JSON.stringify(record));
        audit(actor, "CREATE_RECORD", recordId, { entity_type: kind, record });
        return { record, revision: 1 };
      });
    },
    records: (kind) =>
      sql
        .prepare("SELECT payload,revision FROM records WHERE kind=?")
        .all(kind)
        .map((r) => ({ ...JSON.parse(r.payload), revision: r.revision })),
    sources: () =>
      sql
        .prepare("SELECT payload FROM sources ORDER BY rowid DESC")
        .all()
        .map((r) => JSON.parse(r.payload)),
    saveSource(input, actor) {
      const url = text(input.url, "Source URL", 2000);
      let parsed;
      try {
        parsed = new URL(url);
      } catch {
        throw new AtlasError("Source URL must be a valid HTTPS address");
      }
      if (parsed.protocol !== "https:")
        throw new AtlasError("Source URL must use HTTPS");
      if (
        ![
          "unassessed",
          "draft",
          "notified",
          "effective",
          "superseded",
          "withdrawn",
        ].includes(input.legal_status || "unassessed")
      )
        throw new AtlasError("Invalid legal document status");
      for (const key of [
        "publication_date",
        "effective_from",
        "effective_until",
        "next_check_date",
      ])
        if (input[key]) date(input[key], key);
      if (input.document_hash && !/^[a-f0-9]{64}$/i.test(input.document_hash))
        throw new AtlasError("Document hash must be a SHA-256 digest");
      if (input.effective_until && input.effective_from > input.effective_until)
        throw new AtlasError("Source dates are reversed");
      const applicability =
        require("./source-applicability").validateSourceApplicability(
          { ...input, jurisdiction: input.jurisdiction || "central" },
          this.library(),
        );
      if (input.supersedes) {
        const prior = this.sources().find((s) => s.id === input.supersedes);
        if (!prior)
          throw new AtlasError(
            "The source being corrected does not exist",
            404,
          );
        if (
          text(input.correction_reason, "Correction reason", 5000).length < 20
        )
          throw new AtlasError(
            "Explain the evidenced correction in at least 20 characters",
          );
        if (
          input.url !== prior.url ||
          (prior.document_hash &&
            input.document_hash?.toLowerCase() !==
              prior.document_hash.toLowerCase())
        )
          throw new AtlasError(
            "A metadata correction must preserve the official URL and document fingerprint. Register changed document bytes as a new instrument version.",
          );
      }
      const source = {
        id: randomUUID(),
        title: text(input.title, "Title"),
        url,
        authority: text(input.authority, "Authority"),
        legal_status: input.legal_status || "unassessed",
        jurisdiction: input.jurisdiction || "central",
        ...applicability,
        publication_date: input.publication_date || null,
        effective_from: input.effective_from || null,
        effective_until: input.effective_until || null,
        next_check_date: input.next_check_date || null,
        supersedes: input.supersedes || null,
        correction_reason: input.supersedes
          ? input.correction_reason.trim()
          : null,
        document_hash: input.document_hash || null,
        clause: input.clause || null,
        page: input.page || null,
        excerpt: String(input.excerpt || "").slice(0, 20000),
        review_status: "extracted",
        created_by: actor,
        recorded_at: new Date().toISOString(),
      };
      sql
        .prepare("INSERT INTO sources VALUES(?,?)")
        .run(source.id, JSON.stringify(source));
      audit(actor, "REGISTER_SOURCE", source.id, { source });
      return source;
    },
    reviewSource(sourceId, actor, notes) {
      return transaction(() => {
        const row = sql
          .prepare("SELECT payload FROM sources WHERE id=?")
          .get(sourceId);
        if (!row) throw new AtlasError("Source not found", 404);
        const source = JSON.parse(row.payload);
        if (source.created_by === actor)
          throw new AtlasError(
            "A second person must review the source",
            409,
            "independent_review_required",
          );
        const missing = require("./source-applicability").reviewPrerequisites(
          source,
        );
        if (missing.length)
          throw new AtlasError(
            `Complete source review prerequisites: ${missing.join(", ")}`,
          );
        if (text(notes, "Review notes", 5000).length < 20)
          throw new AtlasError(
            "Explain the evidence checks in at least 20 characters",
          );
        const reviewed = {
          ...source,
          review_status: "reviewed",
          reviewed_by: actor,
          reviewed_at: new Date().toISOString(),
          review_notes: notes,
        };
        sql
          .prepare("UPDATE sources SET payload=? WHERE id=?")
          .run(JSON.stringify(reviewed), sourceId);
        audit(actor, "REVIEW_SOURCE", sourceId, { notes });
        return reviewed;
      });
    },
    getPackage(version) {
      const row = sql
        .prepare("SELECT * FROM packages WHERE version=?")
        .get(version);
      return row
        ? {
            ...JSON.parse(row.payload),
            publication_status: row.state,
            created_by: row.created_by,
            reviewed_by: row.reviewed_by,
          }
        : null;
    },
    packages: () =>
      sql
        .prepare("SELECT version FROM packages ORDER BY rowid DESC")
        .all()
        .map((r) => {
          const row = sql
            .prepare("SELECT * FROM packages WHERE version=?")
            .get(r.version);
          return {
            ...JSON.parse(row.payload),
            publication_status: row.state,
            created_by: row.created_by,
            reviewed_by: row.reviewed_by,
          };
        }),
    createPackage(payload, actor) {
      const now = new Date().toISOString(),
        version = `atlas-${digest({ payload, now, nonce: randomUUID() }).slice(0, 20)}`;
      const p = {
        ...payload,
        atlas_version: version,
        calculation_version: "2.0.0",
        created_at: now,
      };
      sql
        .prepare("INSERT INTO packages VALUES(?,?,?,?,?,?)")
        .run(version, "draft", JSON.stringify(p), actor, null, now);
      audit(actor, "CREATE_PACKAGE", version);
      return { ...p, publication_status: "draft" };
    },
    transition(version, next, actor, notes) {
      return transaction(() => {
        const row = sql
          .prepare("SELECT * FROM packages WHERE version=?")
          .get(version);
        if (!row) throw new AtlasError("Package not found", 404);
        const expected = {
          reviewed: "draft",
          published: "reviewed",
          withdrawn: "published",
        }[next];
        if (!expected || row.state !== expected)
          throw new AtlasError(
            `Cannot change ${row.state} to ${next}`,
            409,
            "invalid_transition",
          );
        if (next === "reviewed" && row.created_by === actor)
          throw new AtlasError(
            "A second person must review the package",
            409,
            "independent_review_required",
          );
        text(notes, "Review notes", 5000);
        if (notes.trim().length < 20)
          throw new AtlasError(
            "Explain the source and applicability checks in at least 20 characters",
          );
        sql
          .prepare(
            "UPDATE packages SET state=?,reviewed_by=CASE WHEN ? = ? THEN ? ELSE reviewed_by END WHERE version=?",
          )
          .run(next, next, "reviewed", actor, version);
        audit(actor, next.toUpperCase(), version, { notes });
        const event = {
          id: randomUUID(),
          type: `package.${next}`,
          version,
          at: new Date().toISOString(),
        };
        sql
          .prepare("INSERT INTO events VALUES(?,?,?)")
          .run(event.id, JSON.stringify(event), event.at);
        return { ...JSON.parse(row.payload), publication_status: next };
      });
    },
    projects: () =>
      sql
        .prepare("SELECT payload FROM projects ORDER BY rowid DESC")
        .all()
        .map((r) => JSON.parse(r.payload)),
    saveProject(input, actor) {
      return transaction(() => {
        const projectId = input.id || randomUUID(),
          old = sql.prepare("SELECT * FROM projects WHERE id=?").get(projectId);
        if (old && input.revision !== old.revision)
          throw new AtlasError(
            "Project changed. Reload before saving.",
            409,
            "stale_revision",
          );
        const project = {
          id: projectId,
          name: text(input.name, "Project name"),
          ges_id: input.ges_id || "",
          generator_id: input.generator_id || "",
          context: input.context || {},
          assumptions: input.assumptions || {},
          revision: (old?.revision || 0) + 1,
          updated_at: new Date().toISOString(),
        };
        sql
          .prepare(
            "INSERT INTO projects VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,payload=excluded.payload",
          )
          .run(projectId, project.revision, JSON.stringify(project));
        audit(actor, old ? "UPDATE_PROJECT" : "CREATE_PROJECT", projectId);
        return project;
      });
    },
    savePassport(projectId, resolution, actor) {
      if (!sql.prepare("SELECT 1 FROM projects WHERE id=?").get(projectId))
        throw new AtlasError("Project not found", 404);
      const passport = {
        id: randomUUID(),
        project_id: projectId,
        created_at: new Date().toISOString(),
        resolution: structuredClone(resolution),
      };
      sql
        .prepare("INSERT INTO passports VALUES(?,?,?,?,?)")
        .run(
          passport.id,
          projectId,
          resolution.atlas_version || null,
          JSON.stringify(passport),
          passport.created_at,
        );
      audit(actor, "SAVE_PASSPORT", passport.id, { project_id: projectId });
      return passport;
    },
    passports: (projectId) =>
      (projectId
        ? sql
            .prepare(
              "SELECT payload FROM passports WHERE project_id=? ORDER BY rowid DESC",
            )
            .all(projectId)
        : sql.prepare("SELECT payload FROM passports ORDER BY rowid DESC").all()
      ).map((r) => JSON.parse(r.payload)),
    auditLogs: () =>
      sql
        .prepare("SELECT payload FROM audit ORDER BY rowid DESC LIMIT 1000")
        .all()
        .map((r) => JSON.parse(r.payload)),
    events: () =>
      sql
        .prepare("SELECT payload FROM events ORDER BY rowid DESC LIMIT 1000")
        .all()
        .map((r) => JSON.parse(r.payload)),
    login(username, password) {
      text(username, "Username", 100);
      text(password, "Password", 200);
      const user = sql
        .prepare("SELECT * FROM users WHERE username=?")
        .get(username);
      const supplied = scryptSync(
        String(password || ""),
        user?.salt || "invalid-user",
        64,
      );
      if (!user || !timingSafeEqual(supplied, Buffer.from(user.hash, "hex")))
        throw new AtlasError(
          "Incorrect account or password",
          401,
          "unauthorized",
        );
      const token = randomBytes(32).toString("base64url");
      sql.prepare("DELETE FROM sessions WHERE expires_at < ?").run(Date.now());
      sql
        .prepare("INSERT INTO sessions VALUES(?,?,?)")
        .run(
          createHash("sha256").update(token).digest("hex"),
          username,
          Date.now() + 8 * 3600000,
        );
      return { token, user: { username, role: user.role } };
    },
    authenticate(token) {
      if (!token) return null;
      return (
        sql
          .prepare(
            "SELECT u.username,u.role FROM sessions s JOIN users u ON u.username=s.username WHERE token_hash=? AND expires_at>?",
          )
          .get(createHash("sha256").update(token).digest("hex"), Date.now()) ||
        null
      );
    },
    logout(token) {
      sql.prepare("DELETE FROM sessions WHERE token_hash=?").run(
        createHash("sha256")
          .update(token || "")
          .digest("hex"),
      );
    },
    backup: (target) => backup(sql, target),
    close: () => sql.close(),
  };
}
module.exports = { createStore, TABLES };
