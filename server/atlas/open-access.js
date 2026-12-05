const { getReference } = require("./reference-context");
const { AtlasError, date } = require("./validation");
const { validatePackage } = require("./resolver");
const { stateSettlement } = require("./state-settlement");
const { officialRecheck } = require("./official-recheck");
const { directory } = require("./directory");

function openAccessReview(store, query = {}) {
  const snapshot = getReference("open-access");
  const census = getReference("regulatory");
  if (
    query.state_id !== undefined &&
    (typeof query.state_id !== "string" || query.state_id.length > 100)
  )
    throw new AtlasError("Choose a jurisdiction ID");
  const asAt =
    query.assessment_date === undefined
      ? snapshot.as_of
      : date(query.assessment_date);
  const selected = query.state_id || "";
  if (selected && !snapshot.jurisdictions.some((j) => j.id === selected))
    throw new AtlasError("Unknown state or Union Territory", 404, "not_found");
  const utilityId = query.discom_id || "";
  if (typeof utilityId !== "string" || utilityId.length > 150)
    throw new AtlasError("Choose a DISCOM ID");
  const utilities = directory(store.library()).discoms;
  const utility = utilities.find((d) => d.id === utilityId);
  if (utilityId && !selected)
    throw new AtlasError("Choose the state before the DISCOM");
  if (utilityId && !utility)
    throw new AtlasError("Unknown DISCOM", 404, "not_found");
  if (utility && utility.state_id !== selected)
    throw new AtlasError(
      "The DISCOM does not belong to the selected state",
      422,
      "context_conflict",
    );
  const published = store
    .packages()
    .filter(
      (p) =>
        p.publication_status === "published" &&
        p.effective_from <= asAt &&
        p.effective_until >= asAt,
    )
    .filter((p) => {
      try {
        validatePackage(p, store);
        return true;
      } catch (error) {
        if (!(error instanceof AtlasError)) throw error;
        return false;
      }
    });
  const jurisdictions = snapshot.jurisdictions.map((j) => {
    const scopedUtility = j.id === selected ? utilityId : "";
    const recheck = officialRecheck(j.id, scopedUtility, asAt, {
      includeInventory: false,
    });
    return {
      ...structuredClone(j),
      name: census.jurisdictions.find((c) => c.id === j.id)?.name || j.name || j.id,
      checked_on: snapshot.as_of,
      review_status: snapshot.review_status,
      commercial_use: false,
      network_losses_status: recheck.loss_schedules.length
        ? "extracted_pending_review"
        : "requires_verification",
      numeric_loss_rates: recheck.loss_schedules.length
        ? recheck.loss_schedules
        : null,
      official_recheck: recheck,
      distribution_access: {
        conventional_framework: j.conventional_framework,
        green_framework: j.green_framework,
        review_status: "pending_independent_review",
        complete: false,
      },
      energy_settlement: stateSettlement(j.id, {
        assessment_date: asAt,
        discom_id: scopedUtility,
      }),
      published_network_packages: published.filter(
        (p) =>
          p.context.state_id === j.id &&
          (!scopedUtility || p.context.discom_id === scopedUtility) &&
          p.rules?.network_losses &&
          p.scope?.some((s) =>
            ["losses", "settlement", "dispatch"].includes(s),
          ),
      ).length,
      remaining_checks: snapshot.logic_checks.map((c) => c.id),
    };
  });
  return {
    ...structuredClone(snapshot),
    assessment_date: asAt,
    selected_discom: utility || null,
    jurisdiction_directory: jurisdictions.map((j) => ({
      id: j.id,
      name: j.name,
      evidence_level: j.evidence_level,
      numeric_loss_count: j.numeric_loss_rates?.length || 0,
      settlement_clause_count: j.energy_settlement.provisions.length,
      discoms: utilities
        .filter((d) => d.state_id === j.id)
        .map((d) => ({ id: d.id, name: d.name })),
    })),
    official_recheck: officialRecheck(selected, utilityId, asAt),
    date_note:
      asAt === snapshot.as_of
        ? "Research checked on this date; applicability still requires the operative instruments."
        : `Research snapshot checked ${snapshot.as_of}. It does not establish the rules in force on ${asAt}.`,
    summary: {
      total_jurisdictions: jurisdictions.length,
      selected_clause_checks: jurisdictions.filter(
        (j) => j.evidence_level === "selected_clauses_read",
      ).length,
      retrieval_gaps: jurisdictions.filter((j) =>
        ["retrieval_gap", "partial_primary_evidence"].includes(
          j.evidence_level,
        ),
      ).length,
      numeric_loss_schedules_pending: jurisdictions.filter(
        (j) => j.numeric_loss_rates === null,
      ).length,
      jurisdictions_with_settlement_clauses: jurisdictions.filter(
        (j) => j.energy_settlement.provisions.length > 0,
      ).length,
      fully_reviewed_settlement_regimes: 0,
      published_network_packages: jurisdictions.reduce(
        (n, j) => n + j.published_network_packages,
        0,
      ),
    },
    jurisdictions: selected
      ? jurisdictions.filter((j) => j.id === selected)
      : jurisdictions,
  };
}
module.exports = { openAccessReview };
