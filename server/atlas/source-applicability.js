const { AtlasError } = require("./validation");
const { getReference } = require("./reference-context");
const PILOT_URL =
  "https://www.mahadiscom.in/consumer/wp-content/uploads/2025/06/Order_Case-No.75-of-2025.pdf";
function sourceApplicability(source) {
  const reference = getReference("regulatory");
  const known = reference.sources.find((s) => s.url === source.url);
  const scope =
    source.applicability_scope ||
    known?.applicability_scope ||
    (source.url === PILOT_URL
      ? "discom"
      : source.jurisdiction === "central"
        ? "central"
        : "unassessed");
  const ids =
    source.discom_ids ||
    known?.discom_ids ||
    (source.url === PILOT_URL ? ["msedcl"] : []);
  return {
    applicability_scope: scope,
    discom_ids: [...ids],
    state_id: source.jurisdiction === "central" ? null : source.jurisdiction,
    discom_id: ids.length === 1 ? ids[0] : null,
  };
}
function validateSourceApplicability(input, library) {
  if (input.discom_ids !== undefined && !Array.isArray(input.discom_ids))
    throw new AtlasError("Source DISCOM IDs must be a unique list");
  const scope = sourceApplicability(input);
  if (
    !["central", "state", "discom", "unassessed"].includes(
      scope.applicability_scope,
    )
  )
    throw new AtlasError(
      "Choose central, state, DISCOM or unassessed source applicability",
    );
  if (
    !Array.isArray(input.discom_ids ?? scope.discom_ids) ||
    scope.discom_ids.some((id) => typeof id !== "string") ||
    new Set(scope.discom_ids).size !== scope.discom_ids.length
  )
    throw new AtlasError("Source DISCOM IDs must be a unique list");
  if (
    (scope.applicability_scope === "discom") !==
    Boolean(scope.discom_ids.length)
  )
    throw new AtlasError(
      "DISCOM applicability requires named licensees; other scopes must not contain DISCOM IDs",
    );
  if (
    scope.applicability_scope === "central" &&
    input.jurisdiction !== "central"
  )
    throw new AtlasError("Central applicability requires central jurisdiction");
  if (
    ["state", "discom"].includes(scope.applicability_scope) &&
    (!input.jurisdiction || input.jurisdiction === "central")
  )
    throw new AtlasError(
      "State or DISCOM applicability requires a state jurisdiction",
    );
  const entities = require("./directory").directory(library);
  if (scope.state_id && !entities.states.some((s) => s.id === scope.state_id))
    throw new AtlasError("Unknown source jurisdiction");
  if (
    scope.discom_ids.some(
      (id) =>
        !entities.discoms.some(
          (d) => d.id === id && d.state_id === scope.state_id,
        ),
    )
  )
    throw new AtlasError("Choose source DISCOMs belonging to its jurisdiction");
  return {
    applicability_scope: scope.applicability_scope,
    discom_ids: scope.discom_ids,
  };
}
function sourceApplies(source, stateId, discomId) {
  const scope = sourceApplicability(source);
  if (scope.applicability_scope === "unassessed") return false;
  if (scope.applicability_scope === "central") return true;
  return (
    scope.state_id === stateId &&
    (scope.applicability_scope === "state" ||
      scope.discom_ids.includes(discomId))
  );
}
function reviewPrerequisites(source) {
  const operative = ["effective", "notified"].includes(source.legal_status);
  return [
    ...(!source.document_hash ? ["Document fingerprint"] : []),
    ...(operative && !source.publication_date ? ["Publication date"] : []),
    ...(operative && !source.effective_from ? ["Effective date"] : []),
    ...(sourceApplicability(source).applicability_scope === "unassessed"
      ? ["Source applicability"]
      : []),
  ];
}
module.exports = {
  sourceApplicability,
  validateSourceApplicability,
  sourceApplies,
  reviewPrerequisites,
};
