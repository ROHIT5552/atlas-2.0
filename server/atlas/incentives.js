// Discovery references are isolated from approved packages and bill calculation.
const { getReference } = require("./reference-context");
const { getTodReference } = require("./tod-reference");
const { selectSlots } = require("./tod-pricing");
const { AtlasError, date } = require("./validation");
const { directory } = require("./directory");

const KINDS = {
  domestic_subsidy: "Domestic bill subsidy",
  agriculture_subsidy: "Agricultural bill subsidy",
  rooftop_solar: "Rooftop solar assistance",
  solar_pump: "Solar pump assistance",
  generation_assistance: "Captive generation assistance",
  industrial_incentive: "Industrial power incentive",
  connection_assistance: "Connection-cost assistance",
  metering_assistance: "Metering assistance",
  duty_exemption: "Electricity duty exemption",
  payment_rebate: "Prompt-payment rebate",
  advance_payment_rebate: "Advance-payment rebate",
  digital_payment_rebate: "Digital-payment rebate",
  prepaid_rebate: "Prepaid rebate",
  ebill_rebate: "E-bill rebate",
  consumption_rebate: "Consumption rebate",
  power_factor_rebate: "Power-factor rebate",
  load_factor_rebate: "Load-factor rebate",
  voltage_rebate: "Voltage rebate",
  tod_rebate: "Time-of-day rebate",
};
const BENEFICIARIES = {
  residential: "Residential",
  agriculture: "Agriculture",
  industrial: "Industry",
  msme: "MSME",
  category_specific: "Check exact tariff category",
};
const PERIODS = ["date_relevant", "all", "historical", "proposals"];
const clone = (value) => structuredClone(value);

function relation(record, day) {
  if (["draft", "proposed"].includes(record.policy_status))
    return "proposal_only";
  if (record.effective_from && record.effective_from > day)
    return "later_period";
  if (record.effective_until && record.effective_until < day)
    return "past_period";
  if (
    record.policy_status === "historical" &&
    (!record.effective_from || !record.effective_until)
  )
    return "historical_reference";
  if (!record.effective_from || !record.effective_until)
    return "validity_requires_confirmation";
  return "within_recorded_period";
}

// Reuse signed source schedules, with their original source-check dates. Do not
// reinterpret absolute rates as discounts when no normal rate is established.
function todRecords(day) {
  const { snapshot: tod } = getTodReference();
  return tod.groups.flatMap((group) => {
    const slotDay =
      day < group.effective_from
        ? group.effective_from
        : day > group.effective_until
          ? group.effective_until
          : day;
    const month = Number(slotDay.slice(5, 7));
    if (
      !group.slots.some(
        (slot) =>
          (!slot.months || slot.months.includes(month)) &&
          (!slot.effective_from || slot.effective_from <= slotDay) &&
          (!slot.effective_until || slot.effective_until >= slotDay),
      )
    )
      return [];
    const slots = selectSlots(group.slots, slotDay).filter((slot) =>
      slot.adjustment_type === "absolute"
        ? Number.isFinite(group.normal_energy_rate) &&
          slot.energy_rate < group.normal_energy_rate
        : Number.isFinite(slot.rate_delta) && slot.rate_delta < 0,
    );
    if (!slots.length) return [];
    return group.licensees.flatMap((licensee) =>
      group.categories.map((category, index) => ({
        id: `tod:${group.id}:${licensee.id}:${index + 1}`,
        title: `ToD rebate · ${category.code} ${category.name}`,
        state_id: group.state_id,
        scope: "discom",
        discom_ids: [licensee.id],
        kind: "tod_rebate",
        beneficiaries: ["category_specific"],
        tariff_category_codes: [category.code],
        benefit: {
          headline: "Reduced energy price in specified hours",
          basis: "Metered energy in the source tariff category and season.",
        },
        slots,
        slots_assessment_date: slotDay,
        normal_energy_rate: group.normal_energy_rate ?? null,
        eligibility: group.conditions || [],
        exclusions: [],
        effective_from: group.effective_from,
        effective_until: group.effective_until,
        policy_status: "operative_reference",
        validity_note:
          "Original ToD extract; check later amendments and exact connection eligibility.",
        stacking_note:
          "Already part of ToD energy pricing. Do not subtract the same rebate a second time.",
        application: {
          method:
            "Check tariff category, meter capability and the complete ToD schedule.",
        },
        source_references: group.source_ids.map((id) =>
          tod.sources.find((source) => source.id === id),
        ),
        checked_on: tod.as_of,
      })),
    );
  });
}

