const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { once } = require("node:events");
const { timeOfDayReview, illustrateTod } = require("../atlas/tod");
const {
  priceSlot,
  assessTod,
  daySlots,
  validationDates,
  selectSlots,
} = require("../atlas/tod-pricing");
const { createStore } = require("../atlas/store");
const { resolve, validatePackage } = require("../atlas/resolver");
const { bill, dispatch, settlement } = require("../atlas/calculations");
const { createApp } = require("../server");
const {
  context,
  packageFixture,
  publish,
  settlementInput,
} = require("./fixtures");

const slots = [
  {
    slot_name: "Normal",
    start_time: "06:00",
    end_time: "18:00",
    rate_delta: 0,
    unit: "%",
    adjustment_type: "percent",
    basis: "energy_charge",
  },
  {
    slot_name: "Peak",
    start_time: "18:00",
    end_time: "22:00",
    rate_delta: 20,
    unit: "%",
    adjustment_type: "percent",
    basis: "energy_charge",
  },
  {
    slot_name: "Rebate",
    start_time: "22:00",
    end_time: "06:00",
    rate_delta: -20,
    unit: "%",
    adjustment_type: "percent",
    basis: "energy_charge",
  },
];
const units = [
  { slot: "Normal", units: 50 },
  { slot: "Peak", units: 30 },
  { slot: "Rebate", units: 20 },
];
const illustration = (p, day = "2026-10-10", base = 10) => ({
  profile_id: p.profile_id,
  state_id: p.state_id,
  discom_id: p.discom_id,
  tariff_category_code: p.tariff_category_code,
  assessment_date: day,
  base_energy_rate: p.normal_energy_rate ?? base,
  energy_unit: p.energy_units[0],
  conditions_acknowledged: true,
  tod_units: selectSlots(p.slots, day).map((s) => ({
    slot: s.slot_name,
    units: 100,
  })),
});

