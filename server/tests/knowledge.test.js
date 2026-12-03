const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { once } = require("node:events");
const { createHash } = require("node:crypto");
const { createStore } = require("../atlas/store");
const { createKnowledge } = require("../atlas/knowledge");
const {
  createWeKnora,
  readWeKnoraConfig,
  parseAnswer,
} = require("../atlas/weknora");
const { createApp } = require("../server");
const { readConfig } = require("../platform/config");
const research = require("../reference/regulatory-review-2026-10-10.json");
const mh = {
  state_id: "maharashtra",
  discom_id: "msedcl",
  category_id: "HT I(A)",
};
const fixtureKey = "synthetic-test-credential-do-not-use";
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const event = (value) => `event: message\ndata: ${JSON.stringify(value)}\n\n`;
const cited = (refs) =>
  event({
    response_type: "answer",
    content: "Synthetic cited answer, not legal advice.",
    done: true,
  }) +
  event({ response_type: "references", knowledge_references: refs }) +
  event({ response_type: "complete", done: true });

function setup(t) {
  const store = createStore(":memory:");
  const root = path.resolve(os.tmpdir());
  const dir = fs.mkdtempSync(path.join(root, "atlas-knowledge-test-"));
  t.after(() => {
    store.close();
    const target = path.resolve(dir);
    assert.equal(path.dirname(target), root);
    assert.ok(path.basename(target).startsWith("atlas-knowledge-test-"));
    fs.rmSync(target, { recursive: true, force: true });
  });
  function source(fields = {}) {
    const bytes = Buffer.from(
      `%PDF-1.4\nSynthetic fixture ${Math.random()} — NOT REGULATORY DATA`,
    );
    const result = store.saveSource(
      {
        title: "Synthetic captive ownership fixture",
        url: "https://example.org/synthetic-fixture.pdf",
        authority: "Isolated test",
        jurisdiction: "central",
        legal_status: "effective",
        publication_date: "2026-04-01",
        effective_from: "2026-04-01",
        effective_until: "2027-03-31",
        document_hash: hash(bytes),
        excerpt:
          "Synthetic ownership and consumption research note, not regulatory evidence.",
        ...fields,
      },
      "test-editor",
    );
    fs.writeFileSync(path.join(dir, `${result.id}.pdf`), bytes);
    return result;
  }
  return { store, dir, source };
}

async function remoteFixture(t) {
  const state = {
    requests: [],
    doc: {
      id: "doc-fixture",
      knowledge_base_id: "kb-fixture",
      parse_status: "completed",
    },
    rows: [],
    fail: false,
    uploadStatus: 200,
    stream: "",
  };
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    state.requests.push({
      route: req.url,
      method: req.method,
      body,
      key: req.headers["x-api-key"],
    });
    res.setHeader("Content-Type", "application/json");
    if (state.fail) {
      res.writeHead(500);
      return res.end(JSON.stringify({ secret: fixtureKey }));
    }
    if (req.url === "/health") return res.end(JSON.stringify({ status: "ok" }));
    if (req.url === "/api/v1/knowledge-bases")
      return res.end(
        JSON.stringify({
          success: true,
          data: [{ id: "kb-fixture", name: "Synthetic KB" }],
        }),
      );
    if (req.url.includes("/knowledge/file")) {
      res.writeHead(state.uploadStatus);
      return res.end(
        JSON.stringify({
          success: state.uploadStatus === 200,
          data: state.doc,
        }),
      );
    }
    if (req.url === "/api/v1/knowledge/doc-fixture")
      return res.end(JSON.stringify({ success: true, data: state.doc }));
    if (req.url === "/api/v1/knowledge-search")
      return res.end(JSON.stringify({ success: true, data: state.rows }));
    if (req.url === "/api/v1/sessions") {
      res.writeHead(201);
      return res.end(
        JSON.stringify({ success: true, data: { id: "session-fixture" } }),
      );
    }
    if (req.url === "/api/v1/knowledge-chat/session-fixture") {
      res.setHeader("Content-Type", "text/event-stream");
      return res.end(state.stream);
    }
    res.writeHead(404);
    res.end("{}");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  state.config = readWeKnoraConfig({
    ATLAS_WEKNORA_URL: `http://127.0.0.1:${server.address().port}`,
    ATLAS_WEKNORA_API_KEY: fixtureKey,
  });
  return state;
}
const passage = (fields = {}) => ({
  id: "chunk-fixture",
  knowledge_id: "doc-fixture",
  knowledge_base_id: "kb-fixture",
  content: "Synthetic passage, not regulatory data.",
  source_locators: [{ type: "pdf", page: 2 }],
  ...fields,
});

