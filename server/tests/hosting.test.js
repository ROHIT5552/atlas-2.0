const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { createHash } = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");
const { packageHosting } = require("../../scripts/package-hosting");
const { readConfig } = require("../platform/config");

function temporary(t, beforeCleanup = async () => {}) {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "atlas-hosting-test-"),
  );
  t.after(async () => {
    await beforeCleanup();
    const resolved = path.resolve(directory);
    assert.equal(path.dirname(resolved), path.resolve(os.tmpdir()));
    assert.ok(path.basename(resolved).startsWith("atlas-hosting-test-"));
    fs.rmSync(resolved, { recursive: true, force: true });
  });
  return directory;
}

test("Railway's HTTPS domain is a production fallback without relaxing explicit-origin requirements", () => {
  const env = {
    NODE_ENV: "production",
    RAILWAY_PUBLIC_DOMAIN: "atlas-test.up.railway.app",
  };
  const config = readConfig(env);
  assert.equal(config.publicOrigin, "https://atlas-test.up.railway.app");
  assert.equal(config.secureCookie, true);
  assert.equal(config.bootstrapResearch, false);
  assert.equal(
    readConfig({ ...env, ATLAS_PUBLIC_URL: "https://atlas.example" })
      .publicOrigin,
    "https://atlas.example",
  );
  for (const overrides of [
    { ATLAS_PUBLIC_URL: "http://atlas.example" },
    { RAILWAY_PUBLIC_DOMAIN: "atlas.example/other-path" },
    { RAILWAY_PUBLIC_DOMAIN: "user:secret@atlas.example" },
    { ATLAS_SECURE_COOKIE: "false" },
    { ATLAS_BOOTSTRAP_RESEARCH: "yes" },
  ])
    assert.throws(() => readConfig({ ...env, ...overrides }));
  assert.equal(
    readConfig({ RAILWAY_PUBLIC_DOMAIN: env.RAILWAY_PUBLIC_DOMAIN })
      .publicOrigin,
    null,
  );
});

test("hosting package includes verified public evidence and excludes operational state and credentials", (t) => {
  const directory = temporary(t),
    output = path.join(directory, "package");
  const result = packageHosting(output);
  assert.equal(result.reference_sources, 34);
  const bundled = [
    ...require("../reference/regulatory-review-2026-10-10.json").sources,
    ...require("../reference/settlement-rulebook-review-2026-10-19.json")
      .sources,
  ].filter((s) => s.local_evidence);
  assert.equal(
    result.preserved_pdfs,
    new Set(bundled.map((s) => s.local_evidence)).size,
  );
  assert.ok(
    result.files.some((f) => f.path.endsWith("/settlement-tn-geoa-2025.pdf")),
  );
  assert.equal(result.operational_database_included, false);
  assert.equal(result.accounts_and_sessions_included, false);
  assert.equal(result.model_credentials_included, false);
  for (const file of result.files) {
    assert.doesNotMatch(
      file.path,
      /(?:^|\/)(?:data|node_modules|dist|\.git|outputs)(?:\/|$)|\.env|\.sqlite|local-admin/,
    );
    const bytes = fs.readFileSync(path.join(output, file.path));
    assert.equal(bytes.length, file.bytes);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), file.sha256);
  }
  assert.ok(
    result.files.some(
      (file) =>
        file.path === "server/reference/regulatory-review-2026-10-10.json",
    ),
  );
  const manifest = fs.readFileSync(
    path.join(output, "HOSTING_PACKAGE.json"),
    "utf8",
  );
  assert.throws(() => packageHosting(output), /already exists/);
  assert.equal(
    fs.readFileSync(path.join(output, "HOSTING_PACKAGE.json"), "utf8"),
    manifest,
  );
});

