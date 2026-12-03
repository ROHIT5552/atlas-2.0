const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { createStore } = require("../atlas/store");
const {
  incentivesReview,
  KINDS,
  BENEFICIARIES,
} = require("../atlas/incentives");
const snapshot = require("../reference/incentives-review-2026-10-12.json");
const { createApp } = require("../server");

function withStore(fn) {
  const store = createStore(":memory:");
  try {
    return fn(store);
  } finally {
    store.close();
  }
}

test("benefit evidence has unique identities, official sources and bounded scope without invented eligibility", () => {
  const sourceIds = new Set(snapshot.sources.map((s) => s.id));
  assert.equal(sourceIds.size, snapshot.sources.length);
  assert.equal(
    new Set(snapshot.records.map((r) => r.id)).size,
    snapshot.records.length,
  );
  for (const source of snapshot.sources) {
    assert.equal(new URL(source.url).protocol, "https:");
    assert.ok(source.clause && source.checked_on && source.evidence_level);
    assert.notEqual(new URL(source.url).hostname, "startup.gujarat.in");
  }
  for (const record of snapshot.records) {
    assert.ok(Object.hasOwn(KINDS, record.kind));
    assert.ok(
      record.beneficiaries.every((b) => Object.hasOwn(BENEFICIARIES, b)),
    );
    assert.ok(
      record.source_ids.length &&
        record.source_ids.every((id) => sourceIds.has(id)),
    );
    assert.ok(
      record.benefit.basis &&
        record.eligibility.length &&
        record.stacking_note &&
        record.validity_note,
    );
    assert.equal(record.scope === "central", record.state_id === null);
    assert.equal(record.scope === "discom", record.discom_ids.length > 0);
  }
});

test("a utility's rebate never leaks to another utility; frameworks remain unconfirmed discovery references", () =>
  withStore((store) => {
    const ms = incentivesReview(store, {
      state_id: "maharashtra",
      discom_id: "msedcl",
      limit: "100",
    });
    assert.ok(ms.records.some((r) => r.id === "mh-digital"));
    const tata = incentivesReview(store, {
      state_id: "maharashtra",
      discom_id: "tata-power-mumbai",
      limit: "100",
    });
    assert.ok(
      !tata.records.some(
        (r) => r.id === "mh-digital" || r.id === "mh-baliraja",
      ),
    );
    assert.ok(tata.records.some((r) => r.scope === "central"));
    const ka = incentivesReview(store, {
      state_id: "karnataka",
      discom_id: "bescom",
    });
    const scheme = ka.records.find((r) => r.id === "ka-gruha");
    assert.equal(scheme.licensee_applicability, "requires_confirmation");
    assert.equal(scheme.eligibility_confirmed, false);
    assert.throws(() =>
      incentivesReview(store, { state_id: "bihar", discom_id: "msedcl" }),
    );
  }));

test("historical windows, unknown validity and draft sanctions remain distinct for assessment dates", () =>
  withStore((store) => {
    const current = incentivesReview(store, {
      state_id: "delhi",
      kind: "domestic_subsidy",
    });
    assert.equal(current.records.length, 0);
    const historical = incentivesReview(store, {
      state_id: "delhi",
      period: "historical",
    });
    assert.equal(historical.records[0].id, "delhi-domestic-2024");
    assert.equal(historical.records[0].date_relation, "past_period");
    assert.ok(
      incentivesReview(store, {
        state_id: "delhi",
        assessment_date: "2024-10-12",
      }).records.some((r) => r.id === "delhi-domestic-2024"),
    );
    const proposal = incentivesReview(store, {
      state_id: "tamil-nadu",
      period: "proposals",
    });
    assert.equal(proposal.records[0].id, "tn-topup");
    assert.equal(proposal.records[0].date_relation, "proposal_only");
    const unknown = incentivesReview(store, {
      state_id: "maharashtra",
      kind: "digital_payment_rebate",
    });
    assert.equal(
      unknown.records[0].date_relation,
      "validity_requires_confirmation",
    );
    assert.equal(
      incentivesReview(store, {
        state_id: "punjab",
        kind: "agriculture_subsidy",
        assessment_date: "2027-04-01",
      }).records.length,
      0,
    );
  }));