test("WeKnora configuration defaults to disabled and rejects unsafe service addresses", () => {
  assert.equal(readWeKnoraConfig({}).generation, false);
  assert.equal(createWeKnora(readWeKnoraConfig({})).configured, false);
  for (const env of [
    { ATLAS_WEKNORA_URL: "http://remote.example" },
    { ATLAS_WEKNORA_URL: "https://user:password@example.org" },
    { ATLAS_WEKNORA_URL: "https://example.org/api/v1" },
    { ATLAS_WEKNORA_URL: "file:///tmp/source" },
    { ATLAS_WEKNORA_URL: "https://example.org?key=bad" },
    { ATLAS_WEKNORA_TIMEOUT_MS: "26000" },
    { ATLAS_WEKNORA_GENERATION: "yes" },
  ])
    assert.throws(() => readWeKnoraConfig(env));
});

test("local use cases preserve pending rates, dash values and missing ToD without any model", async (t) => {
  const { store } = setup(t),
    service = createKnowledge(store, { config: readWeKnoraConfig({}) });
  const rates = await service.ask({ ...mh, topic: "rates" });
  assert.ok(rates.facts.some((f) => f.name === "Wheeling" && f.value === null));
  assert.equal(rates.ai_generated, false);
  assert.equal(rates.commercial_use, false);
  assert.ok(rates.citations.length);
  const lt = await service.ask({
    ...mh,
    category_id: "LT II",
    assessment_date: "2026-10-17",
    topic: "rates",
  });
  assert.equal(lt.context.assessment_date, "2026-10-17");
  assert.deepEqual(
    [...new Set(lt.facts.map((f) => f.band))],
    ["A: 0-20 kW", "B: >20 to <=50 kW", "C: >50 kW"],
  );
  assert.ok(lt.facts[0].conditions.some((c) => c.includes("exactly 20 kW")));
  const tod = await service.ask({ ...mh, topic: "tod" });
  assert.ok(tod.facts.some((s) => s.rate_delta === 20 && s.unit === "%"));
  assert.ok(
    tod.facts.some((s) => s.rate_delta === -25 && s.months.includes(10)),
  );
  assert.equal(tod.commercial_use, false);
  assert.ok(tod.citations.some((s) => s.clause?.includes("18.13")));
  const missingTod = await service.ask({
    ...mh,
    category_id: "LT I(A)",
    topic: "tod",
  });
  assert.equal(missingTod.facts.length, 0);
  assert.match(missingTod.answer, /does not establish a zero/);
  const reviewed = await service.ask({
    ...mh,
    topic: "rates",
    evidence_mode: "reviewed",
  });
  assert.equal(reviewed.status, "requires_verification");
  assert.equal(reviewed.facts.length, 0);
  const conditions = await service.ask({ ...mh, topic: "conditions" });
  assert.ok(conditions.facts.length);
  assert.equal(store.packages().length, 0);
});

test("local search labels notes and reviewed mode excludes pending evidence", async (t) => {
  const { store, source } = setup(t),
    s = source();
  const service = createKnowledge(store, { config: readWeKnoraConfig({}) });
  const result = await service.ask({
    ...mh,
    question: "captive ownership consumption",
  });
  assert.ok(
    result.passages.some(
      (p) => p.source_id === s.id && p.kind === "research_note",
    ),
  );
  assert.match(result.answer, /not verbatim/);
  assert.equal(result.can_explain, false);
  const reviewed = await service.ask({
    ...mh,
    question: "captive ownership",
    evidence_mode: "reviewed",
  });
  assert.equal(reviewed.passages.length, 0);
  await assert.rejects(service.ask({ ...mh, question: "x".repeat(2001) }));
  await assert.rejects(
    service.ask({ ...mh, topic: "rates", assessment_date: "2025-04-01" }),
  );
});

