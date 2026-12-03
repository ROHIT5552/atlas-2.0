const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { createStore } = require("../atlas/store");
const { tariffLibrary } = require("../atlas/tariff-library");
const { resolve } = require("../atlas/resolver");
const { createApp } = require("../server");
const { context, packageFixture, publish } = require("./fixtures");
const mh = { state_id: "maharashtra", discom_id: "msedcl" };
const gj = { state_id: "gujarat", discom_id: "dgvcl" };

test("source category codes are licensee/period scoped and research stays outside commercial use", () => {
  const store = createStore(":memory:");
  try {
    const initial = tariffLibrary(store, mh);
    assert.equal(initial.categories.length, 23);
    assert.ok(initial.categories.some((c) => c.code === "LT I(A)"));
    assert.ok(initial.categories.some((c) => c.code === "HT I(A)"));
    const industry = tariffLibrary(store, {
      ...mh,
      period_id: initial.selected_period_id,
      category_id: "HT I(A)",
    });
    assert.equal(industry.detail.rates.length, 2);
    const ehv = industry.detail.rates.find((r) => r.voltage === "EHV");
    assert.equal(ehv.charges.find((c) => c.name === "Wheeling").value, null);
    assert.ok(
      industry.detail.rates.every(
        (r) => r.commercial_use === false && r.context === null,
      ),
    );
    assert.equal(industry.detail.tod.length, 1);
    assert.equal(industry.detail.tod[0].commercial_use, false);
    assert.ok(
      industry.detail.tod[0].slots.some(
        (s) => s.rate_delta === 20 && s.unit === "%",
      ),
    );
    assert.equal(tariffLibrary(store, gj).categories.length, 6);
    assert.ok(
      !tariffLibrary(store, gj).categories.some((c) => c.code === "HT I(A)"),
    );
    assert.equal(store.packages().length, 0);
    assert.equal(store.library().tariffs.length, 882);
  } finally {
    store.close();
  }
});

test("invalid state/licensee/period/category combinations and malformed filters fail explicitly", () => {
  const store = createStore(":memory:");
  try {
    const period = tariffLibrary(store, mh).selected_period_id;
    for (const q of [
      {},
      { ...mh, state_id: "gujarat" },
      { ...mh, discom_id: "unknown" },
      { ...mh, mode: "draft" },
      { ...mh, category_id: ["HT I(A)"] },
      { ...mh, assessment_date: "2026-02-30" },
      { ...gj, period_id: period },
      { ...mh, period_id: period, category_id: "other-licensee-code" },
    ])
      assert.throws(() => tariffLibrary(store, q));
  } finally {
    store.close();
  }
});

test("assessment categories and ToD never fall back to another period or category", () => {
  const store = createStore(":memory:");
  try {
    const current = tariffLibrary(store, {
      ...mh,
      mode: "example",
      assessment_date: "2025-04-01",
    });
    assert.equal(current.periods.length, 1);
    assert.equal(current.categories.length, 6);
    assert.equal(current.assessment_categories.length, 6);
    assert.equal(current.detail.tod.length, 1);
    const commercial = current.categories.find((c) => c.code === "HT-COMM");
    assert.equal(
      tariffLibrary(store, {
        ...mh,
        mode: "example",
        assessment_date: "2025-04-01",
        category_id: commercial.id,
      }).detail.tod.length,
      0,
    );
    const earlier = tariffLibrary(store, {
      ...mh,
      mode: "example",
      assessment_date: "2025-03-31",
    });
    assert.ok(earlier.periods[0].label.startsWith("FY 2024-25"));
    assert.equal(earlier.detail.tod.length, 0);
    assert.equal(
      tariffLibrary(store, {
        ...mh,
        mode: "example",
        assessment_date: "2030-04-01",
      }).categories.length,
      0,
    );
    assert.equal(
      tariffLibrary(store, {
        ...mh,
        mode: "published",
        assessment_date: "2026-10-10",
      }).categories.length,
      0,
    );
  } finally {
    store.close();
  }
});

