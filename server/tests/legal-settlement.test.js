const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { centralLaws } = require("../atlas/central-laws");
const { stateSettlement } = require("../atlas/state-settlement");
const { openAccessReview } = require("../atlas/open-access");
const { settlementScenario } = require("../atlas/energy-settlement");
const { createStore } = require("../atlas/store");
const { createApp } = require("../server");

function scenario(basis = "deposit") {
  return {
    state_id: "maharashtra",
    assessment_date: "2026-10-10",
    billing_month: "2026-10",
    mode: "banking",
    assumptions_acknowledged: true,
    banking: {
      period: "calendar-month",
      carry_forward: false,
      bands: ["off-peak", "peak"],
      transfer_pairs: [
        { from: "off-peak", to: "off-peak" },
        { from: "peak", to: "peak" },
      ],
      withdrawal_order: ["off-peak", "peak"],
      charge: { type: "in_kind", basis, rate_pct: 8 },
      cap: { type: "none" },
    },
    blocks: [
      {
        timestamp: "2026-10-10T12:00:00+05:30",
        band: "off-peak",
        delivered_kwh: 100,
        load_kwh: 20,
      },
      {
        timestamp: "2026-10-10T12:15:00+05:30",
        band: "off-peak",
        delivered_kwh: 0,
        load_kwh: 50,
      },
      {
        timestamp: "2026-10-10T12:30:00+05:30",
        band: "off-peak",
        delivered_kwh: 0,
        load_kwh: 20,
      },
    ],
  };
}
function balanced(r) {
  assert.ok(Math.abs(r.reconciliation.supply_residual_kwh) < 1e-7);
  assert.ok(Math.abs(r.reconciliation.load_residual_kwh) < 1e-7);
  const t = r.totals;
  assert.ok(
    Math.abs(
      t.delivered_kwh -
        t.direct_kwh -
        t.bank_withdrawal_kwh -
        t.bank_charge_kwh -
        t.unbanked_surplus_kwh -
        t.closing_bank_kwh -
        t.expired_kwh,
    ) < 1e-6,
  );
  assert.ok(
    Math.abs(t.load_kwh - t.direct_kwh - t.bank_withdrawal_kwh - t.grid_kwh) <
      1e-6,
  );
}

test("central law register distinguishes the Act, commencement, amendments and proposals without approving them", () => {
  const r = centralLaws();
  assert.equal(r.records.length, 32);
  assert.equal(r.summary.complete_consolidation, false);
  assert.equal(r.summary.independently_reviewed, 0);
  assert.equal(
    r.records.find((x) => x.id === "jan-vishwas-2026").effective_from,
    "2026-06-01",
  );
  const jan = r.records.find((x) => x.id === "jan-vishwas-2026");
  assert.deepEqual(
    jan.sections.map((s) => s.clause),
    ["139", "140", "141", "142", "146", "152"],
  );
  assert.ok(jan.sources[0].url.endsWith("271642.pdf"));
  assert.ok(
    r.records.every(
      (x) =>
        x.review_status === "pending_independent_review" &&
        x.commercial_use === false,
    ),
  );
  const drafts = centralLaws({ legal_status: "draft" });
  assert.ok(drafts.records.length >= 4);
  assert.ok(
    drafts.records.every(
      (x) => x.legal_status === "draft" && x.date_relation === "proposal_only",
    ),
  );
  assert.ok(centralLaws({ q: "banking" }).records.length);
  assert.ok(
    centralLaws({ topic: "metering" }).records.every(
      (x) => x.topic === "metering",
    ),
  );
  const historical = centralLaws({
    assessment_date: "2026-05-20",
    q: "Jan Vishwas",
  });
  assert.ok(
    historical.records.some((x) => x.date_relation === "later_commencement"),
  );
  for (const q of [
    { q: [] },
    { topic: "fake" },
    { legal_status: "approved" },
    { assessment_date: "2026-02-30" },
    { q: "x".repeat(301) },
  ])
    assert.throws(() => centralLaws(q));
  r.records[0].sections[0].summary = "changed";
  assert.notEqual(centralLaws().records[0].sections[0].summary, "changed");
});

