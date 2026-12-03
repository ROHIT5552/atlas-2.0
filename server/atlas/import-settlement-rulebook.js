// Register the retrieved documents and their clause extracts as pending evidence.
// This import never approves a source, publishes a package or creates a policy.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { createStore } = require("./store");
const reference = require("../reference/settlement-rulebook-review-2026-10-19.json");
function importSettlementRulebook(
  store,
  evidenceDirectory = path.resolve(__dirname, "../reference/evidence"),
) {
  const existing = store.sources();
  // Verify the complete batch before the first database mutation.
  for (const item of reference.sources) {
    if (item.local_evidence) {
      const bytes = fs.readFileSync(
        path.join(evidenceDirectory, `${item.local_evidence}.pdf`),
      );
      if (
        bytes.subarray(0, 5).toString() !== "%PDF-" ||
        createHash("sha256").update(bytes).digest("hex") !== item.document_hash
      )
        throw new Error(`Evidence fingerprint mismatch: ${item.id}`);
    }
    const prior = existing.filter((s) => s.url === item.url);
    if (
      prior.some(
        (s) => s.document_hash && s.document_hash !== item.document_hash,
      )
    )
      throw new Error(
        `Official document version changed; preserve and reconcile it separately: ${item.id}`,
      );
  }
  return store.transaction(() => {
    const result = {
      registered: [],
      existing: [],
      annotations_updated: [],
      approvals_created: 0,
      packages_created: 0,
    };
    for (const item of reference.sources) {
      const prior = existing.find((s) => s.url === item.url);
      const rules = reference.rules.filter((r) =>
        r.source_references.some((s) => s.source_id === item.id),
      );
      const locators = [
        ...new Set(
          rules.flatMap((r) =>
            r.source_references
              .filter((s) => s.source_id === item.id)
              .map((s) => `PDF p.${s.page}: ${s.clause}`),
          ),
        ),
      ];
      const excerpt = [
        `Research checked ${reference.as_of}; independent review pending. No commercial approval or complete settlement policy.`,
        item.commencement_status || "",
        item.legal_status_note || "",
        item.archive_member
          ? `Official archive member ${item.archive_member}; archive SHA256 ${item.archive_sha256}.`
          : "",
        ...rules.map(
          (r) =>
            `${r.id}: ${r.display} Conditions: ${JSON.stringify(r.when)}. ${r.effective_from ? `Recorded effective from ${r.effective_from}.` : "Commencement unconfirmed."}`,
        ),
      ]
        .filter(Boolean)
        .join("\n");
      if (prior) {
        result.existing.push({ id: prior.id, reference_id: item.id });
        // Only refresh this importer's own unreviewed research annotations.
        // Evidence, scope and legal dates stay unchanged; reviewed/user records
        // are immutable here. The previous annotation is retained in the audit.
        if (
          prior.created_by === "workspace-settlement-research" &&
          prior.review_status !== "reviewed" &&
          prior.document_hash === item.document_hash &&
          prior.excerpt !== excerpt
        ) {
          const after = { ...prior, excerpt };
          store.sql
            .prepare("UPDATE sources SET payload=? WHERE id=?")
            .run(JSON.stringify(after), prior.id);
          store.audit(
            "workspace-settlement-research",
            "REFRESH_SETTLEMENT_RESEARCH_ANNOTATIONS",
            prior.id,
            { checked_on: reference.as_of, before: prior, after },
          );
          result.annotations_updated.push(prior.id);
        }
        continue;
      }
      const source = store.saveSource(
        {
          ...item,
          applicability_scope:
            item.jurisdiction === "central" ? "central" : "state",
          discom_ids: [],
          clause:
            locators.join("; ") ||
            "Instrument chain; selected clauses require extraction",
          excerpt,
        },
        "workspace-settlement-research",
      );
      existing.push(source);
      result.registered.push({ id: source.id, reference_id: item.id });
    }
    return result;
  });
}
if (require.main === module) {
  const store = createStore();
  try {
    console.log(JSON.stringify(importSettlementRulebook(store), null, 2));
  } finally {
    store.close();
  }
}
module.exports = { importSettlementRulebook };
