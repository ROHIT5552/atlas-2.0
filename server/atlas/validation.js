const { createHash } = require("node:crypto");

class AtlasError extends Error {
  constructor(message, status = 422, code = "validation_error", details = []) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
const absent = (v) =>
  v === undefined ||
  v === null ||
  v === "" ||
  v === "undefined" ||
  v === "null";
function number(
  value,
  name,
  fallback,
  { min = 0, max = Number.MAX_SAFE_INTEGER } = {},
) {
  if (absent(value)) {
    if (fallback !== undefined) return fallback;
    throw new AtlasError(`${name} is required`, 422, "missing_input", [name]);
  }
  if (
    (typeof value === "string" && !value.trim()) ||
    typeof value === "boolean" ||
    typeof value === "object" ||
    !Number.isFinite(Number(value))
  ) {
    throw new AtlasError(
      `${name} must be a finite number`,
      422,
      "invalid_number",
      [name],
    );
  }
  const n = Number(value);
  if (n < min || n > max)
    throw new AtlasError(
      `${name} must be between ${min} and ${max}`,
      422,
      "out_of_range",
      [name],
    );
  return n;
}
const id = (v) =>
  absent(v) ? "" : String(v).toLowerCase().trim().replace(/_/g, "-");
const same = (a, b) => Boolean(id(a) && id(b) && id(a) === id(b));
function voltage(v) {
  const match = String(v || "")
    .trim()
    .match(/^(\d+(?:\.\d+)?)\s*(kv|v)$/i);
  return match
    ? `${Number(match[1])} ${match[2].toLowerCase() === "kv" ? "kV" : "V"}`
    : String(v || "").trim();
}
function voltageMatches(band, v) {
  if (!band || !v) return false;
  return [...String(band).matchAll(/(\d+(?:\.\d+)?)\s*(kV|V)/gi)].some(
    (m) => voltage(m[0]) === voltage(v),
  );
}
function date(value, name = "assessment_date") {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value)))
    throw new AtlasError(`${name} must use YYYY-MM-DD`, 422, "invalid_date", [
      name,
    ]);
  const d = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== value)
    throw new AtlasError(`${name} is not a calendar date`);
  return value;
}
function fiscalYear(value) {
  const m = String(value || "").match(
    /^(?:FY\s*)?(\d{4})-(\d{2})(?:\s*\(Draft\))?$/i,
  );
  if (!m || Number(m[2]) !== (Number(m[1]) + 1) % 100)
    throw new AtlasError("financial_year must use FY YYYY-YY");
  return `FY ${m[1]}-${m[2]}`;
}
function context(input = {}, entities = {}) {
  const c = {
    state_id: id(input.state_id || input.state),
    discom_id: id(input.discom_id || input.discom),
    consumer_category_id: id(
      input.consumer_category_id ||
        input.category_id ||
        input.consumer_category,
    ),
    voltage_level: voltage(
      input.voltage_level || input.voltage_code || input.voltage,
    ),
    connection_type: input.connection_type
      ? String(input.connection_type).toUpperCase()
      : "",
    procurement_type: id(
      input.procurement_type || input.route || "third-party",
    ),
    generator_state_id: id(
      input.generator_state_id || input.injection_state_id,
    ),
    generator_voltage: voltage(
      input.generator_voltage || input.injection_voltage,
    ),
    assessment_date: input.assessment_date ? date(input.assessment_date) : "",
    financial_year:
      input.financial_year || input.fy
        ? fiscalYear(input.financial_year || input.fy)
        : "",
    mode:
      input.mode === "example" ||
      input.allow_example === true ||
      input.allow_example === "true"
        ? "example"
        : "published",
  };
  const aliases = {
    conventional: "third-party",
    "third-party-bilateral": "third-party",
    geoa: "green",
    cpp: "captive",
    "group-captive": "group-captive",
  };
  c.procurement_type = aliases[c.procurement_type] || c.procurement_type;
  if (
    !["third-party", "green", "captive", "group-captive"].includes(
      c.procurement_type,
    )
  )
    throw new AtlasError(
      "Unsupported procurement route",
      422,
      "unsupported_route",
    );
  if (c.assessment_date) {
    const y = Number(c.assessment_date.slice(0, 4)),
      start = Number(c.assessment_date.slice(5, 7)) >= 4 ? y : y - 1;
    const fy = `FY ${start}-${String((start + 1) % 100).padStart(2, "0")}`;
    if (c.financial_year && fy !== c.financial_year)
      throw new AtlasError(
        "Assessment date and financial year disagree",
        422,
        "context_conflict",
      );
    c.financial_year = fy;
  }
  if (!c.assessment_date && c.financial_year)
    c.assessment_date = `${c.financial_year.slice(3, 7)}-04-01`;
  const state = entities.states?.find(
    (s) => same(s.id, c.state_id) || same(s.state_code, c.state_id),
  );
  if (state) c.state_id = state.id;
  const discom = entities.discoms?.find(
    (d) => same(d.id, c.discom_id) || same(d.code, c.discom_id),
  );
  if (discom) c.discom_id = discom.id;
  return c;
}
const stable = (value) =>
  Array.isArray(value)
    ? value.map(stable)
    : value && typeof value === "object"
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((k) => [k, stable(value[k])]),
        )
      : value;
const digest = (value) =>
  createHash("sha256")
    .update(JSON.stringify(stable(value)))
    .digest("hex");
const round = (n, digits = 2) => {
  const result = Math.round((n + Number.EPSILON) * 10 ** digits) / 10 ** digits;
  return Object.is(result, -0) ? 0 : result;
};
function text(value, name, max = 500) {
  if (typeof value !== "string" || !value.trim() || value.length > max)
    throw new AtlasError(
      `${name} is required and must be at most ${max} characters`,
    );
  return value.trim();
}
module.exports = {
  AtlasError,
  absent,
  number,
  id,
  same,
  voltage,
  voltageMatches,
  date,
  fiscalYear,
  context,
  digest,
  round,
  text,
};