test("all 36 jurisdictions keep settlement gaps explicit and never supply an automatic banking policy", (t) => {
  const store = createStore(":memory:");
  t.after(() => store.close());
  const r = openAccessReview(store);
  assert.equal(r.jurisdictions.length, 36);
  assert.equal(
    r.jurisdictions.filter((j) => j.energy_settlement.provisions.length).length,
    12,
  );
  for (const j of r.jurisdictions) {
    assert.equal(j.energy_settlement.checks.length, 11);
    assert.equal(j.energy_settlement.approved_calculation_policy, null);
    assert.equal(j.energy_settlement.complete, false);
    assert.equal(j.distribution_access.complete, false);
  }
  assert.ok(
    stateSettlement("sikkim").provisions.some((p) =>
      /conflict/i.test(p.finding),
    ),
  );
  assert.ok(
    stateSettlement("goa").provisions.some((p) => /drawal/i.test(p.finding)),
  );
  assert.equal(stateSettlement("rajasthan").provisions.length, 0);
  assert.ok(
    stateSettlement("punjab").provisions.some(
      (p) => p.topic === "banking_cycle" && /1 June to 31 May/.test(p.finding),
    ),
  );
  assert.ok(
    stateSettlement("gujarat").provisions.some(
      (p) => p.topic === "banking_charge" && /INR 1.00/.test(p.finding),
    ),
  );
  assert.throws(() => stateSettlement("unknown"));
  const a = stateSettlement("maharashtra");
  a.provisions[0].finding = "changed";
  assert.notEqual(
    stateSettlement("maharashtra").provisions[0].finding,
    "changed",
  );
});

test("no banking reconciles direct use, surplus and grid deficits without using later energy", () => {
  const input = scenario();
  input.mode = "no-banking";
  delete input.banking;
  const r = settlementScenario(input);
  assert.equal(r.totals.direct_kwh, 20);
  assert.equal(r.totals.unbanked_surplus_kwh, 80);
  assert.equal(r.totals.grid_kwh, 70);
  assert.equal(r.totals.closing_bank_kwh, 0);
  assert.equal(r.commercial_use, false);
  balanced(r);
});

test("deposit charge and both drawal denominators remain distinct and conserve energy", () => {
  const deposit = settlementScenario(scenario());
  assert.equal(deposit.totals.bank_charge_kwh, 6.4);
  assert.equal(deposit.totals.bank_withdrawal_kwh, 70);
  assert.equal(deposit.totals.closing_bank_kwh, 3.6);
  const gross = settlementScenario(scenario("withdrawal_gross"));
  const net = settlementScenario(scenario("withdrawal_net"));
  assert.ok(Math.abs(gross.totals.bank_debit_kwh - 70 / 0.92) < 1e-8);
  assert.equal(net.totals.bank_debit_kwh, 75.6);
  assert.equal(net.totals.bank_charge_kwh, 5.6);
  assert.equal(net.totals.closing_bank_kwh, 4.4);
  for (const r of [deposit, gross, net]) balanced(r);
});

test("insufficient banks limit usable drawal and leave the correct grid deficit", () => {
  for (const basis of ["deposit", "withdrawal_gross", "withdrawal_net"]) {
    const input = scenario(basis);
    input.blocks[1].load_kwh = 100;
    input.blocks[2].load_kwh = 0;
    const r = settlementScenario(input);
    balanced(r);
    const expected = basis === "withdrawal_net" ? 80 / 1.08 : 80 * 0.92;
    assert.ok(Math.abs(r.totals.bank_withdrawal_kwh - expected) < 1e-8);
    assert.ok(Math.abs(r.totals.grid_kwh - (100 - expected)) < 1e-8);
    assert.equal(r.totals.closing_bank_kwh, 0);
  }
});