test("real HTTP adapter checks health, hashes upload bytes, binds IDs and indexes idempotently", async (t) => {
  const { store, dir, source } = setup(t),
    s = source(),
    remote = await remoteFixture(t);
  // Source registration accepts either case for hexadecimal SHA-256 digests.
  s.document_hash = s.document_hash.toUpperCase();
  store.sql
    .prepare("UPDATE sources SET payload=? WHERE id=?")
    .run(JSON.stringify(s), s.id);
  const service = createKnowledge(store, {
    config: { ...remote.config, evidenceDir: dir },
  });
  assert.equal((await service.check()).knowledge_bases[0].id, "kb-fixture");
  const indexed = await service.index(
    { source_id: s.id, kb_id: "kb-fixture" },
    "test-editor",
  );
  assert.equal(indexed.document.knowledge_id, "doc-fixture");
  const upload = remote.requests.find((r) =>
    r.route.includes("/knowledge/file"),
  );
  assert.ok(upload.body.includes(Buffer.from(s.document_hash)));
  assert.ok(
    upload.body.includes(fs.readFileSync(path.join(dir, `${s.id}.pdf`))),
  );
  assert.ok(upload.body.includes(Buffer.from('"summary_enabled":false')));
  assert.ok(remote.requests.every((r) => r.key === fixtureKey));
  assert.equal(
    (
      await service.index(
        { source_id: s.id, kb_id: "kb-fixture" },
        "test-editor",
      )
    ).already_indexed,
    true,
  );
  assert.equal(
    remote.requests.filter((r) => r.route.includes("/knowledge/file")).length,
    1,
  );
  await assert.rejects(
    service.index({ source_id: s.id, kb_id: "another-kb" }, "test-editor"),
    { status: 409 },
  );
  assert.ok(store.auditLogs().some((a) => a.action === "INDEX_WEKNORA_SOURCE"));
  assert.equal(
    store.sources().find((v) => v.id === s.id).review_status,
    "extracted",
  );
  assert.equal(store.packages().length, 0);
});

test("indexing refuses missing/mismatched PDFs and unconfirmed licensee scope", async (t) => {
  const { store, dir, source } = setup(t),
    s = source({ jurisdiction: "maharashtra" }),
    remote = await remoteFixture(t);
  const service = createKnowledge(store, {
    config: { ...remote.config, evidenceDir: dir },
  });
  await assert.rejects(
    service.index({ source_id: s.id, kb_id: "kb-fixture" }, "editor"),
    /scope/,
  );
  await assert.rejects(
    service.index(
      { source_id: s.id, kb_id: "kb-fixture", discom_id: "dgvcl" },
      "editor",
    ),
    /belonging/,
  );
  fs.writeFileSync(path.join(dir, `${s.id}.pdf`), "wrong revision");
  await assert.rejects(
    service.index(
      { source_id: s.id, kb_id: "kb-fixture", discom_id: "msedcl" },
      "editor",
    ),
    { code: "evidence_missing" },
  );
  assert.equal(remote.requests.length, 0);
  const missing = createKnowledge(store, {
    config: { ...remote.config, evidenceDir: path.join(dir, "absent") },
  });
  await assert.rejects(
    missing.index(
      { source_id: s.id, kb_id: "kb-fixture", state_wide: true },
      "editor",
    ),
    { code: "evidence_missing" },
  );
});

