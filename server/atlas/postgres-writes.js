const { randomUUID } = require("node:crypto");
const { TABLES } = require("./store");
const { AtlasError, date, digest, text } = require("./validation");
const {
  reviewPrerequisites,
  validateSourceApplicability,
} = require("./source-applicability");

const SOURCE_STATUSES = [
  "unassessed",
  "draft",
  "notified",
  "effective",
  "superseded",
  "withdrawn",
];
const PACKAGE_PREVIOUS_STATE = new Map([
  ["reviewed", "draft"],
  ["published", "reviewed"],
  ["withdrawn", "published"],
]);

// The caller holds the request transaction across validation, auditing and writes.
function createPostgresWrites(client, readStore) {
  async function one(sql, values) {
    const result = await client.query(sql, values);
    return result.rows[0];
  }

  async function audit(actor, action, entity, payload = {}) {
    const entry = {
      id: randomUUID(),
      user: actor,
      action,
      entity_id: entity,
      ...payload,
      timestamp: new Date().toISOString(),
    };
    await client.query(
      "INSERT INTO atlas.audit (id, actor, action, entity_id, payload, created_at) VALUES ($1, $2, $3, $4, $5, $6)",
      [entry.id, actor, action, entity, JSON.stringify(entry), entry.timestamp],
    );
    return entry;
  }

  async function updateRecord(kind, recordId, fields, actor, expectedRevision) {
    if (!TABLES.includes(kind)) throw new AtlasError("Unsupported record type");
    if (!fields || Array.isArray(fields) || typeof fields !== "object")
      throw new AtlasError("fields must be a record object");
    const row = await one(
      "SELECT payload, revision FROM atlas.records WHERE kind = $1 AND id = $2 FOR UPDATE",
      [kind, recordId],
    );
    if (!row) throw new AtlasError("Record not found", 404);
    if (expectedRevision !== row.revision)
      throw new AtlasError(
        "Record changed. Reload before saving.",
        409,
        "stale_revision",
      );
    const old = JSON.parse(row.payload);
    const updated = {
      ...old,
      ...fields,
      id: old.id,
      review_status: "extracted",
      verification_status: "Pending review",
      updated_at: new Date().toISOString(),
    };
    delete updated.verification_badge;
    await client.query(
      "UPDATE atlas.records SET payload = $1, revision = revision + 1 WHERE kind = $2 AND id = $3",
      [JSON.stringify(updated), kind, recordId],
    );
    await audit(actor, "EDIT_RECORD", recordId, {
      entity_type: kind,
      old_data: old,
      new_data: updated,
    });
    return { success: true, record: updated, revision: row.revision + 1 };
  }

  async function createRecord(kind, input, actor) {
    if (!TABLES.includes(kind)) throw new AtlasError("Unsupported record type");
    const recordId = text(input.id, "Record ID", 150);
    if (!/^[a-z0-9][a-z0-9-]*$/.test(recordId))
      throw new AtlasError(
        "Record IDs use lowercase letters, numbers and hyphens",
      );
    if (
      await one("SELECT 1 FROM atlas.records WHERE kind = $1 AND id = $2", [
        kind,
        recordId,
      ])
    )
      throw new AtlasError("Record ID already exists", 409);
    if (
      kind === "discoms" &&
      !(await one(
        "SELECT 1 FROM atlas.records WHERE kind = 'states' AND id = $1",
        [input.state_id],
      ))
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
    const inserted = await client.query(
      "INSERT INTO atlas.records (kind, id, payload) VALUES ($1, $2, $3) ON CONFLICT (kind, id) DO NOTHING",
      [kind, recordId, JSON.stringify(record)],
    );
    if (!inserted.rowCount)
      throw new AtlasError("Record ID already exists", 409);
    await audit(actor, "CREATE_RECORD", recordId, {
      entity_type: kind,
      record,
    });
    return { record, revision: 1 };
  }

  async function saveSource(input, actor) {
    const url = text(input.url, "Source URL", 2000);
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      throw new AtlasError("Source URL must be a valid HTTPS address");
    }
    if (parsed.protocol !== "https:")
      throw new AtlasError("Source URL must use HTTPS");
    const legalStatus = input.legal_status || "unassessed";
    if (!SOURCE_STATUSES.includes(legalStatus))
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
    const applicability = validateSourceApplicability(
      { ...input, jurisdiction: input.jurisdiction || "central" },
      await readStore.library(),
    );
    if (input.supersedes) {
      const row = await one(
        "SELECT payload FROM atlas.sources WHERE id = $1 FOR KEY SHARE",
        [input.supersedes],
      );
      if (!row)
        throw new AtlasError("The source being corrected does not exist", 404);
      const prior = JSON.parse(row.payload);
      if (text(input.correction_reason, "Correction reason", 5000).length < 20)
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
      legal_status: legalStatus,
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
    await client.query(
      "INSERT INTO atlas.sources (id, payload) VALUES ($1, $2)",
      [source.id, JSON.stringify(source)],
    );
    await audit(actor, "REGISTER_SOURCE", source.id, { source });
    return source;
  }

  async function reviewSource(sourceId, actor, notes) {
    const row = await one(
      "SELECT payload FROM atlas.sources WHERE id = $1 FOR UPDATE",
      [sourceId],
    );
    if (!row) throw new AtlasError("Source not found", 404);
    const source = JSON.parse(row.payload);
    if (source.created_by === actor)
      throw new AtlasError(
        "A second person must review the source",
        409,
        "independent_review_required",
      );
    const missing = reviewPrerequisites(source);
    if (missing.length)
      throw new AtlasError(
        "Complete source review prerequisites: " + missing.join(", "),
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
    await client.query("UPDATE atlas.sources SET payload = $1 WHERE id = $2", [
      JSON.stringify(reviewed),
      sourceId,
    ]);
    await audit(actor, "REVIEW_SOURCE", sourceId, { notes });
    return reviewed;
  }

  async function createPackage(payload, actor) {
    const now = new Date().toISOString();
    const version =
      "atlas-" + digest({ payload, now, nonce: randomUUID() }).slice(0, 20);
    const created = {
      ...payload,
      atlas_version: version,
      calculation_version: "2.0.0",
      created_at: now,
    };
    await client.query(
      "INSERT INTO atlas.packages (version, state, payload, created_by, reviewed_by, created_at) VALUES ($1, 'draft', $2, $3, NULL, $4)",
      [version, JSON.stringify(created), actor, now],
    );
    await audit(actor, "CREATE_PACKAGE", version);
    return { ...created, publication_status: "draft" };
  }

  async function transition(version, next, actor, notes) {
    const row = await one(
      "SELECT state, payload, created_by FROM atlas.packages WHERE version = $1 FOR UPDATE",
      [version],
    );
    if (!row) throw new AtlasError("Package not found", 404);
    if (row.state !== PACKAGE_PREVIOUS_STATE.get(next))
      throw new AtlasError(
        "Cannot change " + row.state + " to " + next,
        409,
        "invalid_transition",
      );
    if (next === "reviewed" && row.created_by === actor)
      throw new AtlasError(
        "A second person must review the package",
        409,
        "independent_review_required",
      );
    if (text(notes, "Review notes", 5000).length < 20)
      throw new AtlasError(
        "Explain the source and applicability checks in at least 20 characters",
      );
    await client.query(
      "UPDATE atlas.packages SET state = $1, reviewed_by = CASE WHEN $1 = 'reviewed' THEN $2 ELSE reviewed_by END WHERE version = $3",
      [next, actor, version],
    );
    await audit(actor, next.toUpperCase(), version, { notes });
    const event = {
      id: randomUUID(),
      type: "package." + next,
      version,
      at: new Date().toISOString(),
    };
    await client.query(
      "INSERT INTO atlas.events (id, payload, created_at) VALUES ($1, $2, $3)",
      [event.id, JSON.stringify(event), event.at],
    );
    return { ...JSON.parse(row.payload), publication_status: next };
  }

  async function saveProject(input, actor) {
    const projectId = input.id || randomUUID();
    const prior = await one(
      "SELECT revision FROM atlas.projects WHERE id = $1 FOR UPDATE",
      [projectId],
    );
    if (prior && input.revision !== prior.revision)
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
      revision: (prior?.revision || 0) + 1,
      updated_at: new Date().toISOString(),
    };
    const values = [projectId, project.revision, JSON.stringify(project)];
    const saved = await client.query(
      prior
        ? "UPDATE atlas.projects SET revision = $2, payload = $3 WHERE id = $1"
        : "INSERT INTO atlas.projects (id, revision, payload) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING",
      values,
    );
    if (!saved.rowCount)
      throw new AtlasError(
        "Project changed. Reload before saving.",
        409,
        "stale_revision",
      );
    await audit(actor, prior ? "UPDATE_PROJECT" : "CREATE_PROJECT", projectId);
    return project;
  }

  async function savePassport(projectId, resolution, actor) {
    if (
      !(await one("SELECT 1 FROM atlas.projects WHERE id = $1 FOR KEY SHARE", [
        projectId,
      ]))
    )
      throw new AtlasError("Project not found", 404);
    const passport = {
      id: randomUUID(),
      project_id: projectId,
      created_at: new Date().toISOString(),
      resolution: structuredClone(resolution),
    };
    await client.query(
      "INSERT INTO atlas.passports (id, project_id, package_version, payload, created_at) VALUES ($1, $2, $3, $4, $5)",
      [
        passport.id,
        projectId,
        resolution.atlas_version || null,
        JSON.stringify(passport),
        passport.created_at,
      ],
    );
    await audit(actor, "SAVE_PASSPORT", passport.id, { project_id: projectId });
    return passport;
  }

  return {
    audit,
    createRecord,
    updateRecord,
    saveSource,
    reviewSource,
    createPackage,
    transition,
    saveProject,
    savePassport,
  };
}

module.exports = { createPostgresWrites };