test("directional banking permissions prevent off-peak energy covering peak load", () => {
  const input = scenario();
  input.blocks[1].band = "peak";
  input.blocks[2].band = "peak";
  input.banking.transfer_pairs.push({ from: "peak", to: "off-peak" });
  const r = settlementScenario(input);
  balanced(r);
  assert.equal(r.totals.grid_kwh, 70);
  assert.equal(r.totals.closing_bank_kwh, 73.6);
  input.blocks[0].band = "peak";
  input.blocks[1].band = "off-peak";
  input.blocks[2].band = "off-peak";
  const reverse = settlementScenario(input);
  balanced(reverse);
  assert.equal(reverse.totals.grid_kwh, 0);
  assert.equal(reverse.blocks[1].withdrawals[0].from, "peak");
});

test("withdrawals never retroactively cover deficits and respect declared source priority", () => {
  const input = scenario();
  input.blocks[0].load_kwh = 120;
  input.blocks[1].delivered_kwh = 100;
  input.blocks[1].load_kwh = 0;
  const r = settlementScenario(input);
  balanced(r);
  assert.equal(r.blocks[0].grid_kwh, 20);
  assert.equal(r.blocks[0].bank_withdrawal_kwh, 0);
  const priority = scenario();
  priority.banking.charge.rate_pct = 0;
  priority.blocks[0].band = "peak";
  priority.blocks[1].delivered_kwh = 60;
  priority.blocks[1].load_kwh = 50;
  priority.banking.transfer_pairs.push({ from: "peak", to: "off-peak" });
  const p = settlementScenario(priority);
  balanced(p);
  assert.deepEqual(
    p.blocks[2].withdrawals.map((w) => w.from),
    ["off-peak", "peak"],
  );
});

test("gross-deposit cap is cumulative, not replenished by earlier withdrawals", () => {
  const input = scenario();
  input.banking.cap = { type: "gross_deposit_kwh", value: 40 };
  input.blocks.push({
    timestamp: "2026-10-10T12:45:00+05:30",
    band: "off-peak",
    delivered_kwh: 100,
    load_kwh: 0,
  });
  const r = settlementScenario(input);
  balanced(r);
  assert.equal(r.totals.bank_gross_deposit_kwh, 40);
  assert.equal(r.totals.bank_charge_kwh, 3.2);
  assert.equal(r.totals.unbanked_surplus_kwh, 140);
  assert.equal(r.blocks[3].bank_deposit_kwh, 0);
  input.banking.cap.value = 0;
  assert.equal(settlementScenario(input).totals.bank_gross_deposit_kwh, 0);
});

test("expiry uses the Indian month boundary, retains ordinary closing balances and never assumes missing readings", () => {
  const input = scenario();
  input.blocks = [
    {
      timestamp: "2026-10-31T18:15:00Z",
      band: "off-peak",
      delivered_kwh: 100,
      load_kwh: 0,
    },
  ];
  const open = settlementScenario(input);
  assert.equal(open.totals.closing_bank_kwh, 92);
  input.close_period = true;
  const closed = settlementScenario(input);
  balanced(closed);
  assert.equal(closed.totals.expired_kwh, 92);
  assert.equal(closed.totals.closing_bank_kwh, 0);
  assert.equal(closed.closing_bank_by_band["off-peak"], 0);
  assert.ok(closed.warnings.some((w) => /partial month/.test(w)));
  input.blocks[0].timestamp = "2026-10-31T23:30:00+05:30";
  assert.throws(() => settlementScenario(input), /final 23:45/);
});

