const test = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { once } = require("node:events");
const path = require("node:path");
const { createApp } = require("../server");
const { readConfig } = require("../platform/config");
const { createPostgresStore } = require("../atlas/postgres-store");
const { REFERENCE_FILES } = require("../atlas/reference-context");

const storageUrl = process.env.ATLAS_TEST_REFERENCE_PUBLISHING_URL;

async function serve(t, store) {
  const server = createApp(store, {
    config: {
      ...readConfig({}),
      logging: false,
      clientDist: path.join(__dirname, "fixtures/frontend"),
    },
  }).listen(0, "127.0.0.1");
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await store.close();
  });
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  return async (route, { body, cookie, status = 200 } = {}) => {
    const response = await fetch(origin + "/api/v2/atlas" + route, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        ...(body === undefined
          ? {}
          : { Origin: origin, "Content-Type": "application/json" }),
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    const data = await response.json();
    assert.equal(response.status, status, route + " " + (data.detail || ""));
    return { data, headers: response.headers };
  };
}

test(
  "reviewed versions go live on running Atlas servers only after publication",
  {
    skip: !storageUrl,
    timeout: 120_000,
  },
  async (t) => {
    assert.match(
      new URL(storageUrl).pathname,
      /^\/atlas_reference_publish_verify_\d+$/,
      "Use an isolated database specifically prepared for reference publishing",
    );
    const a = createPostgresStore(storageUrl);
    const b = createPostgresStore(storageUrl);
    const [api, otherApi] = await Promise.all([serve(t, a), serve(t, b)]);
    const tag = randomBytes(8).toString("hex");
    const password = randomBytes(18).toString("hex");
    const accountNames = {
      editor: "reference-editor-" + tag,
      reviewer: "reference-reviewer-" + tag,
      publisher: "reference-publisher-" + tag,
    };
    await a.withRequest({ write: true, readModel: false }, async () => {
      for (const [role, username] of Object.entries(accountNames))
        await a.addUser(username, password, role);
    });
    const cookies = {};
    for (const [role, username] of Object.entries(accountNames)) {
      const { headers } = await api("/session", {
        body: { username, password },
      });
      cookies[role] = headers.get("Set-Cookie").split(";")[0];
    }
    const { editor, reviewer, publisher } = cookies;

    const todRoute = "/tod?state_id=maharashtra&assessment_date=2026-12-05";
    const tod = (await api(todRoute)).data;
    assert.deepEqual((await otherApi(todRoute)).data, tod);
    const initialHealth = await api("/health/ready");
    assert.equal(initialHealth.headers.get("X-Atlas-Database"), "postgresql");

    const importRoute = "/reference-imports/tod";
    const example = (await api("/reference-imports/formats/tod/example")).data;
    const sampleDraft = (
      await api(importRoute, {
        cookie: editor,
        body: { document: example },
        status: 201,
      })
    ).data.draft;
    const sample = (
      await api(importRoute + "/" + sampleDraft.id, { cookie: reviewer })
    ).data;
    assert.equal(sample.draft.sample, true);
    assert.equal(
      (
        await api(importRoute + "/" + sampleDraft.id + "/approve", {
          cookie: reviewer,
          body: {},
          status: 422,
        })
      ).data.code,
      "reference_import_sample",
    );

    const real = (dataset) =>
      structuredClone(require("../reference/" + REFERENCE_FILES[dataset]));
    const incomplete = real("open-access");
    incomplete.jurisdictions.pop();
    const incompleteRoute = "/reference-imports/open-access";
    const incompleteDraft = (
      await api(incompleteRoute, {
        cookie: editor,
        body: { document: incomplete },
        status: 201,
      })
    ).data.draft;
    assert.equal(
      (
        await api(incompleteRoute + "/" + incompleteDraft.id + "/approve", {
          cookie: reviewer,
          body: {},
          status: 422,
        })
      ).data.code,
      "reference_import_integrity",
    );

    const replacement = real("tod");
    replacement.as_of = "2026-12-05";
    replacement.scope_note += " Verification " + tag + ".";
    const originalSlot = replacement.groups
      .find((group) => group.id === "mh-lt-residential")
      .slots.find((slot) => slot.rate_delta < 0);
    originalSlot.rate_delta += 0.125;
    const next = (
      await api(importRoute, {
        cookie: publisher,
        body: { document: replacement },
        status: 201,
      })
    ).data.draft;
    const draftPath = importRoute + "/" + next.id;
    assert.equal(
      (await api(draftPath, { status: 401 })).data.code,
      "unauthorized",
    );
    assert.equal(
      (
        await api("/reference-imports/incentives/" + next.id, {
          cookie: reviewer,
          status: 404,
        })
      ).data.code,
      "not_found",
    );
    assert.deepEqual(
      (await api(draftPath, { cookie: reviewer })).data.document,
      replacement,
    );
    assert.equal(
      (
        await api(draftPath + "/approve", {
          cookie: editor,
          body: {},
          status: 403,
        })
      ).data.code,
      "forbidden",
    );
    assert.equal(
      (
        await api(draftPath + "/approve", {
          cookie: publisher,
          body: {},
          status: 403,
        })
      ).data.code,
      "reference_import_self_approval",
    );
    assert.equal(
      (
        await api(draftPath + "/publish", {
          cookie: publisher,
          body: {},
          status: 409,
        })
      ).data.code,
      "reference_import_requires_approval",
    );
    const approve = (
      await api(draftPath + "/approve", { cookie: reviewer, body: {} })
    ).data.draft;
    assert.equal(approve.status, "approved");
    assert.equal(approve.approved_by, accountNames.reviewer);
    assert.equal(approve.active, false);
    assert.deepEqual((await otherApi(todRoute)).data, tod);
    assert.equal(
      (
        await api(draftPath + "/publish", {
          cookie: reviewer,
          body: {},
          status: 403,
        })
      ).data.code,
      "forbidden",
    );
    const [publication, retry] = await Promise.all([
      api(draftPath + "/publish", { cookie: publisher, body: {} }),
      api(draftPath + "/publish", { cookie: publisher, body: {} }),
    ]);
    assert.deepEqual(publication.data, retry.data);
    assert.equal(publication.data.draft.status, "published");
    assert.equal(publication.data.draft.published_by, accountNames.publisher);
    assert.equal(publication.data.draft.active, true);
    const liveTod = (await otherApi(todRoute)).data;
    assert.deepEqual((await api(todRoute)).data, liveTod);
    assert.notDeepEqual(liveTod.profiles, tod.profiles);
    assert.equal(liveTod.commercial_use, false);

    const snapshots = (
      await otherApi("/data-quality?assessment_date=2026-12-05")
    ).data.snapshots;
    for (const dataset of Object.keys(REFERENCE_FILES)) {
      if (dataset === "tod") continue;
      const document = real(dataset);
      document.as_of = "2026-12-05";
      document.scope_note += " Verification " + tag + ".";
      const route = "/reference-imports/" + dataset;
      const saved = (
        await api(route, { cookie: editor, body: { document }, status: 201 })
      ).data.draft;
      await api(route + "/" + saved.id + "/approve", {
        cookie: reviewer,
        body: {},
      });
      const updated = (
        await api(route + "/" + saved.id + "/publish", {
          cookie: publisher,
          body: {},
        })
      ).data.draft;
      assert.equal(updated.active, true);
    }
    const quality = (await otherApi("/data-quality?assessment_date=2026-12-05"))
      .data;
    assert.notDeepEqual(quality.snapshots, snapshots);
    for (const dataset of Object.keys(REFERENCE_FILES))
      assert.equal(
        quality.snapshots.find(({ id }) => id === dataset).checked_on,
        "2026-12-05",
      );
    originalSlot.rate_delta += 0.125;
    const subsequent = (
      await api(importRoute, {
        cookie: editor,
        body: { document: replacement },
        status: 201,
      })
    ).data.draft;
    const subsequentPath = importRoute + "/" + subsequent.id;
    await api(subsequentPath + "/approve", { cookie: reviewer, body: {} });
    await api(subsequentPath + "/publish", { cookie: publisher, body: {} });
    const alreadyPublished = (
      await api(draftPath + "/publish", { cookie: publisher, body: {} })
    ).data.draft;
    assert.equal(alreadyPublished.status, "published");
    assert.equal(alreadyPublished.active, false);
    assert.equal(
      (await otherApi(subsequentPath, { cookie: reviewer })).data.draft.active,
      true,
    );
    assert.notDeepEqual(
      (await otherApi(todRoute)).data.profiles,
      liveTod.profiles,
    );
    assert.equal((await otherApi("/health/ready")).data.status, "ready");
  },
);