function incentivesReview(store, query = {}) {
  const snapshot = getReference("incentives");
  const census = getReference("regulatory");
  const fields = [
    "q",
    "state_id",
    "discom_id",
    "kind",
    "beneficiary",
    "tariff_category_code",
    "assessment_date",
    "period",
    "offset",
    "limit",
  ];
  for (const key of fields)
    if (
      query[key] !== undefined &&
      (typeof query[key] !== "string" || query[key].length > 300)
    )
      throw new AtlasError(
        `${key} must be a single text value up to 300 characters`,
      );
  const day = date(query.assessment_date || snapshot.as_of);
  const state = query.state_id || "",
    discom = query.discom_id || "";
  if (state && !census.jurisdictions.some((item) => item.id === state))
    throw new AtlasError("Unknown state or Union Territory", 404);
  if (discom && !state) throw new AtlasError("Choose a state before a DISCOM");
  if (query.kind && !Object.hasOwn(KINDS, query.kind))
    throw new AtlasError("Unknown benefit type");
  if (query.beneficiary && !Object.hasOwn(BENEFICIARIES, query.beneficiary))
    throw new AtlasError("Unknown beneficiary group");
  const period = query.period || "date_relevant";
  if (!PERIODS.includes(period)) throw new AtlasError("Unknown period filter");
  const integer = (key, fallback, min, max) => {
    const value = query[key] ?? String(fallback);
    if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max)
      throw new AtlasError(
        `${key} must be an integer between ${min} and ${max}`,
      );
    return Number(value);
  };
  const offset = integer("offset", 0, 0, 100000),
    limit = integer("limit", 25, 1, 100);
  const licensees = directory(store.library()).discoms.map((d) => ({
    id: d.id,
    name: d.name,
    state_id: d.state_id,
  }));
  if (
    discom &&
    !licensees.some((item) => item.id === discom && item.state_id === state)
  )
    throw new AtlasError("DISCOM is not recorded in the selected state", 404);
  const all = [
    ...snapshot.records.map((record) => ({
      ...record,
      checked_on: snapshot.as_of,
      source_references: record.source_ids.map((id) =>
        snapshot.sources.find((source) => source.id === id),
      ),
    })),
    ...todRecords(day),
  ].map((record) => ({
    ...record,
    date_relation: relation(record, day),
    review_status: "pending_independent_review",
    commercial_use: false,
    eligibility_confirmed: false,
    licensee_applicability:
      record.scope === "discom" ? "named_in_source" : "requires_confirmation",
    state_name:
      census.jurisdictions.find((item) => item.id === record.state_id)?.name ||
      "Central scheme",
    discoms: record.discom_ids.map((id) =>
      licensees.find((item) => item.id === id),
    ),
  }));
  const scoped = all.filter(
    (record) =>
      (!state || record.scope === "central" || record.state_id === state) &&
      (!discom ||
        record.scope !== "discom" ||
        record.discom_ids.includes(discom)),
  );
  const q = (query.q || "").trim().toLowerCase();
  const matching = scoped.filter(
    (record) =>
      (!query.kind || record.kind === query.kind) &&
      (!query.beneficiary ||
        record.beneficiaries.includes(query.beneficiary)) &&
      (!query.tariff_category_code ||
        record.tariff_category_codes?.includes(query.tariff_category_code)) &&
      (!q || JSON.stringify(record).toLowerCase().includes(q)) &&
      (period === "all" ||
        (period === "date_relevant" &&
          ["within_recorded_period", "validity_requires_confirmation"].includes(
            record.date_relation,
          )) ||
        (period === "historical" &&
          ["past_period", "historical_reference"].includes(
            record.date_relation,
          )) ||
        (period === "proposals" && record.date_relation === "proposal_only")),
  );
  const jurisdictions = census.jurisdictions.map((item) => {
    const local = all.filter((record) => record.state_id === item.id);
    return {
      id: item.id,
      name: item.name,
      authority: item.authority,
      source_url: item.source_url,
      reference_count: local.length,
      non_tod_reference_count: local.filter(
        (record) => record.kind !== "tod_rebate",
      ).length,
      recorded_licensees: licensees.filter(
        (licensee) => licensee.state_id === item.id,
      ).length,
      coverage_status: local.length ? "partial" : "not_extracted",
      missing_benefit_types: Object.keys(KINDS).filter(
        (kind) => !local.some((record) => record.kind === kind),
      ),
      complete: false,
    };
  });
  // Put the chosen jurisdiction's benefits before shared national frameworks.
  const scopeOrder = { discom: 0, state: 1, central: 2 };
  matching.sort(
    (a, b) =>
      (a.kind === "tod_rebate") - (b.kind === "tod_rebate") ||
      scopeOrder[a.scope] - scopeOrder[b.scope],
  );
  return clone({
    as_of: snapshot.as_of,
    assessment_date: day,
    scope_note: snapshot.scope_note,
    review_status: snapshot.review_status,
    commercial_use: false,
    kinds: KINDS,
    beneficiaries: BENEFICIARIES,
    periods: PERIODS,
    filters: {
      state_id: state,
      discom_id: discom,
      kind: query.kind || "",
      beneficiary: query.beneficiary || "",
      tariff_category_code: query.tariff_category_code || "",
      q: query.q || "",
      period,
    },
    summary: {
      total_jurisdictions: jurisdictions.length,
      states_with_references: jurisdictions.filter(
        (item) => item.reference_count,
      ).length,
      non_tod_references: snapshot.records.length,
      tod_references_in_selected_season: all.filter(
        (record) => record.kind === "tod_rebate",
      ).length,
      matching_references: matching.length,
      nationwide_complete: false,
      independently_reviewed: 0,
    },
    jurisdictions,
    selected_jurisdiction:
      jurisdictions.find((item) => item.id === state) || null,
    licensees: licensees
      .filter((item) => !state || item.state_id === state)
      .map((item) => ({
        ...item,
        direct_reference_count: all.filter((record) =>
          record.discom_ids.includes(item.id),
        ).length,
        coverage_status: "incomplete",
      })),
    directory_note:
      "Source-recorded and catalogue utilities only; this is not a complete or independently verified national licensee directory. State and central references do not establish a utility's participation.",
    categories: [
      ...new Set(
        scoped.flatMap((record) => record.tariff_category_codes || []),
      ),
    ].sort(),
    page: {
      offset,
      limit,
      total: matching.length,
      has_more: offset + limit < matching.length,
    },
    records: matching.slice(offset, offset + limit),
    warnings: [
      "Source extracts await independent review; no benefit is automatically applied to a bill or open-access calculation.",
      "Unknown validity is retained for discovery and clearly marked. Proposals and historical periods have separate filters.",
      "Absence of an extract means unknown, not no subsidy. Benefit combinations and eligibility require the operative orders.",
    ],
  });
}

module.exports = { incentivesReview, KINDS, BENEFICIARIES, PERIODS };