test("new extracted tariff categories need no generic category master and remain unapproved", () => {
  const store = createStore(":memory:");
  try {
    store.createRecord(
      "tariffs",
      {
        id: "synthetic-official-code-fixture",
        ...mh,
        consumer_category_id: "msedcl-ht-i-a",
        tariff_category_code: "HT I(A)",
        tariff_category_name: "Synthetic category fixture",
        financial_year: "FY 2025-26",
        effective_from: "2025-04-01",
        effective_until: "2026-03-31",
        voltage_level: "33 kV",
      },
      "test-editor",
    );
    const pending = tariffLibrary(store, {
      ...mh,
      assessment_date: "2025-04-01",
    });
    assert.ok(pending.periods[0].id.startsWith("pending:"));
    assert.equal(pending.detail.code, "HT I(A)");
    assert.equal(pending.detail.commercial_use, false);
    assert.equal(pending.detail.rates[0].context, null);
    const resolution = resolve(store, {
      ...context,
      consumer_category_id: "msedcl-ht-i-a",
    });
    assert.equal(resolution.status, "requires_verification");
    assert.ok(!resolution.missing_fields.includes("supported_category"));
    assert.equal(
      tariffLibrary(store, {
        ...mh,
        mode: "example",
        assessment_date: "2025-04-01",
      }).categories.length,
      6,
    );
  } finally {
    store.close();
  }
});

test("published category details use reviewed package values and disappear on withdrawal", () => {
  const store = createStore(":memory:");
  try {
    const input = packageFixture(store);
    input.rules.tariff_category = {
      code: "TEST-I",
      name: "Synthetic reviewed category",
    };
    const pack = publish(store, input);
    const data = tariffLibrary(store, {
      ...mh,
      mode: "published",
      assessment_date: "2025-04-01",
    });
    assert.equal(data.categories.length, 1);
    assert.equal(data.assessment_categories[0].code, "TEST-I");
    assert.equal(data.detail.code, "TEST-I");
    assert.equal(
      data.detail.rates[0].charges.find((c) => c.name === "energy").value,
      10,
    );
    assert.equal(data.detail.rates[0].commercial_use, true);
    assert.equal(data.detail.rates[0].context.mode, "published");
    assert.ok(
      data.detail.rates[0].source_references[0].url.startsWith("https://"),
    );
    store.transition(
      pack.atlas_version,
      "withdrawn",
      "publisher",
      "Withdraw isolated fixture to test category availability.",
    );
    assert.equal(
      tariffLibrary(store, {
        ...mh,
        mode: "published",
        assessment_date: "2025-04-01",
      }).categories.length,
      0,
    );
  } finally {
    store.close();
  }
});

test("assessment selector includes categories across active published periods without generic masters", () => {
  const store = createStore(":memory:");
  try {
    publish(store, packageFixture(store));
    const other = packageFixture(store);
    other.context = {
      ...context,
      consumer_category_id: "msedcl-source-fixture",
    };
    other.effective_from = "2025-06-01";
    other.effective_until = "2025-12-31";
    other.rules.tariff_category = {
      code: "TEST-II",
      name: "Second synthetic schedule category",
    };
    // A reviewed package can stand alone without a duplicate generic category master.
    // Register the extracted tariff before publication, as in the editor workflow.
    store.createRecord(
      "tariffs",
      {
        id: "second-synthetic-category",
        ...other.context,
        tariff_category_code: "TEST-II",
        financial_year: "FY 2025-26",
        effective_from: other.effective_from,
        effective_until: other.effective_until,
      },
      "editor",
    );
    publish(store, other);
    const data = tariffLibrary(store, {
      ...mh,
      mode: "published",
      assessment_date: "2025-10-10",
    });
    assert.equal(data.periods.length, 2);
    assert.equal(data.categories.length, 1);
    assert.equal(data.assessment_categories.length, 2);
    assert.ok(data.assessment_categories.some((c) => c.code === "TEST-II"));
    assert.equal(
      resolve(store, { ...other.context, assessment_date: "2025-10-10" })
        .status,
      "resolved",
    );
    const after = tariffLibrary(store, {
      ...mh,
      mode: "published",
      assessment_date: "2026-01-01",
    });
    assert.equal(after.assessment_categories.length, 1);
    assert.ok(!after.assessment_categories.some((c) => c.code === "TEST-II"));
  } finally {
    store.close();
  }
});

test("public tariff endpoint is documented and does not register or approve evidence", async (t) => {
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
  const response = await fetch(
    `${base}/tariff-library?state_id=maharashtra&discom_id=msedcl&category_id=${encodeURIComponent("HT I(A)")}`,
  );
  assert.equal(response.status, 200);
  assert.ok(response.headers.get("x-request-id"));
  assert.equal((await response.json()).detail.code, "HT I(A)");
  assert.equal(
    (await fetch(`${base}/tariff-library?state_id=gujarat&discom_id=msedcl`))
      .status,
    422,
  );
  const spec = await (await fetch(`${base}/openapi.json`)).json();
  assert.ok(
    spec.paths["/tariff-library"].get.parameters.some(
      (p) => p.name === "state_id" && p.required,
    ),
  );
  assert.equal(store.sources().length, 0);
  assert.equal(store.packages().length, 0);
});
