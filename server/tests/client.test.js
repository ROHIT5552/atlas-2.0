const test = require("node:test");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const client = import(
  pathToFileURL(path.resolve(__dirname, "../../client/src/services/atlas.js"))
);
const routes = import(
  pathToFileURL(path.resolve(__dirname, "../../client/src/atlas/routes.js"))
);
const locationState = import(
  pathToFileURL(
    path.resolve(__dirname, "../../client/src/atlas/location-state.js"),
  )
);
const visuals = import(
  pathToFileURL(
    path.resolve(__dirname, "../../client/src/atlas/visual-data.js"),
  )
);

test("research answers inherit the assessment date, use Indian local midnight and stay inside the selected period", async () => {
  const { researchDate } = await import(
    pathToFileURL(path.resolve(__dirname, "../../client/src/atlas/format.js"))
  );
  const period = {
    effective_from: "2026-04-01",
    effective_until: "2027-03-31",
  };
  const midnight = new Date("2026-10-16T22:30:00Z");
  assert.equal(researchDate(period, "2026-10-17", midnight), "2026-10-17");
  assert.equal(researchDate(period, "", midnight), "2026-10-17");
  assert.equal(researchDate(period, "2026-06-01", midnight), "2026-06-01");
  assert.equal(researchDate(period, "2025-01-01", midnight), "2026-04-01");
  assert.equal(researchDate(period, "2028-01-01", midnight), "2027-03-31");
});

test("brain-map bookmarks and cross-subject links preserve the selected visualization and exact context", async () => {
  const { navigateAtlas, readAtlasParams } = await locationState;
  const tab = browserTab(
    "/?view=brain-map&map_topic=tod&map_panel=coverage&map_layout=outline&unknown=value",
  );
  const destination = navigateAtlas(
    "tod",
    { state_id: "manipur", discom_id: "mspdcl", assessment_date: "2026-10-17" },
    {},
    "",
    tab,
  );
  assert.equal(destination.page, "tod");
  assert.equal(tab.location.pathname, "/library/tariffs/time-of-day");
  assert.equal(tab.location.search, "");
  const p = readAtlasParams(tab);
  assert.equal(p.get("map_topic"), "tod");
  assert.equal(p.get("map_panel"), "coverage");
  assert.equal(p.get("map_layout"), "outline");
  assert.equal(p.get("state_id"), "manipur");
  assert.equal(p.get("discom_id"), "mspdcl");
  assert.equal(p.get("assessment_date"), "2026-10-17");
  assert.equal(p.has("unknown"), false);
  tab.back();
  assert.equal(tab.location.pathname, "/library/brain-map");
});

function browserTab(pathname) {
  const url = (path) => new URL(path, "http://atlas.test");
  const entries = [{ url: url(pathname), state: null }];
  const session = new Map();
  let index = 0;
  return {
    get location() {
      return entries[index].url;
    },
    history: {
      get state() {
        return entries[index].state;
      },
      replaceState(state, _, href) {
        entries[index] = { url: url(href), state };
      },
      pushState(state, _, href) {
        index++;
        entries.splice(index, entries.length - index, {
          url: url(href),
          state,
        });
      },
    },
    sessionStorage: {
      getItem(key) {
        return session.get(key);
      },
      setItem(key, value) {
        session.set(key, value);
      },
    },
    open(href) {
      this.history.pushState(null, "", href);
    },
    back() {
      index--;
    },
    forward() {
      index++;
    },
  };
}

test("ToD visual splits overnight bands and applies both season and validity dates", async () => {
  const { todDaySegments } = await visuals;
  const slots = [
    {
      slot_name: "Night",
      start_time: "22:00",
      end_time: "06:00",
      months: [10],
      effective_from: "2026-10-01",
      effective_until: "2026-10-31",
    },
    { slot_name: "Day", start_time: "06:00", end_time: "22:00", months: [10] },
    {
      slot_name: "Summer",
      start_time: "00:00",
      end_time: "24:00",
      months: [6],
    },
  ];
  const day = todDaySegments(slots, "2026-10-10");
  assert.deepEqual(
    day.active.map((s) => s.slot_name),
    ["Night", "Day"],
  );
  assert.deepEqual(
    day.segments.map((s) => [s.start, s.end, day.active[s.index].slot_name]),
    [
      [0, 360, "Night"],
      [360, 1320, "Day"],
      [1320, 1440, "Night"],
    ],
  );
  assert.equal(todDaySegments(slots, "2027-10-10").segments[0].index, null);
  assert.deepEqual(todDaySegments(slots).active, []);
});

