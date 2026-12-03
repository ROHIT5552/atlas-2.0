const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const { createStore } = require("../atlas/store");
const { brainMap } = require("../atlas/brain-map");
const { createApp } = require("../server");
const { publish, context } = require("./fixtures");
const input = {
  state_id: "maharashtra",
  discom_id: "msedcl",
  assessment_date: "2026-10-17",
};
const node = (data, id) => data.nodes.find((n) => n.id === id);
const visuals = import(
  pathToFileURL(
    path.resolve(__dirname, "../../client/src/atlas/brain-map-data.js"),
  )
);

test("brain map connects real research topics without approving relationships or generated examples", () => {
  const store = createStore(":memory:");
  try {
    const data = brainMap(store, input);
    assert.equal(data.nodes.length, 8);
    assert.equal(data.coverage.length, 36);
    assert.equal(node(data, "tariffs").count, 23);
    assert.equal(node(data, "tod").count, 9);
    assert.equal(node(data, "open-access").count, 3);
    assert.equal(node(data, "settlement").count, 6);
    assert.equal(node(data, "losses").count, 3);
    assert.equal(node(data, "losses").status, "research");
    assert.ok(data.nodes.every((n) => n.commercial_use === false));
    assert.ok(data.nodes.every((n) => n.records.length <= 12));
    assert.ok(data.edges.every((e) => !e.legal_applicability_confirmed));
    assert.ok(
      data.edges.every(
        (e) =>
          ["selection", ...data.nodes.map((n) => n.id)].includes(e.source) &&
          ["selection", ...data.nodes.map((n) => n.id)].includes(e.target),
      ),
    );
    assert.ok(data.sources.length);
    assert.ok(data.sources.every((s) => s.url.startsWith("https://")));
    assert.equal(data.summary.active_published_packages, 0);
    assert.equal(data.commercial_use, false);
    assert.equal(data.nationwide_complete, false);
    assert.equal(store.packages().length, 0);
  } finally {
    store.close();
  }
});

test("utility filters never borrow MSEDCL categories, ToD or direct rebates", () => {
  const store = createStore(":memory:");
  try {
    const tata = brainMap(store, { ...input, discom_id: "tata-power-mumbai" });
    assert.equal(node(tata, "tariffs").count, 0);
    assert.equal(node(tata, "tod").count, 0);
    assert.ok(
      !node(tata, "incentives").records.some(
        (r) => r.id === "mh-digital" || r.title.includes("MSEDCL"),
      ),
    );
    const old = brainMap(store, { ...input, assessment_date: "2025-04-01" });
    assert.equal(node(old, "tariffs").count, 0);
    assert.equal(node(old, "tariffs").records.length, 0);
    const state = brainMap(store, { ...input, discom_id: "" });
    assert.equal(state.discom, null);
    assert.equal(node(state, "tariffs").count, 23);
    const manipur = brainMap(store, {
      state_id: "manipur",
      discom_id: "mspdcl",
      assessment_date: input.assessment_date,
    });
    assert.equal(manipur.state.authority, "MnERC");
    assert.equal(node(manipur, "tariffs").count, 0);
    assert.ok(node(manipur, "incentives").count > 0);
    const noUtility = brainMap(store, {
      state_id: "mizoram",
      assessment_date: input.assessment_date,
    });
    assert.equal(noUtility.discom, null);
    assert.equal(node(noUtility, "tariffs").count, 0);
  } finally {
    store.close();
  }
});

test("all jurisdictions can be explored and malformed scope/date filters fail explicitly", () => {
  const store = createStore(":memory:");
  try {
    const data = brainMap(store, input);
    for (const state of data.coverage)
      assert.doesNotThrow(() =>
        brainMap(store, {
          state_id: state.id,
          assessment_date: input.assessment_date,
        }),
      );
    for (const value of [
      {},
      { ...input, assessment_date: "" },
      { ...input, assessment_date: "2026-02-30" },
      { ...input, assessment_date: [input.assessment_date] },
      { ...input, state_id: [input.state_id] },
      { ...input, state_id: "unknown" },
      { ...input, state_id: "gujarat" },
      { ...input, discom_id: ["msedcl"] },
    ])
      assert.throws(() => brainMap(store, value));
    data.nodes[0].sources[0].title = "changed client copy";
    assert.notEqual(
      brainMap(store, input).nodes[0].sources[0].title,
      "changed client copy",
    );
  } finally {
    store.close();
  }
});

