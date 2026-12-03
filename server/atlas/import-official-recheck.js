// Imports evidence and observations only. No reviewer identity is invented and
// no reviewSource, package approval or publication operation is performed.
const path = require("node:path");
const { createStore } = require("./store");
const { importReview } = require("./import-regulatory-review");
const snapshot = require("../reference/official-recheck-2026-10-17.json");
const regulatory = require("../reference/regulatory-review-2026-10-10.json");

function importOfficialRecheck(
  store,
  evidenceDirectory = path.resolve(__dirname, "../reference/evidence"),
) {
  const sources = store.sources();
  // An existing checked PDF with different bytes is a new version, not an edit.
  for (const check of snapshot.checks) {
    const current = sources.find((s) => s.url === check.url);
    if (!current)
      throw new Error(`Original source is not registered: ${check.title}`);
    if (
      check.registered_sha256 &&
      current.document_hash !== check.registered_sha256
    )
      throw new Error(`Registered evidence changed: ${check.title}`);
    if (
      current.document_hash &&
      check.retrieval_status === "retrieved" &&
      current.document_hash !== check.retrieved_sha256
    )
      throw new Error(
        `Live document differs; register a new version: ${check.title}`,
      );
    if (current.review_status === "reviewed")
      throw new Error(
        `Preserve independently reviewed record; reconcile its new check separately: ${check.title}`,
      );
  }
  return store.transaction(() => {
    const imported = importReview(store, evidenceDirectory);
    const result = {
      ...imported,
      observations_recorded: [],
      unchanged: [],
      approvals_created: 0,
    };
    for (const item of snapshot.sources.filter((s) =>
      snapshot.additional_source_ids.includes(s.id),
    )) {
      const current = store.sources().find((s) => s.url === item.url);
      if (current.review_status === "reviewed") continue;
      const excerpt = `Research checked ${item.checked_on}; ${item.evidence_level}. ${item.notes} Independent review pending. Research reference only; no commercial approval inferred.`;
      if (current.excerpt === excerpt) continue;
      const updated = { ...current, excerpt };
      store.sql
        .prepare("UPDATE sources SET payload=? WHERE id=?")
        .run(JSON.stringify(updated), current.id);
      store.audit(
        "workspace-regulatory-recheck",
        "CORRECT_RESEARCH_CHECK_DATE",
        current.id,
        { before: current, after: updated },
      );
    }
    for (const check of snapshot.checks) {
      const current = store.sources().find((s) => s.url === check.url);
      const corrected = regulatory.sources.find((s) => s.url === check.url);
      const updated = { ...current, official_check: check };
      // Calendar dates supported by the retrieved Gazette/current register.
      if (["cerc-rec-2026", "cerc-dsm-2026"].includes(corrected?.id)) {
        updated.publication_date = corrected.publication_date;
        updated.effective_from = corrected.effective_from;
      }
      if (JSON.stringify(updated) === JSON.stringify(current)) {
        result.unchanged.push(current.id);
        continue;
      }
      store.sql
        .prepare("UPDATE sources SET payload=? WHERE id=?")
        .run(JSON.stringify(updated), current.id);
      store.audit(
        "workspace-regulatory-recheck",
        "RECORD_OFFICIAL_SOURCE_CHECK",
        current.id,
        { checked_on: snapshot.as_of, before: current, after: updated },
      );
      result.observations_recorded.push(current.id);
    }
    return result;
  });
}
if (require.main === module) {
  const store = createStore();
  try {
    console.log(JSON.stringify(importOfficialRecheck(store), null, 2));
  } finally {
    store.close();
  }
}
module.exports = { importOfficialRecheck };
