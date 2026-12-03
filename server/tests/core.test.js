const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createStore } = require("../atlas/store");
const { createService } = require("../atlas/service");
const { resolve } = require("../atlas/resolver");
const { number, context: normalize } = require("../atlas/validation");
const calc = require("../atlas/calculations");
const {
  fixtureStore,
  context,
  packageFixture,
  publish,
  settlementInput,
} = require("./fixtures");
function storeTest(name, fn) {
  test(name, async () => {
    const store = fixtureStore();
    try {
      await fn(store);
    } finally {
      store.close();
    }
  });
}

storeTest(
  "seed import has no verified examples or fabricated clickable document links",
  (s) => {
    for (const rows of Object.values(s.library()))
      for (const r of rows) {
        assert.equal(r.review_status, "example");
        assert.equal(r.verification_status, "Example data");
      }
    assert.ok(
      s.library().regulatoryDocuments.every((d) => d.download_url === null),
    );
    assert.equal(createService(s).coverage().published_packages, 0);
  },
);
storeTest(
  "exact Gujarat 11kV context selects Gujarat charge .22 and never MH 1.42",
  (s) => {
    const r = resolve(s, {
      ...context,
      state_id: "GJ",
      discom_id: "DGVCL",
      voltage_code: "11kv",
      voltage_level: undefined,
      mode: "example",
    });
    assert.equal(r.status, "example");
    assert.equal(r.context.voltage_level, "11 kV");
    assert.equal(r.oa.discom_id, "dgvcl");
    assert.equal(
      r.components.find((c) => c.component_id === "oa.wheeling").value,
      0.22,
    );
  },
);
storeTest("MSEDCL 11kV selects 8.2 rather than 33kV 7.85", (s) => {
  const r = resolve(s, { ...context, voltage_level: "11kV", mode: "example" });
  assert.equal(r.tariff.energy_charge, 8.2);
  assert.equal(r.tariff.voltage_level, "11 kV");
});
storeTest(
  "unsupported and conflicting entities never substitute a tariff",
  (s) => {
    for (const fields of [
      { state_id: "unknown" },
      { discom_id: "unknown" },
      { voltage_level: "999 kV" },
      { consumer_category_id: "unknown" },
      { assessment_date: "2040-04-01" },
    ]) {
      const r = resolve(s, { ...context, mode: "example", ...fields });
      assert.equal(r.status, "requires_verification");
      assert.equal(r.components.length, 0);
    }
    assert.equal(
      resolve(s, { ...context, state_id: "gujarat", mode: "example" }).status,
      "conflict",
    );
  },
);
storeTest(
  "production lookup cannot silently use an example or draft package",
  (s) => {
    const service = createService(s);
    assert.equal(resolve(s, context).status, "requires_verification");
    service.createPackage(packageFixture(s), "editor");
    assert.equal(resolve(s, context).status, "requires_verification");
  },
);
test("zero, numeric strings, dates and FY are parsed without truthiness substitution", () => {
  assert.equal(number("0", "energy", 100), 0);
  assert.equal(number("12.5", "energy"), 12.5);
  for (const v of ["NaN", Infinity, {}, true, -1])
    assert.throws(() => number(v, "energy"));
  assert.throws(() => normalize({ assessment_date: "2025-02-30" }));
  assert.throws(() =>
    normalize({ assessment_date: "2025-04-01", fy: "2024-25" }),
  );
  assert.equal(normalize({ fy: "FY 2025-26" }).assessment_date, "2025-04-01");
});
storeTest(
  "sources and packages require distinct reviewers and valid evidence",
  (s) => {
    const service = createService(s),
      p = packageFixture(s);
    assert.throws(
      () =>
        s.reviewSource(
          s.sources()[0].id,
          "editor",
          "I checked my own fixture values again.",
        ),
      /second person/,
    );
    const example = { ...p, review_status: "example" };
    assert.throws(() => service.createPackage(example, "editor"), /Example/);
    const draft = service.createPackage(p, "editor");
    assert.throws(
      () =>
        service.transition(
          draft.atlas_version,
          "reviewed",
          "editor",
          "I approve my own extraction again.",
        ),
      /second person/,
    );
    assert.throws(
      () =>
        service.transition(
          draft.atlas_version,
          "published",
          "publisher",
          "Publish without independent review.",
        ),
      /Cannot change/,
    );
  },
);
storeTest(
  "overlapping publication is rejected; pinned historical replay remains explicit",
  (s) => {
    const p = publish(s),
      service = createService(s),
      copy = service.createPackage(packageFixture(s), "editor");
    service.transition(
      copy.atlas_version,
      "reviewed",
      "reviewer",
      "Independently checked the replacement synthetic test fixture.",
    );
    assert.throws(
      () =>
        service.transition(
          copy.atlas_version,
          "published",
          "publisher",
          "Publish overlapping fixture for regression.",
        ),
      /overlapping/,
    );
    service.transition(
      p.atlas_version,
      "withdrawn",
      "publisher",
      "Withdraw this fixture in favor of a corrected test package.",
    );
    assert.equal(
      resolve(s, { ...context, atlas_version: p.atlas_version }).status,
      "requires_verification",
    );
    assert.equal(
      resolve(s, {
        ...context,
        atlas_version: p.atlas_version,
        historical_replay: true,
      }).status,
      "resolved",
    );
    assert.equal(
      resolve(s, {
        ...context,
        atlas_version: p.atlas_version,
        historical_replay: true,
        voltage_level: "11 kV",
      }).status,
      "conflict",
    );
  },
);
storeTest(
  "bill independently reconciles 2800 demand + 1000 energy + 100 FAC + 50 cess + 395 duty",
  (s) => {
    publish(s);
    const r = resolve(s, context),
      bill = calc.bill(r, {
        contract_demand_kva: "100",
        recorded_md_kva: "120",
        billed_units_kwh: "100",
        billed_amount_inr: "4345",
      });
    assert.equal(bill.total_inr, 4345);
    assert.equal(bill.difference_inr, 0);
    assert.equal(
      bill.lines.find((c) => c.component_id === "demand").amount_inr,
      2800,
    );
    const zero = calc.bill(r, {
      contract_demand_kva: 0,
      recorded_md_kva: 0,
      billed_units_kwh: 0,
      billed_amount_inr: 0,
    });
    assert.equal(zero.total_inr, 0);
    assert.equal(zero.difference_pct, null);
  },
);
storeTest(
  "kVAh cannot be guessed from kWh/PF and per-unit duty is never interpreted as percent",
  (s) => {
    const p = packageFixture(s);
    p.components.find((c) => c.component_id === "tariff.energy").unit =
      "INR/kVAh";
    p.rules.tod_slots.forEach((s) => {
      s.unit = "INR/kVAh";
    });
    p.components.find((c) => c.component_id === "tariff.duty").unit =
      "INR/unit";
    p.components.find((c) => c.component_id === "tariff.duty").basis =
      "metered_kwh";
    publish(s, p);
    const r = resolve(s, context);
    const inputs = {
      contract_demand_kva: 0,
      recorded_md_kva: 0,
      billed_units_kwh: 100,
      billed_amount_inr: 0,
    };
    assert.throws(() => calc.bill(r, inputs), /billed_units_kvah/);
    const b = calc.bill(r, { ...inputs, billed_units_kvah: 110 });
    assert.equal(
      b.lines.find((c) => c.component_id === "energy").amount_inr,
      1100,
    );
    assert.equal(
      b.lines.find((c) => c.component_id === "duty").amount_inr,
      1000,
    );
  },
);
storeTest(
  "monthly FAC applies only to its package period and cannot be overridden on published bills",
  (s) => {
    const p = packageFixture(s);
    p.effective_until = "2025-04-30";
    publish(s, p);
    assert.equal(
      resolve(s, { ...context, assessment_date: "2025-05-01" }).status,
      "requires_verification",
    );
    assert.throws(
      () =>
        calc.bill(resolve(s, context), {
          contract_demand_kva: 0,
          recorded_md_kva: 0,
          billed_units_kwh: 100,
          billed_amount_inr: 0,
          fac_rate: 0,
        }),
      /FAC overrides/,
    );
  },
);
storeTest(
  "chronological banking conserves 144 delivered, 137.8 accepted and 52.2 grid kWh",
  (s) => {
    publish(s);
    const r = calc.settlement(resolve(s, context), settlementInput());
    assert.equal(r.totals.delivered_kwh, 144);
    assert.ok(Math.abs(r.blocks[0].grid_kwh - 18) < 1e-9);
    assert.equal(r.totals.grid_kwh, 52.2);
    assert.equal(r.totals.bank_deduction_kwh, 6.2);
    assert.equal(r.reconciliation_error_kwh, 0);
    assert.equal(r.commercial.oa_charges_inr.wheeling, 288);
    assert.equal(r.commercial.total_inr, 1444.4);
    assert.ok(
      Math.abs(
        r.blocks.reduce((sum, b) => sum + b.grid_kwh, 0) - r.totals.grid_kwh,
      ) < 1e-9,
    );
  },
);
storeTest(
  "no-banking grid is 108 kWh and costs derive from the same blocks",
  (s) => {
    publish(s);
    const r = calc.settlement(resolve(s, context), {
      ...settlementInput(),
      settlement_mode: "no-banking",
    });
    assert.equal(r.totals.grid_kwh, 108);
    assert.equal(r.commercial.utility_inr, 864);
    assert.equal(r.commercial.total_inr, 1835);
  },
);
storeTest(
  "banking cannot cross a calendar month or use a forged TOD slot",
  (s) => {
    publish(s);
    const r = resolve(s, context),
      input = settlementInput();
    input.blocks = [
      {
        ...input.blocks[0],
        timestamp: "2025-04-30T23:45:00+05:30",
        injection_kwh: 100,
        load_kwh: 0,
      },
      {
        ...input.blocks[1],
        timestamp: "2025-05-01T00:00:00+05:30",
        injection_kwh: 0,
        load_kwh: 72,
        settlement_period: "2025-05",
      },
    ];
    const result = calc.settlement(r, input);
    assert.equal(result.totals.grid_kwh, 72);
    assert.equal(result.totals.expired_kwh, 64.8);
    input.blocks[0].slot = "Invented slot";
    assert.throws(() => calc.settlement(r, input), /slot/);
  },
);
storeTest(
  "missing blocks, gaps, NaN, negative energy and unauthorized surplus rates fail explicitly",
  (s) => {
    publish(s);
    const r = resolve(s, context),
      input = settlementInput();
    assert.throws(() => calc.settlement(r, { ...input, blocks: [] }));
    for (const fields of [
      { injection_kwh: -1 },
      { load_kwh: "NaN" },
      { timestamp: "2025-04-01T00:00:00" },
    ]) {
      const p = structuredClone(input);
      Object.assign(p.blocks[0], fields);
      assert.throws(() => calc.settlement(r, p));
    }
    assert.throws(
      () =>
        calc.settlement(r, {
          ...input,
          blocks: [input.blocks[0], input.blocks[2]],
        }),
      /contiguous/,
    );
    assert.throws(
      () => calc.settlement(r, { ...input, authorized_surplus_rate: 3 }),
      /approval/,
    );
  },
);
storeTest(
  "overnight and fractional TOD boundaries cover exactly 96 blocks, gaps stop dispatch",
  (s) => {
    const p = packageFixture(s);
    p.rules.tod_slots = [
      {
        ...p.rules.tod_slots[0],
        slot_name: "Night",
        start_time: "22:30",
        end_time: "06:15",
        rate_delta: -1,
      },
      {
        ...p.rules.tod_slots[0],
        slot_name: "Day",
        start_time: "06:15",
        end_time: "22:30",
        rate_delta: 0.5,
      },
    ];
    p.rules.banking_policy.allowed_slots = ["Night", "Day"];
    publish(s, p);
    const r = resolve(s, context),
      vector = calc.dispatch(r);
    assert.equal(vector.blocks.length, 96);
    assert.equal(vector.blocks[24].slot_name, "Night");
    assert.equal(vector.blocks[25].slot_name, "Day");
    assert.equal(vector.blocks[90].slot_name, "Night");
    r.rules.tod_slots[1].start_time = "06:30";
    assert.throws(() => calc.dispatch(r), /gap/);
  },
);
test("captive rejects impossible totals and reports numeric scope without promising exemptions", () => {
  const p = {
    annual_generation_mu: 100,
    captive_users: [
      { name: "A", equity_share_pct: 30, annual_consumption_mu: 60 },
    ],
    thresholds: {
      equity_pct: 26,
      consumption_pct: 51,
      proportionality_pct: 10,
    },
  };
  const r = calc.captive(p);
  assert.equal(r.compliance_verdict.status, "ASSESSED_THRESHOLDS_MET");
  assert.equal(r.compliance_verdict.css_exemption_guaranteed, false);
  assert.equal(r.legal_assessment_status, "requires_verification");
  assert.ok(r.warnings.some((w) => w.includes("Rule 3 was substituted")));
  assert.throws(() =>
    calc.captive({
      ...p,
      captive_users: [{ equity_share_pct: 101, annual_consumption_mu: 60 }],
    }),
  );
  assert.throws(() =>
    calc.captive({
      ...p,
      captive_users: [{ equity_share_pct: 30, annual_consumption_mu: 101 }],
    }),
  );
});
test("change numeric strings do not concatenate, and real annual volume controls the impact", () => {
  const a = calc.change({
    annual_units_kwh: "1000",
    delta_css: "0.2",
    delta_as: "0.3",
    delta_wheeling: "0",
    delta_base_tariff: "0.1",
  });
  assert.equal(a.routes["third-party"].landed_cost_shift_rs_kwh, 0.5);
  assert.equal(a.routes["third-party"].annual_delta_inr, -400);
  assert.equal(
    calc.change({ annual_units_kwh: "0", delta_css: 10 }).routes["third-party"]
      .annual_delta_inr,
    0,
  );
});
storeTest(
  "unsupported research questions never manufacture a regulatory answer",
  (s) => {
    const service = createService(s);
    assert.equal(
      service.assistant({ context, question: "What is the wheeling charge?" })
        .status,
      "requires_verification",
    );
    publish(s);
    const answer = service.assistant({
      context,
      question: "What is the wheeling charge?",
    });
    assert.equal(answer.status, "evidence_found");
    assert.ok(answer.citations.every((c) => c.page && c.clause && c.source));
    assert.equal(
      service.assistant({
        context,
        question: "Give a submarine licence conclusion",
      }).status,
      "requires_verification",
    );
  },
);
test("SQLite restart, optimistic edit, passport immutability and backup preserve published versions", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-regression-")),
    filename = path.join(dir, "atlas.sqlite"),
    backup = path.join(dir, "backup.sqlite");
  let s = fixtureStore(filename);
  try {
    const p = publish(s),
      service = createService(s),
      project = service.saveProject(
        { name: "Isolated regression", context },
        "editor",
      );
    const passport = service.savePassport(project.id, {}, "editor");
    const row = s.records("tariffs")[0];
    s.updateRecord(
      "tariffs",
      row.id,
      { energy_charge: 999 },
      "editor",
      row.revision,
    );
    assert.throws(
      () => s.updateRecord("tariffs", row.id, {}, "editor", row.revision),
      /changed/,
    );
    assert.equal(
      s
        .getPackage(p.atlas_version)
        .components.find((c) => c.component_id === "tariff.energy").value,
      10,
    );
    await s.backup(backup);
    s.close();
    s = createStore(filename);
    assert.equal(s.passports(project.id)[0].id, passport.id);
    assert.equal(s.getPackage(p.atlas_version).publication_status, "published");
    assert.ok(s.auditLogs().some((a) => a.action === "SAVE_PASSPORT"));
    const restored = createStore(backup);
    try {
      assert.deepEqual(restored.passports(project.id), s.passports(project.id));
    } finally {
      restored.close();
    }
  } finally {
    s.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

storeTest(
  "publication rejects generated components and unsupported billing units",
  (s) => {
    const service = createService(s),
      p = packageFixture(s);
    p.components[0].review_status = "example";
    assert.throws(
      () => service.createPackage(p, "editor"),
      /example components/,
    );
    delete p.components[0].review_status;
    p.components[0].unit = "%";
    assert.throws(() => service.createPackage(p, "editor"), /billing unit/);
  },
);
storeTest(
  "banking rejects unaligned timestamps and early month closure",
  (s) => {
    publish(s);
    const r = resolve(s, context),
      input = settlementInput();
    assert.throws(
      () => calc.settlement(r, { ...input, close_period: true }),
      /end of its month/,
    );
    input.blocks[0].timestamp = "2025-04-01T00:01:00+05:30";
    assert.throws(() => calc.settlement(r, input), /boundary/);
  },
);
storeTest(
  "PF rebate is a separate line and declared TOD units reconcile",
  (s) => {
    const p = packageFixture(s);
    Object.assign(p.rules.billing, {
      pf_model: "stepped-percent",
      pf_incentive_threshold: 0.95,
      pf_penalty_threshold: 0.9,
      pf_rebate_per_point_pct: 0.5,
      pf_penalty_per_point_pct: 1,
      pf_max_rebate_pct: 3.5,
      tod_required: true,
      tod_energy_unit: "INR/kWh",
    });
    publish(s, p);
    const r = resolve(s, context),
      inputs = {
        contract_demand_kva: 0,
        recorded_md_kva: 0,
        billed_units_kwh: 100,
        billed_amount_inr: 0,
        pf: 1,
        tod_units: [{ slot: "All day", units: 100 }],
      };
    const result = calc.bill(r, inputs);
    assert.equal(
      result.lines.find((l) => l.component_id === "energy").amount_inr,
      1000,
    );
    assert.equal(
      result.lines.find((l) => l.component_id === "pf").amount_inr,
      -25,
    );
    assert.equal(result.total_inr, 1240);
    inputs.tod_units[0].units = 90;
    assert.throws(() => calc.bill(r, inputs), /sum/);
  },
);
test("commercial scenarios never silently assign captive or green surcharge exemptions", () => {
  const r = calc.change({
    annual_units_kwh: 1000,
    delta_css: 1,
    delta_as: 2,
    delta_wheeling: 3,
  });
  assert.deepEqual(Object.keys(r.routes), ["third-party"]);
  assert.equal(r.routes["third-party"].landed_cost_shift_rs_kwh, 6);
  const custom = calc.change({
    annual_units_kwh: 1000,
    delta_css: 1,
    delta_as: 2,
    delta_wheeling: 3,
    route_factors: [{ id: "explicit-assumption", css: 0, as: 0, wheeling: 1 }],
  });
  assert.equal(
    custom.routes["explicit-assumption"].landed_cost_shift_rs_kwh,
    3,
  );
});
