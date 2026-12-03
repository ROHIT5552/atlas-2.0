const { AtlasError, number, date, round } = require("./validation");
const { stateSettlement } = require("./state-settlement");

function object(value, name) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new AtlasError(`${name} must be an object`);
  return value;
}
const numeric = (v, n, options) => number(v, n, undefined, options);

function settlementScenario(input) {
  object(input, "Settlement input");
  const state = stateSettlement(input.state_id);
  const day = date(input.assessment_date);
  if (input.assumptions_acknowledged !== true)
    throw new AtlasError("Acknowledge the explicit settlement assumptions");
  if (!/^\d{4}-\d{2}$/.test(input.billing_month || ""))
    throw new AtlasError("billing_month must use YYYY-MM");
  date(`${input.billing_month}-01`, "billing_month");
  if (day.slice(0, 7) !== input.billing_month)
    throw new AtlasError("Assessment date must fall in the billing month");
  if (!["no-banking", "banking"].includes(input.mode))
    throw new AtlasError("Choose no-banking or banking");
  if (
    !Array.isArray(input.blocks) ||
    !input.blocks.length ||
    input.blocks.length > 3000
  )
    throw new AtlasError("Supply 1–3000 contiguous 15-minute energy blocks");
  if (
    input.close_period !== undefined &&
    typeof input.close_period !== "boolean"
  )
    throw new AtlasError("close_period must be true or false");
  let policy = null;
  if (input.mode === "banking") {
    policy = object(input.banking, "Banking policy");
    if (policy.period !== "calendar-month" || policy.carry_forward !== false)
      throw new AtlasError(
        "This illustration supports calendar-month expiry without carry-forward",
        422,
        "unsupported_policy",
      );
    if (
      !Array.isArray(policy.bands) ||
      !policy.bands.length ||
      policy.bands.length > 12 ||
      policy.bands.some(
        (b) => typeof b !== "string" || !b.trim() || b.length > 60,
      ) ||
      new Set(policy.bands).size !== policy.bands.length
    )
      throw new AtlasError("Declare 1–12 unique time bands");
    if (
      !Array.isArray(policy.transfer_pairs) ||
      !policy.transfer_pairs.length ||
      policy.transfer_pairs.length > 144
    )
      throw new AtlasError("Declare permitted banking transfer pairs");
    const seen = new Set();
    for (const p of policy.transfer_pairs) {
      object(p, "Transfer pair");
      if (
        !policy.bands.includes(p.from) ||
        !policy.bands.includes(p.to) ||
        seen.has(JSON.stringify([p.from, p.to]))
      )
        throw new AtlasError(
          "Banking transfers must name declared bands without duplicates",
        );
      seen.add(JSON.stringify([p.from, p.to]));
    }
    if (
      !Array.isArray(policy.withdrawal_order) ||
      policy.withdrawal_order.length !== policy.bands.length ||
      new Set(policy.withdrawal_order).size !== policy.bands.length ||
      policy.withdrawal_order.some((s) => !policy.bands.includes(s))
    )
      throw new AtlasError(
        "Declare the withdrawal priority of every band exactly once",
      );
    object(policy.charge, "Banking charge");
    if (
      !["deposit", "withdrawal_gross", "withdrawal_net"].includes(
        policy.charge.basis,
      )
    )
      throw new AtlasError(
        "Declare deposit, gross bank-debit or usable-withdrawal charge basis",
      );
    if (policy.charge.type !== "in_kind")
      throw new AtlasError(
        "This energy illustration supports in-kind charges only",
        422,
        "unsupported_policy",
      );
    numeric(policy.charge.rate_pct, "banking rate", { max: 99.999999 });
    object(policy.cap, "Banking cap");
    if (!["none", "gross_deposit_kwh"].includes(policy.cap.type))
      throw new AtlasError(
        "Declare no cap or an explicit gross-deposit kWh cap",
        422,
        "unsupported_policy",
      );
    if (policy.cap.type === "gross_deposit_kwh")
      numeric(policy.cap.value, "gross-deposit cap");
  } else if (input.banking !== undefined && input.banking !== null)
    throw new AtlasError("No-banking mode cannot include a banking policy");
  const bank = new Map(policy?.bands.map((b) => [b, 0]) || []),
    blocks = [];
  const totals = {
    delivered_kwh: 0,
    load_kwh: 0,
    direct_kwh: 0,
    bank_gross_deposit_kwh: 0,
    bank_deposit_kwh: 0,
    bank_debit_kwh: 0,
    bank_withdrawal_kwh: 0,
    bank_charge_kwh: 0,
    unbanked_surplus_kwh: 0,
    grid_kwh: 0,
    closing_bank_kwh: 0,
    expired_kwh: 0,
  };
  let previous = null;
  const pct = policy ? Number(policy.charge.rate_pct) / 100 : 0;
  const cap =
    policy?.cap.type === "gross_deposit_kwh"
      ? Number(policy.cap.value)
      : Infinity;
  for (const [index, raw] of input.blocks.entries()) {
    const b = object(raw, `Block ${index + 1}`);
    if (
      typeof b.timestamp !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::00(?:\.0{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(
        b.timestamp,
      )
    )
      throw new AtlasError(
        "Blocks need ISO timestamps with explicit timezone and no fractional minutes",
      );
    date(b.timestamp.slice(0, 10), "block date");
    const clock = b.timestamp.slice(11, 16).split(":").map(Number);
    const offset = b.timestamp.match(/[+-](\d{2}):(\d{2})$/);
    if (
      clock[0] > 23 ||
      clock[1] > 59 ||
      (offset &&
        (Number(offset[1]) > 14 ||
          Number(offset[2]) > 59 ||
          (Number(offset[1]) === 14 && Number(offset[2]) !== 0)))
    )
      throw new AtlasError(
        "Block timestamps must use valid clock and timezone offsets",
      );
    const timestamp = Date.parse(b.timestamp);
    if (
      !Number.isFinite(timestamp) ||
      (timestamp + 330 * 60000) % (15 * 60000) !== 0 ||
      (previous !== null && timestamp - previous !== 15 * 60000)
    )
      throw new AtlasError(
        "Blocks must be contiguous and start on 15-minute boundaries",
      );
    const local = new Date(timestamp + 330 * 60000).toISOString();
    if (local.slice(0, 7) !== input.billing_month)
      throw new AtlasError(
        "Every block must belong to the selected Indian calendar month",
      );
    previous = timestamp;
    const delivered = numeric(b.delivered_kwh, "Delivered kWh", { max: 1e12 }),
      load = numeric(b.load_kwh, "Load kWh", { max: 1e12 }),
      direct = Math.min(delivered, load),
      surplus = delivered - direct;
    let deficit = load - direct;
    const row = {
      index: index + 1,
      timestamp: b.timestamp,
      band: b.band || null,
      delivered_kwh: delivered,
      load_kwh: load,
      direct_kwh: direct,
      bank_gross_deposit_kwh: 0,
      bank_deposit_kwh: 0,
      bank_debit_kwh: 0,
      bank_withdrawal_kwh: 0,
      bank_charge_kwh: 0,
      unbanked_surplus_kwh: surplus,
      grid_kwh: 0,
      withdrawals: [],
    };
    if (policy) {
      if (!policy.bands.includes(b.band))
        throw new AtlasError("Each block must name a declared time band");
      // Chronological withdrawals only: later deposits never supply earlier load.
      for (const source of policy.withdrawal_order) {
        if (!deficit) break;
        if (
          !policy.transfer_pairs.some(
            (p) => p.from === source && p.to === b.band,
          )
        )
          continue;
        const opening = bank.get(source);
        const usableFactor =
          policy.charge.basis === "withdrawal_gross"
            ? 1 - pct
            : policy.charge.basis === "withdrawal_net"
              ? 1 / (1 + pct)
              : 1;
        const debit = Math.min(opening, deficit / usableFactor),
          usable = debit * usableFactor,
          charge = debit - usable;
        if (debit <= 0) continue;
        bank.set(source, Math.max(0, opening - debit));
        deficit = Math.max(0, deficit - usable);
        row.bank_debit_kwh += debit;
        row.bank_withdrawal_kwh += usable;
        row.bank_charge_kwh += charge;
        row.withdrawals.push({
          from: source,
          to: b.band,
          bank_debit_kwh: debit,
          usable_kwh: usable,
          charge_kwh: charge,
        });
      }
      const grossDeposit = Math.min(
        surplus,
        Math.max(0, cap - totals.bank_gross_deposit_kwh),
      );
      const depositCharge =
        policy.charge.basis === "deposit" ? grossDeposit * pct : 0;
      const netDeposit = grossDeposit - depositCharge;
      bank.set(b.band, bank.get(b.band) + netDeposit);
      row.bank_gross_deposit_kwh = grossDeposit;
      row.bank_deposit_kwh = netDeposit;
      row.bank_charge_kwh += depositCharge;
      row.unbanked_surplus_kwh = surplus - grossDeposit;
    }
    row.grid_kwh = deficit;
    for (const key of Object.keys(totals)) totals[key] += row[key] || 0;
    blocks.push(row);
  }
  totals.closing_bank_kwh = [...bank.values()].reduce((a, b) => a + b, 0);
  if (input.close_period === true) {
    if (
      new Date(previous + 345 * 60000).toISOString().slice(0, 7) ===
      input.billing_month
    )
      throw new AtlasError(
        "Close a monthly bank only after the final 23:45 block of that month",
      );
    totals.expired_kwh = totals.closing_bank_kwh;
    totals.closing_bank_kwh = 0;
  }
  const supplyResidual =
    totals.delivered_kwh -
    totals.direct_kwh -
    totals.bank_withdrawal_kwh -
    totals.bank_charge_kwh -
    totals.unbanked_surplus_kwh -
    totals.closing_bank_kwh -
    totals.expired_kwh;
  const loadResidual =
    totals.load_kwh -
    totals.direct_kwh -
    totals.bank_withdrawal_kwh -
    totals.grid_kwh;
  if (
    Math.abs(supplyResidual) > 1e-7 * Math.max(1, totals.delivered_kwh) ||
    Math.abs(loadResidual) > 1e-7 * Math.max(1, totals.load_kwh)
  )
    throw new Error("Settlement energy balance failed");
  return {
    status: "scenario_assessment",
    commercial_use: false,
    calculation_version: "1.0.0",
    state_id: input.state_id,
    assessment_date: day,
    billing_month: input.billing_month,
    mode: input.mode,
    assumptions: structuredClone({
      banking: policy,
      close_period: input.close_period === true,
      opening_bank_kwh: 0,
      block_minutes: 15,
      energy_boundary: "delivered_after_network_losses",
      setoff: "chronological_block",
      band_classification: "user_supplied",
    }),
    source_review_status: state.review_status,
    warnings: [
      "User assumptions only; no state policy is selected or approved automatically.",
      "Readings start with zero opening bank. Unprovided readings are not inferred; a partial month is not a complete utility settlement.",
      "Bands are supplied by the user; clock hours, dates, seasons and meter data have not been certified.",
      "Delivered energy must already include the applicable network losses. Monetary OA charges, utility demand/energy prices, DSM, taxes, reactive energy, standby and surplus compensation are outside this energy ledger.",
      "Any cap based on licensee consumption or generation must be converted to an independently assessed kWh cap. Gross-deposit caps, gross-withdrawal and net-withdrawal charge denominators are distinct assumptions.",
    ],
    totals: Object.fromEntries(
      Object.entries(totals).map(([k, v]) => [k, round(v, 9)]),
    ),
    reconciliation: {
      supply_residual_kwh: round(supplyResidual, 9),
      load_residual_kwh: round(loadResidual, 9),
    },
    closing_bank_by_band: Object.fromEntries(
      [...bank].map(([k, v]) => [k, input.close_period ? 0 : round(v, 9)]),
    ),
    blocks,
  };
}
module.exports = { settlementScenario };
