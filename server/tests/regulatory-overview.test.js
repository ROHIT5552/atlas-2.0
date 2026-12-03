const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { createStore } = require("../atlas/store");
const { regulatoryOverview } = require("../atlas/regulatory-overview");
const { createApp } = require("../server");
const { publish } = require("./fixtures");

const selection = {
  state_id: "maharashtra",
  discom_id: "msedcl",
  assessment_date: "2026-10-17",
};
const source = (store, fields = {}) =>
  store.saveSource(
    {
      title: "Synthetic overview evidence — NOT REGULATORY DATA",
      authority: "Test suite",
      url: "https://example.org/overview-fixture.pdf",
      ...fields,
    },
    "editor",
  );

test("overview separates research availability, source review and publication without inventing completeness", () => {
  const store = createStore(":memory:");
  try {
    source(store);
    const before = store.sql.prepare("SELECT COUNT(*) AS n FROM audit").get().n;
    const data = regulatoryOverview(store, selection);
    assert.equal(data.registry.pending_sources, 1);
    assert.equal(data.registry.reviewed_sources, 0);
    assert.equal(data.registry.active_validated_packages, 0);
    assert.equal(data.registry.fingerprints_recorded, 0);
    assert.equal(data.coverage.length, 36);
    assert.equal(
      data.selection.topics.find((t) => t.id === "tariffs").count,
      23,
    );
    assert.equal(
      data.selection.topics.find((t) => t.id === "losses").status,
      "research",
    );
    assert.equal(data.nationwide_complete, false);
    assert.equal(data.legal_currentness_verified, false);
    assert.equal(data.measurements.scope_completeness.value, null);
    assert.equal(
      data.measurements.published_component_traceability.percentage,
      null,
    );
    assert.equal(data.measurements.update_turnaround.value, null);
    assert.equal(
      store.sql.prepare("SELECT COUNT(*) AS n FROM audit").get().n,
      before,
    );
    assert.equal(store.packages().length, 0);
  } finally {
    store.close();
  }
});

test("review-calendar KPIs distinguish missing schedules, due dates and overdue checks", () => {
  const store = createStore(":memory:");
  try {
    source(store);
    source(store, { next_check_date: "2026-10-16" });
    source(store, { next_check_date: "2026-10-17" });
    source(store, {
      next_check_date: "2026-10-18",
      document_hash: "a".repeat(64),
      publication_date: "2026-01-01",
      effective_from: "2026-04-01",
    });
    const data = regulatoryOverview(store, selection);
    assert.equal(data.registry.registered_sources, 4);
    assert.equal(data.registry.checks_without_schedule, 1);
    assert.equal(data.registry.overdue_checks, 1);
    assert.equal(data.registry.checks_due_today, 1);
    assert.equal(data.registry.fingerprints_recorded, 1);
    assert.equal(data.registry.pending_sources, 4);
    assert.equal(
      data.sources.filter((s) => s.review_metadata_missing.length === 0).length,
      1,
    );
    assert.ok(data.sources.every((s) => s.review_status !== "reviewed"));
  } finally {
    store.close();
  }
});

test("active publication and component traceability use validated dates and preserve global versus utility scope", () => {
  const store = createStore(":memory:");
  try {
    const rule = publish(store);
    const current = regulatoryOverview(store, {
      ...selection,
      assessment_date: "2025-04-01",
    });
    assert.equal(current.registry.reviewed_sources, 1);
    assert.equal(current.registry.active_validated_packages, 1);
    assert.equal(current.selection.active_published_packages, 1);
    assert.equal(
      current.measurements.published_component_traceability.total,
      rule.components.length,
    );
    assert.equal(
      current.measurements.published_component_traceability.with_locator,
      rule.components.length,
    );
    assert.equal(
      current.measurements.published_component_traceability.percentage,
      100,
    );
    assert.equal(current.measurements.scope_completeness.value, null);
    assert.equal(current.measurements.update_turnaround.value, null);
    assert.equal(current.activity.length, 2);
    const tata = regulatoryOverview(store, {
      ...selection,
      discom_id: "tata-power-mumbai",
      assessment_date: "2025-04-01",
    });
    assert.equal(tata.registry.active_validated_packages, 1);
    assert.equal(tata.selection.active_published_packages, 0);
    assert.equal(
      tata.selection.topics.find((t) => t.id === "tariffs").count,
      0,
    );
    const expired = regulatoryOverview(store, selection);
    assert.equal(expired.registry.packages.published, 1);
    assert.equal(expired.registry.active_validated_packages, 0);
    assert.equal(expired.registry.reviewed_sources, 1);
    assert.equal(
      expired.measurements.published_component_traceability.percentage,
      null,
    );
    store.transition(
      rule.atlas_version,
      "withdrawn",
      "publisher",
      "Withdraw this synthetic fixture for a historical-version test.",
    );
    const withdrawn = regulatoryOverview(store, {
      ...selection,
      assessment_date: "2025-04-01",
    });
    assert.equal(withdrawn.registry.active_validated_packages, 0);
    assert.equal(withdrawn.registry.packages.withdrawn, 1);
  } finally {
    store.close();
  }
});

