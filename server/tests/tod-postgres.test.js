const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const path = require("node:path");
const { createApp } = require("../server");
const { createStore } = require("../atlas/store");
const { createPostgresStore } = require("../atlas/postgres-store");
const { readConfig } = require("../platform/config");

const url = process.env.ATLAS_TEST_POSTGRES_URL;

async function serve(t, store) {
  const config = {
    ...readConfig({}),
    logging: false,
    clientDist: path.join(__dirname, "fixtures/frontend"),
  };
  const server = createApp(store, { config }).listen(0, "127.0.0.1");
  t.after(async () => {
    server.closeAllConnections();
    try {
      await new Promise((resolve) => server.close(resolve));
    } finally {
      await store.close();
    }
  });
  await once(server, "listening");
  return `http://127.0.0.1:${server.address().port}`;
}

async function request(origin, route, body) {
  return fetch(`${origin}/api/v2/atlas${route}`, {
    ...(body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json", Origin: origin },
          body: JSON.stringify(body),
        }),
    signal: AbortSignal.timeout(10_000),
  });
}

async function assertParity(origins, label, route, body, status = 200) {
  const [file, database] = await Promise.all(
    origins.map((origin) => request(origin, route, body)),
  );
  assert.equal(file.status, status, `${label}, SQLite/file-backed API`);
  assert.equal(database.status, status, `${label}, PostgreSQL API`);
  assert.equal(
    database.headers.get("Content-Type"),
    file.headers.get("Content-Type"),
    label,
  );

  if (status === 200) {
    const [expected, actual] = await Promise.all([
      file.text(),
      database.text(),
    ]);
    assert.equal(actual, expected, `${label}, serialized JSON body`);
    return JSON.parse(actual);
  }

  const problem = async (response) => {
    const { request_id, ...details } = await response.json();
    assert.equal(request_id, response.headers.get("X-Request-ID"));
    assert.ok(request_id);
    return details;
  };
  const [expected, actual] = await Promise.all([
    problem(file),
    problem(database),
  ]);
  assert.deepEqual(actual, expected, `${label}, problem response`);
}

test(
  "PostgreSQL ToD responses match the file-backed API",
  { skip: !url, timeout: 60_000 },
  async (t) => {
    assert.match(
      new URL(url).pathname.slice(1),
      /^atlas_api_verify_\d+$/,
      "Use an isolated Atlas verification database with the ToD import applied",
    );
    const [file, database] = await Promise.all([
      serve(t, createStore(":memory:")),
      serve(t, createPostgresStore(url)),
    ]);
    const sources = [file, database];
    const health = await request(database, "/health/ready");
    assert.equal(health.status, 200);
    assert.equal(health.headers.get("X-Atlas-Database"), "postgresql");

    const punjab = {
      state_id: "punjab",
      discom_id: "pspcl",
      tariff_category_code: "MS",
    };
    let winterProfile;
    for (const [label, filters] of [
      ["national defaults", {}],
      [
        "state scope",
        { state_id: "maharashtra", assessment_date: "2026-12-05" },
      ],
      [
        "first summer boundary before",
        { ...punjab, assessment_date: "2026-06-15" },
      ],
      [
        "first summer boundary after",
        { ...punjab, assessment_date: "2026-06-16" },
      ],
      ["winter boundary before", { ...punjab, assessment_date: "2026-10-15" }],
      ["winter boundary after", { ...punjab, assessment_date: "2026-10-16" }],
      [
        "known category awaiting extraction",
        {
          state_id: "maharashtra",
          discom_id: "msedcl",
          tariff_category_code: "LT I(A)",
        },
      ],
    ]) {
      const query = new URLSearchParams(filters).toString();
      const read = await assertParity(
        sources,
        `GET ${label}`,
        query ? `/tod?${query}` : "/tod",
      );
      const post = await assertParity(
        sources,
        `POST ${label}`,
        "/tod",
        filters,
      );
      assert.deepEqual(post, read, label);
      if (label === "national defaults") {
        assert.equal(post.summary.total_jurisdictions, 36);
        assert.equal(post.commercial_use, false);
      }
      if (label === "winter boundary after")
        winterProfile = post.profiles.find(
          (profile) => profile.id === "pb-general",
        );
      if (label === "known category awaiting extraction") {
        assert.deepEqual(post.profiles, []);
        assert.equal(post.unextracted_categories[0]?.code, "LT I(A)");
      }
    }

    for (const [label, filters, status] of [
      ["unknown state", { state_id: "unknown-jurisdiction" }, 404],
      [
        "DISCOM outside the selected state",
        { state_id: "punjab", discom_id: "msedcl" },
        404,
      ],
      ["invalid assessment date", { assessment_date: "2026-02-30" }, 422],
    ]) {
      await assertParity(
        sources,
        `GET ${label}`,
        `/tod?${new URLSearchParams(filters)}`,
        undefined,
        status,
      );
      await assertParity(sources, `POST ${label}`, "/tod", filters, status);
    }

    assert.ok(winterProfile, "Punjab winter tariff profile");
    const illustration = {
      ...punjab,
      profile_id: winterProfile.profile_id,
      assessment_date: "2026-10-16",
      base_energy_rate: 6,
      energy_unit: winterProfile.energy_units[0],
      conditions_acknowledged: true,
      tod_units: winterProfile.slots.map((slot) => ({
        slot: slot.slot_name,
        units: 100,
      })),
    };
    const result = await assertParity(
      sources,
      "ToD illustration",
      "/tod/illustrate",
      illustration,
    );
    assert.equal(result.status, "scenario_assessment");
    assert.equal(result.rebate_inr, 50);
    assert.equal(result.commercial_use, false);
    await assertParity(
      sources,
      "ToD illustration without acknowledgment",
      "/tod/illustrate",
      { ...illustration, conditions_acknowledged: false },
      422,
    );
  },
);
