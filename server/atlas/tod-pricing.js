const { AtlasError, date, number } = require("./validation");

const energyUnit = (unit) => String(unit || "").replace(/^Rs\//, "INR/");
function priceSlot(slot, baseRate, unit) {
  const base = number(baseRate, "Base energy rate"),
    meteredUnit = energyUnit(unit);
  if (!["INR/kWh", "INR/kVAh"].includes(meteredUnit))
    throw new AtlasError(
      "Choose kWh or kVAh for the energy tariff",
      422,
      "unit_mismatch",
    );
  const kind = slot.adjustment_type || "fixed";
  const value =
    kind === "absolute"
      ? null
      : number(slot.rate_delta, "ToD adjustment", undefined, {
          min: -100000,
          max: 100000,
        });
  let delta;
  if (kind === "percent") {
    if (slot.unit !== "%" || slot.basis !== "energy_charge")
      throw new AtlasError(
        "Percentage ToD needs % and the energy_charge basis",
      );
    if (value < -100)
      throw new AtlasError("A ToD rebate cannot exceed 100% of energy charge");
    delta = (base * value) / 100;
  } else if (kind === "fixed" || kind === "absolute") {
    if (energyUnit(slot.unit) !== meteredUnit)
      throw new AtlasError(
        "ToD adjustment and base tariff use different energy units",
        422,
        "unit_mismatch",
      );
    delta =
      kind === "absolute"
        ? number(slot.energy_rate, "ToD energy rate") - base
        : value;
  } else throw new AtlasError("Unsupported ToD adjustment type");
  let effective = base + delta;
  // A minimum energy rate is a rebate floor, never a reason to increase a base rate.
  if (slot.minimum_energy_rate !== undefined && delta < 0)
    effective = Math.max(
      effective,
      Math.min(base, number(slot.minimum_energy_rate, "Minimum energy rate")),
    );
  if (!Number.isFinite(effective) || effective < 0)
    throw new AtlasError(
      "ToD adjustment produces a negative or non-finite energy rate",
    );
  return {
    base_rate: base,
    adjustment_type: kind,
    declared_delta: value,
    delta_per_unit: effective - base,
    effective_rate: effective,
    unit: meteredUnit,
  };
}
function selectSlots(slots, assessmentDate) {
  if (!Array.isArray(slots) || !slots.length)
    throw new AtlasError(
      "No ToD schedule is recorded for this period",
      422,
      "requires_verification",
    );
  if (slots.some((s) => !s || typeof s !== "object" || Array.isArray(s)))
    throw new AtlasError("Each ToD slot must be an object");
  const seasonal = slots.some(
    (s) => s.months !== undefined || s.effective_from || s.effective_until,
  );
  if (assessmentDate) date(assessmentDate);
  if (seasonal && !assessmentDate)
    throw new AtlasError("A date is required for seasonal ToD pricing");
  for (const s of slots) {
    if (!s.slot_name || typeof s.slot_name !== "string")
      throw new AtlasError("Name each ToD slot");
    if (
      s.months !== undefined &&
      (!Array.isArray(s.months) ||
        !s.months.length ||
        new Set(s.months).size !== s.months.length ||
        s.months.some((m) => !Number.isInteger(m) || m < 1 || m > 12))
    )
      throw new AtlasError("ToD months must be unique calendar month numbers");
    if (s.effective_from) date(s.effective_from);
    if (s.effective_until) date(s.effective_until);
    if (
      s.effective_from &&
      s.effective_until &&
      s.effective_from > s.effective_until
    )
      throw new AtlasError("ToD slot end precedes its start");
  }
  const month = assessmentDate ? Number(assessmentDate.slice(5, 7)) : null;
  const selected = slots.filter(
    (s) =>
      (!s.months || s.months.includes(month)) &&
      (!s.effective_from || s.effective_from <= assessmentDate) &&
      (!s.effective_until || s.effective_until >= assessmentDate),
  );
  if (!selected.length)
    throw new AtlasError(
      "No ToD schedule is recorded for this date",
      422,
      "requires_verification",
    );
  if (new Set(selected.map((s) => s.slot_name)).size !== selected.length)
    throw new AtlasError(
      "Active ToD slot names must be unique",
      422,
      "conflict",
    );
  return selected;
}
function minutes(time, end = false) {
  if (typeof time !== "string" || !/^\d{2}:\d{2}$/.test(time))
    throw new AtlasError("Invalid ToD time");
  const [h, m] = time.split(":").map(Number);
  if (h > 24 || m > 59 || (h === 24 && (m !== 0 || !end)) || m % 15 !== 0)
    throw new AtlasError(
      "ToD times must use 15-minute boundaries within 00:00–24:00",
    );
  return h * 60 + m;
}
function daySlots(slots, day) {
  const selected = selectSlots(slots, day);
  const ranges = selected.map((s) => {
    const a = minutes(s.start_time),
      b = minutes(s.end_time, true);
    if (a === b)
      throw new AtlasError(
        "ToD slots need different start and end times; use 00:00–24:00 for all day",
      );
    return { s, a, b };
  });
  return Array.from({ length: 96 }, (_, i) => {
    const start = i * 15,
      end = start + 15;
    const matches = ranges.filter(({ a, b }) =>
      a < b
        ? start >= a && end <= b
        : (start >= a && end <= 1440) || (start >= 0 && end <= b),
    );
    if (matches.length !== 1)
      throw new AtlasError(
        `ToD definitions overlap or leave a gap at block ${i + 1}`,
        422,
        "conflict",
      );
    return matches[0].s;
  });
}
function assessTod(slots, input, assessmentDate) {
  const selected = [...new Set(daySlots(slots, assessmentDate))];
  const base = number(input.base_energy_rate, "Base energy rate"),
    unit = energyUnit(input.energy_unit);
  // Validate every active rate, even when its metered consumption is zero.
  const prices = new Map(
    selected.map((s) => [s.slot_name, priceSlot(s, base, unit)]),
  );
  if (!Array.isArray(input.tod_units) || !input.tod_units.length)
    throw new AtlasError("Enter metered units for each ToD slot");
  const seen = new Set();
  const lines = input.tod_units.map((b) => {
    if (!b || typeof b !== "object" || Array.isArray(b))
      throw new AtlasError("Each ToD reading must be an object");
    if (!prices.has(b.slot))
      throw new AtlasError("Unrecognised ToD slot for the selected date");
    if (seen.has(b.slot)) throw new AtlasError("Enter each ToD slot once");
    seen.add(b.slot);
    const units = number(b.units, "ToD metered units"),
      pricing = prices.get(b.slot);
    return {
      slot: b.slot,
      units,
      ...pricing,
      adjustment_inr: units * pricing.delta_per_unit,
      energy_inr: units * pricing.effective_rate,
    };
  });
  if (seen.size !== selected.length)
    throw new AtlasError(
      "Enter every active ToD slot, including zero consumption",
    );
  const sum = (key) => lines.reduce((n, l) => n + l[key], 0);
  return {
    energy_unit: unit,
    base_energy_rate: base,
    lines,
    metered_units: sum("units"),
    base_energy_inr: sum("units") * base,
    surcharge_inr: lines.reduce((n, l) => n + Math.max(0, l.adjustment_inr), 0),
    rebate_inr: lines.reduce((n, l) => n + Math.max(0, -l.adjustment_inr), 0),
    net_adjustment_inr: sum("adjustment_inr"),
    energy_inr: sum("energy_inr"),
  };
}
function validationDates(slots, from, until) {
  date(from);
  date(until);
  const days = new Set([from, until]);
  let cursor = new Date(`${from.slice(0, 7)}-01T00:00:00Z`);
  while (cursor.toISOString().slice(0, 10) <= until) {
    days.add(cursor.toISOString().slice(0, 10));
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  for (const s of slots || []) {
    if (s.effective_from) {
      date(s.effective_from);
      days.add(s.effective_from);
    }
    if (s.effective_until) {
      date(s.effective_until);
      days.add(s.effective_until);
      const next = new Date(`${s.effective_until}T00:00:00Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      days.add(next.toISOString().slice(0, 10));
    }
  }
  return [...days].filter((d) => d >= from && d <= until).sort();
}
module.exports = {
  energyUnit,
  priceSlot,
  selectSlots,
  daySlots,
  assessTod,
  validationDates,
};
