function openapi(version) {
  const json = (schema) => ({ "application/json": { schema } });
  const object = { type: "object", additionalProperties: true };
  const error = {
    description: "Request rejected; retain request_id for support",
    content: {
      "application/problem+json": {
        schema: { $ref: "#/components/schemas/Problem" },
      },
    },
  };
  const paths = {};
  const add = (
    path,
    method,
    summary,
    {
      auth = false,
      body,
      parameters = [],
      schema = object,
      status = "200",
    } = {},
  ) => {
    paths[path] ||= {};
    paths[path][method] = {
      summary,
      operationId: `${method}_${path.replace(/[^a-zA-Z0-9]/g, "_")}`,
      security: auth ? [{ session: [] }, { bearer: [] }] : [],
      parameters,
      ...(body ? { requestBody: { required: true, content: json(body) } } : {}),
      responses: {
        [status]: { description: "Success", content: json(schema) },
        default: error,
      },
    };
  };
  const param = (name, location = "query", schema = { type: "string" }) => ({
    name,
    in: location,
    required: location === "path",
    schema,
  });
  const context = { $ref: "#/components/schemas/Context" };
  for (const name of [
    "bootstrap",
    "coverage",
    "data-quality",
    "regulatory-review",
    "sources",
    "packages",
    "events",
    "health/live",
    "health/ready",
    "openapi.json",
  ])
    add(`/${name}`, "get", `Read ${name}`);
  add("/session", "get", "Read current account");
  add(
    "/review-packet/msedcl",
    "get",
    "Read the fixed 17 October 2026 Maharashtra/MSEDCL independent review handoff and unapproved tariff candidate; performs no review or publication",
  );
  add(
    "/regulatory-overview",
    "get",
    "Read regulatory evidence KPIs, review backlog, research availability and recorded publication activity; never establishes nationwide completeness",
    {
      parameters: [
        { ...param("state_id"), required: true },
        param("discom_id"),
        {
          ...param("assessment_date", "query", {
            type: "string",
            format: "date",
          }),
          required: true,
        },
      ],
    },
  );
  add(
    "/brain-map",
    "get",
    "Explore source-linked research topics and national evidence coverage; graph relationships never establish legal applicability",
    {
      parameters: [
        { ...param("state_id"), required: true },
        param("discom_id"),
        {
          ...param("assessment_date", "query", {
            type: "string",
            format: "date",
          }),
          required: true,
        },
      ],
    },
  );
  add(
    "/incentives",
    "get",
    "Browse source-linked state, DISCOM and central benefit references; does not establish eligibility or approve bill deductions",
    {
      parameters: [
        ...["state_id", "discom_id", "q", "tariff_category_code"].map((name) =>
          param(name),
        ),
        param("assessment_date", "query", { type: "string", format: "date" }),
        param("kind", "query", {
          type: "string",
          enum: Object.keys(require("../atlas/incentives").KINDS),
        }),
        param("beneficiary", "query", {
          type: "string",
          enum: Object.keys(require("../atlas/incentives").BENEFICIARIES),
        }),
        param("period", "query", {
          type: "string",
          enum: require("../atlas/incentives").PERIODS,
        }),
        param("offset", "query", {
          type: "integer",
          minimum: 0,
          maximum: 100000,
          default: 0,
        }),
        param("limit", "query", {
          type: "integer",
          minimum: 1,
          maximum: 100,
          default: 25,
        }),
      ],
    },
  );
  add(
    "/tod",
    "get",
    "Read national ToD coverage and signed category / seasonal price extracts; never approves commercial tariffs",
    {
      parameters: [
        "state_id",
        "discom_id",
        "tariff_category_code",
        "assessment_date",
      ].map((name) =>
        param(
          name,
          "query",
          name === "assessment_date"
            ? { type: "string", format: "date" }
            : { type: "string" },
        ),
      ),
    },
  );
  add(
    "/tod/illustrate",
    "post",
    "Illustrate energy-only ToD cost from an exact research profile and explicit metered readings",
    {
      body: {
        type: "object",
        required: [
          "profile_id",
          "state_id",
          "discom_id",
          "tariff_category_code",
          "assessment_date",
          "energy_unit",
          "base_energy_rate",
          "tod_units",
          "conditions_acknowledged",
        ],
        properties: {
          profile_id: { type: "string" },
          state_id: { type: "string" },
          discom_id: { type: "string" },
          tariff_category_code: { type: "string" },
          assessment_date: { type: "string", format: "date" },
          energy_unit: { type: "string", enum: ["INR/kWh", "INR/kVAh"] },
          base_energy_rate: { type: "number", minimum: 0 },
          conditions_acknowledged: { type: "boolean", const: true },
          tod_units: {
            type: "array",
            minItems: 1,
            items: {
              type: "object",
              required: ["slot", "units"],
              properties: {
                slot: { type: "string" },
                units: { type: "number", minimum: 0 },
              },
            },
          },
        },
      },
    },
  );
  add(
    "/open-access",
    "get",
    "Read dated OA source checks for all 36 states and UTs; research is not approved applicability",
    {
      parameters: [
        param("state_id"),
        param("discom_id"),
        param("assessment_date", "query", { type: "string", format: "date" }),
      ],
    },
  );
  add(
    "/settlement-rules",
    "get",
    "Combine clause-backed settlement decisions for an exact context; incomplete or unreviewed plans cannot calculate",
    {
      parameters: [
        "state_id",
        "discom_id",
        "assessment_date",
        "power_type",
        "procurement_type",
        "technology",
        "route",
        "installation",
        "capacity_pct",
        "commissioned_on",
        "oa_granted_on",
        "banking_commenced_on",
      ].map((name) => param(name)),
    },
  );
  add(
    "/tariff-library",
    "get",
    "Read DISCOM tariff periods, source categories and category details",
    {
      parameters: [
        "state_id",
        "discom_id",
        "period_id",
        "category_id",
        "assessment_date",
        "mode",
      ].map((name) => ({
        ...param(name),
        required: ["state_id", "discom_id"].includes(name),
      })),
    },
  );
  add(
    "/central-laws",
    "get",
    "Read central legal research with drafts and recorded commencement separated; no approved consolidation",
    {
      parameters: [
        param("q", "query", { type: "string", maxLength: 300 }),
        param("topic"),
        param("legal_status", "query", {
          type: "string",
          enum: ["effective", "notified", "draft", "reference", "historical"],
        }),
        param("assessment_date", "query", { type: "string", format: "date" }),
      ],
    },
  );
  add(
    "/calculate/settlement-scenario",
    "post",
    "Trace chronological energy adjustment from explicit assumptions; never selects or approves a state settlement policy",
    {
      body: {
        type: "object",
        required: [
          "state_id",
          "assessment_date",
          "billing_month",
          "assumptions_acknowledged",
          "mode",
          "blocks",
        ],
        properties: {
          state_id: { type: "string" },
          assessment_date: { type: "string", format: "date" },
          billing_month: { type: "string", pattern: "^\\d{4}-\\d{2}$" },
          assumptions_acknowledged: { type: "boolean", const: true },
          mode: { type: "string", enum: ["no-banking", "banking"] },
          close_period: { type: "boolean", default: false },
          banking: {
            type: "object",
            required: [
              "period",
              "carry_forward",
              "bands",
              "transfer_pairs",
              "withdrawal_order",
              "charge",
              "cap",
            ],
            properties: {
              period: { type: "string", const: "calendar-month" },
              carry_forward: { type: "boolean", const: false },
              bands: {
                type: "array",
                minItems: 1,
                maxItems: 12,
                uniqueItems: true,
                items: { type: "string", minLength: 1, maxLength: 60 },
              },
              transfer_pairs: {
                type: "array",
                minItems: 1,
                maxItems: 144,
                items: {
                  type: "object",
                  required: ["from", "to"],
                  properties: {
                    from: { type: "string" },
                    to: { type: "string" },
                  },
                },
              },
              withdrawal_order: {
                type: "array",
                minItems: 1,
                maxItems: 12,
                uniqueItems: true,
                items: { type: "string" },
              },
              charge: {
                type: "object",
                required: ["type", "basis", "rate_pct"],
                properties: {
                  type: { type: "string", const: "in_kind" },
                  basis: {
                    type: "string",
                    enum: ["deposit", "withdrawal_gross", "withdrawal_net"],
                  },
                  rate_pct: { type: "number", minimum: 0, maximum: 99.999999 },
                },
              },
              cap: {
                oneOf: [
                  {
                    type: "object",
                    required: ["type"],
                    properties: { type: { type: "string", const: "none" } },
                  },
                  {
                    type: "object",
                    required: ["type", "value"],
                    properties: {
                      type: { type: "string", const: "gross_deposit_kwh" },
                      value: { type: "number", minimum: 0 },
                    },
                  },
                ],
              },
            },
          },
          blocks: {
            type: "array",
            minItems: 1,
            maxItems: 3000,
            items: {
              type: "object",
              required: ["timestamp", "delivered_kwh", "load_kwh"],
              properties: {
                timestamp: { type: "string", format: "date-time" },
                band: { type: "string" },
                delivered_kwh: { type: "number", minimum: 0, maximum: 1e12 },
                load_kwh: { type: "number", minimum: 0, maximum: 1e12 },
              },
            },
          },
        },
        description:
          "Banking mode requires banking and a declared band on every block; no-banking rejects a banking policy. Zero opening bank. Consecutive 15-minute blocks in the selected Indian calendar month, after network losses. Only month-end closure expires the bank. Cap measures cumulative gross deposits, not simultaneous bank balance. Other settlement regimes, DSM and monetary billing remain outside scope.",
      },
    },
  );
  add("/session", "post", "Sign in; returns an HttpOnly session cookie", {
    body: {
      type: "object",
      required: ["username", "password"],
      properties: {
        username: { type: "string", maxLength: 100 },
        password: { type: "string", maxLength: 200, writeOnly: true },
      },
    },
  });
  add("/session", "delete", "Sign out");
  add(
    "/resolve",
    "post",
    "Resolve exact applicability; examples require explicit mode",
    {
      body: {
        oneOf: [
          context,
          { type: "object", required: ["context"], properties: { context } },
        ],
      },
    },
  );
  const contextParams = [
    "state_id",
    "discom_id",
    "consumer_category_id",
    "voltage_level",
    "assessment_date",
    "financial_year",
    "procurement_type",
    "mode",
    "atlas_version",
    "historical_replay",
  ].map((k) => param(k));
  add("/resolve", "get", "Resolve exact applicability", {
    parameters: contextParams,
  });
  add("/calendar", "get", "Read applicability calendar", {
    parameters: contextParams,
  });
  add(
    "/calculate/{kind}",
    "post",
    "Calculate using explicit context and inputs; see README for scope-specific inputs",
    {
      parameters: [
        param("kind", "path", {
          type: "string",
          enum: [
            "bill",
            "settlement",
            "settlement-compare",
            "routes",
            "captive",
            "dispatch",
            "change",
            "losses",
            "loss-scenario",
          ],
        }),
      ],
      body: object,
    },
  );
  add("/feed/{product}", "get", "Read versioned integration adapter", {
    parameters: [param("product", "path"), ...contextParams],
  });
  add("/assistant", "post", "Retrieve cited published components", {
    body: object,
  });
  add(
    "/knowledge/status",
    "get",
    "Read connection configuration status; does not probe the remote service",
  );
  add(
    "/knowledge/check",
    "post",
    "Check WeKnora and list permitted knowledge bases; editor or higher",
    { auth: true, body: object },
  );
  add(
    "/knowledge/documents",
    "get",
    "Read source index bindings and eligible source documents",
    { auth: true },
  );
  add(
    "/knowledge/documents",
    "post",
    "Index the exact preserved source PDF; editor or higher; does not approve it",
    {
      auth: true,
      body: {
        type: "object",
        required: ["source_id", "kb_id"],
        properties: {
          source_id: { type: "string", maxLength: 100 },
          kb_id: { type: "string", maxLength: 150 },
          discom_id: { type: "string" },
          state_wide: { type: "boolean" },
        },
      },
    },
  );
  add(
    "/knowledge/documents/{id}/refresh",
    "post",
    "Refresh indexed source parsing status; editor or higher",
    {
      auth: true,
      parameters: [param("id", "path")],
      body: object,
    },
  );
  const researchQuestion = {
    type: "object",
    required: ["state_id", "discom_id"],
    properties: {
      state_id: { type: "string" },
      discom_id: { type: "string" },
      period_id: { type: "string" },
      category_id: { type: "string" },
      assessment_date: { type: "string", format: "date" },
      evidence_mode: {
        type: "string",
        enum: ["research", "reviewed"],
        default: "research",
      },
      question: { type: "string", maxLength: 2000 },
      topic: {
        type: "string",
        enum: ["rates", "tod", "conditions", "search"],
        default: "search",
      },
    },
  };
  add(
    "/knowledge/ask",
    "post",
    "Inspect scoped tariff facts or retrieve source passages; falls back to labelled research notes",
    { body: researchQuestion },
  );
  add(
    "/knowledge/explain",
    "post",
    "Generate a cited research explanation; requires sign-in, indexed sources and enabled models",
    {
      auth: true,
      body: {
        ...researchQuestion,
        required: ["state_id", "discom_id", "question"],
      },
    },
  );
  add("/catalogue/{kind}", "get", "Browse a bounded, sorted catalogue page", {
    parameters: [
      param("kind", "path"),
      ...["q", "state_id", "discom_id", "review_status"].map((k) => param(k)),
      param("limit", "query", {
        type: "integer",
        minimum: 1,
        maximum: 100,
        default: 25,
      }),
      param("offset", "query", {
        type: "integer",
        minimum: 0,
        maximum: 100000,
        default: 0,
      }),
    ],
  });
  add(
    "/search",
    "get",
    "Search four collections; at most six results per collection",
    { parameters: [param("q")] },
  );
  for (const name of ["projects", "passports", "audit", "operations"])
    add(`/${name}`, "get", `Read ${name} (operations requires publisher)`, {
      auth: true,
      parameters: name === "passports" ? [param("project_id")] : [],
    });
  add("/compare", "get", "Compare versions and linked project exposure", {
    auth: true,
    parameters: [param("before"), param("after")],
  });
  for (const name of ["projects", "sources", "packages", "users"])
    add(`/${name}`, "post", `Create ${name}; role checks apply`, {
      auth: true,
      body: object,
      status: "201",
    });
  add("/projects/{id}/passports", "post", "Freeze a project passport", {
    auth: true,
    parameters: [param("id", "path")],
    body: object,
    status: "201",
  });
  add("/sources/{id}/review", "post", "Independently review source evidence", {
    auth: true,
    parameters: [param("id", "path")],
    body: {
      type: "object",
      required: ["notes"],
      properties: { notes: { type: "string", minLength: 20 } },
    },
  });
  add("/packages/{version}", "get", "Read an immutable package", {
    parameters: [param("version", "path")],
  });
  add(
    "/packages/{version}/{action}",
    "post",
    "Review, publish or withdraw a package; role and separation checks apply",
    {
      auth: true,
      parameters: [
        param("version", "path"),
        param("action", "path", {
          type: "string",
          enum: ["review", "publish", "withdraw"],
        }),
      ],
      body: object,
    },
  );
  add(
    "/records/{kind}",
    "get",
    "Legacy unpaginated collection; prefer catalogue",
    { parameters: [param("kind", "path")] },
  );
  add("/records/{kind}", "post", "Create a pending record", {
    auth: true,
    parameters: [param("kind", "path")],
    body: object,
    status: "201",
  });
  add(
    "/records/{kind}/{id}",
    "patch",
    "Edit a record with revision conflict protection",
    {
      auth: true,
      parameters: [param("kind", "path"), param("id", "path")],
      body: {
        type: "object",
        required: ["revision", "fields"],
        properties: {
          revision: { type: "integer", minimum: 1 },
          fields: object,
        },
      },
    },
  );
  return {
    openapi: "3.1.0",
    info: {
      title: "NewRa Atlas API",
      version,
      description:
        "Local regulatory workspace. Generated examples are unverified. Runtime validates domain-specific package and calculation inputs; see README and SDKs for detailed contracts.",
    },
    servers: [{ url: "/api/v2/atlas" }],
    paths,
    components: {
      securitySchemes: {
        session: { type: "apiKey", in: "cookie", name: "atlas_session" },
        bearer: { type: "http", scheme: "bearer" },
      },
      schemas: {
        LossScenario: {
          type: "object",
          description:
            "Assumption-only arithmetic. Does not establish a complete route or an approved regulatory rate. POST to /calculate/loss-scenario.",
          required: ["assessment_date", "injection_kwh", "stages"],
          properties: {
            assessment_date: { type: "string", format: "date" },
            injection_kwh: { type: "number", minimum: 0 },
            stages: {
              type: "array",
              minItems: 1,
              maxItems: 12,
              items: {
                type: "object",
                required: ["network", "loss_pct", "basis"],
                properties: {
                  network: {
                    type: "string",
                    enum: require("../atlas/network-losses").NETWORKS,
                  },
                  loss_pct: { type: "number", minimum: 0, maximum: 99.999999 },
                  basis: {
                    type: "string",
                    enum: ["stage_input", "stage_output", "injected_energy"],
                  },
                  name: { type: "string", maxLength: 160 },
                  effective_from: { type: "string", format: "date" },
                  effective_until: { type: "string", format: "date" },
                },
              },
            },
          },
        },
        Context: {
          type: "object",
          required: [
            "state_id",
            "discom_id",
            "consumer_category_id",
            "voltage_level",
          ],
          properties: Object.fromEntries(
            [
              "state_id",
              "discom_id",
              "consumer_category_id",
              "voltage_level",
              "assessment_date",
              "financial_year",
              "atlas_version",
              "procurement_type",
              "generator_state_id",
              "generator_voltage",
            ]
              .map((k) => [k, { type: "string" }])
              .concat([
                [
                  "mode",
                  {
                    type: "string",
                    enum: ["published", "example"],
                    default: "published",
                  },
                ],
                ["historical_replay", { type: "boolean" }],
              ]),
          ),
        },
        Problem: {
          type: "object",
          required: ["error", "code", "request_id", "status"],
          properties: {
            type: { type: "string" },
            title: { type: "string" },
            status: { type: "integer" },
            error: { type: "string" },
            code: { type: "string" },
            details: { type: "array", items: {} },
            request_id: { type: "string", format: "uuid" },
          },
        },
      },
    },
  };
}
module.exports = { openapi };
