const { createHash, randomUUID } = require("node:crypto");
const { REFERENCES, referenceIntegrity } = require("./data-quality");
const { validateReferenceImport } = require("./reference-import-formats");
const { AtlasError } = require("./validation");

const METADATA_COLUMNS = "id, dataset, source_sha256, uploaded_by, uploaded_at";
const DRAFT_COLUMNS = [
  ...METADATA_COLUMNS.split(", ").map((column) => "d." + column),
  "r.approved_by",
  "r.approved_at",
  "p.published_by",
  "p.published_at",
  "COALESCE(h.active_draft_id = d.id, false) AS active",
].join(", ");
const DRAFT_TABLES = `atlas.reference_import_drafts d
  LEFT JOIN atlas.reference_import_reviews r ON r.draft_id = d.id
  LEFT JOIN atlas.reference_import_publications p ON p.draft_id = d.id
  LEFT JOIN atlas.reference_dataset_heads h ON h.dataset = d.dataset`;

const sha256 = (payload) => createHash("sha256").update(payload).digest("hex");

function toDraft(row) {
  return {
    id: row.id,
    dataset: row.dataset,
    source_sha256: row.source_sha256,
    uploaded_by: row.uploaded_by,
    uploaded_at: row.uploaded_at.toISOString(),
    status: row.published_at
      ? "published"
      : row.approved_at
        ? "approved"
        : "draft",
    approved_by: row.approved_by ?? null,
    approved_at: row.approved_at?.toISOString() ?? null,
    published_by: row.published_by ?? null,
    published_at: row.published_at?.toISOString() ?? null,
    active: row.active ?? false,
  };
}

async function listReferenceImports(client, dataset) {
  const { rows } = await client.query(
    `SELECT ${DRAFT_COLUMNS} FROM ${DRAFT_TABLES}
     WHERE d.dataset = $1 ORDER BY d.uploaded_at DESC, d.id DESC LIMIT 20`,
    [dataset],
  );
  return rows.map(toDraft);
}

async function loadDraft(client, dataset, id) {
  const {
    rows: [row],
  } = await client.query(
    `SELECT ${DRAFT_COLUMNS}, d.payload::text AS payload FROM ${DRAFT_TABLES}
     WHERE d.dataset = $1 AND d.id = $2`,
    [dataset, id],
  );
  if (!row)
    throw new AtlasError(
      "Import draft not found for this dataset.",
      404,
      "not_found",
    );
  if (sha256(row.payload) !== row.source_sha256)
    throw new Error("Atlas reference import payload checksum mismatch");
  return row;
}

function containsExample(document) {
  if (/^Synthetic import example\b/i.test(document.scope_note || ""))
    return true;
  const nodes = [document];
  while (nodes.length) {
    const node = nodes.pop();
    if (!node || typeof node !== "object") continue;
    for (const [key, value] of Object.entries(node)) {
      if (
        typeof value === "string" &&
        (key === "url" || key.endsWith("_url")) &&
        /^https:\/\/example\.invalid(?=[:/?#]|$)/i.test(value)
      )
        return true;
      if (value && typeof value === "object") nodes.push(value);
    }
  }
  return false;
}

async function getReferenceImport(client, dataset, id) {
  const row = await loadDraft(client, dataset, id);
  const document = JSON.parse(row.payload);
  return {
    draft: { ...toDraft(row), sample: containsExample(document) },
    document,
  };
}

function validateForPublication(dataset, payload) {
  const document = validateReferenceImport(dataset, JSON.parse(payload));
  if (containsExample(document))
    throw new AtlasError(
      "Replace the synthetic example values and placeholder links before approving this file.",
      422,
      "reference_import_sample",
    );
  const result = referenceIntegrity({ ...REFERENCES, [dataset]: document });
  if (result.status !== "passed") {
    const { collection, location, message } = result.issues[0];
    throw new AtlasError(
      location + ". " + message,
      422,
      "reference_import_integrity",
      [collection, location],
    );
  }
}

async function saveReferenceImport(
  client,
  { dataset, document, uploaded_by },
  audit,
) {
  const payload = JSON.stringify(document);
  const checksum = sha256(payload);
  const {
    rows: [inserted],
  } = await client.query(
    `INSERT INTO atlas.reference_import_drafts (id, dataset, payload, source_sha256, uploaded_by)
     VALUES ($1, $2, $3::json, $4, $5)
     ON CONFLICT (dataset, source_sha256) DO NOTHING
     RETURNING ${METADATA_COLUMNS}`,
    [randomUUID(), dataset, payload, checksum, uploaded_by],
  );
  if (inserted) {
    await audit(uploaded_by, "IMPORT_REFERENCE_DRAFT", inserted.id, {
      dataset,
      source_sha256: checksum,
    });
    return { draft: toDraft(inserted), created: true };
  }

  const {
    rows: [existing],
  } = await client.query(
    `SELECT ${DRAFT_COLUMNS}, d.payload::text AS payload FROM ${DRAFT_TABLES}
     WHERE d.dataset = $1 AND d.source_sha256 = $2`,
    [dataset, checksum],
  );
  if (existing?.payload !== payload)
    throw new Error("Conflicting Atlas reference import checksum");
  return { draft: toDraft(existing), created: false };
}

async function approveReferenceImport(client, dataset, id, actor, audit) {
  const row = await loadDraft(client, dataset, id);
  if (row.uploaded_by === actor)
    throw new AtlasError(
      "Another reviewer must approve this upload.",
      403,
      "reference_import_self_approval",
    );
  if (row.approved_at) return { draft: toDraft(row) };
  validateForPublication(dataset, row.payload);
  await client.query(
    "INSERT INTO atlas.reference_import_reviews (draft_id, approved_by) VALUES ($1, $2)",
    [id, actor],
  );
  await audit(actor, "APPROVE_REFERENCE_IMPORT", id, {
    dataset,
    source_sha256: row.source_sha256,
  });
  return { draft: toDraft(await loadDraft(client, dataset, id)) };
}

async function publishReferenceImport(client, dataset, id, actor, audit) {
  const row = await loadDraft(client, dataset, id);
  if (row.published_at) return { draft: toDraft(row) };
  if (!row.approved_at)
    throw new AtlasError(
      "This import must be approved before it can be published.",
      409,
      "reference_import_requires_approval",
    );
  validateForPublication(dataset, row.payload);
  await client.query(
    "INSERT INTO atlas.reference_import_publications (draft_id, published_by) VALUES ($1, $2)",
    [id, actor],
  );
  const updated = await client.query(
    "UPDATE atlas.reference_dataset_heads SET active_draft_id = $1 WHERE dataset = $2",
    [id, dataset],
  );
  if (updated.rowCount !== 1)
    throw new Error("Atlas reference dataset head missing");
  await audit(actor, "PUBLISH_REFERENCE_IMPORT", id, {
    dataset,
    source_sha256: row.source_sha256,
  });
  return { draft: toDraft(await loadDraft(client, dataset, id)) };
}

module.exports = {
  listReferenceImports,
  saveReferenceImport,
  getReferenceImport,
  approveReferenceImport,
  publishReferenceImport,
};
