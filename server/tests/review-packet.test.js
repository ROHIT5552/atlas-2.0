const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { createStore } = require("../atlas/store");
const { createApp } = require("../server");
const { msedclReviewPacket } = require("../atlas/review-packet");
const { importOfficialRecheck } = require("../atlas/import-official-recheck");
const { validatePackage, resolve } = require("../atlas/resolver");
const audit = require("../reference/official-recheck-2026-10-17.json");
const catalogue = require("../reference/regulatory-review-2026-10-10.json");

function evidenceStore() {
  const s = createStore(":memory:");
  for (const c of audit.checks)
    s.saveSource(
      {
        ...catalogue.sources.find((r) => r.url === c.url),
        title: c.title,
        url: c.url,
        authority: "Test extraction",
        jurisdiction: c.jurisdiction,
        document_hash: c.registered_sha256,
      },
      "extractor",
    );
  importOfficialRecheck(s);
  return s;
}
test("recovery retains failed origins, distinct official replacements and draft exclusion", () => {
  const s = evidenceStore();
  try {
    const p = msedclReviewPacket(s);
    assert.equal(p.recoveries.length, 3);
    assert.ok(
      p.recoveries.every(
        (r) =>
          r.initial_observation.retrieval_status === "retrieval_gap" &&
          r.resolved_url !== r.url,
      ),
    );
    assert.equal(p.recoveries.flatMap((r) => r.recovery_documents).length, 4);
    assert.ok(p.sources.every((r) => r.registered && r.fingerprint_matches));
    const draft = p.sources.find(
      (r) => r.reference_id === "mop-consumer-rights-draft-2026",
    );
    assert.equal(draft.legal_status, "draft");
    assert.equal(draft.effective_from, null);
    assert.equal(draft.circulation_date, "2026-03-12");
    assert.equal(p.litigation_watch.authoritative_evidence, false);
    assert.match(p.litigation_watch.note, /no later stay/);
    assert.equal(p.research.tariff_extracts.length, 53);
    assert.equal(p.research.tod_groups.length, 4);
    assert.equal(p.research.settlement_provisions.length, 10);
    assert.deepEqual(
      p.research.loss_schedules.map((r) => r.rate_percent),
      [3.26, 7.5, 12],
    );
  } finally {
    s.close();
  }
});
test("review handoff is read-only and candidate cannot pass pending source gates", () => {
  const s = evidenceStore();
  try {
    const before = {
      events: s.events().length,
      sources: s.sources().length,
      packages: s.packages().length,
    };
    const p = msedclReviewPacket(s);
    assert.equal(p.readiness.prepared_for_independent_review, true);
    assert.equal(p.readiness.publication_ready, false);
    assert.equal(p.readiness.technical_validation.valid, false);
    assert.match(
      p.readiness.technical_validation.reason,
      /independently reviewed/,
    );
    assert.throws(
      () => validatePackage(p.pilot.candidate, s),
      /independently reviewed/,
    );
    assert.equal(
      resolve(s, p.pilot.candidate.context).status,
      "requires_verification",
    );
    assert.deepEqual(
      {
        events: s.events().length,
        sources: s.sources().length,
        packages: s.packages().length,
      },
      before,
    );
    p.pilot.candidate.components[0].value = 999;
    assert.equal(
      msedclReviewPacket(s).pilot.candidate.components[0].value,
      8.44,
    );
  } finally {
    s.close();
  }
});
test("prepared candidate supports only the declared tariff scope after simulated source review", () => {
  const s = evidenceStore();
  try {
    const p = msedclReviewPacket(s);
    // Isolated workflow simulation only: these dates are not regulatory findings.
    for (const id of new Set(
      p.pilot.candidate.components.flatMap((c) =>
        c.source_references.map((r) => r.source_id),
      ),
    )) {
      const record = s.sources().find((r) => r.id === id);
      record.publication_date = "2025-01-01";
      s.sql
        .prepare("UPDATE sources SET payload=? WHERE id=?")
        .run(JSON.stringify(record), id);
      s.reviewSource(
        id,
        "independent-test-reviewer",
        "Synthetic workflow approval in an isolated test database only.",
      );
    }
    const ready = msedclReviewPacket(s);
    assert.equal(ready.readiness.technical_validation.valid, true);
    assert.equal(ready.readiness.publication_ready, false);
    const c = validatePackage(ready.pilot.candidate, s);
    assert.deepEqual(c.scope, ["tariff"]);
    assert.equal(c.context.connection_type, "HT");
    assert.equal(c.effective_from, "2026-04-01");
    assert.throws(
      () => validatePackage({ ...ready.pilot.candidate, scope: ["bill"] }, s),
      /Scope requires component tariff.fac/,
    );
    assert.equal(s.packages().length, 0);
  } finally {
    s.close();
  }
});
test("a reviewed replacement with different bytes cannot validate this prepared extraction", () => {
  const s = evidenceStore();
  try {
    const original = msedclReviewPacket(s).sources.find(
      (r) => r.reference_id === "msedcl-march-2026",
    );
    s.saveSource(
      {
        title: "Different bytes at the same URL",
        jurisdiction: "maharashtra",
        url: original.url,
        authority: "Test",
        legal_status: "effective",
        document_hash: "f".repeat(64),
        publication_date: "2025-01-01",
        effective_from: "2025-01-01",
      },
      "another-editor",
    );
    const p = msedclReviewPacket(s);
    assert.equal(
      p.sources.find((r) => r.reference_id === original.reference_id)
        .fingerprint_matches,
      false,
    );
    assert.equal(p.readiness.technical_validation.valid, false);
    assert.match(p.readiness.technical_validation.reason, /fingerprint/);
  } finally {
    s.close();
  }
});
test("public dossier endpoint works without login and never creates a source or package", async (t) => {
  const s = createStore(":memory:");
  const app = createApp(s);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    s.close();
  });
  const response = await fetch(
    `http://127.0.0.1:${server.address().port}/api/v2/atlas/review-packet/msedcl`,
  );
  assert.equal(response.status, 200);
  const p = await response.json();
  assert.equal(p.packet_id, "maharashtra-msedcl-2026-10-17");
  assert.equal(p.readiness.technical_validation.valid, false);
  assert.equal(p.sources.filter((r) => r.registered).length, 0);
  assert.equal(s.sources().length, 0);
  assert.equal(s.packages().length, 0);
});
