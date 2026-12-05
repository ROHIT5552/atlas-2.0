const express = require("express");
const path = require("node:path");
const fs = require("node:fs");
const { readConfig } = require("./platform/config");
const {
  createTelemetry,
  security,
  writeBoundary,
  limiter,
  objectBody,
  errors,
} = require("./platform/http");
const { createCatalogue } = require("./atlas/catalogue");
const { openapi } = require("./platform/openapi");
const VERSION = require("./package.json").version;
const { createStore, TABLES } = require("./atlas/store");
const { createService } = require("./atlas/service");
const { regulatoryReview } = require("./atlas/regulatory-review");
const { openAccessReview } = require("./atlas/open-access");
const { centralLaws } = require("./atlas/central-laws");
const { incentivesReview } = require("./atlas/incentives");
const { directory } = require("./atlas/directory");
const { brainMap } = require("./atlas/brain-map");
const { regulatoryOverview } = require("./atlas/regulatory-overview");
const { msedclReviewPacket } = require("./atlas/review-packet");
const { dataQuality, referenceIntegrity } = require("./atlas/data-quality");
const { settlementScenario } = require("./atlas/energy-settlement");
const { settlementRulebook } = require("./atlas/settlement-rulebook");
const { tariffLibrary } = require("./atlas/tariff-library");
const { timeOfDayReview, illustrateTod } = require("./atlas/tod");
const { createKnowledge } = require("./atlas/knowledge");
const { AtlasError, same, voltageMatches } = require("./atlas/validation");
function createApp(store = createStore(), options = {}) {
  const app = express(),
    service = createService(store),
    prefix = "/api/v2/atlas";
  const config = options.config || readConfig();
  const sessionCookie = {
    httpOnly: true,
    sameSite: "strict",
    secure: config.secureCookie,
    path: "/api",
  };
  const knowledge = createKnowledge(store, {
    config: config.weknora,
    remote: options.weknora,
  });
  const telemetry =
    options.telemetry || createTelemetry({ enabled: config.logging });
  const catalogue = createCatalogue(store);
  const referenceDataReady = referenceIntegrity().status === "passed";
  app.disable("x-powered-by");
  app.set("trust proxy", config.trustProxy);
  app.locals.store = store;
  app.locals.config = config;
  app.locals.telemetry = telemetry;
  app.locals.draining = false;
  app.use(telemetry.middleware);
  app.use(security(config));
  app.use("/api", writeBoundary(config));
  app.use(
    prefix,
    limiter(
      config.apiRateLimit,
      "Too many requests. Wait a minute and try again.",
      {
        skip: (req) => req.path.startsWith("/health/"),
      },
    ),
  );
  app.use("/api", express.json({ limit: "8mb" }), objectBody);

  function token(req) {
    return req.headers.authorization?.startsWith("Bearer ")
      ? req.headers.authorization.slice(7)
      : req.headers.cookie
          ?.split(";")
          .map((s) => s.trim())
          .find((s) => s.startsWith("atlas_session="))
          ?.slice(14);
  }
  function role(allowed = ["editor", "reviewer", "publisher"]) {
    return (req, res, next) => {
      const user = store.authenticate(token(req));
      if (!user)
        throw new AtlasError(
          "Sign in to save or review data.",
          401,
          "unauthorized",
        );
      if (!allowed.includes(user.role))
        throw new AtlasError(
          "This account cannot perform that action.",
          403,
          "forbidden",
        );
      req.user = user;
      next();
    };
  }
  app.get(`${prefix}/health/live`, (req, res) =>
    res.json({ status: "alive", version: VERSION }),
  );
  app.get(`${prefix}/health/ready`, (req, res) => {
    let database = false;
    try {
      database = store.sql.prepare("SELECT 1 AS ready").get().ready === 1;
    } catch {
      /* report dependency failure without internal details */
    }
    const frontend = fs.existsSync(path.join(config.clientDist, "index.html"));
    const ready =
      database && frontend && referenceDataReady && !app.locals.draining;
    res.status(ready ? 200 : 503).json({
      status: ready ? "ready" : "unavailable",
      version: VERSION,
      checks: {
        database,
        frontend,
        reference_data: referenceDataReady,
        accepting_requests: !app.locals.draining,
      },
    });
  });
  app.get(`${prefix}/openapi.json`, (req, res) => res.json(openapi(VERSION)));
  app.get("/api", (req, res) =>
    res.json({
      app: "NewRa Atlas",
      version: VERSION,
      status: "healthy",
      contract: `${prefix}/bootstrap`,
    }),
  );
  app.get(`${prefix}/bootstrap`, (req, res) => {
    const l = store.library();
    const entities = directory(l);
    res.json({
      version: VERSION,
      states: entities.states,
      discoms: entities.discoms,
      directory: { complete: entities.complete, note: entities.note },
      categories: l.consumerCategories,
      voltages: l.voltageLevels,
      coverage: service.coverage(),
    });
  });
  app.get(`${prefix}/coverage`, (req, res) => res.json(service.coverage()));
  app.get(`${prefix}/data-quality`, (req, res) =>
    res.json(dataQuality(store, req.query)),
  );
  app.get(`${prefix}/brain-map`, (req, res) =>
    res.json(brainMap(store, req.query)),
  );
  app.get(`${prefix}/regulatory-overview`, (req, res) =>
    res.json(regulatoryOverview(store, req.query)),
  );
  app.get(`${prefix}/review-packet/msedcl`, (req, res) =>
    res.json(msedclReviewPacket(store)),
  );
  app.get(`${prefix}/regulatory-review`, (req, res) =>
    res.json(regulatoryReview(store)),
  );
  app.get(`${prefix}/open-access`, (req, res) =>
    res.json(openAccessReview(store, req.query)),
  );
  app.get(`${prefix}/central-laws`, (req, res) =>
    res.json(centralLaws(req.query)),
  );
  app.post(`${prefix}/calculate/settlement-scenario`, (req, res) =>
    res.json(settlementScenario(req.body)),
  );
  app.get(`${prefix}/settlement-rules`, (req, res) =>
    res.json(settlementRulebook(store, req.query)),
  );
  app.get(`${prefix}/tariff-library`, (req, res) =>
    res.json(tariffLibrary(store, req.query)),
  );
  app.get(`${prefix}/incentives`, (req, res) =>
    res.json(incentivesReview(store, req.query)),
  );
  app.get(`${prefix}/tod`, (req, res) => res.json(timeOfDayReview(req.query)));
  app.post(`${prefix}/tod/illustrate`, (req, res) =>
    res.json(illustrateTod(req.body)),
  );
  app.get(`${prefix}/session`, (req, res) =>
    res.json({ user: store.authenticate(token(req)) }),
  );
  app.post(
    `${prefix}/session`,
    limiter(
      config.loginRateLimit,
      "Too many sign-in attempts. Try again in one minute.",
      { skipSuccessfulRequests: true },
    ),
    (req, res) => {
      const login = store.login(req.body.username, req.body.password);
      res.cookie("atlas_session", login.token, {
        ...sessionCookie,
        maxAge: 8 * 3600000,
      });
      res.json({ user: login.user });
    },
  );
  app.delete(`${prefix}/session`, (req, res) => {
    store.logout(token(req));
    res.clearCookie("atlas_session", sessionCookie);
    res.json({ success: true });
  });
  const readers = ["reader", "editor", "reviewer", "publisher"];
  // One cancellation boundary covers upstream work; a normal request close is not an abort.
  const knowledgeAction = (action) => async (req, res) => {
    const controller = new AbortController();
    const cancel = () => {
      if (!res.writableEnded) controller.abort();
    };
    req.once("aborted", cancel);
    res.once("close", cancel);
    try {
      res.json(await action(req, controller.signal));
    } finally {
      req.off("aborted", cancel);
      res.off("close", cancel);
    }
  };
  const researchLimit = limiter(
    20,
    "Too many research requests. Try again in one minute.",
  );
  const explanationLimit = limiter(
    5,
    "Too many AI requests. Try again in one minute.",
  );
  app.get(`${prefix}/knowledge/status`, (req, res) =>
    res.json(knowledge.status()),
  );
  app.get(`${prefix}/knowledge/documents`, role(readers), (req, res) =>
    res.json(knowledge.documents()),
  );
  app.post(
    `${prefix}/knowledge/check`,
    role(),
    researchLimit,
    knowledgeAction((req, signal) => knowledge.check(signal)),
  );
  app.post(
    `${prefix}/knowledge/documents`,
    role(),
    researchLimit,
    knowledgeAction((req, signal) =>
      knowledge.index(req.body, req.user.username, signal),
    ),
  );
  app.post(
    `${prefix}/knowledge/documents/:id/refresh`,
    role(),
    researchLimit,
    knowledgeAction((req, signal) =>
      knowledge.refresh(req.params.id, req.user.username, signal),
    ),
  );
  app.post(
    `${prefix}/knowledge/ask`,
    researchLimit,
    knowledgeAction((req, signal) => knowledge.ask(req.body, signal)),
  );
  app.post(
    `${prefix}/knowledge/explain`,
    role(readers),
    explanationLimit,
    knowledgeAction((req, signal) => knowledge.explain(req.body, signal)),
  );
  app.get(`${prefix}/operations`, role(["publisher"]), (req, res) =>
    res.json({
      version: VERSION,
      runtime: telemetry.snapshot(),
      database: {
        schema_version: store.sql
          .prepare("SELECT MAX(version) AS version FROM migrations")
          .get().version,
      },
      scope:
        "Single Atlas process; counters reset on restart. No external monitoring is connected.",
    }),
  );
  app.get(`${prefix}/catalogue/:kind`, (req, res) =>
    res.json(catalogue.page(req.params.kind, req.query)),
  );

  app.post(`${prefix}/users`, role(["publisher"]), (req, res) => {
    if (!req.body.role) throw new AtlasError("Choose an account role");
    store.addUser(req.body.username, req.body.password, req.body.role);
    store.audit(req.user.username, "MANAGE_USER", req.body.username, {
      role: req.body.role,
    });
    res.status(201).json({ success: true });
  });
  app.get(`${prefix}/resolve`, (req, res) =>
    res.json(service.resolution(req.query)),
  );
  app.post(`${prefix}/resolve`, (req, res) =>
    res.json(service.resolution(req.body)),
  );
  app.post(`${prefix}/calculate/:kind`, (req, res) =>
    res.json(service.calculate(req.params.kind, req.body)),
  );
  app.get(`${prefix}/calendar`, (req, res) =>
    res.json(service.calendar(req.query)),
  );
  app.post(`${prefix}/assistant`, (req, res) =>
    res.json(service.assistant(req.body)),
  );
  app.get(`${prefix}/feed/:product`, (req, res) =>
    res.json(service.feed(req.params.product, req.query)),
  );
  app.get(`${prefix}/sources`, (req, res) =>
    res.json({
      sources: store.sources().map((s) => ({
        ...s,
        review_prerequisites:
          require("./atlas/source-applicability").reviewPrerequisites(s),
      })),
    }),
  );
  app.post(`${prefix}/sources`, role(), (req, res) =>
    res.status(201).json(store.saveSource(req.body, req.user.username)),
  );
  app.post(
    `${prefix}/sources/:id/review`,
    role(["reviewer", "publisher"]),
    (req, res) =>
      res.json(
        store.reviewSource(req.params.id, req.user.username, req.body.notes),
      ),
  );
  app.get(`${prefix}/packages`, (req, res) =>
    res.json({ packages: store.packages() }),
  );
  app.get(`${prefix}/packages/:version`, (req, res) => {
    const p = store.getPackage(req.params.version);
    if (!p) throw new AtlasError("Package not found", 404);
    res.json(p);
  });
  app.post(`${prefix}/packages`, role(), (req, res) =>
    res.status(201).json(service.createPackage(req.body, req.user.username)),
  );
  app.post(
    `${prefix}/packages/:version/:action`,
    role(["reviewer", "publisher"]),
    (req, res) => {
      const next = {
        review: "reviewed",
        publish: "published",
        withdraw: "withdrawn",
      }[req.params.action];
      if (!next) throw new AtlasError("Unknown action", 404);
      if (next !== "reviewed" && req.user.role !== "publisher")
        throw new AtlasError(
          "Publishing requires a publisher account",
          403,
          "forbidden",
        );
      res.json(
        service.transition(
          req.params.version,
          next,
          req.user.username,
          req.body.notes,
        ),
      );
    },
  );
  app.get(`${prefix}/compare`, role(readers), (req, res) =>
    res.json(service.compareVersions(req.query.before, req.query.after)),
  );
  app.get(`${prefix}/projects`, role(readers), (req, res) =>
    res.json({ projects: store.projects() }),
  );
  app.post(`${prefix}/projects`, role(), (req, res) =>
    res.status(201).json(service.saveProject(req.body, req.user.username)),
  );
  app.get(`${prefix}/passports`, role(readers), (req, res) =>
    res.json({ passports: store.passports(req.query.project_id) }),
  );
  app.post(`${prefix}/projects/:id/passports`, role(), (req, res) =>
    res
      .status(201)
      .json(service.savePassport(req.params.id, req.body, req.user.username)),
  );
  app.get(`${prefix}/events`, (req, res) =>
    res.json({ events: store.events() }),
  );
  app.get(`${prefix}/audit`, role(readers), (req, res) =>
    res.json({ audit_logs: store.auditLogs() }),
  );
  app.get(`${prefix}/records/:kind`, (req, res) => {
    if (!TABLES.includes(req.params.kind))
      throw new AtlasError("Unknown record type", 404);
    res.json({ records: store.records(req.params.kind) });
  });
  app.post(`${prefix}/records/:kind`, role(), (req, res) =>
    res
      .status(201)
      .json(store.createRecord(req.params.kind, req.body, req.user.username)),
  );
  app.patch(`${prefix}/records/:kind/:id`, role(), (req, res) =>
    res.json(
      store.updateRecord(
        req.params.kind,
        req.params.id,
        req.body.fields,
        req.user.username,
        req.body.revision,
      ),
    ),
  );
  app.get(`${prefix}/search`, (req, res) =>
    res.json(
      catalogue.search(req.query.q, req.query.include_examples === "true"),
    ),
  );
  // Catalogue aliases intentionally avoid the retired v1 calculation module.
  const aliases = {
    states: ["states", "states"],
    discoms: ["discoms", "discoms"],
    "consumer-categories": ["consumerCategories", "categories"],
    "connection-types": ["connectionTypes", "connection_types"],
    "voltage-levels": ["voltageLevels", "voltage_levels"],
    tariffs: ["tariffs", "tariffs"],
    tod: ["todProfiles", "profiles"],
    "oa-charges": ["oaCharges", "charges"],
    losses: ["lossRules", "losses"],
    documents: ["regulatoryDocuments", "documents"],
  };
  for (const [route, [table, output]] of Object.entries(aliases))
    app.get(`/api/${route}`, (req, res) => {
      const rows = store
        .records(table)
        .filter((r) =>
          Object.entries(req.query).every(([k, v]) =>
            k === "search"
              ? JSON.stringify(r)
                  .toLowerCase()
                  .includes(String(v).toLowerCase())
              : k === "voltage_level"
                ? voltageMatches(r[k], v)
                : same(r[k], v),
          ),
        );
      res.json({ count: rows.length, [output]: rows });
    });
  for (const [route, table] of Object.entries({
    "open-access": "openAccessRules",
    banking: "bankingRules",
    captive: "captiveRules",
    metering: "meteringRules",
    scheduling: "schedulingRules",
    dsm: "dsmRules",
  }))
    app.get(`/api/${route}`, (req, res) => {
      if (!req.query.state_id) throw new AtlasError("state_id is required");
      res.json(
        store
          .records(table)
          .find((r) => same(r.state_id, req.query.state_id)) || null,
      );
    });
  app.get("/api/regulatory-profile", (req, res) =>
    res.json(service.resolution(req.query)),
  );
  app.get("/api/search", (req, res) =>
    res.redirect(
      307,
      `${prefix}/search?q=${encodeURIComponent(req.query.q || "")}`,
    ),
  );
  app.get("/api/stats", (req, res) => res.json(service.coverage()));
  app.all("/api/v1/{*path}", (req, res) =>
    res.status(410).json({
      error:
        "The v1 calculations were retired after the logic audit. Use /api/v2/atlas/resolve, /calculate/:kind and /feed/:product with an explicit context.",
      code: "contract_retired",
      contract_version: VERSION,
    }),
  );
  app.use("/api", () => {
    throw new AtlasError("API route not found", 404, "not_found");
  });
  const clientDist = config.clientDist;
  app.use(
    "/assets",
    express.static(path.join(clientDist, "assets"), {
      maxAge: "1y",
      immutable: true,
      fallthrough: false,
      index: false,
      redirect: false,
    }),
  );
  app.use(
    express.static(clientDist, {
      maxAge: 0,
      setHeaders(res, file) {
        if (file.endsWith(".html")) res.setHeader("Cache-Control", "no-cache");
      },
    }),
  );
  app.use((req, res, next) => {
    if (
      !["GET", "HEAD"].includes(req.method) ||
      path.extname(req.path) ||
      !req.accepts("html")
    )
      return next();
    res.setHeader("Cache-Control", "no-cache");
    return res.sendFile(path.join(clientDist, "index.html"), (err) => {
      if (err)
        next(
          new AtlasError(
            "Build the frontend with npm run build before opening Atlas.",
            503,
            "frontend_not_built",
          ),
        );
    });
  });
  app.use(errors(telemetry));
  return app;
}
module.exports = { createApp };
if (require.main === module) require("./platform/start").start();
