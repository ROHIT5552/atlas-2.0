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
const {
  getReferenceImportExample,
  listReferenceImportFormats,
  requireReferenceImportFormat,
  validateReferenceImport,
} = require("./atlas/reference-import-formats");
const { AtlasError, same, voltageMatches } = require("./atlas/validation");

const JURISDICTION_FILTERS = ["state_id", "discom_id", "assessment_date"];
const CONTEXT_FILTERS = [
  ...JURISDICTION_FILTERS,
  "consumer_category_id",
  "voltage_level",
  "generator_state_id",
  "generator_voltage",
  "procurement_type",
  "mode",
  "financial_year",
  "connection_type",
  "atlas_version",
  "historical_replay",
];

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
  const writers = ["editor", "reviewer", "publisher"];
  const readers = ["reader", ...writers];
  const knowledge = createKnowledge(store, {
    config: config.weknora,
    remote: options.weknora,
  });
  const telemetry =
    options.telemetry || createTelemetry({ enabled: config.logging });
  const catalogue = createCatalogue(store);
  const localReferenceDataReady = store.isPostgres
    ? false
    : referenceIntegrity().status === "passed";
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
  function then(value, next) {
    return typeof value?.then === "function" ? value.then(next) : next(value);
  }

  function withStore(options, action) {
    return typeof store.withRequest === "function"
      ? store.withRequest(options, action)
      : action();
  }

  function authorize(req, allowed) {
    return then(store.authenticate(token(req)), (user) => {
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
    });
  }

  // The existing knowledge rate limiters follow authorization. These routes
  // use a short auth scope before entering the knowledge action's own scope.
  function role(allowed = writers) {
    return (req, res, next) =>
      then(
        withStore({ write: false, readModel: false }, () =>
          authorize(req, allowed),
        ),
        () => next(),
      );
  }

  function atlasResponse(
    action,
    { write = false, readModel = true, allowed, status = 200, send } = {},
  ) {
    return (req, res) =>
      then(
        withStore({ write, readModel }, () =>
          allowed
            ? then(authorize(req, allowed), () => action(req))
            : action(req),
        ),
        // PostgreSQL has committed here. No handler sends a body or cookie
        // while a database write can still fail.
        (result) =>
          send ? send(res, result) : res.status(status).json(result),
      );
  }

  // Body-based queries keep view filters out of request URLs. GET remains
  // available for existing clients and retains its existing response contract.
  function readFilters(
    fields,
    read,
    { numeric = [], usesStore = true, ...options } = {},
  ) {
    const allowed = new Set(fields);
    const numbers = new Set(numeric);
    const result = (req) => read(req.atlasReadFilters, req.params);
    const respond = usesStore
      ? atlasResponse(result, options)
      : (req, res) => res.json(result(req));
    return (req, res) => {
      req.atlasReadFilters = Object.fromEntries(
        Object.entries(req.body).map(([key, value]) => {
          if (allowed.has(key)) {
            if (typeof value === "string" && value.length <= 500)
              return [key, value];
            // Share the legacy validators, which receive scalar query strings.
            if (numbers.has(key) && Number.isFinite(value))
              return [key, String(value)];
          }
          throw new AtlasError(
            "Send supported filters as short text or a number for numeric fields",
            422,
            "invalid_filters",
          );
        }),
      );
      return respond(req, res);
    };
  }

  function filteredRead(route, fields, read, options = {}) {
    const path = prefix + route;
    const fromQuery = (req) => read(req.query, req.params);
    app.get(
      path,
      options.usesStore === false
        ? (req, res) => res.json(fromQuery(req))
        : atlasResponse(fromQuery, options),
    );
    app.post(path, readFilters(fields, read, options));
  }
  app.get(`${prefix}/health/live`, (req, res) =>
    res.json({ status: "alive", version: VERSION }),
  );
  app.get(`${prefix}/health/ready`, async (req, res) => {
    let database = false;
    try {
      database =
        typeof store.ping === "function"
          ? await store.ping()
          : store.sql.prepare("SELECT 1 AS ready").get().ready === 1;
    } catch {
      /* report dependency failure without internal details */
    }
    const frontend = fs.existsSync(path.join(config.clientDist, "index.html"));
    const referenceData = store.isPostgres ? database : localReferenceDataReady;
    const ready = database && frontend && referenceData && !app.locals.draining;
    res.setHeader(
      "X-Atlas-Database",
      store.isPostgres ? "postgresql" : "sqlite",
    );
    res.status(ready ? 200 : 503).json({
      status: ready ? "ready" : "unavailable",
      version: VERSION,
      checks: {
        database,
        frontend,
        reference_data: referenceData,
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
  app.get(
    `${prefix}/bootstrap`,
    atlasResponse(() => {
      const library = store.library();
      const entities = directory(library);
      return {
        version: VERSION,
        states: entities.states,
        discoms: entities.discoms,
        directory: { complete: entities.complete, note: entities.note },
        categories: library.consumerCategories,
        voltages: library.voltageLevels,
        coverage: service.coverage(),
      };
    }),
  );
  app.get(
    `${prefix}/coverage`,
    atlasResponse(() => service.coverage()),
  );
  filteredRead("/data-quality", ["assessment_date"], (filters) =>
    dataQuality(store, filters),
  );
  filteredRead("/brain-map", JURISDICTION_FILTERS, (filters) =>
    brainMap(store, filters),
  );
  app.get(
    `${prefix}/regulatory-overview`,
    atlasResponse((req) => regulatoryOverview(store, req.query)),
  );
  app.post(
    `${prefix}/regulatory-overview`,
    readFilters(
      ["state_id", "discom_id", "assessment_date", "representation"],
      (filters) =>
        regulatoryOverview(store, filters, {
          representation: filters.representation,
        }),
    ),
  );
  app.get(
    `${prefix}/review-packet/msedcl`,
    atlasResponse(() => msedclReviewPacket(store)),
  );
  app.get(
    `${prefix}/regulatory-review`,
    atlasResponse(() => regulatoryReview(store)),
  );
  filteredRead("/open-access", JURISDICTION_FILTERS, (filters) =>
    openAccessReview(store, filters),
  );
  filteredRead(
    "/central-laws",
    ["q", "topic", "legal_status", "assessment_date"],
    centralLaws,
    { readModel: false },
  );
  app.post(
    `${prefix}/calculate/settlement-scenario`,
    atlasResponse((req) => settlementScenario(req.body), { readModel: false }),
  );
  filteredRead(
    "/settlement-rules",
    [
      ...JURISDICTION_FILTERS,
      "power_type",
      "procurement_type",
      "technology",
      "route",
      "installation",
      "capacity_pct",
      "commissioned_on",
      "oa_granted_on",
      "banking_commenced_on",
    ],
    (filters) => settlementRulebook(store, filters),
    { numeric: ["capacity_pct"] },
  );
  app.get(
    `${prefix}/tariff-library`,
    atlasResponse((req) => tariffLibrary(store, req.query)),
  );
  app.post(
    `${prefix}/tariff-library`,
    readFilters(
      [
        "state_id",
        "discom_id",
        "assessment_date",
        "mode",
        "period_id",
        "category_id",
        "representation",
      ],
      (filters) => {
        const { representation = "full", ...selection } = filters;
        if (!["full", "assessment-categories"].includes(representation))
          throw new AtlasError("Unsupported tariff library representation");
        const data = tariffLibrary(store, selection);
        return representation === "assessment-categories"
          ? { assessment_categories: data.assessment_categories }
          : data;
      },
    ),
  );
  filteredRead(
    "/incentives",
    [
      ...JURISDICTION_FILTERS,
      "q",
      "tariff_category_code",
      "kind",
      "beneficiary",
      "period",
      "offset",
      "limit",
    ],
    (filters) => incentivesReview(store, filters),
    { numeric: ["offset", "limit"] },
  );
  filteredRead(
    "/tod",
    [...JURISDICTION_FILTERS, "tariff_category_code"],
    timeOfDayReview,
    { readModel: false },
  );
  app.post(
    `${prefix}/tod/illustrate`,
    atlasResponse((req) => illustrateTod(req.body), { readModel: false }),
  );
  app.get(
    `${prefix}/session`,
    atlasResponse(
      (req) => then(store.authenticate(token(req)), (user) => ({ user })),
      { readModel: false },
    ),
  );
  app.post(
    `${prefix}/session`,
    limiter(
      config.loginRateLimit,
      "Too many sign-in attempts. Try again in one minute.",
      { skipSuccessfulRequests: true },
    ),
    atlasResponse((req) => store.login(req.body.username, req.body.password), {
      write: true,
      readModel: false,
      send: (res, login) =>
        res
          .cookie("atlas_session", login.token, {
            ...sessionCookie,
            maxAge: 8 * 3600000,
          })
          .json({ user: login.user }),
    }),
  );
  app.delete(
    `${prefix}/session`,
    atlasResponse((req) => store.logout(token(req)), {
      write: true,
      readModel: false,
      send: (res) =>
        res.clearCookie("atlas_session", sessionCookie).json({ success: true }),
    }),
  );
  // One cancellation boundary covers upstream work; a normal request close is not an abort.
  const knowledgeAction =
    (action, { write = false, usesStore = true } = {}) =>
    async (req, res) => {
      const controller = new AbortController();
      const cancel = () => {
        if (!res.writableEnded) controller.abort();
      };
      req.once("aborted", cancel);
      res.once("close", cancel);
      try {
        const run = () => action(req, controller.signal);
        const result = usesStore
          ? await withStore({ write, readModel: true }, run)
          : await run();
        if (!res.destroyed) res.json(result);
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
  app.get(
    `${prefix}/knowledge/status`,
    atlasResponse(() => knowledge.status()),
  );
  app.get(
    `${prefix}/knowledge/documents`,
    atlasResponse(() => knowledge.documents(), { allowed: readers }),
  );
  app.post(
    `${prefix}/knowledge/check`,
    role(),
    researchLimit,
    knowledgeAction((req, signal) => knowledge.check(signal), {
      usesStore: false,
    }),
  );
  app.post(
    `${prefix}/knowledge/documents`,
    role(),
    researchLimit,
    knowledgeAction(
      (req, signal) => knowledge.index(req.body, req.user.username, signal),
      { write: true },
    ),
  );
  app.post(
    `${prefix}/knowledge/documents/:id/refresh`,
    role(),
    researchLimit,
    knowledgeAction(
      (req, signal) =>
        knowledge.refresh(req.params.id, req.user.username, signal),
      { write: true },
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
  app.get(
    `${prefix}/operations`,
    atlasResponse(
      async () => ({
        version: VERSION,
        runtime: telemetry.snapshot(),
        database: {
          schema_version:
            typeof store.schemaVersion === "function"
              ? await store.schemaVersion()
              : store.sql
                  .prepare("SELECT MAX(version) AS version FROM migrations")
                  .get().version,
        },
        scope:
          "Single Atlas process; counters reset on restart. No external monitoring is connected.",
      }),
      { allowed: ["publisher"], readModel: false },
    ),
  );
  filteredRead(
    "/catalogue/:kind",
    ["q", "state_id", "discom_id", "review_status", "limit", "offset"],
    (filters, { kind }) => catalogue.page(kind, filters),
    { numeric: ["limit", "offset"] },
  );

  app.post(
    `${prefix}/users`,
    atlasResponse(
      async (req) => {
        if (!req.body.role) throw new AtlasError("Choose an account role");
        await store.addUser(
          req.body.username,
          req.body.password,
          req.body.role,
        );
        await store.audit(req.user.username, "MANAGE_USER", req.body.username, {
          role: req.body.role,
        });
        return { success: true };
      },
      { write: true, readModel: false, allowed: ["publisher"], status: 201 },
    ),
  );
  app.get(
    `${prefix}/resolve`,
    atlasResponse((req) => service.resolution(req.query)),
  );
  app.post(
    `${prefix}/resolve`,
    atlasResponse((req) => service.resolution(req.body)),
  );
  app.post(
    `${prefix}/calculate/:kind`,
    atlasResponse((req) => service.calculate(req.params.kind, req.body)),
  );
  filteredRead("/calendar", CONTEXT_FILTERS, (filters) =>
    service.calendar(filters),
  );
  app.post(
    `${prefix}/assistant`,
    atlasResponse((req) => service.assistant(req.body)),
  );
  filteredRead("/feed/:product", CONTEXT_FILTERS, (filters, { product }) =>
    service.feed(product, filters),
  );
  app.get(
    `${prefix}/sources`,
    atlasResponse(() => ({
      sources: store.sources().map((s) => ({
        ...s,
        review_prerequisites:
          require("./atlas/source-applicability").reviewPrerequisites(s),
      })),
    })),
  );
  app.post(
    `${prefix}/sources`,
    atlasResponse((req) => store.saveSource(req.body, req.user.username), {
      write: true,
      allowed: writers,
      status: 201,
    }),
  );
  app.post(
    `${prefix}/sources/:id/review`,
    atlasResponse(
      (req) =>
        store.reviewSource(req.params.id, req.user.username, req.body.notes),
      { write: true, allowed: ["reviewer", "publisher"] },
    ),
  );
  app.get(`${prefix}/reference-imports/formats`, (req, res) =>
    res.json({
      formats: listReferenceImportFormats(),
      draft_storage_available: store.isPostgres === true,
    }),
  );
  app.get(
    `${prefix}/reference-imports/formats/:dataset/example`,
    (req, res) => {
      const { filename, document } = getReferenceImportExample(
        req.params.dataset,
      );
      res
        .attachment(filename)
        .type("application/json")
        .send(JSON.stringify(document, null, 2) + "\n");
    },
  );
  function requireImportStorage() {
    if (!store.isPostgres)
      throw new AtlasError(
        "Saving import drafts requires PostgreSQL storage.",
        409,
        "reference_import_storage_unavailable",
      );
  }
  app.get(
    `${prefix}/reference-imports/:dataset`,
    atlasResponse(
      async (req) => {
        const { dataset } = req.params;
        requireReferenceImportFormat(dataset);
        requireImportStorage();
        return { drafts: await store.listReferenceImports(dataset) };
      },
      { allowed: writers, readModel: false },
    ),
  );
  app.post(
    `${prefix}/reference-imports/:dataset`,
    atlasResponse(
      (req) => {
        requireImportStorage();
        if (
          Object.keys(req.body).length !== 1 ||
          !Object.hasOwn(req.body, "document")
        )
          throw new AtlasError(
            "Send one reference JSON document in the document field.",
            422,
            "invalid_reference_import",
            ["document"],
          );
        const { dataset } = req.params;
        const document = validateReferenceImport(dataset, req.body.document);
        return store.saveReferenceImport({
          dataset,
          document,
          uploaded_by: req.user.username,
        });
      },
      {
        allowed: writers,
        readModel: false,
        write: true,
        send: (res, result) =>
          res.status(result.created ? 201 : 200).json(result),
      },
    ),
  );
  function referenceDraftTarget(req) {
    requireImportStorage();
    const { dataset, id } = req.params;
    requireReferenceImportFormat(dataset);
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))
      throw new AtlasError(
        "Import draft not found for this dataset.",
        404,
        "not_found",
      );
    return [dataset, id];
  }
  app.get(
    `${prefix}/reference-imports/:dataset/:id`,
    atlasResponse(
      (req) => store.getReferenceImport(...referenceDraftTarget(req)),
      { allowed: writers, readModel: false },
    ),
  );
  for (const [action, operation, allowed] of [
    ["approve", "approveReferenceImport", ["reviewer", "publisher"]],
    ["publish", "publishReferenceImport", ["publisher"]],
  ]) {
    app.post(
      `${prefix}/reference-imports/:dataset/:id/${action}`,
      atlasResponse(
        (req) => {
          const target = referenceDraftTarget(req);
          if (Object.keys(req.body).length)
            throw new AtlasError("Send an empty JSON object for this action.");
          return store[operation](...target, req.user.username);
        },
        { allowed, readModel: false, write: true },
      ),
    );
  }
  app.get(
    `${prefix}/packages`,
    atlasResponse(() => ({ packages: store.packages() })),
  );
  app.get(
    `${prefix}/packages/:version`,
    atlasResponse((req) => {
      const p = store.getPackage(req.params.version);
      if (!p) throw new AtlasError("Package not found", 404);
      return p;
    }),
  );
  app.post(
    `${prefix}/packages`,
    atlasResponse((req) => service.createPackage(req.body, req.user.username), {
      write: true,
      allowed: writers,
      status: 201,
    }),
  );
  app.post(
    `${prefix}/packages/:version/:action`,
    atlasResponse(
      (req) => {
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
        return service.transition(
          req.params.version,
          next,
          req.user.username,
          req.body.notes,
        );
      },
      { write: true, allowed: ["reviewer", "publisher"] },
    ),
  );
  filteredRead(
    "/compare",
    ["before", "after"],
    ({ before, after }) => service.compareVersions(before, after),
    { allowed: readers },
  );
  app.get(
    `${prefix}/projects`,
    atlasResponse(() => ({ projects: store.projects() }), { allowed: readers }),
  );
  app.post(
    `${prefix}/projects`,
    atlasResponse((req) => service.saveProject(req.body, req.user.username), {
      write: true,
      allowed: writers,
      status: 201,
    }),
  );
  filteredRead(
    "/passports",
    ["project_id"],
    ({ project_id }) => ({ passports: store.passports(project_id) }),
    { allowed: readers },
  );
  app.post(
    `${prefix}/projects/:id/passports`,
    atlasResponse(
      (req) => service.savePassport(req.params.id, req.body, req.user.username),
      {
        write: true,
        allowed: writers,
        status: 201,
      },
    ),
  );
  app.get(
    `${prefix}/events`,
    atlasResponse(() => ({ events: store.events() })),
  );
  app.get(
    `${prefix}/audit`,
    atlasResponse(() => ({ audit_logs: store.auditLogs() }), {
      allowed: readers,
    }),
  );
  app.get(
    `${prefix}/records/:kind`,
    atlasResponse((req) => {
      if (!TABLES.includes(req.params.kind))
        throw new AtlasError("Unknown record type", 404);
      return { records: store.records(req.params.kind) };
    }),
  );
  app.post(
    `${prefix}/records/:kind`,
    atlasResponse(
      (req) => store.createRecord(req.params.kind, req.body, req.user.username),
      {
        write: true,
        allowed: writers,
        status: 201,
      },
    ),
  );
  app.patch(
    `${prefix}/records/:kind/:id`,
    atlasResponse(
      (req) =>
        store.updateRecord(
          req.params.kind,
          req.params.id,
          req.body.fields,
          req.user.username,
          req.body.revision,
        ),
      { write: true, allowed: writers },
    ),
  );
  app.get(
    `${prefix}/search`,
    atlasResponse((req) =>
      catalogue.search(req.query.q, req.query.include_examples === "true"),
    ),
  );
  app.post(
    `${prefix}/search`,
    readFilters(["q", "include_examples"], ({ q, include_examples }) =>
      catalogue.search(q, include_examples === "true"),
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
    app.get(
      `/api/${route}`,
      atlasResponse((req) => {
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
        return { count: rows.length, [output]: rows };
      }),
    );
  for (const [route, table] of Object.entries({
    "open-access": "openAccessRules",
    banking: "bankingRules",
    captive: "captiveRules",
    metering: "meteringRules",
    scheduling: "schedulingRules",
    dsm: "dsmRules",
  }))
    app.get(
      `/api/${route}`,
      atlasResponse((req) => {
        if (!req.query.state_id) throw new AtlasError("state_id is required");
        return (
          store
            .records(table)
            .find((r) => same(r.state_id, req.query.state_id)) || null
        );
      }),
    );
  app.get(
    "/api/regulatory-profile",
    atlasResponse((req) => service.resolution(req.query)),
  );
  app.get("/api/search", (req, res) =>
    res.redirect(
      307,
      `${prefix}/search?q=${encodeURIComponent(req.query.q || "")}`,
    ),
  );
  app.get(
    "/api/stats",
    atlasResponse(() => service.coverage()),
  );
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
if (require.main === module)
  Promise.resolve()
    .then(() => require("./platform/start").start())
    .catch(() => {
      console.error(
        "Atlas could not start. Check the server and database configuration.",
      );
      process.exitCode = 1;
    });