test("invalid readings, times, month boundaries and unsupported policy are rejected", () => {
  for (const mutate of [
    (x) => {
      x.assumptions_acknowledged = false;
    },
    (x) => {
      x.billing_month = "2026-09";
    },
    (x) => {
      x.blocks[0].delivered_kwh = true;
    },
    (x) => {
      delete x.blocks[0].load_kwh;
    },
    (x) => {
      x.blocks[0].load_kwh = -1;
    },
    (x) => {
      x.blocks[0].timestamp = "2026-10-10T24:00:00+05:30";
    },
    (x) => {
      x.blocks[0].timestamp = "2026-10-10T12:00:00+15:00";
    },
    (x) => {
      x.blocks[0].timestamp = "2026-02-30T12:00:00+05:30";
    },
    (x) => {
      x.blocks[0].timestamp = "2026-10-10T12:00:00";
    },
    (x) => {
      x.blocks[0].timestamp = "2026-10-10T12:01:00+05:30";
    },
    (x) => {
      x.blocks[1].timestamp = x.blocks[0].timestamp;
    },
    (x) => {
      x.blocks[0].timestamp = "2026-10-01T00:00:00+14:00";
    },
    (x) => {
      x.blocks[0].band = "normal";
    },
    (x) => {
      x.banking.carry_forward = true;
    },
    (x) => {
      x.banking.period = "annual";
    },
    (x) => {
      x.banking.charge.rate_pct = 100;
    },
    (x) => {
      x.banking.charge.basis = "unknown";
    },
    (x) => {
      x.banking.charge.type = "cash";
    },
    (x) => {
      x.banking.cap.type = "consumption_percent";
    },
    (x) => {
      x.banking.withdrawal_order = ["peak", "peak"];
    },
    (x) => {
      x.banking.transfer_pairs.push(x.banking.transfer_pairs[0]);
    },
    (x) => {
      x.blocks = [];
    },
    (x) => {
      x.blocks = [null];
    },
    (x) => {
      x.close_period = "false";
    },
  ]) {
    const input = scenario();
    mutate(input);
    assert.throws(() => settlementScenario(input));
  }
  const no = scenario();
  no.mode = "no-banking";
  assert.throws(() => settlementScenario(no));
});

test("month-long ledgers reconcile every charge basis with directional transfers and bounded caps", () => {
  for (const basis of ["deposit", "withdrawal_gross", "withdrawal_net"]) {
    const input = scenario(basis);
    input.banking.cap = { type: "gross_deposit_kwh", value: 5000 };
    input.banking.transfer_pairs.push({ from: "peak", to: "off-peak" });
    input.close_period = true;
    input.blocks = Array.from({ length: 31 * 96 }, (_, i) => ({
      timestamp: new Date(
        Date.parse("2026-10-01T00:00:00+05:30") + i * 900000,
      ).toISOString(),
      band: i % 96 < 64 ? "off-peak" : "peak",
      delivered_kwh: (i * 17) % 101,
      load_kwh: (i * 13) % 91,
    }));
    const original = structuredClone(input);
    const r = settlementScenario(input);
    balanced(r);
    assert.equal(r.blocks.length, 2976);
    assert.ok(r.totals.bank_gross_deposit_kwh <= 5000);
    assert.equal(r.totals.closing_bank_kwh, 0);
    assert.deepEqual(input, original);
    assert.ok(
      r.blocks.every((b) => b.grid_kwh >= 0 && b.unbanked_surplus_kwh >= 0),
    );
  }
});

test("legal and settlement APIs are documented read-only research with no publication side effects", async (t) => {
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
  const laws = await (
    await fetch(`${base}/central-laws?legal_status=draft`)
  ).json();
  assert.ok(laws.records.every((r) => r.legal_status === "draft"));
  assert.equal(
    (await fetch(`${base}/central-laws?assessment_date=2026-02-30`)).status,
    422,
  );
  const oa = await (
    await fetch(`${base}/open-access?state_id=maharashtra`)
  ).json();
  assert.ok(oa.jurisdictions[0].energy_settlement.provisions.length);
  const r = await fetch(`${base}/calculate/settlement-scenario`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(scenario()),
  });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).commercial_use, false);
  const invalid = await fetch(`${base}/calculate/settlement-scenario`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...scenario(), assumptions_acknowledged: false }),
  });
  assert.equal(invalid.status, 422);
  const api = await (await fetch(`${base}/openapi.json`)).json();
  assert.ok(api.paths["/central-laws"]);
  assert.ok(api.paths["/calculate/settlement-scenario"]);
  assert.equal(store.sources().length, 0);
  assert.equal(store.packages().length, 0);
});
