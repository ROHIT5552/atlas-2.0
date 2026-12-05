const { createHash } = require("node:crypto");
const { getReference } = require("./reference-context");
const { AtlasError, date, number } = require("./validation");
const { directory } = require("./directory");
const { officialRecheck } = require("./official-recheck");
const bankingFields = [
  "banking_cycle",
  "banking_charge",
  "banking_limit",
  "transfer_rules",
  "surplus",
];
const topicFields = {
  distribution_access: "eligibility",
  metering: "interval",
  setoff: "accounting_basis",
  banking_cycle: "banking_cycle",
  banking_charge: "banking_charge",
  banking_cap: "banking_limit",
  tod_transfers: "transfer_rules",
  expiry_surplus: "surplus",
  settlement: "deviation",
  effective_instruments: "instruments",
  procedure: "instruments",
};
function normalize(input, library, defaultAssessmentDate) {
  const c = {};
  for (const [key, values] of Object.entries({
    power_type: ["green", "conventional"],
    procurement_type: ["third-party", "captive", "group-captive"],
    technology: ["solar", "wind", "hybrid", "hydro", "biomass", "other_RE"],
    route: ["intra_state", "inter_state"],
    installation: ["grid_connected", "behind_meter"],
  })) {
    if (input[key] === undefined || input[key] === "") continue;
    if (typeof input[key] !== "string" || !values.includes(input[key]))
      throw new AtlasError(`Choose a supported ${key.replaceAll("_", " ")}`);
    c[key] = input[key];
  }
  for (const key of ["state_id", "discom_id"]) {
    if (
      input[key] !== undefined &&
      (typeof input[key] !== "string" || input[key].length > 150)
    )
      throw new AtlasError(`Choose a ${key}`);
    c[key] = input[key] || "";
  }
  const entities = directory(library);
  const state = entities.states.find((s) => s.id === c.state_id);
  if (!state)
    throw new AtlasError("Choose a recorded state or Union Territory", 404);
  const discom = entities.discoms.find((s) => s.id === c.discom_id);
  if (c.discom_id && (!discom || discom.state_id !== c.state_id))
    throw new AtlasError(
      "The DISCOM does not belong to the selected state",
      422,
      "context_conflict",
    );
  c.assessment_date = date(input.assessment_date || defaultAssessmentDate);
  for (const key of [
    "commissioned_on",
    "oa_granted_on",
    "banking_commenced_on",
  ])
    if (input[key] !== undefined && input[key] !== "") {
      c[key] = date(input[key], key);
      if (c[key] > c.assessment_date)
        throw new AtlasError(`${key} cannot be after the assessment date`);
    }
  if (input.capacity_pct !== undefined && input.capacity_pct !== "")
    c.capacity_pct = number(
      input.capacity_pct,
      "RE plant capacity as percent of contract demand",
      undefined,
      { min: 0.000001, max: 10000 },
    );
  return { context: c, state, discom };
}
function matches(rule, c) {
  if (
    (rule.effective_from && c.assessment_date < rule.effective_from) ||
    (rule.effective_until && c.assessment_date > rule.effective_until)
  )
    return { match: false, missing: [] };
  const missing = [];
  for (const [key, value] of Object.entries(rule.when)) {
    const actualKey =
      key === "discom_ids"
        ? "discom_id"
        : key.startsWith("commissioned_")
          ? "commissioned_on"
          : key.startsWith("oa_granted_")
            ? "oa_granted_on"
            : key.startsWith("capacity_pct_")
              ? "capacity_pct"
              : key;
    const actual = c[actualKey];
    if (actual === undefined || actual === "") {
      missing.push(actualKey);
      continue;
    }
    const accepted = Array.isArray(value)
      ? value.includes(actual)
      : key.endsWith("_from")
        ? actual >= value
        : key.endsWith("_until")
          ? actual <= value
          : key.endsWith("_max")
            ? actual <= value
            : key.endsWith("_gt")
              ? actual > value
              : actual === value;
    if (!accepted) return { match: false, missing: [] };
  }
  return { match: true, missing: [...new Set(missing)] };
}
// Calendar boundaries are derived only from a selected, dated clause. They do
// not determine metered energy, approve a bank or invent a billing calendar.
function bankingPeriod(value, c) {
  if (!value) return null;
  const [year, month] = c.assessment_date.split("-").map(Number);
  const iso = (d) => d.toISOString().slice(0, 10);
  const bounds = (y, m, count) => ({
    start: iso(new Date(Date.UTC(y, m, 1))),
    end: iso(new Date(Date.UTC(y, m + count, 0))),
  });
  let period;
  switch (value.type) {
    case "rolling_three_months":
      return !c.banking_commenced_on
        ? {
            status: "needs_context",
            missing_context: ["banking_commenced_on"],
            detail:
              "Obtain the actual commencement and approved licensee banking cycle. Monthly banking transactions do not establish monthly expiry.",
          }
        : {
            status: "procedure_required",
            detail:
              "The base cycle is three continuous months from actual commencement. Obtain the approved end date and any reasoned licensee extension, which cannot run beyond financial-year end; no month-end reset or rolling renewal is assumed.",
          };
    case "calendar_month":
      period = bounds(year, month - 1, 1);
      break;
    case "financial_year":
      period = bounds(month < 4 ? year - 1 : year, 3, 12);
      break;
    case "june_may":
      period = bounds(month < 6 ? year - 1 : year, 5, 12);
      break;
    case "two_consecutive_financial_quarters": {
      if (!c.banking_commenced_on)
        return {
          status: "needs_context",
          missing_context: ["banking_commenced_on"],
          detail:
            "Obtain the actual banking commencement date; no six-month rolling period is assumed.",
        };
      const [y, m] = c.banking_commenced_on.split("-").map(Number);
      period = bounds(y, Math.floor((m - 1) / 3) * 3, 6);
      break;
    }
    default:
      return {
        status: "procedure_required",
        detail:
          "Obtain the licensee billing-cycle boundaries; a billing cycle is not assumed to be a calendar month.",
      };
  }
  return {
    ...period,
    status:
      c.assessment_date < period.start || c.assessment_date > period.end
        ? "outside_recorded_period"
        : "derived_pending_review",
    carry_forward: value.carry_forward,
    detail:
      "Period boundaries only. Check transitions and approvals; no energy settlement has been calculated.",
  };
}
function operation(field, value) {
  if (!value)
    return "No derived operation: establish the missing clause first.";
  switch (field) {
    case "eligibility":
      return value.banking_allowed === false
        ? "Banking is excluded for this selected case. Do not import another cohort’s bank or charge."
        : "Confirm the permission and agreement before opening a bank account.";
    case "interval":
      return `Reconcile meter data at ${value.minutes.join(" / ")}-minute intervals. ${value.rule?.replaceAll("_", " ") || "Use the specified accounting boundary."}`;
    case "accounting_basis":
      return value.ledger_equation
        ? `${value.ledger_equation.replaceAll("_", " ")}. Allocate withdrawals and lapses using ${value.allocation}; apply the stated closing limit afterwards.`
        : `Use ${(value.basis || value.responsibility).replaceAll("_", " ")}. ${value.excess_approved_capacity ? "Separate approved energy from inadvertent injection." : "Preserve the clause’s scheduled/actual distinction and accounting boundary."}`;
    case "losses":
      return `${value.formula ? `Delivered energy = ${value.formula.replaceAll("_", " ")}. ` : ""}Apply only the networks used and their evidenced denominator. Record already deducted losses so bank withdrawal is not charged twice.`;
    case "setoff_priority":
      return value.order
        ? value.order.map((s) => s.replaceAll("_", " ")).join(" → ") +
            (value.same_class
              ? `; same-class sources: ${value.same_class.replaceAll("_", " ")}.`
              : "")
        : "Confirm source-allocation priority before allocating multiple supplies.";
    case "banking_cycle":
      return `${value.type.replaceAll("_", " ")}; ${value.carry_forward ? "carry only within this defined period and its limits" : "no next-cycle credit"}. Billing and banking periods must be kept distinct.`;
    case "banking_charge":
      return value.type === "monetary"
        ? `Monetary charge = ${value.rate_inr_per_kwh} INR/kWh × the stated banked-energy base. Preserve the energy ledger; this is not an in-kind loss.`
        : value.deduction_timing === "before_withdrawal_once"
          ? `For newly eligible gross bank B, usable credit = B × (1 − ${value.rate_pct}/100). Deduct once; do not charge the opening carry-forward again.`
          : value.deduction_timing === "withdrawal_debit_plus_charge"
            ? `For usable withdrawal W, charge = W × ${value.rate_pct}/100; total bank debit = W + charge. Before other limits, gross bank B can serve at most B / (1 + ${value.rate_pct}/100).`
            : `${value.rate_pct}% × ${value.basis.replaceAll("_", " ")}. The final debit/credit formula is withheld until deduction timing and the exact denominator are confirmed.`;
    case "banking_limit":
      return value.formula
        ? `Limit = ${value.formula.replaceAll("_", " ")}; ${value.operation === "closing_carry_forward_limit" ? "apply to the monthly closing carry-forward, individually for each captive user" : "use its stated energy boundary"}.`
        : value.comparison === "minimum_entitlement"
          ? `Minimum banking entitlement ≥ ${value.percent}/100 × ${value.denominator.replaceAll("_", " ")}. This minimum does not define a maximum deposit cap.`
          : `Maximum permitted quantum ≤ ${value.percent}/100 × ${value.denominator.replaceAll("_", " ")}. Determine DISCOM consumption from the settled account, not total site load.`;
    case "transfer_rules":
      return "Classify each reading using the applicable tariff’s clock hours and season. Permit only the listed directional transfers and satisfy each condition.";
    case "surplus":
      return `Closing treatment: ${value.treatment.replaceAll("_", " ")}. Separate cap-excess energy, unused eligible bank, price eligibility and REC/RPO ownership.`;
    case "deviation":
      return "Maintain schedule-versus-actual deviations separately from bank balances, retained demand, standby, reactive energy, charges and taxes.";
    default:
      return "Reconcile base regulation, amendments, tariff directions, SLDC/licensee procedure, transitional agreements and later court orders. A later date alone does not resolve conflicts.";
  }
}