async function unusedPort() {
  const server = net.createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

test(
  "a clean hosted runtime starts, preserves writes across restart, and imports research without approving it",
  { timeout: 30000 },
  async (t) => {
    let child,
      stderr = "";
    const directory = temporary(t, stop),
      output = path.join(directory, "package");
    packageHosting(output);
    // Frontend compilation is checked separately; this fixture isolates the server's deployment boundary.
    fs.mkdirSync(path.join(output, "client/dist"), { recursive: true });
    fs.copyFileSync(
      path.join(__dirname, "fixtures/frontend/index.html"),
      path.join(output, "client/dist/index.html"),
    );
    const port = await unusedPort(),
      base = `http://127.0.0.1:${port}/api/v2/atlas`;
    const dbPath = path.join(directory, "volume/atlas.sqlite");
    const environment = {
      ...process.env,
      NODE_PATH: path.resolve(__dirname, "../node_modules"),
      NODE_ENV: "production",
      HOST: "127.0.0.1",
      PORT: String(port),
      RAILWAY_PUBLIC_DOMAIN: "atlas-test.up.railway.app",
      ATLAS_PUBLIC_URL: "",
      ATLAS_ALLOWED_ORIGINS: "",
      ATLAS_SECURE_COOKIE: "true",
      ATLAS_TRUST_PROXY_HOPS: "1",
      ATLAS_BOOTSTRAP_RESEARCH: "true",
      ATLAS_DB_PATH: dbPath,
      ATLAS_EVIDENCE_DIR: path.join(directory, "volume/evidence"),
      ATLAS_ADMIN_PASSWORD: "isolated-hosting-test-password",
      ATLAS_LOG_REQUESTS: "false",
      ATLAS_WEKNORA_URL: "",
      ATLAS_WEKNORA_API_KEY: "",
      ATLAS_WEKNORA_GENERATION: "false",
    };
    async function stop() {
      if (!child || child.exitCode !== null || child.signalCode !== null)
        return;
      const closed = once(child, "close");
      child.kill();
      await closed;
    }
    async function launch() {
      child = spawn(process.execPath, ["server/server.js"], {
        cwd: output,
        env: environment,
        windowsHide: true,
        stdio: ["ignore", "ignore", "pipe"],
      });
      child.stderr.on("data", (data) => {
        stderr += data.toString();
      });
      for (let attempt = 0; attempt < 150; attempt++) {
        assert.equal(child.exitCode, null, stderr);
        try {
          const response = await fetch(`${base}/health/ready`, {
            signal: AbortSignal.timeout(300),
          });
          if (response.ok) return;
        } catch {
          /* wait for the isolated process to bind */
        }
        await new Promise((resolve) => setTimeout(resolve, 40));
      }
      assert.fail(`Hosted runtime did not become ready: ${stderr}`);
    }
    await launch();
    assert.equal((await fetch(base.replace("/api/v2/atlas", "/"))).status, 200);
    const knowledge = await (await fetch(`${base}/knowledge/status`)).json();
    assert.equal(knowledge.configured, false);
    assert.equal(knowledge.generation_enabled, false);
    const before = await (await fetch(`${base}/sources`)).json();
    assert.equal(before.sources.length, 34);
    assert.ok(
      before.sources.every((source) => source.review_status === "extracted"),
    );
    const request = (
      body,
      origin = "https://atlas-test.up.railway.app",
      extra = {},
    ) => ({
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: origin,
        "X-Forwarded-Proto": "https",
        ...extra,
      },
      body: JSON.stringify(body),
    });
    const login = await fetch(
      `${base}/session`,
      request({
        username: "admin",
        password: environment.ATLAS_ADMIN_PASSWORD,
      }),
    );
    assert.equal(login.status, 200);
    const cookie = login.headers.get("set-cookie");
    assert.match(cookie, /Secure/);
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Strict/);
    assert.equal(
      (await fetch(`${base}/session`, request({}, "https://other.example")))
        .status,
      403,
    );
    const saved = await fetch(
      `${base}/sources`,
      request(
        {
          title: "Isolated durability check",
          url: "https://example.com/hosting-test",
          authority: "Test fixture",
        },
        undefined,
        { Cookie: cookie.split(";")[0] },
      ),
    );
    assert.equal(saved.status, 201);
    const savedId = (await saved.json()).id;
    await stop();
    await launch();
    const after = await (await fetch(`${base}/sources`)).json();
    assert.equal(after.sources.length, 35);
    assert.ok(after.sources.some((source) => source.id === savedId));
    assert.ok(
      before.sources.every((source) =>
        after.sources.some((other) => other.id === source.id),
      ),
    );
    assert.deepEqual(
      (await (await fetch(`${base}/packages`)).json()).packages,
      [],
    );
    assert.equal(
      fs.readdirSync(path.join(directory, "volume/evidence")).length,
      21,
    );
    await stop();
    // A damaged packaged PDF must stop bootstrap without registering partial research.
    fs.writeFileSync(
      path.join(output, "server/reference/evidence/msedcl-2026-order.pdf"),
      "%PDF-altered",
    );
    environment.ATLAS_DB_PATH = path.join(
      directory,
      "rejected-volume/atlas.sqlite",
    );
    child = spawn(process.execPath, ["server/server.js"], {
      cwd: output,
      env: environment,
      windowsHide: true,
      stdio: "ignore",
    });
    const [code] = await once(child, "close");
    assert.notEqual(code, 0);
    const database = new DatabaseSync(environment.ATLAS_DB_PATH, {
      readOnly: true,
    });
    try {
      assert.equal(
        database.prepare("SELECT count(*) AS n FROM sources").get().n,
        0,
      );
      assert.equal(
        database.prepare("SELECT count(*) AS n FROM packages").get().n,
        0,
      );
    } finally {
      database.close();
    }
  },
);
