const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { createApp } = require("../server");
const { createStore } = require("../atlas/store");
const { createCatalogue } = require("../atlas/catalogue");
const { readConfig } = require("../platform/config");
const { createTelemetry } = require("../platform/http");
const { context: fixtureContext, publish } = require("./fixtures");

async function serve(t, options = {}) {
  const store = createStore(":memory:");
  const lines = [];
  const telemetry = createTelemetry({
    write: (line) => lines.push(JSON.parse(line)),
  });
  const config = {
    ...readConfig({}),
    clientDist: __dirname + "/fixtures/frontend",
    ...options,
  };
  const app = createApp(store, { config, telemetry });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    store.close();
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const fetchApi = (route, init) => fetch(`${base}/api/v2/atlas${route}`, init);
  return { store, app, base, fetchApi, lines };
}
const post = (body, headers = {}) => ({
  method: "POST",
  headers: { "Content-Type": "application/json", ...headers },
  body: JSON.stringify(body),
});

test("runtime configuration fails early on unsafe or invalid deployment settings", () => {
  for (const env of [
    { PORT: "NaN" },
    { PORT: "65536" },
    { ATLAS_SECURE_COOKIE: "yes" },
    { ATLAS_TRUST_PROXY_HOPS: "-1" },
    { NODE_ENV: "production" },
    { NODE_ENV: "production", ATLAS_PUBLIC_URL: "http://atlas.example" },
    { ATLAS_ALLOWED_ORIGINS: "https://atlas.example/path" },
  ])
    assert.throws(() => readConfig(env));
  const config = readConfig({
    NODE_ENV: "production",
    ATLAS_PUBLIC_URL: "https://atlas.example",
    ATLAS_TRUST_PROXY_HOPS: "1",
  });
  assert.equal(config.secureCookie, true);
  assert.equal(config.trustProxy, 1);
});

test("catalogue pages reach every record exactly once and bound invalid inputs", () => {
  const store = createStore(":memory:");
  try {
    const catalogue = createCatalogue(store),
      ids = [];
    for (let offset = 0; offset < 900; offset += 100)
      ids.push(
        ...catalogue
          .page("tariffs", { limit: "100", offset: String(offset) })
          .records.map((r) => r.id),
      );
    assert.equal(ids.length, 882);
    assert.equal(new Set(ids).size, 882);
    const scoped = catalogue.page("tariffs", {
      state_id: "gujarat",
      discom_id: "ugvcl",
      limit: "100",
    });
    assert.ok(scoped.records.length);
    assert.ok(
      scoped.records.every(
        (r) => r.state_id === "gujarat" && r.discom_id === "ugvcl",
      ),
    );
    assert.equal(
      catalogue.page("tariffs", { q: "%" }).pagination.total,
      store.records("tariffs").filter((r) => JSON.stringify(r).includes("%"))
        .length,
    );
    assert.equal(
      catalogue.page("tariffs", { q: "' OR 1=1 --" }).pagination.total,
      0,
    );
    for (const value of ["0", "101", "-1", "1.5", "Infinity", ["25"]])
      assert.throws(() => catalogue.page("tariffs", { limit: value }));
    assert.throws(() => catalogue.search(["bad"]));
  } finally {
    store.close();
  }
});

test("cached reference data is immutable and refreshes after committed edits and rollback", () => {
  const store = createStore(":memory:");
  try {
    const first = store.library();
    assert.equal(store.library(), first);
    assert.ok(Object.isFrozen(first.tariffs[0]));
    const id = first.tariffs[0].id;
    store.updateRecord(
      "tariffs",
      id,
      { name: "Updated cache record" },
      "test",
      1,
    );
    const second = store.library();
    assert.notEqual(second, first);
    assert.equal(
      second.tariffs.find((r) => r.id === id).name,
      "Updated cache record",
    );
    assert.throws(() =>
      store.transaction(() => {
        store.sql
          .prepare(
            "UPDATE records SET payload=json_set(payload,'$.name','rolled back') WHERE kind=? AND id=?",
          )
          .run("tariffs", id);
        throw new Error("rollback");
      }),
    );
    assert.equal(
      store.library().tariffs.find((r) => r.id === id).name,
      "Updated cache record",
    );
    assert.notEqual(first.tariffs[0].name, "Updated cache record");
  } finally {
    store.close();
  }
});