test("invalid published evidence is excluded from overview KPIs and never repaired by a read", () => {
  const store = createStore(":memory:");
  try {
    publish(store);
    const s = store.sources()[0];
    store.sql
      .prepare("UPDATE sources SET payload=? WHERE id=?")
      .run(JSON.stringify({ ...s, review_status: "extracted" }), s.id);
    const data = regulatoryOverview(store, {
      ...selection,
      assessment_date: "2025-04-01",
    });
    assert.equal(data.registry.invalid_published_packages, 1);
    assert.equal(data.registry.active_validated_packages, 0);
    assert.equal(data.registry.reviewed_sources, 0);
    assert.equal(data.registry.pending_sources, 1);
    assert.equal(
      data.measurements.published_component_traceability.percentage,
      null,
    );
    assert.equal(store.packages()[0].publication_status, "published");
    assert.equal(data.integrity.status, "failed");
  } finally {
    store.close();
  }
});

test("instrument watchlist preserves proposals and never presents later references as operative changes", () => {
  const store = createStore(":memory:");
  try {
    const data = regulatoryOverview(store, selection);
    assert.ok(data.instrument_watchlist.drafts.length > 0);
    assert.ok(
      data.instrument_watchlist.drafts.every(
        (r) =>
          r.legal_status === "draft" && r.date_relation === "proposal_only",
      ),
    );
    assert.ok(
      data.instrument_watchlist.recorded.every(
        (r) =>
          r.legal_status !== "draft" &&
          r.notification_date <= selection.assessment_date,
      ),
    );
    assert.ok(
      [
        ...data.instrument_watchlist.drafts,
        ...data.instrument_watchlist.recorded,
      ].every((r) => r.review_status === "pending_independent_review"),
    );
    const old = regulatoryOverview(store, {
      ...selection,
      assessment_date: "2025-01-01",
    });
    assert.ok(
      old.instrument_watchlist.recorded.every(
        (r) => r.notification_date <= "2025-01-01",
      ),
    );
    assert.equal(data.activity.length, 0);
  } finally {
    store.close();
  }
});

test("overview API is public, validates context and documents its required selection", async () => {
  const store = createStore(":memory:");
  const server = createApp(store).listen(0, "127.0.0.1");
  await once(server, "listening");
  const root = `http://127.0.0.1:${server.address().port}/api/v2/atlas`;
  try {
    const reply = await fetch(
      `${root}/regulatory-overview?${new URLSearchParams(selection)}`,
    );
    assert.equal(reply.status, 200);
    assert.equal((await reply.json()).selection.state.id, "maharashtra");
    const invalid = await fetch(
      `${root}/regulatory-overview?state_id=maharashtra&discom_id=mspdcl&assessment_date=2026-10-17`,
    );
    assert.equal(invalid.status, 422);
    const date = await fetch(
      `${root}/regulatory-overview?state_id=maharashtra&assessment_date=2026-02-30`,
    );
    assert.equal(date.status, 422);
    const array = await fetch(
      `${root}/regulatory-overview?state_id=maharashtra&state_id=gujarat&assessment_date=2026-10-17`,
    );
    assert.equal(array.status, 422);
    const api = await (await fetch(`${root}/openapi.json`)).json();
    const contract = api.paths["/regulatory-overview"].get;
    assert.ok(
      contract.parameters.find((p) => p.name === "assessment_date").required,
    );
    assert.deepEqual(contract.security, []);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    store.close();
  }
});
