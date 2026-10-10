const { number, absent, round, AtlasError } = require("./validation");
const { values, requireResolution } = require("./resolver");
function rate(r, key, unit) {
  const c = values(requireResolution(r))[key];
  if (!c)
    throw new AtlasError(
      `Missing component: ${key}`,
      422,
      "requires_verification",
      [key],
    );
  if (unit && c.unit !== unit)
    throw new AtlasError(
      `${key} needs ${unit}; received ${c.unit}`,
      422,
      "unit_mismatch",
    );
  return number(c.value, key, undefined, {
    min: key.startsWith("tod") ? -10000 : 0,
  });
}
function lossFactor(r) {
  const tx = rate(r, "loss.transmission", "%"),
    wh = rate(r, "loss.wheeling", "%");
  if (tx >= 100 || wh >= 100)
    throw new AtlasError("Each loss must be below 100%");
  return (1 - tx / 100) * (1 - wh / 100);
}
function cost(component, basis) {
  if (!component)
    throw new AtlasError(
      "A required charge component is missing",
      422,
      "requires_verification",
    );
  const v = number(component.value, component.component_id);
  switch (component.unit) {
    case "INR/kWh": {
      const kwh = basis[component.basis] ?? basis.kwh;
      return v * number(kwh, `${component.component_id} charge basis`);
    }
    case "INR/MW/day":
      return (
        v *
        number(basis.capacity_mw, "reserved_capacity_mw") *
        number(basis.days, "operating_days")
      );
    case "INR/month":
      return v * number(basis.months, "billing_months");
    case "INR/day":
      return v * number(basis.days, "operating_days");
    default:
      throw new AtlasError(
        `Unsupported charge unit ${component.unit}`,
        422,
        "unit_mismatch",
      );
  }
}
function settlement(r, input) {
  requireResolution(r);
  const mode = input.settlement_mode || "no-banking";
  if (!["no-banking", "slot-banking"].includes(mode))
    throw new AtlasError("Choose no-banking or slot-banking");
  if (
    !Array.isArray(input.blocks) ||
    !input.blocks.length ||
    input.blocks.length > 35136
  )
    throw new AtlasError(
      "Supply chronological energy blocks",
      422,
      "missing_input",
      ["blocks"],
    );
  const factor = lossFactor(r),
    ppa = number(input.ppa_tariff, "ppa_tariff"),
    bankPct =
      mode === "slot-banking" ? rate(r, "banking.deduction", "%") / 100 : 0;
  if (factor <= 0 || factor > 1 || bankPct >= 1)
    throw new AtlasError(
      "Loss and banking factors must permit positive delivery",
    );
  const bankingPolicy = r.rules?.banking_policy;
  if (mode === "slot-banking" && !bankingPolicy)
    throw new AtlasError(
      "A reviewed banking policy is required",
      422,
      "requires_verification",
      ["banking_policy"],
    );
  if (
    mode === "slot-banking" &&
    (bankingPolicy.period !== "calendar-month" ||
      bankingPolicy.carry_forward !== false)
  )
    throw new AtlasError(
      "This engine supports monthly expiry without carry forward; review other regimes separately",
      422,
      "unsupported_policy",
    );
  const timeSlots = mode === "slot-banking" ? dispatch(r).blocks : [];
  const duration = number(input.block_minutes, "block_minutes", 15, {
    min: 1,
    max: 1440,
  });
  const bank = new Map(),
    blocks = [],
    seen = new Set();
  let previous = -Infinity,
    previousPeriod = null;
  const totals = {
    gross_kwh: 0,
    delivered_kwh: 0,
    loss_kwh: 0,
    load_kwh: 0,
    direct_kwh: 0,
    bank_withdrawal_kwh: 0,
    grid_kwh: 0,
    surplus_kwh: 0,
    bank_deduction_kwh: 0,
    bank_deposit_kwh: 0,
    expired_kwh: 0,
    grid_cost_inr: 0,
  };
  for (const [index, b] of input.blocks.entries()) {
    const timestamp = Date.parse(b.timestamp);
    if (
      !Number.isFinite(timestamp) ||
      !/[Zz]|[+-]\d{2}:\d{2}$/.test(b.timestamp)
    )
      throw new AtlasError("Each block needs a timestamp with a timezone");
    if (timestamp <= previous || seen.has(timestamp))
      throw new AtlasError("Blocks must have unique increasing timestamps");
    if ((timestamp + 330 * 60000) % (duration * 60000) !== 0)
      throw new AtlasError(
        "Blocks must start on a boundary of the selected resolution",
      );
    if (index && timestamp - previous !== duration * 60000)
      throw new AtlasError(
        "Blocks must be contiguous at the selected resolution",
      );
    previous = timestamp;
    seen.add(timestamp);
    const local = new Date(timestamp + 330 * 60000).toISOString(),
      day = local.slice(0, 10),
      period = local.slice(0, 7);
    if (day < r.effective_from || day > r.effective_until)
      throw new AtlasError("A block falls outside the selected package period");
    const gross = number(b.injection_kwh, "injection_kwh"),
      load = number(b.load_kwh, "load_kwh");
    const delivered = gross * factor,
      direct = Math.min(load, delivered),
      surplus = Math.max(0, delivered - direct),
      deficit = load - direct;
    if (mode === "slot-banking" && duration !== 15)
      throw new AtlasError("Slot banking requires 15-minute blocks");
    if (mode === "slot-banking" && b.settlement_period !== period)
      throw new AtlasError(
        "settlement_period must match the block calendar month in Asia/Kolkata",
      );
    if (
      mode === "slot-banking" &&
      timeSlots[
        Number(local.slice(11, 13)) * 4 +
          Math.floor(Number(local.slice(14, 16)) / 15)
      ].slot_name !== b.slot
    )
      throw new AtlasError("The block slot does not match its TOD time");
    if (
      mode === "slot-banking" &&
      previousPeriod &&
      previousPeriod !== period
    ) {
      totals.expired_kwh += [...bank.values()].reduce((a, v) => a + v, 0);
      bank.clear();
    }
    previousPeriod = period;
    const group = mode === "slot-banking" ? `${period}:${b.slot || ""}` : "";
    if (mode === "slot-banking" && (!b.slot || !b.settlement_period))
      throw new AtlasError("Banking blocks need slot and settlement_period");
    if (
      mode === "slot-banking" &&
      !bankingPolicy.allowed_slots?.includes(b.slot)
    )
      throw new AtlasError("The banking slot is outside the approved policy");
    // Inventory is chronological and isolated by period and slot. Future deposits cannot cover earlier deficits.
    const opening = bank.get(group) || 0,
      withdrawal = mode === "slot-banking" ? Math.min(opening, deficit) : 0;
    const deduction = surplus * bankPct,
      deposit = mode === "slot-banking" ? surplus - deduction : 0;
    if (mode === "slot-banking")
      bank.set(group, opening - withdrawal + deposit);
    const grid = deficit - withdrawal,
      gridRate = number(b.grid_rate_inr_kwh, "grid_rate_inr_kwh");
    const row = {
      index: index + 1,
      timestamp: b.timestamp,
      slot: b.slot || null,
      settlement_period: b.settlement_period || null,
      gross_kwh: gross,
      delivered_kwh: delivered,
      loss_kwh: gross - delivered,
      load_kwh: load,
      direct_kwh: direct,
      bank_withdrawal_kwh: withdrawal,
      grid_kwh: grid,
      surplus_kwh: mode === "no-banking" ? surplus : 0,
      bank_deduction_kwh: deduction,
      bank_deposit_kwh: deposit,
      grid_cost_inr: grid * gridRate,
    };
    for (const key of Object.keys(totals)) totals[key] += row[key] || 0;
    blocks.push(row);
  }
  totals.closing_bank_kwh = [...bank.values()].reduce((a, b) => a + b, 0);
  if (mode === "slot-banking" && input.close_period === true) {
    if (
      new Date(previous + (duration + 330) * 60000)
        .toISOString()
        .slice(0, 7) === previousPeriod
    )
      throw new AtlasError(
        "A calendar-month bank can only close at the end of its month",
      );
    totals.expired_kwh += totals.closing_bank_kwh;
    totals.closing_bank_kwh = 0;
  }
  const comp = values(r),
    months = number(input.billing_months, "billing_months", 1, { min: 0 }),
    days = number(input.operating_days, "operating_days", undefined, {
      min: 0,
    });
  const accepted = totals.direct_kwh + totals.bank_withdrawal_kwh;
  const paymentBasis = input.ppa_payment_basis;
  if (!["generated", "delivered", "accepted"].includes(paymentBasis))
    throw new AtlasError(
      "Specify generated, delivered or accepted PPA payment basis",
    );
  const billable = {
    generated: totals.gross_kwh,
    delivered: totals.delivered_kwh,
    accepted,
  }[paymentBasis];
  const chargeBasis = {
    accepted_energy: accepted,
    delivered: totals.delivered_kwh,
    injected_energy: totals.gross_kwh,
    capacity_mw: input.reserved_capacity_mw,
    days,
    months,
  };
  const oa = {};
  for (const key of [
    "wheeling",
    "transmission",
    "css",
    "as",
    "sldc",
    "scheduling",
  ])
    oa[key] = cost(comp[`oa.${key}`], chargeBasis);
  const surplusRate = number(
    input.authorized_surplus_rate,
    "authorized_surplus_rate",
    0,
  );
  if (surplusRate > 0 && !input.surplus_authorization)
    throw new AtlasError(
      "A surplus sale needs its approval or contract reference",
    );
  if (
    surplusRate > 0 &&
    r.status === "resolved" &&
    r.rules.banking_policy?.surplus_cashout_allowed !== true
  )
    throw new AtlasError(
      "This package does not approve a surplus cashout rule",
      422,
      "requires_verification",
    );
  const surplusCashout =
    (totals.surplus_kwh + totals.expired_kwh) * surplusRate;
  const total =
    billable * ppa +
    totals.grid_cost_inr +
    Object.values(oa).reduce((a, b) => a + b, 0) -
    surplusCashout;
  const residual = totals.load_kwh - accepted - totals.grid_kwh;
  const generationResidual =
    totals.delivered_kwh -
    totals.direct_kwh -
    totals.bank_deduction_kwh -
    totals.bank_withdrawal_kwh -
    totals.closing_bank_kwh -
    totals.expired_kwh -
    totals.surplus_kwh;
  if (Math.abs(generationResidual) > 1e-6 * Math.max(1, totals.delivered_kwh))
    throw new Error("Generation ledger failed to reconcile");
  if (Math.abs(residual) > 1e-6 * Math.max(1, totals.load_kwh))
    throw new Error("Energy ledger failed to reconcile");
  return {
    status: r.status,
    atlas_version: r.atlas_version,
    example_snapshot: r.example_snapshot,
    calculation_version: "2.0.0",
    settlement_mode: mode,
    warnings: [
      ...r.warnings,
      "Energy scenario only: utility block energy and the listed OA charges are included. Utility demand, taxes, standby and reactive charges require their own assessed definitions.",
    ],
    totals: Object.fromEntries(
      Object.entries(totals).map(([k, v]) => [k, round(v, 6)]),
    ),
    commercial: {
      ppa_payment_basis: paymentBasis,
      billable_ppa_kwh: round(billable, 6),
      ppa_inr: round(billable * ppa),
      utility_inr: round(totals.grid_cost_inr),
      oa_charges_inr: Object.fromEntries(
        Object.entries(oa).map(([k, v]) => [k, round(v)]),
      ),
      surplus_credit_inr: round(surplusCashout),
      total_inr: round(total),
      effective_inr_kwh: totals.load_kwh
        ? round(total / totals.load_kwh, 4)
        : null,
    },
    reconciliation_error_kwh: round(residual, 9),
    blocks,
  };
}
function bill(r, input) {
  const comp = values(requireResolution(r));
  const rules = input.billing_assumptions || r.rules.billing;
  if (!rules)
    throw new AtlasError(
      "Supply explicit billing assumptions for an example or publish reviewed billing definitions.",
      422,
      "requires_verification",
      ["billing_rules"],
    );
  if (r.status === "resolved" && input.billing_assumptions)
    throw new AtlasError(
      "Published calculations use the pinned billing rules; use example mode for assumptions",
    );
  const cd = number(input.contract_demand_kva, "contract_demand_kva"),
    md = number(input.recorded_md_kva, "recorded_md_kva");
  const kwh = number(input.billed_units_kwh, "billed_units_kwh");
  const demand = Math.max(
    md,
    (cd *
      number(rules.demand_floor_pct, "demand_floor_pct", undefined, {
        max: 100,
      })) /
      100,
    number(rules.minimum_demand_kva, "minimum_demand_kva"),
  );
  const excess = Math.max(0, md - cd),
    demandRate = rate(r, "tariff.demand", "INR/kVA/month");
  const demandCost =
    (demand - excess) * demandRate +
    excess *
      demandRate *
      number(rules.overdraw_multiplier, "overdraw_multiplier");
  let energyUnits = kwh;
  if (comp["tariff.energy"].unit === "INR/kVAh")
    energyUnits = number(input.billed_units_kvah, "billed_units_kvah");
  else if (comp["tariff.energy"].unit !== "INR/kWh")
    throw new AtlasError("Unsupported metered energy unit");
  let energy = energyUnits * rate(r, "tariff.energy");
  if (rules.tod_required) {
    if (rules.tod_energy_unit !== comp["tariff.energy"].unit)
      throw new AtlasError(
        "TOD adjustment units do not match the metered tariff",
        422,
        "unit_mismatch",
      );
    if (!Array.isArray(input.tod_units) || !input.tod_units.length)
      throw new AtlasError(
        "TOD metered units are required",
        422,
        "missing_input",
        ["tod_units"],
      );
    const sum = input.tod_units.reduce(
      (s, b) => s + number(b.units, "TOD units"),
      0,
    );
    if (Math.abs(sum - energyUnits) > 0.001)
      throw new AtlasError("TOD units do not sum to metered energy");
    energy += input.tod_units.reduce((s, b) => {
      const slot = r.rules.tod_slots.find((t) => t.slot_name === b.slot);
      if (!slot) throw new AtlasError("Unrecognised TOD slot");
      if (
        slot.unit &&
        slot.unit.replace("Rs/", "INR/") !== rules.tod_energy_unit
      )
        throw new AtlasError(
          "TOD slot unit does not match the metered energy unit",
          422,
          "unit_mismatch",
        );
      return (
        s +
        number(b.units, "TOD units") *
          number(slot.rate_delta, "TOD delta", undefined, { min: -10000 })
      );
    }, 0);
  }
  if (r.status === "resolved" && !absent(input.fac_rate))
    throw new AtlasError(
      "FAC overrides require example mode. Published bills use the period-specific package.",
    );
  const fac =
    kwh *
    (absent(input.fac_rate)
      ? rate(r, "tariff.fac", "INR/kWh")
      : number(input.fac_rate, "fac_rate"));
  let pfCost = 0;
  if (rules.pf_model && rules.pf_model !== "none") {
    const pf = number(input.pf, "pf", undefined, { min: 0.01, max: 1 });
    if (rules.pf_model !== "stepped-percent")
      throw new AtlasError(
        "Unsupported PF formula; review the calculation definition",
      );
    const incentive =
      Math.max(
        0,
        Math.floor(
          (pf -
            number(rules.pf_incentive_threshold, "PF incentive threshold")) *
            100 +
            1e-8,
        ),
      ) * number(rules.pf_rebate_per_point_pct, "PF rebate");
    const penalty =
      Math.max(
        0,
        Math.ceil(
          (number(rules.pf_penalty_threshold, "PF penalty threshold") - pf) *
            100 -
            1e-8,
        ),
      ) * number(rules.pf_penalty_per_point_pct, "PF penalty");
    pfCost =
      (energy *
        (penalty -
          Math.min(
            incentive,
            number(rules.pf_max_rebate_pct, "PF maximum rebate"),
          ))) /
      100;
  }
  const cess = comp["tariff.cess"] ? cost(comp["tariff.cess"], { kwh }) : 0;
  const dutyComp = comp["tariff.duty"];
  if (!dutyComp) throw new AtlasError("Missing duty definition");
  const fixed = comp["tariff.fixed"]
    ? cost(comp["tariff.fixed"], {
        months: number(input.billing_months, "billing_months", 1),
      })
    : 0;
  const bases = { energy, demand: demandCost, fac, pf: pfCost, cess, fixed };
  if (!Array.isArray(rules.duty_base))
    throw new AtlasError("Specify the duty assessable components");
  if (rules.duty_base.some((k) => !Object.hasOwn(bases, k)))
    throw new AtlasError("Unknown duty base component");
  const duty =
    dutyComp.unit === "%"
      ? (rules.duty_base.reduce((s, k) => s + bases[k], 0) *
          rate(r, "tariff.duty")) /
        100
      : dutyComp.unit === "INR/unit"
        ? kwh * rate(r, "tariff.duty")
        : (() => {
            throw new AtlasError("Unsupported duty unit");
          })();
  const lines = [...Object.entries(bases), ["duty", duty]].map(
    ([component_id, amount]) => ({ component_id, amount_inr: round(amount) }),
  );
  const total = round(lines.reduce((s, x) => s + x.amount_inr, 0)),
    billed = number(input.billed_amount_inr, "billed_amount_inr");
  return {
    status: r.status,
    atlas_version: r.atlas_version,
    example_snapshot: r.example_snapshot,
    calculation_version: "2.0.0",
    warnings: r.warnings,
    billing_demand_kva: demand,
    overdraw_kva: excess,
    lines,
    total_inr: total,
    billed_inr: billed,
    difference_inr: round(billed - total),
    difference_pct: total ? round(((billed - total) / total) * 100) : null,
  };
}
function captive(input) {
  const generation = number(
    input.annual_generation_mu,
    "annual_generation_mu",
    undefined,
    { min: 0.000001 },
  );
  if (!Array.isArray(input.captive_users) || !input.captive_users.length)
    throw new AtlasError("Add captive users");
  const users = input.captive_users.map((u) => ({
    name: String(u.name || "User"),
    equity: number(u.equity_share_pct, "equity_share_pct", undefined, {
      max: 100,
    }),
    consumption: number(u.annual_consumption_mu, "annual_consumption_mu"),
  }));
  const equity = users.reduce((s, u) => s + u.equity, 0),
    consumption = users.reduce((s, u) => s + u.consumption, 0);
  if (equity > 100 || consumption > generation + 1e-9)
    throw new AtlasError(
      "Equity cannot exceed 100% and consumption cannot exceed generation",
    );
  const thresholds = input.thresholds;
  if (!thresholds)
    throw new AtlasError(
      "Specify assessed thresholds and their source or explicitly selected scenario assumptions",
      422,
      "requires_verification",
      ["thresholds"],
    );
  const ownership = number(
      thresholds.equity_pct,
      "equity threshold",
      undefined,
      { max: 100 },
    ),
    draw = number(
      thresholds.consumption_pct,
      "consumption threshold",
      undefined,
      { max: 100 },
    ),
    tolerance = number(
      thresholds.proportionality_pct,
      "proportionality tolerance",
      undefined,
      { max: 100 },
    );
  const allocations = users.map((u) => {
    const es = equity ? u.equity / equity : 0,
      cs = consumption ? u.consumption / consumption : 0,
      deviation = es ? (Math.abs(cs - es) / es) * 100 : u.consumption ? 100 : 0;
    return {
      name: u.name,
      equity_share_spv_pct: u.equity,
      annual_consumption_mu: u.consumption,
      equity_share_of_captive_pool_pct: round(es * 100),
      consumption_share_of_captive_pct: round(cs * 100),
      proportionality_deviation_pct: round(deviation),
      is_proportional_compliant: deviation <= tolerance,
    };
  });
  const compliant =
    equity >= ownership &&
    consumption >= (generation * draw) / 100 &&
    allocations.every((u) => u.is_proportional_compliant);
  return {
    status: "scenario_assessment",
    legal_assessment_status: "requires_verification",
    regulatory_reference: {
      title: "Electricity (Amendment) Rules, 2026 — substituted Rule 3",
      url: "https://egazette.gov.in/WriteReadData/2026/270954.pdf",
      page: "6-9",
    },
    warnings: [
      "This checks the supplied numeric thresholds. Ownership continuity, entity-specific conditions and legal applicability require separate review.",
      "Rule 3 was substituted in March 2026, with specified provisions commencing 1 April 2026. This threshold scenario does not implement its group-entity rules, weighted ownership, individual consumption caps, ownership exception, storage or nodal verification. A proportionality tolerance result is not a current-law captive verdict.",
    ],
    plant_parameters: {
      annual_generation_mu: generation,
      min_captive_consumption_required_mu: (generation * draw) / 100,
      total_captive_consumption_scheduled_mu: consumption,
      consumption_compliance_ratio_pct: round((consumption / generation) * 100),
      is_consumption_compliant: consumption >= (generation * draw) / 100,
    },
    spv_equity_structure: {
      total_captive_equity_holding_pct: equity,
      statutory_captive_equity_threshold_pct: ownership,
      is_equity_compliant: equity >= ownership,
      developer_holding_pct: 100 - equity,
      user_equity_breakdown: allocations,
    },
    compliance_verdict: {
      status: compliant
        ? "ASSESSED_THRESHOLDS_MET"
        : "ASSESSED_THRESHOLDS_NOT_MET",
      is_equity_compliant: equity >= ownership,
      is_consumption_compliant: consumption >= (generation * draw) / 100,
      is_proportionality_compliant: allocations.every(
        (u) => u.is_proportional_compliant,
      ),
      css_exemption_guaranteed: false,
      additional_surcharge_exemption_guaranteed: false,
      action_note:
        "Numeric scenario assessment only. Review the complete applicable captive conditions before determining exemptions.",
    },
  };
}
function dispatch(r) {
  requireResolution(r);
  const slots = r.rules.tod_slots;
  if (!slots?.length)
    throw new AtlasError(
      "No TOD definition for this period",
      422,
      "requires_verification",
    );
  const minutes = (s) => {
    if (!/^\d{2}:\d{2}$/.test(s)) throw new AtlasError("Invalid TOD time");
    const [h, m] = s.split(":").map(Number);
    if (h > 24 || m > 59 || (h === 24 && m !== 0))
      throw new AtlasError("Invalid TOD time");
    return h * 60 + m;
  };
  const blocks = Array.from({ length: 96 }, (_, i) => {
    const start = i * 15,
      end = start + 15;
    const matches = slots.filter((s) => {
      const a = minutes(s.start_time),
        b = minutes(s.end_time);
      return a < b
        ? start >= a && end <= b
        : (start >= a && end <= 1440) || (start >= 0 && end <= b);
    });
    if (matches.length !== 1)
      throw new AtlasError(
        `TOD definitions overlap or leave a gap at block ${i + 1}`,
        422,
        "conflict",
      );
    const slot = matches[0],
      fmt = (n) =>
        `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
    return {
      block_index: i + 1,
      time_start: fmt(start),
      time_end: fmt(end),
      slot_name: slot.slot_name,
      slot_type: slot.type,
      tod_rate_delta_rs_kwh: slot.rate_delta,
      banking_drawal_allowed: slot.banking_drawal_allowed ?? null,
      dsm_tolerance_band_pct: r.rules.dsm?.numeric_tolerance_pct ?? null,
      loss_multiplier:
        values(r)["loss.transmission"] && values(r)["loss.wheeling"]
          ? 1 / lossFactor(r)
          : null,
    };
  });
  return {
    status: r.status,
    atlas_version: r.atlas_version,
    warnings: r.warnings,
    state: r.context.state_id,
    discom: r.context.discom_id,
    total_blocks: 96,
    time_resolution: "15 minutes",
    blocks,
  };
}
function change(input) {
  const units = number(input.annual_units_kwh, "annual_units_kwh"),
    css = number(input.delta_css, "delta_css", 0, { min: -1000 }),
    as = number(input.delta_as, "delta_as", 0, { min: -1000 }),
    wheeling = number(input.delta_wheeling, "delta_wheeling", 0, {
      min: -1000,
    }),
    retail = number(input.delta_base_tariff, "delta_base_tariff", 0, {
      min: -1000,
    });
  return {
    status: "scenario_assessment",
    annual_units_kwh: units,
    assumptions: { css, as, wheeling, retail },
    routes: Object.fromEntries(
      (
        input.route_factors || [
          { id: "third-party", css: 1, as: 1, wheeling: 1 },
        ]
      ).map((route) => {
        const key = String(route.id || "scenario");
        const shift =
          css *
            number(route.css, "CSS scenario factor", undefined, { max: 1 }) +
          as * number(route.as, "AS scenario factor", undefined, { max: 1 }) +
          wheeling *
            number(route.wheeling, "wheeling scenario factor", undefined, {
              max: 1,
            });
        return [
          key,
          {
            landed_cost_shift_rs_kwh: round(shift),
            net_savings_shift_rs_kwh: round(retail - shift),
            annual_delta_inr: round((retail - shift) * units),
          },
        ];
      }),
    ),
    warnings: [
      "Selected charge deltas apply to the supplied volume. Custom route factors, if supplied, are scenario assumptions; legal exemptions remain unassessed.",
    ],
  };
}
module.exports = {
  rate,
  lossFactor,
  cost,
  settlement,
  bill,
  captive,
  dispatch,
  change,
};