test("HTTP failures retain request IDs, reject malformed bodies and hide internal details", async (t) => {
  const { fetchApi, base, store, lines } = await serve(t);
  for (const [init, expected, code] of [
    [
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{broken",
      },
      400,
      "invalid_json",
    ],
    [post([]), 400, "invalid_body"],
    [
      {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: "secret=not-json",
      },
      415,
      "unsupported_media_type",
    ],
    [
      post({ username: {}, password: "private-password" }),
      422,
      "validation_error",
    ],
  ]) {
    const response = await fetchApi("/session", init),
      data = await response.json();
    assert.equal(response.status, expected);
    assert.equal(data.code, code);
    assert.equal(data.request_id, response.headers.get("X-Request-ID"));
    assert.match(
      response.headers.get("Content-Type"),
      /application\/problem\+json/,
    );
  }
  const missing = await fetch(
    `${base}/api/no-such-route?password=private-query`,
  );
  assert.equal(missing.status, 404);
  assert.ok((await missing.json()).request_id);
  // Inject a dependency failure and verify it never appears in the public response or access log.
  store.library = () => {
    throw new Error("private-database-path-and-secret");
  };
  const failure = await fetchApi("/bootstrap");
  assert.equal(failure.status, 500);
  assert.ok(!(await failure.text()).includes("private-database"));
  const logged = JSON.stringify(lines);
  assert.ok(!logged.includes("private-query"));
  assert.ok(!logged.includes("private-password"));
  assert.ok(!logged.includes("private-database"));
});

test("API request limits run before JSON parsing", async (t) => {
  const { fetchApi } = await serve(t, { apiRateLimit: 1 });
  assert.equal((await fetchApi("/bootstrap")).status, 200);
  const response = await fetchApi("/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{",
  });
  assert.equal(response.status, 429);
  const problem = await response.json();
  assert.equal(problem.code, "rate_limited");
  assert.equal(problem.request_id, response.headers.get("X-Request-ID"));
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});

test("deep frontend routes keep document caching and missing assets return a problem", async (t) => {
  const { base } = await serve(t);
  for (const method of ["GET", "HEAD"]) {
    const page = await fetch(base + "/tariffs", {
      method,
      headers: { Accept: "text/html" },
    });
    assert.equal(page.status, 200);
    assert.match(page.headers.get("Content-Type"), /text\/html/);
    assert.equal(page.headers.get("Cache-Control"), "no-cache");
  }
  const jsonNavigation = await fetch(base + "/tariffs", {
    headers: { Accept: "application/json" },
  });
  assert.equal(jsonNavigation.status, 404);

  const submittedRequestId = "caller-supplied-id";
  const asset = await fetch(base + "/assets/missing-test-file.js", {
    headers: { "X-Request-ID": submittedRequestId },
  });
  assert.equal(asset.status, 404);
  assert.match(asset.headers.get("Content-Type"), /application\/problem\+json/);
  assert.equal(asset.headers.get("Cache-Control"), "no-store");
  const problem = await asset.json();
  assert.equal(problem.code, "not_found");
  assert.equal(problem.request_id, asset.headers.get("X-Request-ID"));
  assert.notEqual(problem.request_id, submittedRequestId);
  assert.ok(!problem.detail.includes("missing-test-file.js"));
  assert.equal(
    (await fetch(base + "/brand/missing-test-logo.png")).status,
    404,
  );
});

test("unsupported JSON character sets produce a fixed public message", async (t) => {
  const { fetchApi } = await serve(t);
  const response = await fetchApi("/session", {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=iso-8859-1" },
    body: "{}",
  });
  assert.equal(response.status, 415);
  const problem = await response.json();
  assert.equal(problem.code, "unsupported_media_type");
  assert.equal(problem.detail, "Send JSON using UTF-8");
});

test("origin protection compares schemes and successful logins do not consume failure budget", async (t) => {
  const { fetchApi, base, store } = await serve(t, { loginRateLimit: 2 });
  store.addUser("operator", "unique-password-123", "publisher");
  const credentials = { username: "operator", password: "unique-password-123" };
  assert.equal(
    (
      await fetchApi(
        "/session",
        post(credentials, { Origin: base.replace("http:", "https:") }),
      )
    ).status,
    403,
  );
  for (let i = 0; i < 3; i++)
    assert.equal(
      (await fetchApi("/session", post(credentials, { Origin: base }))).status,
      200,
    );
  for (let i = 0; i < 2; i++)
    assert.equal(
      (await fetchApi("/session", post({ ...credentials, password: "wrong" })))
        .status,
      401,
    );
  const blocked = await fetchApi("/session", post(credentials));
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get("Retry-After")) > 0);
});

