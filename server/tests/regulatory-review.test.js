const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { createStore } = require("../atlas/store");
const { createService } = require("../atlas/service");
const { regulatoryReview } = require("../atlas/regulatory-review");
const { createApp } = require("../server");
const { context, packageFixture, publish } = require("./fixtures");

test("national census exposes missing jurisdictions without manufacturing commercial coverage", () => {
  const store = createStore(":memory:");
  try {
    const coverage = createService(store).coverage();
    assert.equal(coverage.state_coverage.length, 36);
    assert.equal(
      coverage.state_coverage.filter((s) => !s.in_example_catalogue).length,
      19,
    );
    assert.equal(
      coverage.state_coverage.reduce((n, s) => n + s.example_tariffs, 0),
      coverage.example_tariffs,
    );
    const kerala = coverage.state_coverage.find((s) => s.id === "kerala");
    assert.equal(kerala.example_tariffs, 0);
    assert.equal(kerala.published_packages, 0);
    assert.equal(store.packages().length, 0);
    assert.equal(store.sources().length, 0);
  } finally {
    store.close();
  }
});

test("reference extracts stay outside the resolver and do not mutate the shared review snapshot", () => {
  const store = createStore(":memory:");
  try {
    const reference = regulatoryReview(store);
    assert.ok(reference.tariff_extracts.length);
    assert.ok(
      reference.tariff_extracts.every(
        (r) =>
          r.commercial_use === false &&
          r.review_status === "pending_independent_review",
      ),
    );
    reference.sources[0].legal_status = "withdrawn";
    assert.notEqual(
      regulatoryReview(store).sources[0].legal_status,
      "withdrawn",
    );
    const resolution = createService(store).resolution({
      ...context,
      assessment_date: "2026-10-10",
      mode: "published",
    });
    assert.equal(resolution.status, "requires_verification");
    assert.equal(resolution.components.length, 0);
    assert.equal(store.library().tariffs.length, 882);
  } finally {
    store.close();
  }
});

test("coverage uses live publication state independently of the incomplete research census", () => {
  const store = createStore(":memory:");
  try {
    publish(store, packageFixture(store));
    const reference = regulatoryReview(store);
    assert.equal(
      reference.jurisdictions.find((s) => s.id === "maharashtra")
        .published_packages,
      1,
    );
    assert.equal(reference.review_status, "incomplete");
    assert.equal(reference.commercial_use, false);
  } finally {
    store.close();
  }
});

test("regulatory review is publicly readable and documented without approving sources", async (t) => {
  const store = createStore(":memory:");
  const app = createApp(store, {
    config: { ...require("../platform/config").readConfig({}), logging: false },
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    store.close();
  });
  const base = `http://127.0.0.1:${server.address().port}/api/v2/atlas`;
  const response = await fetch(`${base}/regulatory-review`);
  assert.equal(response.status, 200);
  assert.ok(response.headers.get("x-request-id"));
  const review = await response.json();
  assert.equal(review.jurisdictions.length, 36);
  const api = await (await fetch(`${base}/openapi.json`)).json();
  assert.ok(api.paths["/regulatory-review"]);
  assert.equal(store.sources().length, 0);
});
