const { getReference } = require("./reference-context");

const active = (row, day) =>
  (!row.notification_date || row.notification_date <= day) &&
  (!row.effective_from || row.effective_from <= day) &&
  (!row.effective_until || row.effective_until >= day);
const applies = (row, stateId, discomId) =>
  row.state_id === stateId &&
  (!discomId || !row.discom_ids.length || row.discom_ids.includes(discomId));

// Evidence checks never set review/publication states or feed the resolver.
function officialRecheck(
  stateId,
  discomId,
  day,
  { includeInventory = true } = {},
) {
  const snapshot = getReference("official-recheck");
  const refs = (rows) =>
    structuredClone(
      rows.filter((r) => applies(r, stateId, discomId) && active(r, day)),
    );
  const scoped = {
    checked_on: snapshot.as_of,
    assessment_date: day,
    review_status: snapshot.review_status,
    commercial_use: false,
    scope_note: snapshot.scope_note,
    loss_schedules: refs(snapshot.loss_schedules),
    oa_findings: refs(snapshot.oa_findings),
  };
  if (!includeInventory) return scoped;
  return {
    ...scoped,
    original_inventory: {
      checked: snapshot.checks.length,
      retrieved: snapshot.checks.filter((c) =>
        ["retrieved", "recovered"].includes(c.retrieval_status),
      ).length,
      recovered: snapshot.checks.filter(
        (c) => c.retrieval_status === "recovered",
      ).length,
      retrieval_gaps: snapshot.checks.filter(
        (c) => c.retrieval_status === "retrieval_gap",
      ).length,
      documents_checked: snapshot.checks.filter(
        (c) => c.check_result === "document_checked",
      ).length,
      registers_screened: snapshot.checks.filter(
        (c) => c.check_result === "register_screened",
      ).length,
      matching_fingerprints: snapshot.checks.filter(
        (c) => c.fingerprint_matches === true,
      ).length,
      independent_approvals_from_recheck: 0,
    },
    additional_primary_documents: snapshot.additional_source_ids.length,
    gaps: structuredClone(snapshot.demo_gaps),
    checks: structuredClone(snapshot.checks),
  };
}

function sourceCheck(url) {
  const snapshot = getReference("official-recheck");
  const check = snapshot.checks.find((c) => c.url === url);
  if (check) return structuredClone(check);
  const source = snapshot.sources.find((s) => s.url === url);
  return source
    ? {
        checked_on: source.checked_on,
        check_result: "document_checked",
        retrieval_status: "retrieved",
        classification:
          source.legal_status === "draft" ? "draft" : "primary_document",
        finding: source.notes,
        independent_approval: false,
      }
    : null;
}
module.exports = { officialRecheck, sourceCheck };