test("retrieval sends only linked, completed, current documents and rejects foreign references", async (t) => {
  const { store, dir, source } = setup(t),
    s = source(),
    remote = await remoteFixture(t);
  const service = createKnowledge(store, {
    config: { ...remote.config, evidenceDir: dir },
  });
  await service.index({ source_id: s.id, kb_id: "kb-fixture" }, "editor");
  remote.rows = [passage()];
  const response = await service.ask({
    ...mh,
    question: "captive ownership",
    knowledge_ids: ["injected-document"],
    kb_id: "injected-base",
  });
  assert.equal(response.engine, "weknora_retrieval");
  assert.equal(response.passages[0].source_locators[0].page, 2);
  assert.equal(response.passages[0].page, undefined);
  const request = JSON.parse(
    remote.requests.find((r) => r.route.endsWith("knowledge-search")).body,
  );
  assert.deepEqual(request.knowledge_ids, ["doc-fixture"]);
  assert.deepEqual(request.knowledge_base_ids, ["kb-fixture"]);
  assert.match(request.query, /HT I\(A\)/);
  remote.rows = [passage({ knowledge_base_id: "foreign-base" })];
  const withheld = await service.ask({ ...mh, question: "captive ownership" });
  assert.equal(withheld.engine, "atlas_records");
  assert.equal(withheld.degraded, true);
  assert.ok(withheld.passages.every((p) => p.kind === "research_note"));
  assert.ok(withheld.warnings.some((w) => w.includes("withheld")));
  const current = store.sources().find((v) => v.id === s.id);
  current.document_hash = "f".repeat(64);
  store.sql
    .prepare("UPDATE sources SET payload=? WHERE id=?")
    .run(JSON.stringify(current), s.id);
  const before = remote.requests.length;
  await service.ask({ ...mh, question: "captive ownership" });
  assert.equal(remote.requests.length, before);
  assert.equal(service.documents().documents[0].current_revision, false);
});

test("jurisdiction, licensee, effective dates and independent review constrain retrieval", async (t) => {
  const { store, dir, source } = setup(t),
    s = source({
      jurisdiction: "maharashtra",
      applicability_scope: "discom",
      discom_ids: ["msedcl"],
      effective_from: "2026-08-31",
      effective_until: "2026-11-30",
    }),
    remote = await remoteFixture(t);
  const service = createKnowledge(store, {
    config: { ...remote.config, evidenceDir: dir },
  });
  await service.index(
    { source_id: s.id, kb_id: "kb-fixture", discom_id: "msedcl" },
    "editor",
  );
  remote.rows = [passage()];
  const excluded = [
    { ...mh, assessment_date: "2026-04-01" },
    { ...mh, assessment_date: "2026-12-01" },
    {
      state_id: "maharashtra",
      discom_id: store
        .library()
        .discoms.find((d) => d.state_id === "maharashtra" && d.id !== "msedcl")
        .id,
    },
    { state_id: "gujarat", discom_id: "dgvcl" },
    { ...mh, evidence_mode: "reviewed" },
  ];
  for (const scope of excluded) {
    const before = remote.requests.length;
    await service.ask({ ...scope, question: "captive ownership" });
    assert.equal(remote.requests.length, before);
  }
  store.reviewSource(
    s.id,
    "independent-reviewer",
    "Synthetic fixture independently reviewed for retrieval scope test.",
  );
  const reviewed = await service.ask({
    ...mh,
    evidence_mode: "reviewed",
    assessment_date: "2026-10-10",
    question: "ownership",
  });
  assert.equal(reviewed.engine, "weknora_retrieval");
  remote.doc.parse_status = "processing";
  await service.refresh(s.id, "editor");
  const before = remote.requests.length;
  await service.ask({ ...mh, question: "ownership" });
  assert.equal(remote.requests.length, before);
});

test("known MSEDCL source derives its licensee scope from the registered official source", async (t) => {
  const { store, source: createSource } = setup(t);
  const ref = research.sources.find((s) =>
    research.category_candidates.some(
      (c) => c.source_id === s.id && c.licensee_id === "msedcl",
    ),
  );
  const source = createSource({ url: ref.url, jurisdiction: "maharashtra" });
  assert.ok(source?.document_hash);
  const service = createKnowledge(store, { config: readWeKnoraConfig({}) });
  assert.equal(
    service.documents().sources.find((s) => s.id === source.id).discom_id,
    "msedcl",
  );
});

