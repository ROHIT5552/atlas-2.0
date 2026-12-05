const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash, randomBytes } = require("node:crypto");
const { once } = require("node:events");
const { Client } = require("pg");
const { createApp } = require("../server");
const { createStore } = require("../atlas/store");
const { createPostgresStore } = require("../atlas/postgres-store");
const {
  validateReferenceImport,
} = require("../atlas/reference-import-formats");
const { readConfig } = require("../platform/config");

const postgresUrl = process.env.ATLAS_TEST_POSTGRES_URL;
const formatsPath = "/reference-imports/formats";
const datasets = [
  "central-law",
  "incentives",
  "official-recheck",
  "open-access",
  "regulatory",
  "settlement-rulebook",
  "state-settlement",
  "tod",
];
const referenceFiles = {
  "central-law": "central-law-review-2026-10-10",
  incentives: "incentives-review-2026-10-12",
  "official-recheck": "official-recheck-2026-10-17",
  "open-access": "open-access-review-2026-10-10",
  regulatory: "regulatory-review-2026-10-10",
  "settlement-rulebook": "settlement-rulebook-review-2026-10-19",
  "state-settlement": "state-settlement-review-2026-10-10",
  tod: "tod-review-2026-10-10",
};

async function serve(t, store) {
  const server = createApp(store, {
    config: { ...readConfig({}), logging: false },
  }).listen(0, "127.0.0.1");
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await store.close();
  });
  await once(server, "listening");
  const origin = `http://127.0.0.1:${server.address().port}`;
  return (route, { document, cookie, credentials } = {}) => {
    const body =
      credentials ?? (document === undefined ? undefined : { document });
    return fetch(origin + "/api/v2/atlas" + route, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        ...(body === undefined
          ? {}
          : { Origin: origin, "Content-Type": "application/json" }),
        ...(cookie === undefined ? {} : { Cookie: cookie }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
  };
}

async function login(api, username, password) {
  const response = await api("/session", {
    credentials: { username, password },
  });
  assert.equal(response.status, 200);
  return response.headers.get("Set-Cookie").split(";")[0];
}

test("each Atlas reference dataset has a downloadable example that matches only its format", async (t) => {
  const store = createStore(":memory:");
  const api = await serve(t, store);
  const response = await api(formatsPath);
  assert.equal(response.status, 200);
  const { formats, draft_storage_available } = await response.json();
  assert.equal(draft_storage_available, false);
  assert.deepEqual(formats.map(({ id }) => id).sort(), datasets);

  for (const { id, example_filename } of formats) {
    const example = await api(`${formatsPath}/${id}/example`);
    assert.equal(example.status, 200);
    assert.match(example.headers.get("Content-Type"), /^application\/json/);
    assert.equal(
      example.headers.get("Content-Disposition"),
      `attachment; filename="${example_filename}"`,
    );
    const document = await example.json();
    assert.deepEqual(validateReferenceImport(id, document), document);
    assert.throws(
      () => validateReferenceImport(id, { ...document, commercial_use: true }),
      { code: "invalid_reference_import" },
    );
    for (const other of datasets.filter((dataset) => dataset !== id))
      assert.throws(() => validateReferenceImport(other, document), {
        code: "invalid_reference_import",
      });
    const incumbent = require("../reference/" + referenceFiles[id] + ".json");
    assert.deepEqual(validateReferenceImport(id, incumbent), incumbent);
  }
  assert.equal((await api(formatsPath + "/unknown/example")).status, 404);
  assert.equal((await api("/reference-imports/tod")).status, 401);
  const username = "import-editor";
  const password = randomBytes(18).toString("hex");
  store.addUser(username, password, "editor");
  const cookie = await login(api, username, password);
  assert.equal((await api("/reference-imports/tod", { cookie })).status, 409);
});

test(
  "PostgreSQL validates and saves import drafts once without changing active ToD data",
  { skip: !postgresUrl, timeout: 60_000 },
  async (t) => {
    assert.match(
      new URL(postgresUrl).pathname.slice(1),
      /^atlas_api_verify_\d+$/,
    );
    const store = createPostgresStore(postgresUrl);
    const api = await serve(t, store);
    const client = new Client({ connectionString: postgresUrl });
    t.after(() => client.end());
    await client.connect();

    const tag = randomBytes(8).toString("hex");
    const writer = `import-editor-${tag}`;
    const reader = `import-reader-${tag}`;
    const password = randomBytes(18).toString("hex");
    await store.withRequest({ write: true, readModel: false }, async () => {
      await store.addUser(writer, password, "editor");
      await store.addUser(reader, password, "reader");
    });
    const cookie = await login(api, writer, password);
    const readerCookie = await login(api, reader, password);
    const catalogue = await (await api(formatsPath)).json();
    assert.equal(catalogue.draft_storage_available, true);
    const before = await (await api("/tod?assessment_date=2026-12-05")).text();
    assert.equal(JSON.parse(before).commercial_use, false);
    const route = "/reference-imports/tod";
    const document = await (await api(formatsPath + "/tod/example")).json();
    document.scope_note += ` Import verification ${tag}.`;

    const anonymous = await api(route, { document });
    assert.equal(anonymous.status, 401);
    assert.equal((await api(route, { cookie: readerCookie })).status, 403);
    assert.equal(
      (await api(route, { cookie: readerCookie, document })).status,
      403,
    );
    assert.equal(
      (await api(route, { cookie, document: { ...document, groups: "wrong" } }))
        .status,
      422,
    );
    const other = await (await api(formatsPath + "/incentives/example")).json();
    assert.equal((await api(route, { cookie, document: other })).status, 422);

    const responses = await Promise.all([
      api(route, { cookie, document }),
      api(route, { cookie, document }),
    ]);
    assert.deepEqual(
      responses.map((response) => response.status).sort(),
      [200, 201],
    );
    const results = await Promise.all(
      responses.map((response) => response.json()),
    );
    const saved = results.find(({ created }) => created).draft;
    assert.deepEqual(results.find(({ created }) => !created).draft, saved);
    assert.equal(saved.dataset, "tod");
    assert.equal(saved.status, "draft");
    assert.equal(saved.uploaded_by, writer);
    assert.ok(Number.isFinite(Date.parse(saved.uploaded_at)));
    const expectedJson = JSON.stringify(document);
    assert.equal(
      saved.source_sha256,
      createHash("sha256").update(expectedJson).digest("hex"),
    );
    assert.equal(Object.hasOwn(saved, "document"), false);
    const {
      rows: [stored],
    } = await client.query(
      "SELECT payload::text AS payload FROM atlas.reference_import_drafts WHERE id = $1",
      [saved.id],
    );
    assert.equal(stored.payload, expectedJson);

    const { drafts } = await (await api(route, { cookie })).json();
    assert.deepEqual(
      drafts.find(({ id }) => id === saved.id),
      saved,
    );
    for (const dataset of datasets.filter((id) => id !== "tod")) {
      const document = await (
        await api(formatsPath + "/" + dataset + "/example")
      ).json();
      const response = await api("/reference-imports/" + dataset, {
        cookie,
        document,
      });
      assert.ok([200, 201].includes(response.status), dataset);
      const { draft } = await response.json();
      assert.equal(draft.dataset, dataset);
      assert.equal(draft.status, "draft");
    }
    assert.equal(
      await (await api("/tod?assessment_date=2026-12-05")).text(),
      before,
    );
  },
);
