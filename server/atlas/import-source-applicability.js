const { createStore } = require("./store");
const { sourceApplicability } = require("./source-applicability");
function importSourceApplicability(store) {
  return store.transaction(() => {
    const result = {
      updated: [],
      preserved_reviewed: [],
      approvals_created: 0,
    };
    for (const source of store.sources()) {
      if (source.applicability_scope) continue;
      const { applicability_scope, discom_ids } = sourceApplicability(source);
      if (applicability_scope === "unassessed") continue;
      if (source.review_status === "reviewed") {
        result.preserved_reviewed.push(source.id);
        continue;
      }
      const updated = { ...source, applicability_scope, discom_ids };
      store.sql
        .prepare("UPDATE sources SET payload=? WHERE id=?")
        .run(JSON.stringify(updated), source.id);
      store.audit(
        "workspace-applicability-migration",
        "RECORD_SOURCE_APPLICABILITY",
        source.id,
        { before: source, after: updated, approval_inferred: false },
      );
      result.updated.push(source.id);
    }
    return result;
  });
}
if (require.main === module) {
  const store = createStore();
  try {
    console.log(JSON.stringify(importSourceApplicability(store)));
  } finally {
    store.close();
  }
}
module.exports = { importSourceApplicability };
