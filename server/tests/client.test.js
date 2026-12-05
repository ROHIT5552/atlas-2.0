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
  const { pageFromLocation, pageHref } = await routes;
  assert.equal(pageFromLocation("?view=brain-map"), "brain-map");
  const href = pageHref(
    "tod",
    { state_id: "manipur", discom_id: "mspdcl", assessment_date: "2026-10-17" },
    "?view=brain-map&map_topic=tod&map_panel=coverage&map_layout=outline&unknown=value",
  );
  const p = new URLSearchParams(href);
  assert.equal(p.get("map_topic"), "tod");
  assert.equal(p.get("map_panel"), "coverage");
  assert.equal(p.get("map_layout"), "outline");
  assert.equal(p.get("state_id"), "manipur");
  assert.equal(p.get("discom_id"), "mspdcl");
  assert.equal(p.get("assessment_date"), "2026-10-17");
  assert.equal(p.get("view"), "tod");
  assert.equal(p.has("unknown"), false);
});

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
  const { pageFromLocation } = await routes;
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
    pageHref,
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
      const link = pageHref(child, {
        state_id: "bihar",
        discom_id: "",
        assessment_date: "2026-12-04",
      });
      assert.equal(pageFromLocation(link), child);
      assert.equal(new URLSearchParams(link).get("discom_id"), "");
    }
  }
  assert.equal(libraryGroupFor("brain-map"), undefined);
});

test("subject links retain tariff selection, assessment date and an explicit all-DISCOM scope", async () => {
  const { pageHref, pageFromLocation } = await routes;
  const href = pageHref(
    "regulations",
    {
      state_id: "maharashtra",
      discom_id: "",
      assessment_date: "2026-10-10",
      mode: "published",
    },
    "?view=library&tariff_period_id=period-1&tariff_category_id=HT-I&stale_filter=old",
  );
  const params = new URLSearchParams(href);
  assert.equal(pageFromLocation(href), "regulations");
  assert.equal(params.get("tariff_category_id"), "HT-I");
  assert.equal(params.get("tariff_period_id"), "period-1");
  assert.equal(params.get("assessment_date"), "2026-10-10");
  assert.equal(params.get("state_id"), "maharashtra");
  assert.equal(params.has("discom_id"), true);
  assert.equal(params.get("discom_id"), "");
  assert.equal(params.has("stale_filter"), false);
  assert.equal(pageFromLocation(pageHref("library", {})), "tariffs");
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
