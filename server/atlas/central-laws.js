// Read-only research. These records never enter package applicability or approval.
const { getReference } = require("./reference-context");
const { AtlasError, date } = require("./validation");

function centralLaws(query = {}) {
  const snapshot = getReference("central-law");
  for (const key of ["q", "topic", "legal_status", "assessment_date"])
    if (query[key] !== undefined && typeof query[key] !== "string")
      throw new AtlasError(`${key} must be a single text value`);
  const q = (query.q || "").trim().toLowerCase();
  if (q.length > 300) throw new AtlasError("Search up to 300 characters");
  if (query.topic && !snapshot.topics.includes(query.topic))
    throw new AtlasError("Unknown legal topic");
  if (
    query.legal_status &&
    !["effective", "notified", "draft", "reference", "historical"].includes(
      query.legal_status,
    )
  )
    throw new AtlasError("Unknown instrument status");
  const day = date(query.assessment_date || snapshot.as_of);
  const records = structuredClone(snapshot.records)
    .filter((r) => !query.topic || r.topic === query.topic)
    .filter((r) => !query.legal_status || r.legal_status === query.legal_status)
    .filter((r) => !q || JSON.stringify(r).toLowerCase().includes(q))
    .map((r) => ({
      ...r,
      checked_on: snapshot.as_of,
      date_relation:
        r.legal_status === "draft"
          ? "proposal_only"
          : r.notification_date > day
            ? "later_instrument"
            : r.effective_from > day
              ? "later_commencement"
              : r.effective_until && r.effective_until < day
                ? "recorded_period_ended"
                : r.legal_status === "historical"
                  ? "historical_reference"
                  : r.effective_from
                    ? "recorded_commencement_reached"
                    : "commencement_requires_review",
    }));
  return {
    ...structuredClone(snapshot),
    assessment_date: day,
    date_note:
      "Dates describe recorded instruments, not a complete historical or current consolidation. Clause-specific commencements and later instruments still need review. Drafts never establish operative law.",
    summary: {
      total_references: snapshot.records.length,
      matching_references: records.length,
      drafts: snapshot.records.filter((r) => r.legal_status === "draft").length,
      independently_reviewed: 0,
      complete_consolidation: false,
    },
    records,
  };
}
module.exports = { centralLaws };
