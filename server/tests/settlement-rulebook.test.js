const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { createStore } = require("../atlas/store");
const { createApp } = require("../server");
const {
  settlementRulebook,
  bankingPeriod,
} = require("../atlas/settlement-rulebook");
const {
  importSettlementRulebook,
} = require("../atlas/import-settlement-rulebook");
const { referenceIntegrity, REFERENCES } = require("../atlas/data-quality");
const snapshot = require("../reference/settlement-rulebook-review-2026-10-19.json");
function setup(t) {
  const s = createStore(":memory:");
  t.after(() => s.close());
  return s;
}
function rulebook(s, state_id, other = {}) {
  return settlementRulebook(s, {
    state_id,
    assessment_date: "2026-10-19",
    power_type: "green",
    procurement_type: "third-party",
    route: "intra_state",
    ...other,
  });
}
function field(r, id) {
  return r.parameters.find((p) => p.id === id);
}

test("all 36 jurisdictions expose a trace and explicit gaps without manufacturing approved settlement", (t) => {
  const s = setup(t);
  for (const j of snapshot.jurisdictions) {
    const r = rulebook(s, j.id);
    assert.equal(r.parameters.length, 12);
    assert.equal(r.decision_trace.length, 12);
    assert.equal(r.national_coverage.length, 36);
    assert.equal(r.calculation_ready, false);
    assert.equal(r.approved_calculation_policy, null);
    assert.equal(r.commercial_use, false);
    assert.equal(r.nationwide_complete, false);
    assert.ok(
      r.blocking_issues.some((i) => i.code === "independent_review_pending"),
    );
    assert.ok(
      r.blocking_issues.some((i) => i.code === "instrument_chain_pending"),
    );
  }
  assert.equal(s.sources().length, 0);
  assert.equal(s.packages().length, 0);
});
test("Tamil Nadu third-party prohibition never creates a bank or charges, and a later Gazette is excluded historically", (t) => {
  const s = setup(t),
    r = rulebook(s, "tamil-nadu");
  assert.equal(r.banking_prohibited, true);
  for (const id of [
    "banking_cycle",
    "banking_charge",
    "banking_limit",
    "transfer_rules",
    "surplus",
  ]) {
    assert.equal(field(r, id).status, "not_applicable");
    assert.equal(field(r, id).value, null);
  }
  const past = rulebook(s, "tamil-nadu", { assessment_date: "2025-04-01" });
  assert.equal(past.banking_prohibited, false);
  assert.equal(field(past, "eligibility").value, null);
  assert.equal(field(past, "interval").value, null);
});
test("Tamil Nadu captive wind needs its actual commissioning cohort and never borrows solar or legacy rates", (t) => {
  const s = setup(t),
    c = { procurement_type: "captive", technology: "wind" };
  assert.equal(
    field(rulebook(s, "tamil-nadu", c), "banking_charge").status,
    "needs_context",
  );
  const old = rulebook(s, "tamil-nadu", {
      ...c,
      commissioned_on: "2018-03-31",
    }),
    current = rulebook(s, "tamil-nadu", {
      ...c,
      commissioned_on: "2018-04-01",
    });
  assert.equal(field(old, "banking_charge").value.rate_pct, 14);
  assert.equal(field(old, "banking_cycle").value.type, "financial_year");
  assert.equal(field(current, "banking_charge").value.rate_pct, 8);
  assert.equal(field(current, "banking_cycle").value.type, "calendar_month");
  assert.equal(
    field(
      rulebook(s, "tamil-nadu", {
        procurement_type: "captive",
        technology: "other_RE",
      }),
      "banking_charge",
    ).value,
    null,
  );
  const tata = rulebook(s, "maharashtra", { discom_id: "tata-power-mumbai" });
  assert.ok(
    field(tata, "losses").observations.some((o) => o.rate_percent === 3.26),
  );
  assert.ok(
    field(tata, "losses").observations.every(
      (o) => !o.discom_ids?.includes("msedcl"),
    ),
  );
  assert.equal(field(tata, "losses").value, null);
});
test("Rajasthan branches on 100% and 200% contract-demand boundaries and excludes third-party/behind-meter banking", (t) => {
  const s = setup(t),
    c = { procurement_type: "captive", installation: "grid_connected" };
  assert.equal(
    field(rulebook(s, "rajasthan", c), "banking_cycle").status,
    "needs_context",
  );
  const small = rulebook(s, "rajasthan", { ...c, capacity_pct: 100 }),
    large = rulebook(s, "rajasthan", { ...c, capacity_pct: 100.01 }),
    top = rulebook(s, "rajasthan", { ...c, capacity_pct: 200 }),
    outside = rulebook(s, "rajasthan", { ...c, capacity_pct: 200.01 });
  assert.equal(field(small, "banking_cycle").value.type, "financial_year");
  assert.equal(field(large, "banking_cycle").value.type, "billing_cycle");
  assert.equal(field(top, "banking_cycle").value.type, "billing_cycle");
  assert.equal(field(outside, "banking_cycle").value, null);
  assert.match(field(small, "banking_charge").operation, /Deduct once/);
  assert.equal(rulebook(s, "rajasthan").banking_prohibited, true);
  assert.equal(
    rulebook(s, "rajasthan", { ...c, installation: "behind_meter" })
      .banking_prohibited,
    true,
  );
  assert.equal(
    field(
      rulebook(s, "rajasthan", {
        ...c,
        capacity_pct: 100,
        assessment_date: "2030-04-01",
      }),
      "banking_cycle",
    ).value,
    null,
  );
});
test("AP requires the OA grant cohort and preserves schedule/actual accounting, priority and paid versus excess closing treatment", (t) => {
  const s = setup(t);
  assert.equal(
    field(rulebook(s, "andhra-pradesh"), "banking_cycle").status,
    "needs_context",
  );
  const current = rulebook(s, "andhra-pradesh", {
    oa_granted_on: "2024-05-02",
  });
  assert.equal(field(current, "banking_cycle").value.type, "calendar_month");
  assert.equal(field(current, "setoff_priority").value.order.at(-1), "discom");
  assert.equal(
    field(current, "surplus").value.treatment,
    "purchase_within_cap_and_lapse_above_cap",
  );
  assert.equal(field(current, "banking_limit").value.comparison, "maximum");
  assert.equal(
    field(
      rulebook(s, "andhra-pradesh", { oa_granted_on: "2024-05-01" }),
      "banking_charge",
    ).value,
    null,
  );
  assert.equal(
    field(
      rulebook(s, "andhra-pradesh", {
        oa_granted_on: "2024-05-02",
        assessment_date: "2025-04-01",
      }),
      "banking_charge",
    ).value,
    null,
  );
});
test("Bihar two-quarter banking starts at the commencement quarter and does not silently renew an expired bank", (t) => {
  const s = setup(t),
    r = rulebook(s, "bihar");
  assert.equal(r.banking_period.status, "needs_context");
  assert.ok(r.blocking_issues.some((i) => i.field === "banking_commenced_on"));
  const jan = rulebook(s, "bihar", { banking_commenced_on: "2026-01-25" });
  assert.equal(jan.banking_period.start, "2026-01-01");
  assert.equal(jan.banking_period.end, "2026-06-30");
  assert.equal(jan.banking_period.status, "outside_recorded_period");
  const apr = rulebook(s, "bihar", { banking_commenced_on: "2026-04-01" });
  assert.equal(apr.banking_period.end, "2026-09-30");
  assert.equal(
    field(r, "banking_limit").value.comparison,
    "minimum_entitlement",
  );
  assert.match(
    field(r, "banking_limit").operation,
    /does not define a maximum/,
  );
  assert.deepEqual(
    field(r, "transfer_rules").value.seasonal[1].months,
    [4, 5, 6, 7, 8, 9, 10],
  );
});
test("monthly banking transactions do not turn MP or Meghalaya three-month definitions into monthly expiry", (t) => {
  const s = setup(t),
    mp = rulebook(s, "madhya-pradesh");
  assert.equal(field(mp, "banking_cycle").value.type, "rolling_three_months");
  assert.equal(field(mp, "banking_cycle").value.carry_forward, true);
  assert.equal(mp.banking_period.status, "needs_context");
  assert.equal(
    rulebook(s, "madhya-pradesh", { banking_commenced_on: "2026-08-10" })
      .banking_period.status,
    "procedure_required",
  );
  const me = snapshot.rules.find(
    (r) => r.state_id === "meghalaya" && r.field === "banking_cycle",
  );
  assert.equal(me.value.type, "rolling_three_months");
  assert.ok(me.source_references.some((r) => r.clause.includes("3(1)(c)")));
});
test("period arithmetic covers leap months and June-May years without equating a billing cycle to a month", () => {
  assert.deepEqual(
    bankingPeriod(
      { type: "calendar_month", carry_forward: false },
      { assessment_date: "2028-02-10" },
    ).end,
    "2028-02-29",
  );
  const may = bankingPeriod(
    { type: "june_may", carry_forward: true },
    { assessment_date: "2026-05-31" },
  );
  assert.equal(may.start, "2025-06-01");
  assert.equal(may.end, "2026-05-31");
  const june = bankingPeriod(
    { type: "june_may", carry_forward: true },
    { assessment_date: "2026-06-01" },
  );
  assert.equal(june.end, "2027-05-31");
  assert.equal(
    bankingPeriod({ type: "billing_cycle" }, { assessment_date: "2026-10-19" })
      .status,
    "procedure_required",
  );
});
test("Gujarat monetary charge has a dated rate period and cannot become an 8% loss", (t) => {
  const s = setup(t),
    r = rulebook(s, "gujarat");
  assert.equal(field(r, "banking_charge").value.type, "monetary");
  assert.equal(field(r, "banking_charge").value.rate_inr_per_kwh, 1);
  assert.match(
    field(r, "banking_charge").operation,
    /Preserve the energy ledger/,
  );
  assert.equal(
    field(
      rulebook(s, "gujarat", { assessment_date: "2026-08-31" }),
      "banking_charge",
    ).value,
    null,
  );
  assert.equal(
    field(
      rulebook(s, "gujarat", { assessment_date: "2027-04-01" }),
      "banking_charge",
    ).value,
    null,
  );
});
test("MSEDCL ToD directions cannot leak to Tata or to an unspecified Maharashtra licensee", (t) => {
  const s = setup(t),
    r = rulebook(s, "maharashtra", {
      discom_id: "msedcl",
      oa_granted_on: "2020-04-01",
      technology: "solar",
    });
  assert.ok(field(r, "transfer_rules").value);
  assert.ok(r.sources.some((s) => s.url.includes("mahadiscom")));
  assert.equal(
    field(
      rulebook(s, "maharashtra", { discom_id: "tata-power-mumbai" }),
      "transfer_rules",
    ).value,
    null,
  );
  assert.equal(
    field(rulebook(s, "maharashtra"), "transfer_rules").status,
    "needs_context",
  );
  assert.ok(
    r.blocking_issues.some(
      (i) => i.code === "deduction_timing_or_denominator_requires_procedure",
    ),
  );
});
test("Odisha keeps technology-specific rates, off-peak-only withdrawal and the unresolved combined denominator", (t) => {
  const s = setup(t),
    solar = rulebook(s, "odisha", { technology: "solar" }),
    wind = rulebook(s, "odisha", { technology: "wind" });
  assert.equal(field(solar, "banking_charge").value.rate_pct, 8);
  assert.equal(field(wind, "banking_charge").value.rate_pct, 5);
  assert.ok(
    field(solar, "transfer_rules").value.pairs.every(
      (p) => p.to_band === "off_peak",
    ),
  );
  assert.equal(field(solar, "banking_limit").status, "conflict");
  assert.equal(field(solar, "banking_limit").value, null);
  assert.equal(
    field(solar, "surplus").value.treatment,
    "deemed_purchase_limited_to_10_percent_of_banked_energy",
  );
});
test("UP illustrates a charge on usable withdrawal and limits closing carry rather than every deposit", (t) => {
  const s = setup(t),
    r = rulebook(s, "uttar-pradesh", {
      procurement_type: "captive",
      technology: "solar",
    });
  assert.equal(
    field(r, "banking_charge").value.deduction_timing,
    "withdrawal_debit_plus_charge",
  );
  assert.match(field(r, "banking_charge").operation, /W \+ charge/);
  assert.equal(field(r, "banking_cycle").value.carry_forward, true);
  assert.equal(
    field(r, "banking_limit").value.operation,
    "closing_carry_forward_limit",
  );
  assert.match(field(r, "accounting_basis").operation, /FIFO/);
  assert.equal(
    field(
      rulebook(s, "uttar-pradesh", {
        procurement_type: "third-party",
        technology: "solar",
      }),
      "banking_charge",
    ).value,
    null,
  );
  assert.equal(
    field(
      rulebook(s, "uttar-pradesh", {
        procurement_type: "captive",
        technology: "biomass",
      }),
      "banking_charge",
    ).value,
    null,
  );
});
test("unconfirmed commencement and conditional extra-charge transfers remain unresolved", (t) => {
  const s = setup(t),
    hp = rulebook(s, "himachal-pradesh");
  assert.equal(field(hp, "banking_charge").status, "commencement_unconfirmed");
  assert.equal(field(hp, "banking_charge").value, null);
  const ut = rulebook(s, "uttarakhand");
  assert.ok(
    field(ut, "transfer_rules").value.conditional_pairs.some(
      (p) => p.from_band === "off_peak" && p.to_band === "peak",
    ),
  );
  assert.ok(
    ut.blocking_issues.some(
      (i) =>
        i.code ===
        "additional_transfer_charge_denominator_requires_tariff_procedure",
    ),
  );
  assert.equal(ut.banking_period.status, "procedure_required");
});
test("Telangana applies its 2026 REC-owner substitution while retaining bank exclusions and reconciliation gates", (t) => {
  const s = setup(t),
    old = rulebook(s, "telangana", { assessment_date: "2026-02-02" }),
    current = rulebook(s, "telangana", { assessment_date: "2026-02-03" });
  assert.equal(field(old, "surplus").value.treatment, "lapse_REC_consumer");
  assert.equal(
    field(current, "surplus").value.treatment,
    "lapse_REC_generator",
  );
  assert.equal(field(current, "transfer_rules").status, "conflict");
  assert.equal(field(current, "transfer_rules").value, null);
  const sikkim = rulebook(s, "sikkim");
  assert.equal(field(sikkim, "surplus").status, "conflict");
  assert.equal(field(sikkim, "surplus").value, null);
  assert.ok(
    current.blocking_issues.some(
      (i) =>
        i.code ===
        "principal_rule_and_model_agreement_peak_restrictions_to_reconcile",
    ),
  );
});