// Validate the structured values consumed by the trace and transfer table.
function validSettlementRuleValue(field, value) {
  const text = (item) => typeof item === "string" && item.trim().length > 0;
  const optionalText = (item) => item === undefined || text(item);
  const list = (items, validItem) =>
    Array.isArray(items) && items.every(validItem);
  const amount = (item) => Number.isFinite(item) && item >= 0;
  switch (field) {
    case "eligibility":
      return typeof value.banking_allowed === "boolean";
    case "interval":
      return (
        list(value.minutes, (item) => Number.isInteger(item) && item > 0) &&
        value.minutes.length > 0 &&
        optionalText(value.rule)
      );
    case "accounting_basis":
      return value.ledger_equation
        ? text(value.ledger_equation) && text(value.allocation)
        : text(value.basis || value.responsibility);
    case "losses":
      return optionalText(value.formula);
    case "setoff_priority":
      return (
        (value.order === undefined || list(value.order, text)) &&
        optionalText(value.same_class)
      );
    case "banking_cycle":
      return text(value.type) && typeof value.carry_forward === "boolean";
    case "banking_charge":
      return value.type === "monetary"
        ? amount(value.rate_inr_per_kwh)
        : text(value.type) && amount(value.rate_pct) && text(value.basis);
    case "banking_limit":
      return value.formula
        ? text(value.formula)
        : amount(value.percent) && text(value.denominator);
    case "transfer_rules": {
      const pair = (item) => text(item?.from_band) && text(item?.to_band);
      const season = (item) =>
        text(item?.rule) &&
        list(item.months, (month) => Number.isInteger(month) && month >= 1 && month <= 12);
      return (
        (value.pairs === undefined || list(value.pairs, pair)) &&
        (value.conditional_pairs === undefined ||
          list(value.conditional_pairs, (item) => pair(item) && text(item.condition))) &&
        (value.seasonal === undefined || list(value.seasonal, season)) &&
        (Array.isArray(value.pairs) || Array.isArray(value.seasonal))
      );
    }
    case "surplus":
      return text(value.treatment);
    default:
      return true;
  }
}
function settlementRulebook(store, input = {}) {
  const reference = getReference("settlement-rulebook");
  const library = store.library(),
    entities = directory(library);
  const { context: c, state, discom } = normalize(input, library, reference.as_of);
  const national = reference.jurisdictions.map((j) => ({
    id: j.id,
    name: entities.states.find((s) => s.id === j.id)?.name || j.name || j.id,
    authority: j.authority,
    typed_rules: reference.rules.filter((r) => r.state_id === j.id).length,
    clause_observations: j.observations.length,
    review_status: j.review_status,
    complete: false,
  }));
  const jurisdiction = reference.jurisdictions.find((j) => j.id === state.id) || {
    id: state.id,
    authority: state.authority,
    framework: "No framework recorded in this reference snapshot.",
    framework_checked_on: reference.as_of,
    official_registers: [],
    observations: [],
    review_status: "incomplete",
    commercial_use: false,
    remaining_research: "Locate and independently review the applicable instruments.",
  };
  const lossObservations = officialRecheck(
    state.id,
    c.discom_id,
    c.assessment_date,
    { includeInventory: false },
  )
    .loss_schedules.filter((r) => c.discom_id || !r.discom_ids.length)
    .map((r) => ({
      ...r,
      topic: "losses",
      finding: `Recorded allowance: ${r.network}, ${r.voltage_scope}, ${r.rate_percent}%, ${r.effective_from} to ${r.effective_until}. Establish the selected connection’s voltage, network route and denominator before applying it.`,
    }));
  const scoped = reference.rules
    .filter((r) => r.state_id === state.id)
    .map((r) => ({ ...r, selection: matches(r, c) }))
    .filter((r) => r.selection.match);
  const observations = jurisdiction.observations.filter(
    (p) =>
      (!p.discom_ids?.length ||
        (c.discom_id && p.discom_ids.includes(c.discom_id))) &&
      (!p.effective_from || p.effective_from <= c.assessment_date) &&
      (!p.effective_until || p.effective_until >= c.assessment_date),
  );
  const parameters = reference.fields.map((f) => {
    const rows = scoped.filter((r) => r.field === f.id),
      selected = rows.filter(
        (r) => !r.selection.missing.length && r.effective_from,
      ),
      conditional = rows.filter((r) => r.selection.missing.length),
      undated = rows.filter((r) => !r.effective_from);
    const values = new Set(selected.map((r) => JSON.stringify(r.value)));
    const extra = [
      ...observations.filter((p) => topicFields[p.topic] === f.id),
      ...(f.id === "losses" ? lossObservations : []),
    ];
    const uncertain = conditional.some(
      (r) => !values.has(JSON.stringify(r.value)),
    );
    const explicitConflict = selected.some((r) =>
      [
        "surplus_clause_conflict",
        "internal_period_wording_requires_reconciliation",
        "principal_rule_and_model_agreement_peak_restrictions_to_reconcile",
      ].includes(r.issue),
    );
    const status =
      values.size > 1 || explicitConflict
        ? "conflict"
        : uncertain
          ? "needs_context"
          : undated.length
            ? "commencement_unconfirmed"
            : values.size
              ? "extracted_pending_review"
              : conditional.length
                ? "needs_context"
                : extra.length
                  ? "clause_only"
                  : "requires_extraction";
    const value =
      status === "extracted_pending_review" ? selected[0].value : null;
    const refs = [
      ...selected.flatMap((r) => r.source_references),
      ...extra.flatMap((p) => p.source_references),
    ];
    const operationIssues =
      value?.type === "in_kind" &&
      !["before_withdrawal_once", "withdrawal_debit_plus_charge"].includes(
        value.deduction_timing,
      )
        ? ["deduction_timing_or_denominator_requires_procedure"]
        : [];
    return {
      ...f,
      status,
      value,
      display:
        status === "extracted_pending_review"
          ? selected
              .map((r) => r.display)
              .filter((s, i, a) => a.indexOf(s) === i)
              .join(" ")
          : status === "conflict"
            ? "Applicable extracts disagree; obtain a documented resolution."
            : status === "needs_context"
              ? "Select the missing connection/project details to distinguish the regulatory branches."
              : status === "commencement_unconfirmed"
                ? "The clause is extracted, but its operative commencement has not been established. The dated decision is withheld."
                : status === "clause_only"
                  ? "Selected narrative clauses are recorded; the combined operational definition remains unresolved."
                  : "No operational clause has been extracted for this selection.",
      operation: operation(f.id, value),
      rule_ids: value ? selected.map((r) => r.id) : [],
      missing_context: [
        ...new Set(conditional.flatMap((r) => r.selection.missing)),
      ],
      candidates: rows.map(({ selection, ...r }) => ({
        ...r,
        missing_context: selection.missing,
      })),
      source_references: [
        ...new Map(
          refs.map((r) => [`${r.url}:${r.page}:${r.clause}`, r]),
        ).values(),
      ],
      observations: extra,
      issues: [
        ...new Set([
          ...selected.map((r) => r.issue).filter(Boolean),
          ...operationIssues,
        ]),
      ],
    };
  });
  const prohibited =
    parameters.find((p) => p.id === "eligibility")?.value?.banking_allowed ===
    false;
  if (prohibited)
    for (const p of parameters.filter((p) => bankingFields.includes(p.id))) {
      p.status = "not_applicable";
      p.value = null;
      p.operation =
        "Banking is excluded for the selected case; no bank debit, credit, carry-forward or banking charge is inferred.";
      p.display = "Not applicable to this selected banking-prohibited case.";
    }
  const period = bankingPeriod(
    parameters.find((p) => p.id === "banking_cycle")?.value,
    c,
  );
  const missingContext = [
    ...new Set([
      ...parameters
        .filter((p) => p.status !== "not_applicable")
        .flatMap((p) => p.missing_context),
      ...(period?.missing_context || []),
    ]),
  ];
  const needed = parameters.filter(
    (p) => !["extracted_pending_review", "not_applicable"].includes(p.status),
  );
  const allRefs = parameters.flatMap((p) => [
    ...p.source_references,
    ...p.candidates.flatMap((r) => r.source_references),
  ]);
  const selectedSourceIds = new Set(
    allRefs.map((r) => r.source_id).filter(Boolean),
  );
  const sources = reference.sources.filter(
    (s) =>
      s.jurisdiction === "central" ||
      selectedSourceIds.has(s.id) ||
      s.jurisdiction === state.id,
  );
  const seen = new Set(sources.map((s) => s.url));
  for (const r of allRefs)
    if (!seen.has(r.url)) {
      seen.add(r.url);
      const registered = store.sources().find((s) => s.url === r.url);
      sources.push({
        id: `clause-${createHash("sha256").update(r.url).digest("hex").slice(0, 16)}`,
        title:
          r.title || registered?.title || "State / licensee clause reference",
        url: r.url,
        jurisdiction: state.id,
        checked_on: r.checked_on || jurisdiction.framework_checked_on,
        document_hash: r.sha256 || r.document_hash || null,
        review_status: "pending_independent_review",
        commercial_use: false,
        registered_source_id: registered?.id || null,
      });
    }
  const issues = [
    ...(c.assessment_date > reference.as_of
      ? [
          {
            code: "assessment_after_research_snapshot",
            detail: `Assessment ${c.assessment_date} is after the ${reference.as_of} source check. Recheck intervening regulations, orders and procedures before relying on this trace.`,
          },
        ]
      : []),
    ...missingContext.map((key) => ({
      code: "missing_context",
      field: key,
      detail: `Select ${key.replaceAll("_", " ")}.`,
    })),
    ...(period && !["derived_pending_review"].includes(period.status)
      ? [{ code: period.status, field: "banking_cycle", detail: period.detail }]
      : []),
    ...needed.map((p) => ({ code: p.status, field: p.id, detail: p.display })),
    ...parameters
      .filter((p) => p.status !== "not_applicable")
      .flatMap((p) =>
        p.issues.map((code) => ({
          code,
          field: p.id,
          detail: `${p.name}: ${code.replaceAll("_", " ")}.`,
        })),
      ),
    ...sources
      .filter((s) => s.commencement_status)
      .map((s) => ({
        code: "source_commencement_unconfirmed",
        source_id: s.id,
        detail: s.commencement_status,
      })),
    ...(parameters.find((p) => p.id === "transfer_rules")?.value
      ? [
          {
            code: "tariff_clock_bands_required",
            field: "transfer_rules",
            detail:
              "Obtain the applicable dated utility/category tariff clock hours and seasonal bands; a transfer direction does not supply a tariff price.",
          },
        ]
      : []),
    {
      code: "independent_review_pending",
      detail:
        "These extracts have not been independently approved. No production settlement policy is created.",
    },
    {
      code: "instrument_chain_pending",
      detail:
        "Confirm current licensee/SLDC procedures, applicable tariff orders, legacy agreements and later legal directions.",
    },
  ];
  const trace = parameters.map((p) => ({
    step: p.id,
    name: p.name,
    status: p.status,
    instruction: p.operation,
    rule_ids: p.rule_ids,
    source_references: p.source_references,
  }));
  const version = createHash("sha256")
    .update(
      JSON.stringify({
        snapshot: reference.as_of,
        context: c,
        rules: parameters.map((p) => ({
          id: p.id,
          status: p.status,
          rule_ids: p.rule_ids,
          value: p.value,
          operation: p.operation,
          candidates: p.candidates,
          issues: p.issues,
        })),
        period,
        blocking_issues: issues,
        fingerprints: sources.map((s) => s.document_hash),
      }),
    )
    .digest("hex");
  return {
    schema_version: 1,
    as_of: reference.as_of,
    context: {
      ...c,
      state_name: state.name,
      discom_name: discom?.name || null,
    },
    commercial_use: false,
    review_status: reference.review_status,
    scope_note: reference.scope_note,
    national_coverage: national,
    nationwide_complete: false,
    jurisdiction,
    parameters,
    decision_trace: trace,
    blocking_issues: issues,
    banking_prohibited: prohibited,
    banking_period: period,
    summary: {
      extracted_decisions: parameters.filter(
        (p) => p.status === "extracted_pending_review",
      ).length,
      not_applicable: parameters.filter((p) => p.status === "not_applicable")
        .length,
      unresolved_decisions: needed.length,
      conflicts: parameters.filter(
        (p) => p.status === "conflict" || p.issues.length,
      ).length,
      registered_jurisdictions: national.length,
      jurisdictions_with_typed_rules: national.filter((j) => j.typed_rules > 0)
        .length,
    },
    sources,
    central_references: reference.central_references,
    derived_logic_fingerprint: version,
    approved_calculation_policy: null,
    calculation_ready: false,
  };
}
module.exports = {
  settlementRulebook,
  matches,
  operation,
  bankingPeriod,
  validSettlementRuleValue,
};
