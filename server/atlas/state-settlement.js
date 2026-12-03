const snapshot = require("../reference/state-settlement-review-2026-10-10.json");
const { AtlasError } = require("./validation");

function stateSettlement(stateId, input = {}) {
  const oa = require("../reference/open-access-review-2026-10-10.json");
  if (!oa.jurisdictions.some((j) => j.id === stateId))
    throw new AtlasError("Unknown state or Union Territory", 404, "not_found");
  const provisions = structuredClone(
    (snapshot.provisions[stateId] || []).filter(
      (p) =>
        (!input.discom_id ||
          !p.discom_ids?.length ||
          p.discom_ids.includes(input.discom_id)) &&
        (!input.assessment_date ||
          ((!p.effective_from || p.effective_from <= input.assessment_date) &&
            (!p.effective_until ||
              p.effective_until >= input.assessment_date))),
    ),
  );
  return {
    checked_on: snapshot.as_of,
    provisions_checked_on:
      [...provisions.map((p) => p.checked_on).filter(Boolean)].sort().at(-1) ||
      snapshot.as_of,
    review_status: snapshot.review_status,
    commercial_use: false,
    complete: false,
    framework_note: snapshot.scope_note,
    provisions,
    checks: snapshot.fields.map((f) => ({
      ...f,
      status: provisions.some((p) => p.topic === f.id)
        ? "selected_clauses_only"
        : "requires_extraction",
    })),
    // No partly read framework is an automatic calculator policy.
    approved_calculation_policy: null,
  };
}
module.exports = { stateSettlement };