test("invalid selectors, dates, capacity and state-utility combinations are rejected", (t) => {
  const s = setup(t);
  for (const extra of [
    { route: "local" },
    { power_type: ["green"] },
    { capacity_pct: 0 },
    { capacity_pct: "NaN" },
    { commissioned_on: "2026-10-20" },
    { assessment_date: "2026-02-30" },
    { discom_id: "msedcl", state_id: "bihar" },
  ])
    assert.throws(() => rulebook(s, "maharashtra", extra));
});
test("logic fingerprint is deterministic, context-sensitive and all referenced extracts remain pending", (t) => {
  const s = setup(t),
    a = rulebook(s, "maharashtra", { discom_id: "msedcl" }),
    b = rulebook(s, "maharashtra", { discom_id: "msedcl" });
  assert.equal(a.derived_logic_fingerprint, b.derived_logic_fingerprint);
  assert.notEqual(
    a.derived_logic_fingerprint,
    rulebook(s, "maharashtra").derived_logic_fingerprint,
  );
  assert.ok(
    snapshot.rules.every(
      (r) =>
        r.commercial_use === false &&
        r.review_status === "pending_independent_review",
    ),
  );
  const d = structuredClone(REFERENCES);
  d["settlement-rulebook"].jurisdictions.pop();
  d["settlement-rulebook"].rules[0].when.made_up_selector = ["anything"];
  const audit = referenceIntegrity(d);
  assert.equal(audit.status, "failed");
  assert.ok(
    audit.issues.some((i) => /Unknown settlement selector/.test(i.message)),
  );
});
test("evidence import is idempotent, pending only and never edits an independently reviewed source", (t) => {
  const s = setup(t),
    first = importSettlementRulebook(s),
    count = s.sources().length;
  assert.equal(first.registered.length, snapshot.sources.length);
  assert.equal(first.approvals_created, 0);
  assert.equal(first.packages_created, 0);
  assert.ok(
    s
      .sources()
      .every(
        (x) =>
          x.review_status === "extracted" &&
          ["central", "state"].includes(x.applicability_scope),
      ),
  );
  const second = importSettlementRulebook(s);
  assert.equal(second.registered.length, 0);
  assert.equal(second.annotations_updated.length, 0);
  assert.equal(s.sources().length, count);
  assert.equal(s.packages().length, 0);
  const pending = s
    .sources()
    .find((x) => x.title.includes("MPERC GEOA Charges"));
  s.sql
    .prepare("UPDATE sources SET payload=? WHERE id=?")
    .run(
      JSON.stringify({ ...pending, excerpt: "Outdated synthetic annotation" }),
      pending.id,
    );
  const refreshed = importSettlementRulebook(s);
  assert.deepEqual(refreshed.annotations_updated, [pending.id]);
  assert.match(
    s.sources().find((x) => x.id === pending.id).excerpt,
    /three continuous months/,
  );
  const one = s.sources()[0];
  one.review_status = "reviewed";
  s.sql
    .prepare("UPDATE sources SET payload=? WHERE id=?")
    .run(JSON.stringify(one), one.id);
  importSettlementRulebook(s);
  assert.deepEqual(
    s.sources().find((x) => x.id === one.id),
    one,
  );
});
test("public API exposes research/export data without publication or approval side effects", async (t) => {
  const s = setup(t),
    server = createApp(s, {
      config: {
        ...require("../platform/config").readConfig({}),
        logging: false,
      },
    }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  });
  const base = `http://127.0.0.1:${server.address().port}/api/v2/atlas`;
  const response = await fetch(
    `${base}/settlement-rules?state_id=tamil-nadu&power_type=green&procurement_type=third-party&route=intra_state&assessment_date=2026-10-19`,
  );
  assert.equal(response.status, 200);
  assert.equal((await response.json()).banking_prohibited, true);
  assert.equal(
    (await fetch(`${base}/settlement-rules?state_id=bogus`)).status,
    404,
  );
  assert.ok(
    (await (await fetch(`${base}/openapi.json`)).json()).paths[
      "/settlement-rules"
    ],
  );
  assert.equal(s.sources().length, 0);
  assert.equal(s.packages().length, 0);
});