test("coverage retains missing benefit types and never claims complete statewide entitlement", () =>
  withStore((store) => {
    const r = incentivesReview(store, {
      state_id: "lakshadweep",
      kind: "consumption_rebate",
    });
    assert.equal(r.jurisdictions.length, 36);
    assert.equal(r.selected_jurisdiction.coverage_status, "partial");
    assert.ok(
      r.selected_jurisdiction.missing_benefit_types.includes(
        "consumption_rebate",
      ),
    );
    assert.equal(r.records.length, 0);
    assert.equal(r.summary.nationwide_complete, false);
    assert.equal(r.summary.independently_reviewed, 0);
    assert.ok(r.jurisdictions.every((j) => j.complete === false));
    assert.ok(r.warnings.some((w) => w.includes("unknown, not no subsidy")));
  }));

test("ToD rebates retain exact source categories, season, signs, units and actual source-check dates", () =>
  withStore((store) => {
    const input = {
      state_id: "maharashtra",
      discom_id: "msedcl",
      kind: "tod_rebate",
      tariff_category_code: "HT I(A)",
    };
    const summer = incentivesReview(store, {
      ...input,
      assessment_date: "2026-06-01",
    }).records;
    const winter = incentivesReview(store, {
      ...input,
      assessment_date: "2026-10-12",
    }).records;
    assert.equal(summer.length, 1);
    assert.equal(summer[0].slots[0].rate_delta, -15);
    assert.equal(winter[0].slots[0].rate_delta, -25);
    assert.equal(winter[0].slots[0].unit, "%");
    assert.equal(winter[0].source_references[0].checked_on, "2026-10-17");
    assert.equal(
      incentivesReview(store, { ...input, assessment_date: "2027-04-01" })
        .records.length,
      0,
    );
    assert.equal(
      incentivesReview(store, {
        ...input,
        tariff_category_code: "generic-ht-industry",
      }).records.length,
      0,
    );
  }));

test("pagination, search and beneficiary filters reach every extract once and return independent copies", () =>
  withStore((store) => {
    const query = { period: "all", limit: "100" };
    const first = incentivesReview(store, query);
    const second = incentivesReview(store, { ...query, offset: "100" });
    const records = [...first.records, ...second.records];
    assert.equal(new Set(records.map((r) => r.id)).size, first.page.total);
    assert.equal(records.length, first.page.total);
    const matches = incentivesReview(store, {
      q: "Baliraja",
      beneficiary: "agriculture",
    });
    assert.deepEqual(
      matches.records.map((r) => r.id),
      ["mh-baliraja"],
    );
    matches.records[0].benefit.headline = "mutated";
    assert.notEqual(
      incentivesReview(store, { q: "Baliraja" }).records[0].benefit.headline,
      "mutated",
    );
  }));

test("threshold bills and solar stacking carry the material conditions without treating grants as bill waivers", () => {
  const get = (id) => snapshot.records.find((r) => r.id === id);
  assert.match(get("br-125").benefit.description, /full-period fixed charges/);
  assert.match(
    get("pb-domestic-general").eligibility.join(" "),
    /entire consumption/,
  );
  assert.match(
    get("pb-domestic-special").eligibility.join(" "),
    /only excess energy/,
  );
  assert.match(
    get("pmsg-household").benefit.basis,
    /not a monthly grid-bill waiver/,
  );
  assert.match(get("tn-topup").stacking_note, /Do not add central CFA again/);
  assert.equal(get("tn-topup").policy_status, "proposed");
});

