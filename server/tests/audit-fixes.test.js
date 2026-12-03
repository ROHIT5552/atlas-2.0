const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { createStore } = require("../atlas/store");
const { createService } = require("../atlas/service");
const { createCatalogue } = require("../atlas/catalogue");
const { openAccessReview } = require("../atlas/open-access");
const { createKnowledge } = require("../atlas/knowledge");
const {
  importSourceApplicability,
} = require("../atlas/import-source-applicability");
const { reviewPrerequisites } = require("../atlas/source-applicability");
const { resolve } = require("../atlas/resolver");
const { tariffLibrary } = require("../atlas/tariff-library");
const { createApp } = require("../server");
const { readConfig } = require("../platform/config");
const {
  fixtureStore,
  context,
  packageFixture,
  publish,
} = require("./fixtures");
const scope = {
  state_id: "maharashtra",
  discom_id: "msedcl",
  assessment_date: "2026-10-17",
  mode: "reference",
};
const correctionReason =
  "Synthetic test: publication date checked against the preserved document.";
function isolated(t) {
  const s = fixtureStore();
  t.after(() => s.close());
  return s;
}
function source(s, extra = {}) {
  return s.saveSource(
    {
      title: "Synthetic scope fixture — NOT REGULATORY DATA",
      url: "https://example.org/audit.pdf",
      authority: "Test suite",
      jurisdiction: "maharashtra",
      applicability_scope: "discom",
      discom_ids: ["msedcl"],
      legal_status: "effective",
      document_hash: "c".repeat(64),
      effective_from: "2026-04-01",
      ...extra,
    },
    "editor",
  );
}
function research(s) {
  for (const item of require("../reference/regulatory-review-2026-10-10.json")
    .sources)
    s.saveSource(
      { ...item, excerpt: `${item.notes} Independent review pending.` },
      "workspace-regulatory-recheck",
    );
}

test("tariff-only packages reject nonsensical units, charge bases and unsupported components", (t) => {
  const s = isolated(t),
    service = createService(s),
    original = packageFixture(s);
  const tariff = {
    ...original,
    scope: ["tariff"],
    components: original.components.filter((c) =>
      c.component_id.startsWith("tariff."),
    ),
  };
  assert.doesNotThrow(() => service.createPackage(tariff, "editor"));
  for (const [id, fields] of [
    ["tariff.energy", { unit: "minutes" }],
    ["tariff.energy", { unit: "INR/kVAh", basis: "metered_kwh" }],
    ["tariff.energy", { basis: "arbitrary_unsupported_basis" }],
    ["tariff.demand", { unit: "INR/kWh" }],
    ["tariff.demand", { basis: "metered_energy" }],
    ["tariff.fixed", { basis: "delivered" }],
    ["tariff.duty", { unit: "INR/unit" }],
    ["tariff.fac", { component_id: "tariff.unsupported" }],
  ]) {
    const p = structuredClone(tariff);
    Object.assign(
      p.components.find((c) => c.component_id === id),
      fields,
    );
    assert.throws(
      () => service.createPackage(p, "editor"),
      /Unsupported|disagree/,
    );
  }
});

test("an invalid stored tariff cannot pass review, publication or runtime revalidation", (t) => {
  const s = isolated(t),
    service = createService(s),
    p = packageFixture(s);
  p.scope = ["tariff"];
  const saved = publish(s, p),
    row = s.sql
      .prepare("SELECT payload FROM packages WHERE version=?")
      .get(saved.atlas_version),
    data = JSON.parse(row.payload);
  data.components.find((c) => c.component_id === "tariff.energy").unit =
    "minutes";
  s.sql
    .prepare("UPDATE packages SET payload=? WHERE version=?")
    .run(JSON.stringify(data), saved.atlas_version);
  assert.equal(resolve(s, context).status, "requires_verification");
  s.sql
    .prepare("UPDATE packages SET state='draft' WHERE version=?")
    .run(saved.atlas_version);
  assert.throws(
    () =>
      service.transition(
        saved.atlas_version,
        "reviewed",
        "reviewer",
        correctionReason,
      ),
    /Unsupported/,
  );
  s.sql
    .prepare("UPDATE packages SET state='reviewed' WHERE version=?")
    .run(saved.atlas_version);
  assert.throws(
    () =>
      service.transition(
        saved.atlas_version,
        "published",
        "publisher",
        correctionReason,
      ),
    /Unsupported/,
  );
});