test("explicit licensee scope cannot be broadened while indexing remote evidence", async (t) => {
  const { store, dir, source } = setup(t),
    s = source({
      jurisdiction: "maharashtra",
      applicability_scope: "discom",
      discom_ids: ["msedcl"],
    }),
    remote = await remoteFixture(t);
  const service = createKnowledge(store, {
    config: { ...remote.config, evidenceDir: dir },
  });
  for (const input of [
    { state_wide: true },
    { discom_id: "tata-power-mumbai" },
  ]) {
    await assert.rejects(
      () =>
        service.index(
          { source_id: s.id, kb_id: "kb-fixture", ...input },
          "editor",
        ),
      /state-wide|outside/,
    );
  }
  assert.equal(remote.requests.length, 0);
  await service.index({ source_id: s.id, kb_id: "kb-fixture" }, "editor");
  remote.rows = [passage()];
  assert.ok(
    (await service.ask({ ...mh, question: "captive ownership" })).passages
      .length,
  );
  const count = remote.requests.length;
  const result = await service.ask({
    ...mh,
    discom_id: "tata-power-mumbai",
    category_id: undefined,
    question: "captive ownership",
  });
  assert.equal(remote.requests.length, count);
  assert.equal(result.passages.length, 0);
});

test("upstream outage degrades to explicitly labelled notes without leaking credentials", async (t) => {
  const { store, dir, source } = setup(t),
    s = source(),
    remote = await remoteFixture(t);
  const service = createKnowledge(store, {
    config: { ...remote.config, evidenceDir: dir },
  });
  await service.index({ source_id: s.id, kb_id: "kb-fixture" }, "editor");
  remote.fail = true;
  const response = await service.ask({ ...mh, question: "captive ownership" });
  assert.equal(response.degraded, true);
  assert.equal(response.engine, "atlas_records");
  assert.ok(response.passages.every((p) => p.kind === "research_note"));
  assert.ok(!JSON.stringify(response).includes(fixtureKey));
  assert.ok((await service.ask({ ...mh, topic: "rates" })).facts.length);
});

test("duplicate upload recovery requires matching Atlas source/revision metadata", async (t) => {
  const { store, dir, source } = setup(t),
    s = source(),
    remote = await remoteFixture(t);
  const service = createKnowledge(store, {
    config: { ...remote.config, evidenceDir: dir },
  });
  remote.uploadStatus = 409;
  await assert.rejects(
    service.index({ source_id: s.id, kb_id: "kb-fixture" }, "editor"),
    { code: "unverified_duplicate" },
  );
  remote.doc.metadata = {
    atlas_source_id: s.id,
    atlas_sha256: s.document_hash,
  };
  assert.equal(
    (await service.index({ source_id: s.id, kb_id: "kb-fixture" }, "editor"))
      .document.knowledge_id,
    "doc-fixture",
  );
});

test("SSE answers require completion, citations and no truncation", () => {
  assert.match(parseAnswer(cited([passage()])).answer, /Synthetic cited/);
  for (const stream of [
    event({ response_type: "answer", content: "Uncited" }) +
      event({ response_type: "complete" }),
    cited([passage()]).replace(
      event({ response_type: "complete", done: true }),
      "",
    ),
    cited([passage()]) +
      event({ response_type: "complete", data: { truncated: true } }),
    cited([passage()]) + event({ response_type: "error", content: fixtureKey }),
    "data: {broken}\n\n",
    cited([passage()]) +
      event({ response_type: "answer", content: { malformed: true } }),
  ])
    assert.throws(() => parseAnswer(stream));
});