test("amended grants and FY tariffs do not appear before their actual commencement dates", () =>
  withStore((store) => {
    const generation = (day) =>
      incentivesReview(store, {
        state_id: "meghalaya",
        kind: "generation_assistance",
        assessment_date: day,
      }).records;
    assert.equal(generation("2025-12-08").length, 0);
    assert.match(generation("2025-12-09")[0].benefit.headline, /75%/);
    assert.ok(generation("2026-10-12")[0].source_ids.includes("ml-amendment"));
    const prepaid = (day) =>
      incentivesReview(store, {
        state_id: "chhattisgarh",
        discom_id: "cspdcl",
        kind: "prepaid_rebate",
        assessment_date: day,
      }).records;
    assert.equal(prepaid("2026-06-30").length, 0);
    assert.equal(prepaid("2026-07-01")[0].id, "cg-prepaid");
    assert.match(prepaid("2026-07-01")[0].benefit.basis, /FPPAS excluded/);
    assert.equal(prepaid("2027-04-01").length, 0);
    assert.equal(
      incentivesReview(store, {
        state_id: "manipur",
        kind: "prepaid_rebate",
        assessment_date: "2026-04-30",
      }).records.length,
      0,
    );
    assert.equal(
      incentivesReview(store, {
        state_id: "manipur",
        kind: "prepaid_rebate",
        assessment_date: "2026-05-01",
      }).records[0].id,
      "mn-prepaid",
    );
  }));

test("installation caps retain consumer contributions and SMART remains confined to eligible MSEDCL households", () =>
  withStore((store) => {
    const records = (utility, day) =>
      incentivesReview(store, {
        state_id: "maharashtra",
        discom_id: utility,
        assessment_date: day,
        kind: "rooftop_solar",
      }).records;
    assert.ok(
      !records("msedcl", "2025-10-05").some((r) => r.id === "mh-smart"),
    );
    const smart = records("msedcl", "2025-10-06").find(
      (r) => r.id === "mh-smart",
    );
    assert.match(smart.eligibility.join(" "), /no monthly use above 100 units/);
    assert.ok(
      !records("tata-power-mumbai", "2026-10-12").some(
        (r) => r.id === "mh-smart",
      ),
    );
    const an = incentivesReview(store, {
      state_id: "andaman-nicobar",
      discom_id: "an-electricity",
      kind: "rooftop_solar",
    }).records.find((r) => r.id === "an-topup");
    assert.match(an.eligibility.join(" "), /Minimum consumer share ₹20,000/);
    assert.match(an.benefit.basis, /depends on vendor cost/);
    assert.match(an.stacking_note, /not a fixed payout/);
    const credit = incentivesReview(store, {
      state_id: "chandigarh",
      discom_id: "cpdl",
      kind: "advance_payment_rebate",
    }).records[0];
    assert.equal(credit.id, "chd-advance");
    assert.match(credit.stacking_note, /not a 1% deduction from every bill/);
  }));

test("invalid dates, duplicate parameters, invalid enums and unbounded pages are rejected", () =>
  withStore((store) => {
    for (const query of [
      { assessment_date: "2026-02-30" },
      { state_id: ["bihar"] },
      { kind: "__proto__" },
      { beneficiary: "constructor" },
      { period: "active" },
      { limit: "0" },
      { limit: "101" },
      { offset: "-1" },
      { limit: "1.5" },
      { discom_id: "msedcl" },
      { q: "x".repeat(301) },
    ])
      assert.throws(() => incentivesReview(store, query));
  }));

test("benefit API is documented and read-only; it cannot publish sources or change packages", async (t) => {
  const store = createStore(":memory:");
  const before = {
    sources: store.sources(),
    packages: store.packages(),
    audit: store.sql.prepare("SELECT COUNT(*) AS n FROM audit").get().n,
  };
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
  const response = await fetch(
    `${base}/incentives?state_id=odisha&discom_id=tpcodl&kind=digital_payment_rebate`,
  );
  assert.equal(response.status, 200);
  const r = await response.json();
  assert.equal(r.records[0].id, "od-digital");
  assert.equal(r.records[0].commercial_use, false);
  assert.equal((await fetch(`${base}/incentives?kind=bad`)).status, 422);
  assert.equal(
    (await fetch(`${base}/incentives?state_id=bihar&state_id=punjab`)).status,
    422,
  );
  const api = await (await fetch(`${base}/openapi.json`)).json();
  assert.ok(
    api.paths["/incentives"].get.parameters.some((p) => p.name === "period"),
  );
  assert.deepEqual(
    {
      sources: store.sources(),
      packages: store.packages(),
      audit: store.sql.prepare("SELECT COUNT(*) AS n FROM audit").get().n,
    },
    before,
  );
});
