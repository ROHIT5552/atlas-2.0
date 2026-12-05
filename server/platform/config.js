const path = require("node:path");
const { readWeKnoraConfig } = require("../atlas/weknora");

function readConfig(env = process.env) {
  const integer = (key, fallback, min, max) => {
    const raw = env[key] ?? String(fallback);
    if (!/^\d+$/.test(raw) || Number(raw) < min || Number(raw) > max)
      throw new Error(`${key} must be an integer from ${min} to ${max}`);
    return Number(raw);
  };
  const boolean = (key, fallback) => {
    if (env[key] === undefined) return fallback;
    if (!["true", "false"].includes(env[key]))
      throw new Error(`${key} must be true or false`);
    return env[key] === "true";
  };
  const origin = (value) => {
    const url = new URL(value);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    )
      throw new Error(
        "Atlas origins must be HTTP(S) origins without paths or credentials",
      );
    return url.origin;
  };
  const production = env.NODE_ENV === "production";
  const storage = env.ATLAS_STORAGE || "sqlite";
  if (!["sqlite", "postgresql"].includes(storage))
    throw new Error("ATLAS_STORAGE must be sqlite or postgresql");
  const publicUrl =
    env.ATLAS_PUBLIC_URL ||
    (production && env.RAILWAY_PUBLIC_DOMAIN
      ? `https://${env.RAILWAY_PUBLIC_DOMAIN}`
      : null);
  const publicOrigin = publicUrl ? origin(publicUrl) : null;
  const secureCookie = boolean("ATLAS_SECURE_COOKIE", production);
  if (production && (!publicOrigin?.startsWith("https://") || !secureCookie))
    throw new Error(
      "Production requires an HTTPS ATLAS_PUBLIC_URL and secure cookies",
    );
  const allowedOrigins = (env.ATLAS_ALLOWED_ORIGINS || "")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean)
    .map(origin);
  if (!production)
    allowedOrigins.push(
      "http://localhost:3000",
      "http://127.0.0.1:3000",
      "http://[::1]:3000",
    );
  return Object.freeze({
    production,
    storage,
    publicOrigin,
    secureCookie,
    allowedOrigins,
    host: env.HOST || "127.0.0.1",
    port: integer("PORT", 8000, 1, 65535),
    trustProxy: integer("ATLAS_TRUST_PROXY_HOPS", 0, 0, 5),
    requestTimeout: integer("ATLAS_REQUEST_TIMEOUT_MS", 30000, 1000, 120000),
    shutdownTimeout: integer("ATLAS_SHUTDOWN_TIMEOUT_MS", 10000, 1000, 60000),
    apiRateLimit: integer("ATLAS_API_RATE_LIMIT", 600, 10, 100000),
    loginRateLimit: integer("ATLAS_LOGIN_RATE_LIMIT", 10, 1, 100),
    logging: boolean("ATLAS_LOG_REQUESTS", true),
    bootstrapResearch: boolean("ATLAS_BOOTSTRAP_RESEARCH", false),
    weknora: readWeKnoraConfig(env),
    clientDist: path.resolve(__dirname, "../../client/dist"),
  });
}
module.exports = { readConfig };