test("AI remains opt-in, disables agent/web/browser tools and withholds out-of-scope references", async (t) => {
  const { store, dir, source } = setup(t),
    s = source(),
    remote = await remoteFixture(t);
  const service = createKnowledge(store, {
    config: { ...remote.config, evidenceDir: dir },
  });
  await service.index({ source_id: s.id, kb_id: "kb-fixture" }, "editor");
  await assert.rejects(service.explain({ ...mh, question: "ownership" }), {
    code: "model_not_configured",
  });
  assert.ok(!remote.requests.some((r) => r.route.endsWith("sessions")));
  const enabled = createKnowledge(store, {
    config: { ...remote.config, evidenceDir: dir, generation: true },
  });
  remote.stream = cited([passage()]);
  const answer = await enabled.explain({ ...mh, question: "ownership" });
  assert.equal(answer.ai_generated, true);
  assert.equal(answer.commercial_use, false);
  const body = JSON.parse(
    remote.requests.find((r) => r.route.includes("knowledge-chat")).body,
  );
  assert.equal(body.agent_enabled, false);
  assert.equal(body.web_search_enabled, false);
  assert.equal(body.local_browser_enabled, false);
  assert.deepEqual(body.knowledge_ids, ["doc-fixture"]);
  remote.stream = cited([passage({ knowledge_id: "foreign-document" })]);
  await assert.rejects(enabled.explain({ ...mh, question: "ownership" }), {
    code: "scope_mismatch",
  });
});

test("remote responses are bounded, redirects are disabled and cancellation propagates", async () => {
  const config = readWeKnoraConfig({
    ATLAS_WEKNORA_URL: "https://weknora.example",
    ATLAS_WEKNORA_API_KEY: fixtureKey,
  });
  const remote = createWeKnora(config, async (url, init) => {
    assert.equal(init.redirect, "error");
    return new Response("x".repeat(1024 * 1024 + 1));
  });
  await assert.rejects(remote.document("id"), { code: "weknora_unavailable" });
  const blocked = createWeKnora(
    config,
    (url, init) =>
      new Promise((resolve, reject) => {
        if (init.signal.aborted) return reject(init.signal.reason);
        init.signal.addEventListener(
          "abort",
          () => reject(init.signal.reason),
          { once: true },
        );
      }),
  );
  const abort = new AbortController();
  const work = blocked.document("id", abort.signal);
  abort.abort();
  await assert.rejects(work, { code: "cancelled" });
});

test("HTTP routes enforce indexing/AI roles and expose documented secret-free local use cases", async (t) => {
  const { store } = setup(t);
  store.addUser("reader", "test-password-reader", "reader");
  store.addUser("editor", "test-password-editor", "editor");
  const app = createApp(store, {
    config: { ...readConfig({}), logging: false },
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  const url = `http://127.0.0.1:${server.address().port}/api/v2/atlas`;
  const post = (body, token) => ({
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const reader = store.login("reader", "test-password-reader").token;
  const editor = store.login("editor", "test-password-editor").token;
  assert.equal(
    (await fetch(`${url}/knowledge/documents`, post({}))).status,
    401,
  );
  assert.equal(
    (
      await fetch(
        `${url}/knowledge/explain`,
        post({ ...mh, question: "ownership" }),
      )
    ).status,
    401,
  );
  assert.equal(
    (await fetch(`${url}/knowledge/check`, post({}, reader))).status,
    403,
  );
  assert.equal(
    (await fetch(`${url}/knowledge/documents`, post({}, reader))).status,
    403,
  );
  assert.equal(
    (await fetch(`${url}/knowledge/check`, post({}, editor))).status,
    503,
  );
  const response = await fetch(
    `${url}/knowledge/ask`,
    post({ ...mh, topic: "rates" }),
  );
  assert.equal(response.status, 200);
  assert.ok((await response.json()).facts.length);
  const status = await (await fetch(`${url}/knowledge/status`)).json();
  assert.equal(status.configured, false);
  assert.equal(status.generation_enabled, false);
  assert.equal(status.key, undefined);
  const spec = await (await fetch(`${url}/openapi.json`)).json();
  assert.ok(spec.paths["/knowledge/ask"].post);
  assert.ok(
    spec.paths["/knowledge/documents/{id}/refresh"].post.security.length,
  );
  assert.ok(spec.paths["/knowledge/explain"].post.security.length);
});
