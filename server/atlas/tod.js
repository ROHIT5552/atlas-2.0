const { getTodReference } = require("./tod-reference");
const { AtlasError, date, number } = require("./validation");
const { selectSlots, assessTod, energyUnit } = require("./tod-pricing");

const clone = (v) => structuredClone(v);
function scalar(v, name) {
  if (v === undefined || v === "") return "";
  if (typeof v !== "string" || v.length > 250)
    throw new AtlasError(`${name} must be a short text value`);
  return v.trim();
}
const profilesBySnapshot = new WeakMap();
function profilesFor(snapshot) {
  if (!profilesBySnapshot.has(snapshot)) {
    profilesBySnapshot.set(
      snapshot,
      snapshot.groups.flatMap((g) =>
        g.licensees.flatMap((licensee) =>
          g.categories.map((category, i) => ({
            ...g,
            categories: undefined,
            licensees: undefined,
            source_ids: undefined,
            profile_id: `${g.id}:${licensee.id}:${i + 1}`,
            discom_id: licensee.id,
            discom_name: licensee.name,
            tariff_category_code: category.code,
            tariff_category_name: category.name,
            source_references: g.source_ids.map((id) =>
              snapshot.sources.find((s) => s.id === id),
            ),
          })),
        ),
      ),
    );
  }
  return profilesBySnapshot.get(snapshot);
}
const active = (p, day) => p.effective_from <= day && p.effective_until >= day;

