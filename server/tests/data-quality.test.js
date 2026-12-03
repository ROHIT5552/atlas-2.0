const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { createStore } = require("../atlas/store");
const { createApp } = require("../server");
const { directory } = require("../atlas/directory");
const {
  REFERENCES,
  referenceIntegrity,
  dataQuality,
} = require("../atlas/data-quality");
const { tariffLibrary } = require("../atlas/tariff-library");
const { incentivesReview } = require("../atlas/incentives");
const { resolve } = require("../atlas/resolver");
const { createService } = require("../atlas/service");
const { centralLaws } = require("../atlas/central-laws");
const { context, publish } = require("./fixtures");

test("all reference collections have consistent dates, citations, jurisdiction rows and bundled PDF fingerprints", () => {
  const result = referenceIntegrity();
  assert.equal(result.status, "passed", JSON.stringify(result.issues));
  assert.equal(result.checks.documents, 8);
  assert.ok(result.checks.local_pdf_hashes >= 40);
  assert.ok(result.checks.source_references > 100);
  assert.equal(result.legal_currentness_verified, false);
  assert.equal(result.live_links_checked, false);
});

test("integrity audit catches broken citations, duplicate identities, bad dates and false commercial approval", () => {
  const d = structuredClone(REFERENCES);
  d.incentives.records[0].source_ids.push("missing-document");
  d.incentives.records[0].effective_from = "2026-02-30";
  d.incentives.records[0].commercial_use = true;
  d.incentives.records.push(d.incentives.records[0]);
  d.tod.jurisdictions.pop();
  d.tod.groups[0].slots[0].start_time = "01:00";
  d.incentives.records[1].discom_ids = ["unknown-utility"];
  d.regulatory.sources[0].document_hash = "a".repeat(64);
  const r = referenceIntegrity(d);
  assert.equal(r.status, "failed");
  for (const text of [
    "Missing source",
    "Invalid calendar",
    "Duplicate IDs",
    "commercial use",
    "36 jurisdictions",
    "fingerprint",
    "gap",
    "unknown-utility",
  ])
    assert.ok(
      r.issues.some((i) => i.message.includes(text)),
      text,
    );
});

test("shared directory reaches every jurisdiction and recorded utility without approving any tariff", () => {
  const store = createStore(":memory:");
  try {
    const entities = directory(store.library());
    assert.equal(entities.states.length, 36);
    assert.equal(
      new Set(entities.discoms.map((d) => d.id)).size,
      entities.discoms.length,
    );
    assert.equal(entities.complete, false);
    for (const d of entities.discoms) {
      const selection = {
        state_id: d.state_id,
        discom_id: d.id,
        assessment_date: "2026-10-12",
      };
      const tariffs = tariffLibrary(store, { ...selection, mode: "reference" });
      assert.ok(tariffs.periods.every((p) => p.source_type !== "example"));
      assert.equal(tariffs.assessment_categories.length, 0);
      assert.doesNotThrow(() => incentivesReview(store, selection));
      const r = resolve(store, { ...context, ...selection });
      assert.equal(r.status, "requires_verification");
      assert.ok(!r.missing_fields.includes("supported_state"));
      assert.ok(!r.missing_fields.includes("supported_discom"));
    }
    const manipur = entities.states.find((s) => s.id === "manipur");
    assert.equal(manipur.authority, "MnERC");
    assert.match(manipur.source_url, /mnerc\.mn\.gov\.in/);
    const ut = entities.states.find(
      (s) => s.id === "dadra-nagar-haveli-daman-diu",
    );
    assert.match(ut.source_url, /dnhddpdcl-ready/);
  } finally {
    store.close();
  }
});

test("published packages fail closed if their saved evidence no longer passes validation", () => {
  const store = createStore(":memory:");
  try {
    const p = publish(store);
    assert.equal(resolve(store, context).status, "resolved");
    const before = dataQuality(store, {
      assessment_date: context.assessment_date,
    });
    assert.equal(before.active_validated_packages, 1);
    store.sql.prepare("DELETE FROM sources").run();
    const r = resolve(store, context);
    assert.equal(r.status, "requires_verification");
    assert.deepEqual(r.missing_fields, ["published_evidence_integrity"]);
    assert.equal(
      resolve(store, { ...context, atlas_version: p.atlas_version }).status,
      "requires_verification",
    );
    assert.throws(
      () => createService(store).calculate("bill", { context }),
      (e) => e.code === "requires_verification",
    );
    const after = dataQuality(store, {
      assessment_date: context.assessment_date,
    });
    assert.equal(after.integrity.status, "failed");
    assert.equal(after.active_validated_packages, 0);
    assert.ok(
      after.integrity.issues.some((i) => i.location === p.atlas_version),
    );
    const catalogue = tariffLibrary(store, { ...context, mode: "published" });
    assert.equal(catalogue.assessment_categories.length, 0);
    assert.ok(
      catalogue.warnings.some((w) => w.includes("failed current evidence")),
    );
    assert.equal(
      store.getPackage(p.atlas_version).publication_status,
      "published",
    );
  } finally {
    store.close();
  }
});

test("coverage report counts evidence and dates without inferring completeness or current legal validity", () => {
  const store = createStore(":memory:");
  try {
    const r = dataQuality(store, { assessment_date: "2026-10-12" });
    assert.equal(r.states.length, 36);
    assert.ok(
      r.states.every(
        (s) =>
          !s.complete &&
          s.numeric_loss_rates === (s.id === "maharashtra" ? 3 : 0),
      ),
    );
    assert.equal(
      r.states.find((s) => s.id === "maharashtra").tariff_category_families,
      23,
    );
    assert.equal(
      r.states.find((s) => s.id === "manipur").tariff_category_families,
      0,
    );
    assert.ok(r.snapshots.some((s) => s.assessment_after_snapshot));
    assert.equal(r.active_validated_packages, 0);
    assert.equal(r.nationwide_complete, false);
    for (const value of ["2026-02-30", ["2026-10-12"]])
      assert.throws(() => dataQuality(store, { assessment_date: value }));
    const old = dataQuality(store, { assessment_date: "2025-04-01" });
    assert.equal(
      old.states.find((s) => s.id === "maharashtra").tariff_category_families,
      0,
    );
  } finally {
    store.close();
  }
});

test("draft central instruments stay proposals even before their issue date", () => {
  const r = centralLaws({
    legal_status: "draft",
    assessment_date: "2000-01-01",
  });
  assert.ok(r.records.length);
  assert.ok(
    r.records.every((record) => record.date_relation === "proposal_only"),
  );
});

test("public bootstrap, integrity endpoint and readiness agree without requiring sign-in", async (t) => {
  const store = createStore(":memory:");
  const app = createApp(store, {
    config: { ...require("../platform/config").readConfig({}), logging: false },
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
    store.close();
  });
  const base = `http://127.0.0.1:${server.address().port}/api/v2/atlas`;
  const b = await (await fetch(`${base}/bootstrap`)).json();
  assert.equal(b.states.length, 36);
  assert.ok(b.discoms.some((d) => d.id === "cpdl"));
  const response = await fetch(
    `${base}/data-quality?assessment_date=2026-10-12`,
  );
  assert.equal(response.status, 200);
  assert.equal((await response.json()).integrity.status, "passed");
  const invalid = await fetch(
    `${base}/data-quality?assessment_date=2026-10-12&assessment_date=2026-10-11`,
  );
  assert.equal(invalid.status, 422);
  const ready = await (await fetch(`${base}/health/ready`)).json();
  assert.equal(ready.checks.reference_data, true);
});