test("ToD visual exposes missing and overlapping hours instead of assigning a rate", async () => {
  const { todDaySegments } = await visuals;
  const day = todDaySegments([
    { start_time: "06:00", end_time: "12:00" },
    { start_time: "10:00", end_time: "18:00" },
  ]);
  assert.deepEqual(
    day.segments.map((s) => [s.start, s.end, s.index, s.conflict]),
    [
      [0, 360, null, false],
      [360, 600, 0, false],
      [600, 720, null, true],
      [720, 1080, 1, false],
      [1080, 1440, null, false],
    ],
  );
  assert.equal(
    todDaySegments([{ start_time: "25:00", end_time: "06:00" }]).invalid,
    true,
  );
});

test("absolute ToD rates need a known normal rate before the visual calls them a rebate", async () => {
  const { todTone } = await visuals;
  const slot = { adjustment_type: "absolute", energy_rate: 5 };
  assert.equal(todTone(slot), "rate");
  assert.equal(todTone(slot, 7), "rebate");
  assert.equal(todTone(slot, 4), "surcharge");
  assert.equal(todTone(slot, 5), "neutral");
  assert.equal(todTone({ rate_delta: -20, unit: "%" }), "rebate");
});

test("existing library bookmarks open their subject and new subject URLs resolve directly", async () => {
  const { PAGES, pageFromLocation, pagePath } = await routes;
  assert.equal(
    pageFromLocation("?view=library", "#open-access"),
    "open-access",
  );
  assert.equal(
    pageFromLocation("?view=library", "#central-laws"),
    "central-laws",
  );
  assert.equal(pageFromLocation("?view=library", "#tod"), "tod");
  assert.equal(pageFromLocation("?view=settlement"), "settlement");
  assert.equal(pageFromLocation("?view=losses"), "losses");
  assert.equal(pageFromLocation("?view=regulations"), "regulations");
  assert.equal(pageFromLocation("?view=unknown"), "overview");
  assert.equal(pageFromLocation(""), "overview");
  for (const { key } of PAGES) {
    const pathname = pagePath(key);
    assert.equal(pageFromLocation("", "", pathname), key);
    assert.doesNotMatch(pathname, /[?#]/);
  }
  assert.equal(pagePath("library"), "/library/tariffs");
  assert.equal(
    pageFromLocation("?view=workspace", "", "/coverage"),
    "coverage",
  );
});

test("regulatory navigation keeps subject bookmarks and assessment tools while making overview the entry point", async () => {
  const { NAV_GROUPS, LIBRARY_PAGES, pageFromLocation } = await routes;
  assert.equal(NAV_GROUPS[0].pages[0].key, "overview");
  assert.ok(LIBRARY_PAGES.includes("tariffs"));
  assert.ok(LIBRARY_PAGES.includes("brain-map"));
  assert.ok(!LIBRARY_PAGES.includes("workspace"));
  assert.equal(pageFromLocation("?view=workspace"), "workspace");
  assert.equal(pageFromLocation("?view=scenarios"), "scenarios");
  assert.equal(pageFromLocation("?view=library", "#unknown"), "tariffs");
  const keys = NAV_GROUPS.flatMap((group) =>
    group.pages.map((page) => page.key),
  );
  assert.equal(keys.length, new Set(keys).size);
});

test("library tabs share one workspace while retaining subject bookmarks", async () => {
  const {
    LIBRARY_PAGES,
    PAGE_PARENTS,
    libraryGroupFor,
    pageFromLocation,
    pagePath,
  } = await routes;
  const subjects = {
    tariffs: ["tariffs", "tod", "incentives"],
    "open-access": ["open-access", "settlement", "losses"],
    regulations: ["regulations", "central-laws"],
  };
  for (const [parent, tabs] of Object.entries(subjects)) {
    const group = libraryGroupFor(parent);
    assert.deepEqual(
      group.tabs.map((tab) => tab.key),
      tabs,
    );
    for (const child of tabs) {
      assert.ok(LIBRARY_PAGES.includes(child));
      assert.equal(libraryGroupFor(child), group);
      if (child !== parent) assert.equal(PAGE_PARENTS[child], parent);
      assert.equal(pageFromLocation("", "", pagePath(child)), child);
    }
  }
  assert.equal(libraryGroupFor("brain-map"), undefined);
});

test("legacy filters migrate to clean addresses and survive tab navigation, refresh, and history", async () => {
  const { navigateAtlas, replaceAtlasParams, syncAtlasLocation } =
    await locationState;
  const tab = browserTab(
    "/?view=library&state_id=maharashtra&tariff_state_id=bihar&tariff_discom_id=&tariff_period_id=period-1&assessment_date=2026-10-10&stale_filter=old#tariffs",
  );
  const original = syncAtlasLocation(tab);
  assert.equal(original.page, "tariffs");
  assert.equal(tab.location.pathname, "/library/tariffs");
  assert.equal(tab.location.search + tab.location.hash, "");
  assert.equal(original.params.get("state_id"), "bihar");
  assert.equal(original.params.get("discom_id"), "");
  assert.equal(original.params.get("assessment_date"), "2026-10-10");
  assert.equal(original.params.has("stale_filter"), false);

  replaceAtlasParams((p) => p.set("tariff_category_id", "HT-I"), tab);
  const moved = navigateAtlas(
    "regulations",
    { state_id: "maharashtra", discom_id: "" },
    {},
    "",
    tab,
  );
  assert.equal(moved.params.get("tariff_category_id"), "HT-I");
  assert.equal(syncAtlasLocation(tab).params.get("state_id"), "maharashtra");
  tab.back();
  assert.equal(syncAtlasLocation(tab).params.get("state_id"), "bihar");
  tab.forward();
  assert.equal(syncAtlasLocation(tab).params.get("state_id"), "maharashtra");
  tab.open("/coverage");
  assert.equal(syncAtlasLocation(tab).params.get("state_id"), "maharashtra");
});

test("explicit share links carry only approved view filters and are consumed on open", async () => {
  const { sharedPageHref, syncAtlasLocation } = await locationState;
  const href = sharedPageHref(
    "tariffs",
    {
      state_id: "bihar",
      discom_id: "",
      assessment_date: "2026-10-10",
      password: "ignore",
    },
    new URLSearchParams({
      tariff_category_id: "LT I(A)",
      tariff_period_id: "research:fy2026",
      map_layout: "outline",
      source_id: "unrelated",
    }),
  );
  const recipient = browserTab(href);
  const shared = syncAtlasLocation(recipient);
  assert.equal(shared.page, "tariffs");
  assert.equal(recipient.location.pathname, "/library/tariffs");
  assert.equal(recipient.location.search + recipient.location.hash, "");
  assert.equal(shared.params.get("tariff_category_id"), "LT I(A)");
  assert.equal(shared.params.get("tariff_period_id"), "research:fy2026");
  assert.equal(shared.params.get("discom_id"), "");
  for (const key of ["map_layout", "source_id", "password"])
    assert.equal(shared.params.has(key), false);

  const invalid = browserTab("/applicability?mode=permission#filters=%ZZ");
  assert.equal(syncAtlasLocation(invalid).params.size, 0);
  assert.equal(invalid.location.search + invalid.location.hash, "");
  const anchored = browserTab("/#atlas-main");
  assert.equal(syncAtlasLocation(anchored).anchor, "#atlas-main");
  assert.equal(anchored.location.hash, "#atlas-main");
});

test("context API reads send selectors in a JSON request to a clean URL", async (t) => {
  const { requestRead } = await client;
  const calls = [];
  t.mock.method(global, "fetch", async (url, options) => {
    assert.equal(options.method, "POST");
    calls.push({ url, body: JSON.parse(options.body) });
    return Response.json({ status: "requires_verification" });
  });
  assert.deepEqual(
    await requestRead("/resolve", { state_id: "maharashtra", discom_id: "" }),
    { status: "requires_verification" },
  );
  await requestRead("/catalogue/tariffs", { limit: 2, offset: 0 });
  await requestRead("/feed/load-dna", { assessment_date: "2026-12-05" });
  await requestRead("/passports", { project_id: "project" });
  await assert.rejects(requestRead("/packages", {}), {
    code: "unsupported_filter_route",
  });
  assert.deepEqual(calls, [
    {
      url: "/api/v2/atlas/resolve",
      body: { state_id: "maharashtra", discom_id: "" },
    },
    { url: "/api/v2/atlas/catalogue/tariffs", body: { limit: 2, offset: 0 } },
    {
      url: "/api/v2/atlas/feed/load-dna",
      body: { assessment_date: "2026-12-05" },
    },
    { url: "/api/v2/atlas/passports", body: { project_id: "project" } },
  ]);
});

test("browser client retries a transient read once but never repeats a save", async (t) => {
  const { request } = await client;
  let reads = 0,
    writes = 0;
  t.mock.method(global, "fetch", async (url, options) => {
    if (options.method === "POST") {
      writes++;
      return Response.json(
        { error: "Service temporarily unavailable" },
        { status: 503 },
      );
    }
    reads++;
    return reads === 1
      ? Response.json({}, { status: 503 })
      : Response.json({ records: [] });
  });
  assert.deepEqual(await request("/catalogue/tariffs"), { records: [] });
  assert.equal(reads, 2);
  await assert.rejects(
    request("/projects", { method: "POST", body: {} }),
    (error) => error.status === 503,
  );
  assert.equal(writes, 1);
});

test("browser client preserves support IDs, cancellation and unreadable-response failures", async (t) => {
  const { request } = await client;
  t.mock.method(global, "fetch", async () =>
    Response.json(
      {
        error: "Use a valid date",
        code: "validation_error",
        request_id: "support-id",
      },
      { status: 422 },
    ),
  );
  await assert.rejects(
    request("/resolve"),
    (error) =>
      error.requestId === "support-id" && error.code === "validation_error",
  );
  global.fetch = async () => new Response("<html>not json</html>");
  await assert.rejects(request("/bootstrap"), /unreadable response/);
  const abort = new AbortController();
  abort.abort();
  global.fetch = async () => {
    throw abort.signal.reason;
  };
  await assert.rejects(
    request("/bootstrap", { signal: abort.signal }),
    (error) => error.name === "AbortError",
  );
});

test("browser client correlates safe metadata without exposing request or response data", async (t) => {
  const {
    getAtlasRequestSnapshot,
    request,
    requestWithMeta,
    subscribeToAtlasRequests,
  } = await client;
  const requestId = "33e0731c-0efe-46cc-87f3-15e79de1f622";
  const snapshots = [];
  const unsubscribe = subscribeToAtlasRequests(() =>
    snapshots.push(getAtlasRequestSnapshot()),
  );
  t.after(unsubscribe);
  t.mock.method(global, "fetch", async (_url, options) => {
    assert.equal(options.credentials, "same-origin");
    return Response.json(
      { sensitive: "not part of the trace" },
      { headers: { "X-Request-ID": requestId } },
    );
  });

  const { data, meta } = await requestWithMeta("/search?q=private-query");
  assert.deepEqual(data, { sensitive: "not part of the trace" });
  assert.equal(meta.requestId, requestId);
  assert.equal(meta.attempts, 1);
  assert.equal(snapshots[0][0].phase, "pending");
  const [finished] = getAtlasRequestSnapshot();
  assert.equal(finished.phase, "success");
  assert.equal(finished.operation, "search");
  assert.equal(finished.status, 200);
  assert.equal(finished.requestId, requestId);
  assert.doesNotMatch(
    JSON.stringify(finished),
    /private-query|part of the trace|\/search/,
  );

  const before = getAtlasRequestSnapshot();
  await request("/session", { method: "POST", body: { password: "private" } });
  await request("/projects");
  await request("/knowledge/documents");
  assert.equal(getAtlasRequestSnapshot(), before);
});

test("browser client normalizes cancellation during retry and correlates malformed errors", async (t) => {
  const { request, getAtlasRequestSnapshot } = await client;
  const abort = new AbortController();
  let calls = 0;
  t.mock.method(global, "fetch", async () => {
    calls++;
    setTimeout(() => abort.abort(new Error("internal abort reason")), 0);
    throw new TypeError("network error");
  });
  await assert.rejects(
    request("/coverage", { signal: abort.signal }),
    (error) =>
      error.name === "AbortError" && error.message === "Request cancelled",
  );
  assert.equal(calls, 1);
  assert.equal(getAtlasRequestSnapshot()[0].phase, "aborted");
  assert.doesNotMatch(
    JSON.stringify(getAtlasRequestSnapshot()[0]),
    /internal abort reason/,
  );

  const requestId = "33e0731c-0efe-46cc-87f3-15e79de1f622";
  global.fetch = async () =>
    new Response("<html>unreadable</html>", {
      status: 429,
      headers: { "X-Request-ID": requestId, "Retry-After": "30" },
    });
  await assert.rejects(
    request("/resolve"),
    (error) =>
      error.name === "AtlasRequestError" &&
      error.code === "invalid_response" &&
      error.status === 429 &&
      error.requestId === requestId &&
      error.retryAfter === "30",
  );

  global.fetch = async () => Response.json(null, { status: 422 });
  await assert.rejects(
    request("/resolve"),
    (error) =>
      error.name === "AtlasRequestError" &&
      error.status === 422 &&
      error.meta.attempts === 1,
  );
});