test("percentage, fixed and absolute prices retain units, signs and rebate floors", () => {
  const r = assessTod(
    slots,
    { base_energy_rate: 10, energy_unit: "INR/kVAh", tod_units: units },
    "2026-10-10",
  );
  assert.equal(r.surcharge_inr, 60);
  assert.equal(r.rebate_inr, 40);
  assert.equal(r.net_adjustment_inr, 20);
  assert.equal(r.energy_inr, 1020);
  assert.equal(r.base_energy_inr + r.net_adjustment_inr, r.energy_inr);
  assert.equal(
    priceSlot(
      { rate_delta: -1, unit: "INR/kVAh", minimum_energy_rate: 5.5 },
      6,
      "INR/kVAh",
    ).effective_rate,
    5.5,
  );
  assert.equal(
    priceSlot(
      { rate_delta: -1, unit: "INR/kVAh", minimum_energy_rate: 5.5 },
      5,
      "INR/kVAh",
    ).effective_rate,
    5,
  );
  assert.equal(
    priceSlot(
      { adjustment_type: "absolute", energy_rate: 7.48, unit: "INR/kVAh" },
      5.75,
      "INR/kVAh",
    ).delta_per_unit,
    7.48 - 5.75,
  );
  for (const s of [
    { rate_delta: 1, unit: "INR/kWh" },
    { ...slots[0], basis: "whole_bill" },
    { ...slots[0], rate_delta: -101 },
    { rate_delta: -11, unit: "INR/kVAh" },
    { ...slots[0], adjustment_type: "unknown" },
  ])
    assert.throws(() => priceSlot(s, 10, "INR/kVAh"));
});
test("missing, duplicate, negative, non-numeric and unknown readings fail instead of defaulting to zero", () => {
  for (const readings of [
    [],
    units.slice(1),
    [...units, units[0]],
    [{ slot: "Other", units: 1 }],
    units.map((r, i) => (i ? r : { ...r, units: -1 })),
    units.map((r, i) => (i ? r : { ...r, units: true })),
    [null],
  ])
    assert.throws(() =>
      assessTod(
        slots,
        { base_energy_rate: 10, energy_unit: "INR/kWh", tod_units: readings },
        "2026-10-10",
      ),
    );
  for (const s of [
    [null],
    [{ ...slots[0], months: [13] }],
    [{ ...slots[0], months: [4, 4] }],
    [{ ...slots[0], start_time: "06:01" }],
    slots.slice(1),
    [...slots, { ...slots[0], slot_name: "Overlap" }],
  ])
    assert.throws(() => daySlots(s, "2026-10-10"));
});
test("overnight coverage and seasonal / mid-month transitions cover exactly 96 blocks", () => {
  assert.equal(daySlots(slots, "2026-10-10").length, 96);
  assert.equal(daySlots(slots, "2026-10-10")[0].slot_name, "Rebate");
  const pb = timeOfDayReview({
    state_id: "punjab",
    discom_id: "pspcl",
    tariff_category_code: "MS",
  }).profiles.find((p) => p.id === "pb-general");
  for (const [day, night, peak] of [
    ["2026-06-15", -0.5, 0],
    ["2026-06-16", 0, 2],
    ["2026-10-15", 0, 2],
    ["2026-10-16", -1, 0],
  ]) {
    const p = timeOfDayReview({
      state_id: "punjab",
      assessment_date: day,
    }).profiles.find((p) => p.profile_id === pb.profile_id);
    assert.equal(
      p.slots.find((s) => s.slot_name === "Night").rate_delta,
      night,
    );
    assert.equal(
      p.slots.find((s) => s.slot_name === "Evening").rate_delta,
      peak,
    );
    assert.equal(daySlots(p.slots, day).length, 96);
  }
  const mh = timeOfDayReview({
    state_id: "maharashtra",
    assessment_date: "2026-09-30",
  }).profiles[0];
  assert.equal(mh.slots.find((s) => s.slot_name === "Solar").rate_delta, -15);
  assert.equal(
    timeOfDayReview({
      state_id: "maharashtra",
      assessment_date: "2026-10-01",
    }).profiles[0].slots.find((s) => s.slot_name === "Solar").rate_delta,
    -25,
  );
  assert.throws(() => selectSlots([{ ...slots[0], months: [4] }]));
});
test("national register is complete as a register but never claims full category coverage or commercial approval", () => {
  const data = timeOfDayReview();
  assert.equal(data.jurisdictions.length, 36);
  assert.equal(data.summary.partially_extracted_states, 9);
  assert.equal(data.summary.nationwide_complete, false);
  assert.ok(
    data.profiles.every(
      (p) =>
        p.commercial_use === false &&
        p.source_references.every(
          (s) =>
            s.document_hash === null || /^[a-f\d]{64}$/.test(s.document_hash),
        ),
    ),
  );
  assert.equal(
    timeOfDayReview({ state_id: "odisha", assessment_date: "2026-06-30" })
      .profiles.length,
    0,
  );
  assert.ok(
    timeOfDayReview({ state_id: "odisha", assessment_date: "2026-07-01" })
      .profiles.length,
  );
  assert.equal(
    timeOfDayReview({ state_id: "chhattisgarh", assessment_date: "2026-06-30" })
      .profiles.length,
    0,
  );
  assert.equal(
    timeOfDayReview({
      state_id: "maharashtra",
      discom_id: "msedcl",
      tariff_category_code: "LT I(A)",
    }).profiles.length,
    0,
  );
  assert.equal(timeOfDayReview({ state_id: "tamil-nadu" }).profiles.length, 0);
  data.profiles[0].slots[0].rate_delta = 999;
  data.jurisdictions[0].name = "changed";
  assert.notEqual(timeOfDayReview().profiles[0].slots[0].rate_delta, 999);
  assert.notEqual(timeOfDayReview().jurisdictions[0].name, "changed");
  for (const q of [
    { state_id: [] },
    { state_id: "bad" },
    { discom_id: "msedcl" },
    { state_id: "gujarat", discom_id: "msedcl" },
    {
      state_id: "maharashtra",
      discom_id: "msedcl",
      tariff_category_code: "HTS",
    },
    { assessment_date: "2026-02-30" },
  ])
    assert.throws(() => timeOfDayReview(q));
});
test("HRECS monsoon zero is explicit and never propagates to another Karnataka licensee", () => {
  const monsoon = timeOfDayReview({
    state_id: "karnataka",
    discom_id: "hrecs",
    tariff_category_code: "HT-2(a)",
    assessment_date: "2026-11-30",
  }).profiles[0];
  assert.ok(monsoon.slots.every((s) => s.rate_delta === 0));
  const winter = timeOfDayReview({
    state_id: "karnataka",
    discom_id: "hrecs",
    tariff_category_code: "HT-2(a)",
    assessment_date: "2026-12-01",
  }).profiles[0];
  assert.equal(
    winter.slots.find((s) => s.slot_name === "Morning peak").rate_delta,
    1,
  );
  assert.equal(
    winter.slots.find((s) => s.slot_name === "Night").rate_delta,
    -1,
  );
  assert.throws(
    () => timeOfDayReview({ state_id: "karnataka", discom_id: "bescom" }),
    /no extracted ToD schedule/,
  );
});
test("every research profile covers its declared seasons and prices all recorded units without a national fallback", () => {
  for (const g of require("../reference/tod-review-2026-10-10.json").groups) {
    for (const day of validationDates(
      g.slots,
      g.effective_from,
      g.effective_until,
    )) {
      assert.equal(daySlots(g.slots, day).length, 96, `${g.id} on ${day}`);
      for (const unit of g.energy_units)
        for (const s of selectSlots(g.slots, day))
          assert.ok(
            priceSlot(s, g.normal_energy_rate ?? 10, unit).effective_rate >= 0,
          );
    }
  }
});
test("illustrations pin exact licensee, category, date, variant and meter unit with no publication side effects", () => {
  const p = timeOfDayReview({ state_id: "uttarakhand" }).profiles.find(
    (p) => p.id === "uk-lt",
  );
  const input = illustration(p);
  const r = illustrateTod(input);
  assert.equal(r.commercial_use, false);
  assert.equal(r.status, "scenario_assessment");
  assert.ok(r.surcharge_inr > 0);
  assert.ok(r.rebate_inr > 0);
  for (const bad of [
    { state_id: "goa" },
    { discom_id: "jbvnl" },
    { tariff_category_code: "HT-IND" },
    { assessment_date: "2027-04-01" },
    { energy_unit: "INR/kWh" },
    { base_energy_rate: 10 },
    { conditions_acknowledged: false },
    { tod_units: [] },
    { assessment_date: "2026-02-30" },
  ])
    assert.throws(() => illustrateTod({ ...input, ...bad }));
  const pb = timeOfDayReview({
    state_id: "punjab",
    assessment_date: "2026-10-16",
  }).profiles.find((p) => p.id === "pb-general");
  const b = illustration(pb, "2026-10-16", 6);
  const rebate = illustrateTod(b);
  assert.equal(
    rebate.lines.find((l) => l.slot === "Night").effective_rate,
    5.5,
  );
  assert.equal(rebate.rebate_inr, 50);
});
test("reviewed ToD billing and dispatch use the same signed percentage pricing without double counting", () => {
  const store = createStore(":memory:");
  try {
    const p = packageFixture(store);
    p.rules.tod_slots = slots.map((s) => ({
      ...s,
      source_references: p.rules.tod_slots[0].source_references,
    }));
    p.rules.billing.tod_required = true;
    p.rules.billing.tod_energy_unit = "INR/kWh";
    publish(store, p);
    const resolved = resolve(store, context);
    const r = bill(resolved, {
      contract_demand_kva: 10,
      recorded_md_kva: 10,
      billed_units_kwh: 100,
      billed_amount_inr: 0,
      tod_units: units,
    });
    assert.equal(r.tod.net_adjustment_inr, 20);
    assert.equal(
      r.lines.find((l) => l.component_id === "energy").amount_inr,
      1020,
    );
    assert.equal(dispatch(resolved).blocks[0].tod_rate_delta, -2);
    assert.throws(() =>
      bill(resolved, {
        contract_demand_kva: 10,
        recorded_md_kva: 10,
        billed_units_kwh: 101,
        billed_amount_inr: 0,
        tod_units: units,
      }),
    );
  } finally {
    store.close();
  }
});
test("banking uses each block date across a mid-month ToD change", () => {
  const store = createStore(":memory:");
  try {
    const p = packageFixture(store),
      template = p.rules.tod_slots[0];
    p.rules.tod_slots = [
      { ...template, slot_name: "Before", effective_until: "2025-04-15" },
      { ...template, slot_name: "After", effective_from: "2025-04-16" },
    ];
    p.rules.banking_policy.allowed_slots = ["Before", "After"];
    publish(store, p);
    const blocks = Array.from({ length: 192 }, (_, i) => ({
      timestamp: new Date(
        Date.parse("2025-04-15T00:00:00+05:30") + i * 15 * 60000,
      ).toISOString(),
      injection_kwh: 1,
      load_kwh: 1,
      grid_rate_inr_kwh: 8,
      slot: i < 96 ? "Before" : "After",
      settlement_period: "2025-04",
    }));
    const input = { ...settlementInput(), blocks, operating_days: 2 };
    assert.equal(
      settlement(resolve(store, context), input).blocks[96].slot,
      "After",
    );
    const forged = structuredClone(input);
    forged.blocks[96].slot = "Before";
    assert.throws(
      () => settlement(resolve(store, context), forged),
      /does not match its TOD time/,
    );
  } finally {
    store.close();
  }
});
test("publication rejects unsupported zero bands, unit mismatch and hidden seasonal coverage gaps", () => {
  const store = createStore(":memory:");
  try {
    const zero = packageFixture(store);
    delete zero.rules.tod_slots[0].source_references;
    assert.throws(() => validatePackage(zero, store), /source references/);
    const wrong = packageFixture(store);
    wrong.rules.tod_slots[0].unit = "INR/kVAh";
    assert.throws(
      () => validatePackage(wrong, store),
      /different energy units/,
    );
    const seasonal = packageFixture(store);
    seasonal.rules.tod_slots[0].months = [4, 5, 6, 7, 8, 9];
    assert.throws(() => validatePackage(seasonal, store), /No ToD schedule/);
    const mid = packageFixture(store);
    mid.rules.tod_slots = [
      { ...mid.rules.tod_slots[0], effective_until: "2025-06-15" },
      { ...mid.rules.tod_slots[0], effective_from: "2025-06-17" },
    ];
    assert.throws(() => validatePackage(mid, store), /No ToD schedule/);
  } finally {
    store.close();
  }
});
test("synthetic ToD examples have exact voltage and consistent units with full-day coverage", () => {
  const store = createStore(":memory:");
  try {
    for (const p of store.library().todProfiles) {
      assert.equal(p.voltage_level, "33 kV");
      assert.ok(p.slots.every((s) => s.unit === "Rs/kVAh"));
      assert.equal(daySlots(p.slots, "2025-04-01").length, 96);
    }
    assert.equal(
      resolve(store, { ...context, mode: "example" }).rules.tod_slots.length,
      5,
    );
    assert.equal(
      resolve(store, { ...context, voltage_level: "11 kV", mode: "example" })
        .rules.tod_slots.length,
      0,
    );
    assert.ok(
      store
        .library()
        .tariffs.filter((t) => t.tariff_category_code !== "HT-IND")
        .every((t) => t.tod_applicable === null),
    );
  } finally {
    store.close();
  }
});
test("migration corrects only untouched generated ToD / tariff records and preserves edits and packages", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-tod-")),
    filename = path.join(dir, "test.sqlite");
  let store;
  try {
    store = createStore(filename);
    const rows = store.library().todProfiles.slice(0, 2);
    store.sql.prepare("DELETE FROM migrations WHERE version=5").run();
    rows.forEach((r, i) =>
      store.sql
        .prepare(
          "UPDATE records SET payload=?,revision=? WHERE kind=? AND id=?",
        )
        .run(
          JSON.stringify({
            ...r,
            voltage_level: null,
            slots: r.slots.map((s) => ({ ...s, unit: "Rs/kWh" })),
          }),
          i + 1,
          "todProfiles",
          r.id,
        ),
    );
    const p = publish(store);
    store.close();
    store = createStore(filename);
    assert.equal(
      store.library().todProfiles.find((p) => p.id === rows[0].id)
        .voltage_level,
      "33 kV",
    );
    assert.equal(
      store.library().todProfiles.find((p) => p.id === rows[1].id)
        .voltage_level,
      null,
    );
    assert.equal(
      store.getPackage(p.atlas_version).publication_status,
      "published",
    );
    assert.ok(
      store.sql.prepare("SELECT 1 FROM migrations WHERE version=5").get(),
    );
    const count = store.sql
      .prepare(
        "SELECT count(*) AS n FROM audit WHERE action='CORRECT_GENERATED_TOD_EXAMPLES'",
      )
      .get().n;
    store.close();
    store = createStore(filename);
    assert.equal(
      store.sql
        .prepare(
          "SELECT count(*) AS n FROM audit WHERE action='CORRECT_GENERATED_TOD_EXAMPLES'",
        )
        .get().n,
      count,
    );
  } finally {
    store?.close();
    assert.equal(path.dirname(path.resolve(dir)), path.resolve(os.tmpdir()));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test("ToD research and illustration endpoints are public, documented and leave evidence unapproved", async (t) => {
  const store = createStore(":memory:");
  const app = createApp(store, {
    config: { ...require("../platform/config").readConfig({}), logging: false },
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    store.close();
  });
  const base = `http://127.0.0.1:${server.address().port}/api/v2/atlas`;
  const data = await (await fetch(`${base}/tod?state_id=punjab`)).json();
  assert.equal(data.summary.total_jurisdictions, 36);
  const res = await fetch(`${base}/tod/illustrate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(illustration(data.profiles[0])),
  });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).commercial_use, false);
  assert.equal(
    (await fetch(`${base}/tod?state_id=punjab&discom_id=msedcl`)).status,
    404,
  );
  const api = await (await fetch(`${base}/openapi.json`)).json();
  assert.ok(api.paths["/tod"]);
  assert.ok(api.paths["/tod/illustrate"]);
  assert.equal(store.sources().length, 0);
  assert.equal(store.packages().length, 0);
});
