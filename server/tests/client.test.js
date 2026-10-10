const test = require("node:test");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const client = import(
  pathToFileURL(path.resolve(__dirname, "../../client/src/services/atlas.js"))
);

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