test("health reports real dependencies and publisher-only operations; headers protect the frontend", async (t) => {
  const { fetchApi, app, base, store } = await serve(t);
  assert.equal((await fetchApi("/health/live")).status, 200);
  assert.equal((await fetchApi("/health/ready")).status, 200);
  app.locals.draining = true;
  assert.equal((await fetchApi("/health/ready")).status, 503);
  assert.equal((await fetchApi("/health/live")).status, 200);
  assert.equal((await fetchApi("/operations")).status, 401);
  store.addUser("publisher", "unique-password-123", "publisher");
  const login = await fetchApi(
    "/session",
    post({ username: "publisher", password: "unique-password-123" }),
  );
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const operations = await fetchApi("/operations", {
    headers: { Cookie: cookie },
  });
  assert.equal(operations.status, 200);
  const data = await operations.json();
  assert.ok(data.runtime.requests > 0);
  assert.equal(data.database.schema_version, 5);
  const page = await fetch(base);
  assert.match(
    page.headers.get("Content-Security-Policy"),
    /script-src 'self'/,
  );
  assert.equal(page.headers.get("X-Frame-Options"), "DENY");
  assert.equal(page.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(page.headers.get("X-Powered-By"), null);
  assert.equal(page.headers.get("Cache-Control"), "no-cache");
});

test("readiness fails if the frontend is missing; API documentation covers paginated reads", async (t) => {
  const { fetchApi } = await serve(t, {
    clientDist: __dirname + "/missing-frontend",
  });
  assert.equal((await fetchApi("/health/ready")).status, 503);
  const document = await (await fetchApi("/openapi.json")).json();
  assert.equal(document.openapi, "3.1.0");
  assert.ok(document.paths["/catalogue/{kind}"].get);
  assert.ok(document.paths["/operations"].get.security.length);
  const paged = await fetchApi("/catalogue/tariffs?limit=25");
  const data = await paged.json();
  assert.equal(data.records.length, 25);
  assert.equal(data.pagination.total, 882);
  assert.ok(JSON.stringify(data).length < 40000);
  assert.equal((await fetchApi("/catalogue/tariffs?limit=101")).status, 422);
});

test("JSON body reads match legacy GET filters and preserve authentication and origin checks", async (t) => {
  const { fetchApi, base, store } = await serve(t);
  const published = publish(store);
  const scope = {
    state_id: fixtureContext.state_id,
    discom_id: fixtureContext.discom_id,
    assessment_date: fixtureContext.assessment_date,
  };
  const comparison = {
    before: published.atlas_version,
    after: published.atlas_version,
  };
  for (const [path, filters] of [
    ["/passports", {}],
    ["/compare", comparison],
  ])
    assert.equal((await fetchApi(path, post(filters))).status, 401, path);

  const credentials = {
    username: "read-only-user",
    password: "isolated-test-password",
  };
  store.addUser(credentials.username, credentials.password, "reader");
  const login = await fetchApi("/session", post(credentials));
  assert.equal(login.status, 200);
  const Cookie = login.headers.get("set-cookie").split(";")[0];
  const document = await (await fetchApi("/openapi.json")).json();

  for (const [path, filters, specPath = path] of [
    ["/brain-map", scope],
    [
      "/central-laws",
      { q: "electricity", assessment_date: scope.assessment_date },
    ],
    ["/data-quality", { assessment_date: scope.assessment_date }],
    ["/incentives", { ...scope, limit: 2, offset: 0 }],
    ["/open-access", scope],
    [
      "/settlement-rules",
      { ...scope, power_type: "green", capacity_pct: 50.5 },
    ],
    ["/tod", scope],
    ["/calendar", fixtureContext],
    ["/feed/lens", fixtureContext, "/feed/{product}"],
    ["/catalogue/tariffs", { limit: 2, offset: 1 }, "/catalogue/{kind}"],
    ["/passports", {}],
    ["/compare", comparison],
  ]) {
    const route = document.paths[specPath];
    assert.ok(route.get, `${specPath} retains GET`);
    assert.deepEqual(route.post.security, route.get.security);
    assert.deepEqual(
      route.post.parameters,
      route.get.parameters.filter((parameter) => parameter.in === "path"),
    );
    assert.equal(
      route.post.requestBody.content["application/json"].schema
        .additionalProperties,
      false,
    );

    const legacy = await fetchApi(`${path}?${new URLSearchParams(filters)}`, {
      headers: { Cookie },
    });
    const current = await fetchApi(
      path,
      post(filters, { Cookie, Origin: base }),
    );
    assert.equal(legacy.status, 200, `GET ${path}`);
    assert.equal(current.status, 200, `POST ${path}`);
    assert.equal(current.headers.get("Cache-Control"), "no-store");
    const before = await legacy.json();
    const after = await current.json();
    if (path === "/data-quality") {
      delete before.assessed_at;
      delete after.assessed_at;
    }
    assert.deepEqual(after, before, path);
  }
  for (const filters of [
    { limit: 101 },
    { offset: 0.5 },
    { unknown: "not a filter" },
    { state_id: [] },
  ])
    assert.equal(
      (await fetchApi("/catalogue/tariffs", post(filters))).status,
      422,
    );
  assert.equal(
    (
      await fetchApi(
        "/catalogue/tariffs",
        post({ limit: 1 }, { Origin: "https://outside.example" }),
      )
    ).status,
    403,
  );
});
