const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const path = require("node:path");
const { createApp } = require("../server");
const { createService } = require("../atlas/service");
const {
  fixtureStore,
  context,
  publish,
  packageFixture,
  settlementInput,
} = require("./fixtures");
const {
  NewRaAtlasClient,
  AtlasClientError,
} = require("../../sdk/node/NewRaAtlasClient");
const { createAnalysisSnapshot, replay } = require("../../sdk/node/adapters");
let store, server, base, client, cookie, version;
test.before(async () => {
  store = fixtureStore();
  version = publish(store).atlas_version;
  server = createApp(store).listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
  client = new NewRaAtlasClient({ baseUrl: base });
});
test.after(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  store.close();
});
async function api(route, method = "GET", body, headers = {}) {
  const r = await fetch(`${base}/api/v2/atlas${route}`, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, data: await r.json(), headers: r.headers };
}
async function login(user) {
  const r = await api("/session", "POST", {
    username: user,
    password: `test-password-${user}`,
  });
  assert.equal(r.status, 200);
  return r.headers.get("set-cookie").split(";")[0];
}
test("GET, POST and Node SDK preserve context, year and exact component values", async () => {
  const a = await client.resolve(context),
    b = await client.resolveGet(context),
    c = await client.resolve({
      stateId: "maharashtra",
      discomId: "msedcl",
      categoryId: "ht-industrial-cont",
      voltageCode: "33kv",
      financialYear: "2025-26",
      procurementType: "third-party",
    });
  const page = await client.catalogue("tariffs", { stateId: "gujarat", limit: 5 });
  assert.equal(page.records.length, 5);
  assert.ok(page.records.every(record => record.state_id === "gujarat"));
  assert.equal(a.atlas_version, version);
  assert.deepEqual(a.components, b.components);
  assert.deepEqual(a.components, c.components);
});
test("writes require a session, reject cross-site origins, and use the session actor", async () => {
  assert.equal(
    (await api("/projects", "POST", { name: "Unauthorized", context })).status,
    401,
  );
  cookie = await login("editor");
  assert.equal(
    (
      await api(
        "/projects",
        "POST",
        { name: "Cross-site", context },
        { Cookie: cookie, Origin: "https://attacker.example" },
      )
    ).status,
    403,
  );
  const p = await api(
    "/projects",
    "POST",
    { name: "HTTP regression", context, user: "Forged publisher" },
    { Cookie: cookie },
  );
  assert.equal(p.status, 201);
  const a = store.auditLogs().find((a) => a.entity_id === p.data.id);
  assert.equal(a.user, "editor");
});
test("reader cannot edit and editor cannot publish or create users", async () => {
  const readCookie = await login("reader");
  assert.equal(
    (
      await api(
        "/projects",
        "POST",
        { name: "No access", context },
        { Cookie: readCookie },
      )
    ).status,
    403,
  );
  const editCookie = await login("editor");
  assert.equal(
    (
      await api(
        `/packages/${version}/withdraw`,
        "POST",
        { notes: "An editor must never withdraw published packages." },
        { Cookie: editCookie },
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await api(
        "/users",
        "POST",
        { username: "x", password: "test-new-password", role: "publisher" },
        { Cookie: editCookie },
      )
    ).status,
    403,
  );
});
test("unsupported contexts fail through calculations and structured SDK errors", async () => {
  await assert.rejects(
    client.calculate("bill", { ...context, state_id: "missing" }, {}),
    (e) =>
      e instanceof AtlasClientError &&
      e.status === 422 &&
      e.code === "requires_verification",
  );
  const r = await api("/calculate/change", "POST", {
    annual_units_kwh: "not-a-number",
  });
  assert.equal(r.status, 422);
  assert.equal(r.data.code, "invalid_number");
});
test("retired v1 cannot run unsafe arithmetic and API misses never return the SPA", async () => {
  for (const route of [
    "/api/v1/atlas/lifecycle/settlement-waterfall",
    "/api/v1/atlas/gridflex/settlement-rules",
  ]) {
    const r = await fetch(`${base}${route}`);
    assert.equal(r.status, 410);
    assert.equal((await r.json()).code, "contract_retired");
  }
  const r = await api("/not-a-real-api");
  assert.equal(r.status, 404);
  assert.equal(r.data.code, "not_found");
});
test("SDK adapter captures the published package and replay pins the same version", async () => {
  const snapshot = await createAnalysisSnapshot("gridflex", context, client);
  assert.equal(snapshot.atlas_version, version);
  const result = await replay(
    snapshot,
    "settlement",
    settlementInput(),
    client,
  );
  assert.equal(result.atlas_version, version);
  assert.equal(result.commercial.total_inr, 1444.4);
  await assert.rejects(
    createAnalysisSnapshot("gridflex", { ...context, mode: "example" }, client),
    /published Atlas version/,
  );
});
test("passports retain original definitions and version diffs identify linked projects", async () => {
  const service = createService(store),
    project = service.saveProject(
      { name: "Pinned exposure", context },
      "editor",
    );
  service.savePassport(project.id, {}, "editor");
  const next = packageFixture(store);
  next.components.find((c) => c.component_id === "oa.css").value = 2;
  const draft = service.createPackage(next, "editor"),
    delta = service.compareVersions(version, draft.atlas_version);
  assert.equal(delta.changes.find((c) => c.component_id === "oa.css").delta, 1);
  assert.ok(delta.affected_project_ids.includes(project.id));
  assert.equal(
    store
      .passports(project.id)[0]
      .resolution.components.find((c) => c.component_id === "oa.css").value,
    1,
  );
});
test("Python client agrees with Node GET/POST and preserves structured numeric errors", async () => {
  const file = path.resolve(__dirname, "../../sdk/python");
  const script = `import sys,json\nsys.path.insert(0,sys.argv[1])\nfrom newra_atlas_client import NewRaAtlasClient,AtlasClientError\nc=NewRaAtlasClient(sys.argv[2]);ctx=json.loads(sys.argv[3])\na=c.resolve(ctx);b=c.resolve_get(ctx)\nassert a['atlas_version']==b['atlas_version']\nassert a['components']==b['components']\ntry:\n c.calculate('change',ctx,{'annual_units_kwh':'NaN'})\n raise AssertionError('invalid input accepted')\nexcept AtlasClientError as e:\n assert e.status==422 and e.code=='invalid_number'\nprint(json.dumps({'version':a['atlas_version'],'components':len(a['components'])}))`;
  const { stdout } = await promisify(execFile)("python", [
    "-c",
    script,
    file,
    base,
    JSON.stringify(context),
  ]);
  const result = JSON.parse(stdout);
  assert.equal(result.version, version);
  assert.equal(result.components, 15);
});

test("new catalogue records are pending and duplicate account creation cannot reset credentials", async () => {
  const editCookie = await login("editor");
  const r = await api(
    "/records/consumerCategories",
    "POST",
    {
      id: "test-new-category",
      name: "Test category",
      verification_status: "Official Verified",
      review_status: "reviewed",
    },
    { Cookie: editCookie },
  );
  assert.equal(r.status, 201);
  assert.equal(r.data.record.review_status, "extracted");
  assert.equal(r.data.record.verification_status, "Pending review");
  const publisherCookie = await login("publisher");
  const duplicate = await api(
    "/users",
    "POST",
    { username: "editor", password: "replacement-password", role: "publisher" },
    { Cookie: publisherCookie },
  );
  assert.equal(duplicate.status, 409);
  assert.equal(
    (
      await api("/session", "POST", {
        username: "editor",
        password: "test-password-editor",
      })
    ).status,
    200,
  );
});
