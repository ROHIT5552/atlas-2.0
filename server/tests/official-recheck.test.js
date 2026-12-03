const test = require("node:test");
const assert = require("node:assert/strict");
const { createStore } = require("../atlas/store");
const { officialRecheck } = require("../atlas/official-recheck");
const { importOfficialRecheck } = require("../atlas/import-official-recheck");
const { tariffLibrary } = require("../atlas/tariff-library");
const { stateSettlement } = require("../atlas/state-settlement");
const { regulatoryOverview } = require("../atlas/regulatory-overview");
const { resolve } = require("../atlas/resolver");
const { context } = require("./fixtures");
const evidence = require("../reference/official-recheck-2026-10-17.json");
const input = {
  state_id: "maharashtra",
  discom_id: "msedcl",
  assessment_date: "2026-10-17",
};
function originalInventory(store) {
  for (const c of evidence.checks)
    store.saveSource(
      {
        title: c.title,
        url: c.url,
        authority: "Original pending register",
        jurisdiction: c.jurisdiction,
        document_hash: c.registered_sha256,
      },
      "workspace-regulatory-recheck",
    );
}

test("official recheck accounts for every original record without claiming unavailable documents or independent approval", () => {
  const r = officialRecheck("maharashtra", "msedcl", input.assessment_date);
  assert.deepEqual(r.original_inventory, {
    checked: 18,
    retrieved: 18,
    recovered: 3,
    retrieval_gaps: 0,
    documents_checked: 7,
    registers_screened: 11,
    matching_fingerprints: 5,
    independent_approvals_from_recheck: 0,
  });
  assert.equal(r.additional_primary_documents, 17);
  const delhi = officialRecheck("delhi", "", input.assessment_date)
    .oa_findings[0];
  assert.equal(delhi.applicability_status, "commencement_unconfirmed");
  assert.equal(delhi.effective_from, null);
  assert.equal(
    officialRecheck("delhi", "", "2026-06-16").oa_findings.length,
    0,
  );
  assert.equal(r.checks.length, new Set(r.checks.map((c) => c.url)).size);
  assert.ok(r.checks.every((c) => !c.independent_approval));
  assert.ok(
    r.checks
      .filter((c) => c.retrieval_status === "retrieval_gap")
      .every((c) => c.retrieval_error),
  );
  const draft = r.checks.find((c) => c.classification === "draft");
  assert.equal(draft.check_result, "document_checked");
  assert.equal(draft.initial_observation.retrieval_error, "HTTP 404");
  assert.equal(draft.retrieval_status, "recovered");
  assert.ok(
    draft.resolved_url.startsWith("https://powermin.gov.in/static/uploads/"),
  );
  assert.ok(
    evidence.sources.find((s) => s.id === "merc-doa-draft-2026")
      .legal_status === "draft",
  );
  r.checks[0].finding = "changed";
  assert.notEqual(
    officialRecheck("maharashtra", "msedcl", input.assessment_date).checks[0]
      .finding,
    "changed",
  );
});

test("loss references use the approved yearly column and licensee scope, never CSS formula inputs or generic zeros", () => {
  const r = officialRecheck("maharashtra", "msedcl", input.assessment_date);
  assert.equal(r.loss_schedules.length, 3);
  assert.deepEqual(
    r.loss_schedules.map((r) => r.rate_percent),
    [3.26, 7.5, 12],
  );
  assert.equal(r.loss_schedules[0].source_references[0].page, 85);
  assert.equal(
    officialRecheck("maharashtra", "msedcl", "2028-04-01").loss_schedules[0]
      .rate_percent,
    3.22,
  );
  assert.equal(
    officialRecheck("maharashtra", "msedcl", "2029-04-01").loss_schedules[0]
      .rate_percent,
    3.2,
  );
  assert.equal(
    officialRecheck("maharashtra", "tata-power-mumbai", input.assessment_date)
      .loss_schedules.length,
    1,
  );
  assert.equal(
    officialRecheck("gujarat", "dgvcl", input.assessment_date).loss_schedules
      .length,
    0,
  );
  assert.equal(
    officialRecheck("maharashtra", "msedcl", "2025-03-31").loss_schedules
      .length,
    0,
  );
  assert.equal(
    officialRecheck("maharashtra", "msedcl", "2030-04-01").loss_schedules
      .length,
    0,
  );
  assert.ok(
    r.loss_schedules.every(
      (r) =>
        !r.commercial_use && r.review_status === "pending_independent_review",
    ),
  );
});