test("only valid published packages contribute context availability and broken evidence disappears", () => {
  const store = createStore(":memory:");
  try {
    const p = publish(store);
    const query = {
      state_id: context.state_id,
      discom_id: context.discom_id,
      assessment_date: context.assessment_date,
    };
    const before = brainMap(store, query);
    assert.equal(before.summary.active_published_packages, 1);
    assert.equal(node(before, "tariffs").published_package_count, 1);
    assert.equal(node(before, "tariffs").count, 1);
    assert.equal(node(before, "tod").count, 1);
    assert.equal(node(before, "tod").status, "published_context");
    assert.equal(node(before, "losses").count, 5);
    assert.equal(node(before, "losses").published_package_count, 1);
    assert.equal(before.commercial_use, false);
    store.sql.prepare("DELETE FROM sources").run();
    const after = brainMap(store, query);
    assert.equal(after.summary.active_published_packages, 0);
    assert.equal(node(after, "tariffs").count, 0);
    assert.equal(node(after, "losses").count, 3);
    assert.equal(node(after, "tod").count, 0);
    assert.equal(after.integrity_status, "failed");
    assert.equal(
      store.getPackage(p.atlas_version).publication_status,
      "published",
    );
  } finally {
    store.close();
  }
});

test("visual data exposes missing evidence without summing unlike records into completeness", async () => {
  const {
    coverageCell,
    COVERAGE_COLUMNS,
    coverageSummary,
    matchingTopics,
    mapEdgePath,
  } = await visuals;
  const row = {
    tariff_category_families: 23,
    tod_profiles: 9,
    benefit_references: 5,
    settlement_provisions: 8,
    numeric_loss_rates: "not_extracted",
    active_published_packages: 0,
  };
  assert.equal(coverageCell(row, COVERAGE_COLUMNS[4]).count, null);
  assert.equal(coverageCell(row, COVERAGE_COLUMNS[5]).status, "missing");
  assert.equal(
    coverageCell({ active_published_packages: 1 }, COVERAGE_COLUMNS[5]).status,
    "published",
  );
  assert.equal(
    coverageCell({ tod_profiles: "9" }, COVERAGE_COLUMNS[1]).count,
    null,
  );
  const summary = coverageSummary([
    row,
    { ...row, tariff_category_families: 0 },
  ]);
  assert.equal(summary[0].jurisdictions, 1);
  assert.equal(summary[1].jurisdictions, 2);
  assert.equal(summary[0].total, 2);
  assert.deepEqual(
    matchingTopics(
      [
        {
          id: "settlement",
          title: "Energy settlement",
          summary: "Banking cycle",
          scope: "State",
        },
      ],
      " BANKING ",
    ),
    ["settlement"],
  );
  assert.match(mapEdgePath({ source: "open-access", target: "losses" }), /^M /);
  assert.equal(mapEdgePath({ source: "bad", target: "tod" }), "");
});

test("map API is public, documented, bounded and read-only", async (t) => {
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
  const response = await fetch(
    `${base}/brain-map?${new URLSearchParams(input)}`,
  );
  assert.equal(response.status, 200);
  const text = await response.text();
  assert.ok(text.length < 150000);
  assert.equal(JSON.parse(text).context.discom_id, "msedcl");
  assert.equal(
    (
      await fetch(
        `${base}/brain-map?${new URLSearchParams(input)}&state_id=gujarat`,
      )
    ).status,
    422,
  );
  const api = await (await fetch(`${base}/openapi.json`)).json();
  assert.ok(api.paths["/brain-map"].get);
  assert.equal(store.sources().length, 0);
  assert.equal(store.packages().length, 0);
});