test("subject view responses retain state-wide evidence while removing other licensee extracts", (t) => {
  const s = isolated(t),
    tata = openAccessReview(s, { ...scope, discom_id: "tata-power-mumbai" }),
    mh = openAccessReview(s, scope);
  assert.equal(tata.selected_discom.id, "tata-power-mumbai");
  assert.equal(tata.jurisdiction_directory.length, 36);
  assert.equal(tata.jurisdictions.length, 1);
  assert.equal(tata.jurisdictions[0].numeric_loss_rates.length, 1);
  assert.equal(mh.jurisdictions[0].numeric_loss_rates.length, 3);
  assert.equal(mh.jurisdictions[0].energy_settlement.provisions.length, 10);
  for (const rows of [
    tata.official_recheck.loss_schedules,
    tata.official_recheck.oa_findings,
    tata.jurisdictions[0].energy_settlement.provisions,
  ]) {
    assert.ok(rows.length);
    assert.ok(
      rows.every(
        (r) =>
          !r.discom_ids?.length || r.discom_ids.includes("tata-power-mumbai"),
      ),
    );
  }
  assert.doesNotMatch(
    JSON.stringify(tata.official_recheck.oa_findings),
    /msedcl-smart-meter|circular-355/,
  );
  for (const query of [
    { discom_id: "msedcl" },
    { state_id: "gujarat", discom_id: "msedcl" },
    { state_id: "maharashtra", discom_id: ["msedcl"] },
    { state_id: "maharashtra", discom_id: "not-a-licensee" },
  ])
    assert.throws(() => openAccessReview(s, query));
});

test("local Ask Atlas excludes MSEDCL-only source notes for Tata queries", async (t) => {
  const s = isolated(t);
  research(s);
  const service = createKnowledge(s, {
    config: { ...readConfig({}).weknora, generation: false },
  });
  const query = { ...scope, question: "smart meter circular 355 and 354" };
  const mh = await service.ask(query),
    tata = await service.ask({ ...query, discom_id: "tata-power-mumbai" });
  assert.ok(mh.passages.some((p) => /355|354/.test(p.title)));
  assert.ok(tata.passages.every((p) => !/355|354/.test(p.title)));
  const unscoped = source(s, {
    applicability_scope: "unassessed",
    discom_ids: [],
    excerpt: "Synthetic uniquelynamed smart meter circular 355 evidence",
  });
  assert.ok(
    !(await service.ask({ ...query, question: "uniquelynamed" })).passages.some(
      (p) => p.source_id === unscoped.id,
    ),
  );
});

test("source-backed search returns tariff codes and documents with usable destinations", (t) => {
  const s = isolated(t);
  research(s);
  const c = createCatalogue(s);
  const tariff = c
    .search("HT I(A)")
    .results.find(
      (r) =>
        r.type === "Tariff reference" &&
        r.category_id === "HT I(A)" &&
        r.period_id.endsWith("FY 2026-27"),
    );
  assert.ok(tariff);
  assert.equal(tariff.discom_id, "msedcl");
  const library = tariffLibrary(s, {
    ...scope,
    period_id: tariff.period_id,
    category_id: tariff.category_id,
  });
  assert.equal(library.selected_category_id, "HT I(A)");
  assert.equal(library.selected_period_id, tariff.period_id);
  for (const term of ["Smart Meter Circular 355", "DOA Second Amendment"])
    assert.ok(
      c
        .search(term)
        .results.some(
          (r) =>
            r.type === "Source" &&
            r.source_id &&
            r.status === "Pending source review",
        ),
    );
  assert.ok(
    !c
      .search("industrial")
      .results.some((r) => r.status === "Generated example"),
  );
  assert.ok(
    c
      .search("ht-industrial-cont", true)
      .results.some((r) => r.status === "Generated example"),
  );
});

test("metadata corrections preserve originals, fingerprints and independent approval boundaries", (t) => {
  const s = isolated(t),
    old = source(s);
  assert.deepEqual(reviewPrerequisites(old), ["Publication date"]);
  assert.throws(
    () => s.reviewSource(old.id, "reviewer", correctionReason),
    /Publication date/,
  );
  const corrected = s.saveSource(
    {
      ...old,
      supersedes: old.id,
      correction_reason: correctionReason,
      publication_date: "2026-03-01",
    },
    "reviewer",
  );
  assert.equal(corrected.supersedes, old.id);
  assert.equal(corrected.review_status, "extracted");
  assert.equal(corrected.document_hash, old.document_hash);
  assert.equal(corrected.created_by, "reviewer");
  assert.deepEqual(
    s.sources().find((r) => r.id === old.id),
    old,
  );
  assert.throws(
    () => s.reviewSource(corrected.id, "reviewer", correctionReason),
    /second person/,
  );
  assert.equal(
    s.reviewSource(corrected.id, "publisher", correctionReason).review_status,
    "reviewed",
  );
  for (const fields of [
    { document_hash: "b".repeat(64) },
    { url: "https://example.org/changed.pdf" },
    { correction_reason: "short" },
  ])
    assert.throws(() =>
      s.saveSource({ ...corrected, ...fields, supersedes: old.id }, "editor"),
    );
  assert.equal(s.packages().length, 0);
});

