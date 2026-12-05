const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { randomBytes } = require("node:crypto");
const path = require("node:path");
const { createApp } = require("../server");
const { createPostgresStore } = require("../atlas/postgres-store");
const { readConfig } = require("../platform/config");
const { context, packageFixture, settlementInput } = require("./fixtures");

const url = process.env.ATLAS_TEST_POSTGRES_URL;

test(
  "PostgreSQL serves Atlas reads and commits authorized writes",
  {
    skip: !url,
    timeout: 100000,
  },
  async (t) => {
    const testDatabase = new URL(url).pathname.slice(1);
    assert.match(
      testDatabase,
      /^atlas_api_verify_\d+$/,
      "Use an isolated Atlas verification database",
    );
    const store = createPostgresStore(url);
    const tag = randomBytes(6).toString("hex");
    const publisher = `verify-publisher-${tag}`;
    const editor = `verify-editor-${tag}`;
    const reviewer = `verify-reviewer-${tag}`;
    const reader = `verify-reader-${tag}`;
    const password = randomBytes(24).toString("hex");
    const config = {
      ...readConfig({}),
      logging: false,
      clientDist: path.join(__dirname, "fixtures/frontend"),
    };
    const server = createApp(store, { config }).listen(0, "127.0.0.1");
    t.after(async () => {
      await new Promise((resolve) => server.close(resolve));
      await store.close();
    });
    await once(server, "listening");
    const origin = `http://127.0.0.1:${server.address().port}`;

    async function api(
      route,
      { method = "GET", body, cookie, status = 200 } = {},
    ) {
      const response = await fetch(`${origin}/api/v2/atlas${route}`, {
        method,
        headers: {
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          ...(cookie ? { Cookie: cookie } : {}),
          ...(method === "GET" ? {} : { Origin: origin }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = await response.json();
      assert.equal(
        response.status,
        status,
        `${method} ${route.split("?")[0]} (${data.code || "response"})`,
      );
      assert.ok(response.headers.get("X-Request-ID"));
      return { data, headers: response.headers };
    }
    async function login(username) {
      const { headers, data } = await api("/session", {
        method: "POST",
        body: { username, password },
      });
      assert.equal(data.user.username, username);
      return headers.get("set-cookie").split(";")[0];
    }

    assert.ok(await store.ping());
    await store.withRequest({ write: true, readModel: false }, () =>
      store.addUser(publisher, password, "publisher"),
    );
    const ready = await api("/health/ready");
    assert.equal(ready.headers.get("X-Atlas-Database"), "postgresql");
    assert.equal(ready.data.checks.database, true);
    const query = new URLSearchParams(context).toString();
    const publicReads = [
      "/health/live",
      "/openapi.json",
      "/bootstrap",
      "/coverage",
      "/data-quality",
      "/brain-map",
      "/regulatory-overview",
      "/review-packet/msedcl",
      "/regulatory-review",
      "/open-access",
      "/central-laws",
      "/settlement-rules",
      "/tariff-library",
      "/incentives",
      "/tod",
      "/session",
      "/knowledge/status",
      "/catalogue/tariffs",
      "/resolve",
      "/calendar",
      "/sources",
      "/packages",
      "/events",
      "/records/states",
      "/search",
    ];
    for (const route of publicReads)
      await api(`${route}?${query}&q=maharashtra`);

    const scope = {
      state_id: context.state_id,
      discom_id: context.discom_id,
      assessment_date: context.assessment_date,
    };
    const dashboard = await api("/regulatory-overview", {
      method: "POST",
      body: { ...scope, representation: "dashboard" },
    });
    assert.equal(dashboard.data.selection.state.id, scope.state_id);
    assert.equal(dashboard.headers.get("cache-control"), "no-store");
    await api("/regulatory-overview", {
      method: "POST",
      body: { ...scope, state_id: [scope.state_id] },
      status: 422,
    });
    const selector = await api("/tariff-library", {
      method: "POST",
      body: { ...scope, representation: "assessment-categories" },
    });
    assert.deepEqual(Object.keys(selector.data), ["assessment_categories"]);
    const left = await api("/search?q=maharashtra");
    const right = await api("/search", {
      method: "POST",
      body: { q: "maharashtra" },
    });
    assert.deepEqual(left.data, right.data);

    const publisherCookie = await login(publisher);
    for (const [username, role] of [
      [editor, "editor"],
      [reviewer, "reviewer"],
      [reader, "reader"],
    ])
      await api("/users", {
        method: "POST",
        cookie: publisherCookie,
        body: { username, password, role },
        status: 201,
      });
    const editorCookie = await login(editor);
    const reviewerCookie = await login(reviewer);
    const readerCookie = await login(reader);
    await api("/projects", {
      method: "POST",
      body: { name: "Not authorized", context },
      status: 401,
    });
    await api("/projects", {
      method: "POST",
      cookie: readerCookie,
      body: { name: "Read only", context },
      status: 403,
    });

    const type = "consumerCategories";
    const category = `verify-category-${tag}`;
    await api(`/records/${type}`, {
      method: "POST",
      cookie: editorCookie,
      body: { id: category, name: "Verification category" },
      status: 201,
    });
    await api(`/records/${type}/${category}`, {
      method: "PATCH",
      cookie: reviewerCookie,
      body: { revision: 1, fields: { name: "Updated category" } },
    });
    await api(`/records/${type}/${category}`, {
      method: "PATCH",
      cookie: reviewerCookie,
      body: { revision: 1, fields: { name: "Stale update" } },
      status: 409,
    });
    const revised = await api(`/catalogue/${type}?q=${category}`);
    assert.ok(
      revised.data.records.some(
        (row) => row.id === category && row.revision === 2,
      ),
    );

    let sourceInput;
    packageFixture({
      saveSource(input) {
        sourceInput = input;
        return { id: "placeholder" };
      },
      reviewSource() {},
    });
    const source = (
      await api("/sources", {
        method: "POST",
        cookie: editorCookie,
        body: {
          ...sourceInput,
          title: `Synthetic PostgreSQL test ${tag}`,
          url: `https://example.org/atlas-test-${tag}.pdf`,
        },
        status: 201,
      })
    ).data;
    assert.ok(source.id);
    await api(`/sources/${source.id}/review`, {
      method: "POST",
      cookie: reviewerCookie,
      body: { notes: "Isolated PostgreSQL fixture independently verified." },
    });
    const input = packageFixture({
      saveSource: () => source,
      reviewSource() {},
    });
    const draft = (
      await api("/packages", {
        method: "POST",
        cookie: editorCookie,
        body: input,
        status: 201,
      })
    ).data;
    const notes = {
      notes: "Isolated PostgreSQL fixture independently verified.",
    };
    await api(`/packages/${draft.atlas_version}/review`, {
      method: "POST",
      cookie: reviewerCookie,
      body: notes,
    });
    await api(`/packages/${draft.atlas_version}/publish`, {
      method: "POST",
      cookie: publisherCookie,
      body: notes,
    });
    const resolved = await api(`/resolve?${query}`);
    assert.equal(resolved.data.atlas_version, draft.atlas_version);
    await api("/calculate/settlement", {
      method: "POST",
      body: { context, ...settlementInput() },
    });

    const project = (
      await api("/projects", {
        method: "POST",
        cookie: editorCookie,
        body: { name: `PostgreSQL assessment ${tag}`, context },
        status: 201,
      })
    ).data;
    const passport = (
      await api(`/projects/${project.id}/passports`, {
        method: "POST",
        cookie: editorCookie,
        body: {},
        status: 201,
      })
    ).data;
    assert.equal(passport.project_id, project.id);
    await api("/projects", { cookie: readerCookie });
    await api(`/passports?project_id=${project.id}`, { cookie: readerCookie });
    await api("/audit", { cookie: readerCookie });
    await api("/knowledge/documents", { cookie: readerCookie });
    await api("/operations", { cookie: publisherCookie });
    await api(`/packages/${draft.atlas_version}/withdraw`, {
      method: "POST",
      cookie: publisherCookie,
      body: notes,
    });
    const { data: withdrawn } = await api(`/packages/${draft.atlas_version}`);
    assert.equal(withdrawn.publication_status, "withdrawn");
    await api("/session", { method: "DELETE", cookie: editorCookie });
    assert.equal(
      (await api("/session", { cookie: editorCookie })).data.user,
      null,
    );
  },
);
