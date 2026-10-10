class AtlasClientError extends Error {
  constructor(data, status) {
    super(data.error || `Atlas request failed (${status})`);
    this.name = "AtlasClientError";
    this.status = status;
    this.code = data.code;
    this.details = data.details || [];
    this.requestId = data.request_id;
  }
}
function canonical(input = {}) {
  const aliases = {
    stateId: "state_id",
    discomId: "discom_id",
    categoryId: "consumer_category_id",
    consumerCategoryId: "consumer_category_id",
    voltageCode: "voltage_level",
    voltageLevel: "voltage_level",
    financialYear: "financial_year",
    assessmentDate: "assessment_date",
    procurementType: "procurement_type",
    atlasVersion: "atlas_version",
    generatorStateId: "generator_state_id",
    generatorVoltage: "generator_voltage",
  };
  return Object.fromEntries(
    Object.entries(input)
      .filter(([, v]) => v !== undefined && v !== null && v !== "")
      .map(([k, v]) => [aliases[k] || k, v]),
  );
}
class NewRaAtlasClient {
  constructor({
    baseUrl = "http://127.0.0.1:8000",
    timeoutMs = 30000,
    token,
  } = {}) {
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.timeoutMs = timeoutMs;
    this.token = token;
  }
  async request(route, { method = "GET", body, signal } = {}) {
    const timeout = AbortSignal.timeout(this.timeoutMs);
    const res = await fetch(`${this.baseUrl}/api/v2/atlas${route}`, {
      method,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      headers: {
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json().catch(() => {
      throw new AtlasClientError(
        {
          error: "Atlas returned an unreadable response",
          request_id: res.headers.get("X-Request-ID"),
        },
        res.status,
      );
    });
    if (!res.ok) throw new AtlasClientError(data, res.status);
    return data;
  }
  resolve(context, options) {
    return this.request("/resolve", {
      ...options,
      method: "POST",
      body: canonical(context),
    });
  }
  resolveGet(context, options) {
    return this.request(
      `/resolve?${new URLSearchParams(canonical(context))}`,
      options,
    );
  }
  calculate(kind, context, inputs = {}, options) {
    return this.request(`/calculate/${encodeURIComponent(kind)}`, {
      ...options,
      method: "POST",
      body: { ...inputs, context: canonical(context) },
    });
  }
  feed(product, context, options) {
    return this.request(
      `/feed/${encodeURIComponent(product)}?${new URLSearchParams(canonical(context))}`,
      options,
    );
  }
  compare(before, after) {
    return this.request(`/compare?${new URLSearchParams({ before, after })}`);
  }
  catalogue(kind, filters = {}, options) {
    return this.request(
      `/catalogue/${encodeURIComponent(kind)}?${new URLSearchParams(canonical(filters))}`,
      options,
    );
  }
  health(options) {
    return this.request("/health/ready", options);
  }
  getRegulatoryProfile(context) {
    return this.resolve(context);
  }
  getGridFlexSettlementRules(context) {
    return this.feed("gridflex", context);
  }
  getLensBillAuditRules(context) {
    return this.feed("lens", context);
  }
  getLedgerReconciliationFactors(context) {
    return this.feed("ledger", context);
  }
}
module.exports = NewRaAtlasClient;
module.exports.NewRaAtlasClient = NewRaAtlasClient;
module.exports.AtlasClientError = AtlasClientError;
module.exports.canonical = canonical;