test("source applicability validates utility ownership and bounds package evidence", (t) => {
  const s = isolated(t);
  assert.throws(() => source(s, { discom_ids: ["dgvcl"] }), /belonging/);
  assert.throws(() => source(s, { discom_ids: "msedcl" }), /list/);
  assert.throws(
    () => source(s, { applicability_scope: "state" }),
    /other scopes/,
  );
  const p = packageFixture(s),
    src = source(s, {
      publication_date: "2025-03-01",
      effective_from: "2025-04-01",
    });
  s.reviewSource(src.id, "reviewer", correctionReason);
  p.components.forEach(
    (c) =>
      (c.source_references = [
        { source_id: src.id, page: "1", clause: "Synthetic test" },
      ]),
  );
  p.rules.tod_slots.forEach(
    (c) =>
      (c.source_references = [
        { source_id: src.id, page: "1", clause: "Synthetic test" },
      ]),
  );
  assert.doesNotThrow(() => createService(s).createPackage(p, "editor"));
  s.sql.prepare("UPDATE sources SET payload=? WHERE id=?").run(
    JSON.stringify({
      ...s.sources().find((r) => r.id === src.id),
      discom_ids: ["tata-power-mumbai"],
    }),
    src.id,
  );
  assert.throws(
    () => createService(s).createPackage(p, "editor"),
    /applicability|apply/,
  );
});

test("draft evidence can be reviewed without inventing commencement but cannot approve tariffs", (t) => {
  const s = isolated(t),
    draft = source(s, {
      legal_status: "draft",
      publication_date: null,
      effective_from: null,
    });
  assert.deepEqual(reviewPrerequisites(draft), []);
  s.reviewSource(draft.id, "reviewer", correctionReason);
  const p = packageFixture(s);
  p.components[0].source_references[0].source_id = draft.id;
  assert.throws(
    () => createService(s).createPackage(p, "editor"),
    /Draft or unassessed/,
  );
});

test("applicability migration is audited, idempotent and never creates approvals", (t) => {
  const s = isolated(t),
    pending = source(s),
    reviewed = source(s, {
      publication_date: "2026-03-01",
      jurisdiction: "central",
      applicability_scope: "central",
      discom_ids: [],
    });
  s.reviewSource(reviewed.id, "reviewer", correctionReason);
  for (const record of [pending, reviewed]) {
    const old = {
      ...s.sources().find((r) => r.id === record.id),
      jurisdiction: "central",
    };
    delete old.applicability_scope;
    delete old.discom_ids;
    s.sql
      .prepare("UPDATE sources SET payload=? WHERE id=?")
      .run(JSON.stringify(old), record.id);
  }
  const before = s.sources().find((r) => r.id === reviewed.id),
    result = importSourceApplicability(s);
  assert.deepEqual(result.updated, [pending.id]);
  assert.deepEqual(result.preserved_reviewed, [reviewed.id]);
  assert.equal(result.approvals_created, 0);
  assert.deepEqual(
    s.sources().find((r) => r.id === reviewed.id),
    before,
  );
  assert.equal(importSourceApplicability(s).updated.length, 0);
  assert.equal(
    s.sources().filter((r) => r.review_status === "reviewed").length,
    1,
  );
});

test("public API exposes scoped evidence and review prerequisites; correction requires authentication", async (t) => {
  const s = isolated(t),
    old = source(s);
  const server = createApp(s, {
    config: { ...readConfig({}), logging: false },
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  });
  const base = `http://127.0.0.1:${server.address().port}/api/v2/atlas`;
  const sources = await (await fetch(`${base}/sources`)).json();
  assert.deepEqual(sources.sources[0].review_prerequisites, [
    "Publication date",
  ]);
  const oa = await (
    await fetch(
      `${base}/open-access?state_id=maharashtra&discom_id=tata-power-mumbai&assessment_date=2026-10-17`,
    )
  ).json();
  assert.equal(oa.jurisdictions[0].numeric_loss_rates.length, 1);
  const post = (body) => ({
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  assert.equal(
    (
      await fetch(
        `${base}/sources`,
        post({
          ...old,
          supersedes: old.id,
          correction_reason: correctionReason,
        }),
      )
    ).status,
    401,
  );
  const session = await fetch(
    `${base}/session`,
    post({ username: "editor", password: "test-password-editor" }),
  );
  assert.equal(session.status, 200);
  const cookie = session.headers.get("set-cookie").split(";")[0];
  const response = await fetch(`${base}/sources`, {
    ...post({
      ...old,
      supersedes: old.id,
      correction_reason: correctionReason,
      publication_date: "2026-03-01",
    }),
    headers: { "Content-Type": "application/json", Cookie: cookie },
  });
  assert.equal(response.status, 201);
  assert.equal((await response.json()).review_status, "extracted");
  assert.deepEqual(
    s.sources().find((r) => r.id === old.id),
    old,
  );
});