// Exact source categories only. This catalogue is never a fallback for resolution.
function categoryTod(stateId, discomId, code, from, until) {
  return clone(
    profilesFor(getTodReference().snapshot).filter(
      (p) =>
        p.state_id === stateId &&
        p.discom_id === discomId &&
        p.tariff_category_code === code &&
        p.effective_from === from &&
        p.effective_until === until,
    ),
  );
}
function timeOfDayReview(input = {}) {
  const { snapshot, jurisdictionNames } = getTodReference();
  const allProfiles = profilesFor(snapshot);
  const state = scalar(input.state_id, "State"),
    licensee = scalar(input.discom_id, "DISCOM"),
    code = scalar(input.tariff_category_code, "Tariff category"),
    day = date(
      scalar(input.assessment_date, "Assessment date") || snapshot.as_of,
    );
  if (state && !snapshot.jurisdictions.some((j) => j.id === state))
    throw new AtlasError("Unknown state or Union Territory", 404);
  if (licensee && !state)
    throw new AtlasError("Choose the state before the DISCOM");
  if (code && !licensee)
    throw new AtlasError("Choose the DISCOM before the tariff category");
  const stateProfiles = allProfiles.filter(
    (p) => !state || p.state_id === state,
  );
  if (licensee && !stateProfiles.some((p) => p.discom_id === licensee))
    throw new AtlasError(
      "DISCOM has no extracted ToD schedule in this state",
      404,
    );
  const licenseeProfiles = stateProfiles.filter(
    (p) => !licensee || p.discom_id === licensee,
  );
  const gaps = snapshot.unextracted_categories.filter(
    (p) =>
      (!state || p.state_id === state) &&
      (!licensee || p.discom_id === licensee),
  );
  if (
    code &&
    !licenseeProfiles.some((p) => p.tariff_category_code === code) &&
    !gaps.some((g) => g.code === code)
  )
    throw new AtlasError(
      "Tariff category is not recorded for this DISCOM",
      404,
    );
  const profiles = licenseeProfiles
    .filter((p) => (!code || p.tariff_category_code === code) && active(p, day))
    .map((p) => ({ ...p, slots: selectSlots(p.slots, day) }));
  const jurisdictions = snapshot.jurisdictions.map((j) => ({
    ...j,
    name: jurisdictionNames.find((c) => c.id === j.id)?.name || j.name,
    profile_count: allProfiles.filter((p) => p.state_id === j.id).length,
    active_profile_count: allProfiles.filter(
      (p) => p.state_id === j.id && active(p, day),
    ).length,
    checked_on: snapshot.as_of,
    commercial_use: false,
  }));
  return clone({
    as_of: snapshot.as_of,
    assessment_date: day,
    review_status: snapshot.review_status,
    commercial_use: false,
    scope_note: snapshot.scope_note,
    page_convention: snapshot.page_convention,
    central_reference: snapshot.central_reference,
    summary: {
      total_jurisdictions: jurisdictions.length,
      partially_extracted_states: jurisdictions.filter((j) => j.profile_count)
        .length,
      source_category_profiles: allProfiles.length,
      active_profiles: allProfiles.filter((p) => active(p, day)).length,
      nationwide_complete: false,
    },
    jurisdictions,
    selected_jurisdiction: jurisdictions.find((j) => j.id === state) || null,
    licensees: [
      ...new Map(
        stateProfiles.map((p) => [
          p.discom_id,
          { id: p.discom_id, name: p.discom_name },
        ]),
      ).values(),
    ],
    categories: [
      ...new Map(
        [
          ...licenseeProfiles.map((p) => ({
            code: p.tariff_category_code,
            name: p.tariff_category_name,
            status: "partial_extraction",
          })),
          ...gaps.map((g) => ({
            code: g.code,
            name: g.name,
            status: "not_extracted",
          })),
        ].map((c) => [c.code, c]),
      ).values(),
    ],
    profiles,
    unextracted_categories: gaps.filter((g) => !code || g.code === code),
    warnings: [
      "Research extracts await independent review. No rate is assigned where evidence is missing.",
      `Snapshot checked ${snapshot.as_of}; later changes and exact connection eligibility still require review.`,
    ],
  });
}
function illustrateTod(input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new AtlasError("Enter a ToD illustration object");
  const id = scalar(input.profile_id, "ToD profile"),
    state = scalar(input.state_id, "State"),
    licensee = scalar(input.discom_id, "DISCOM"),
    code = scalar(input.tariff_category_code, "Tariff category");
  const day = date(scalar(input.assessment_date, "Assessment date"));
  const p = profilesFor(getTodReference().snapshot).find(
    (p) => p.profile_id === id,
  );
  if (!p) throw new AtlasError("Choose a recorded ToD profile", 404);
  if (
    p.state_id !== state ||
    p.discom_id !== licensee ||
    p.tariff_category_code !== code
  )
    throw new AtlasError(
      "ToD profile does not match the selected state, DISCOM and tariff category",
    );
  if (!active(p, day))
    throw new AtlasError(
      "This ToD extract does not cover the selected date",
      422,
      "requires_verification",
    );
  if (!p.energy_units.includes(energyUnit(input.energy_unit)))
    throw new AtlasError(
      "Energy unit is not recorded for this profile",
      422,
      "unit_mismatch",
    );
  const base = number(input.base_energy_rate, "Base energy rate");
  if (p.normal_energy_rate !== undefined && base !== p.normal_energy_rate)
    throw new AtlasError(
      "Use the source normal energy rate for this absolute-rate schedule",
    );
  if (input.conditions_acknowledged !== true)
    throw new AtlasError(
      "Confirm that you have read the connection and meter conditions",
    );
  const result = assessTod(p.slots, input, day);
  return {
    status: "scenario_assessment",
    commercial_use: false,
    calculation_version: "tod-1.0.0",
    profile_id: p.profile_id,
    context: {
      state_id: state,
      discom_id: licensee,
      tariff_category_code: code,
      assessment_date: day,
    },
    review_status: p.review_status,
    ...result,
    conditions: clone(p.conditions),
    source_references: clone(p.source_references),
    assumptions: [
      "Metered units are assigned to the selected date and season. Split a billing period at every seasonal or rate change.",
      "Energy and ToD only; excludes demand, fuel adjustments, taxes, open-access settlement, excess-demand energy and other rebates.",
      "Eligibility is supplied by the user after reading the conditions; this illustration does not verify it.",
    ],
  };
}
module.exports = { timeOfDayReview, illustrateTod, categoryTod };