test("LT extracts preserve load bands, source dashes, conditional energy units and published rounding", () => {
  const store = createStore(":memory:");
  try {
    const q = { ...input, mode: "reference" };
    const bpl = tariffLibrary(store, { ...q, category_id: "LT I(A)" }).detail
      .rates[0];
    assert.equal(bpl.charges.find((c) => c.name === "Wheeling").value, null);
    const residence = tariffLibrary(store, { ...q, category_id: "LT I(B)" })
      .detail.rates;
    assert.equal(residence.length, 5);
    assert.equal(
      residence.find((r) => r.band === "301-500 units").raw_source_cells
        .total_variable,
      16.64,
    );
    assert.equal(
      residence.find((r) => r.band === "Three-phase charges").charges[0].value,
      435,
    );
    const load = tariffLibrary(store, { ...q, category_id: "LT II" }).detail
      .rates;
    assert.equal(load[0].charges[1].unit, "INR/kWh / INR/kVAh");
    assert.match(load[0].conditions.join(" "), /exactly 20 kW/);
    assert.equal(load[1].charges[1].unit, "INR/kVAh");
    const ag = tariffLibrary(store, { ...q, category_id: "LT IV(A)" }).detail
      .rates;
    assert.equal(ag.length, 6);
    assert.ok(
      ag.every(
        (r) => r.raw_source_cells.wheeling === 161 && r.charges.length === 1,
      ),
    );
    const ev = tariffLibrary(store, { ...q, category_id: "LT VIII" }).detail
      .rates[0];
    assert.equal(ev.charges[0].value, null);
    assert.equal(ev.charges[1].unit, "INR/kVAh");
    const schedule =
      require("../reference/regulatory-review-2026-10-10.json").tariff_extracts;
    assert.equal(schedule.length, 53);
    assert.equal(
      new Set(
        schedule.map(
          (r) =>
            `${r.tariff_code}:${r.variant_id || r.voltage_class_as_printed}`,
        ),
      ).size,
      53,
    );
    assert.equal(
      resolve(store, { ...context, ...input }).status,
      "requires_verification",
    );
    assert.equal(store.packages().length, 0);
  } finally {
    store.close();
  }
});

test("smart-meter circular and banking charge remain distinct, dated and licensee-scoped research clauses", () => {
  const old = stateSettlement("maharashtra", {
    ...input,
    assessment_date: "2026-10-12",
  });
  assert.ok(!old.provisions.some((p) => p.id === "msedcl-smart-meter-oct2026"));
  const now = stateSettlement("maharashtra", input);
  assert.ok(
    now.provisions.some(
      (p) =>
        p.topic === "banking_charge" &&
        /8% of the energy banked/.test(p.finding),
    ),
  );
  assert.ok(now.provisions.some((p) => p.id === "msedcl-smart-meter-oct2026"));
  const tata = stateSettlement("maharashtra", {
    ...input,
    discom_id: "tata-power-mumbai",
  });
  assert.ok(
    !tata.provisions.some(
      (p) =>
        p.id === "msedcl-smart-meter-oct2026" || p.topic === "tod_transfers",
    ),
  );
  assert.equal(now.approved_calculation_policy, null);
});

test("evidence import records observed checks and corrected Gazette dates idempotently, preserving the original editor and approval gates", () => {
  const store = createStore(":memory:");
  try {
    originalInventory(store);
    const imported = importOfficialRecheck(store);
    assert.equal(imported.registered.length, 17);
    assert.equal(imported.observations_recorded.length, 18);
    const overview = regulatoryOverview(store, input);
    assert.equal(overview.registry.registered_sources, 35);
    assert.equal(overview.registry.reviewed_sources, 0);
    assert.equal(overview.registry.active_validated_packages, 0);
    assert.equal(overview.sources.filter((s) => s.official_check).length, 35);
    const rec = store.sources().find((s) => s.url.endsWith("207-Noti.pdf"));
    assert.equal(rec.publication_date, "2026-04-01");
    assert.equal(rec.effective_from, "2026-04-01");
    assert.equal(rec.created_by, "workspace-regulatory-recheck");
    assert.throws(
      () =>
        store.reviewSource(
          rec.id,
          "workspace-regulatory-recheck",
          "Attempted self approval must be refused",
        ),
      /second person/,
    );
    const repeat = importOfficialRecheck(store);
    assert.equal(repeat.registered.length, 0);
    assert.equal(repeat.observations_recorded.length, 0);
    assert.equal(repeat.unchanged.length, 18);
  } finally {
    store.close();
  }
});

test("evidence recheck preflight rejects a changed registered document before writing any observations or new sources", () => {
  const store = createStore(":memory:");
  try {
    originalInventory(store);
    const source = store.sources().find((s) => s.document_hash);
    source.document_hash = "a".repeat(64);
    store.sql
      .prepare("UPDATE sources SET payload=? WHERE id=?")
      .run(JSON.stringify(source), source.id);
    assert.throws(
      () => importOfficialRecheck(store),
      /Registered evidence changed/,
    );
    assert.equal(store.sources().length, 18);
    assert.ok(store.sources().every((s) => !s.official_check));
  } finally {
    store.close();
  }
});
