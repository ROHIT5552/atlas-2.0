const { randomUUID } = require("node:crypto");
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");
const { AtlasError } = require("../atlas/validation");

const BODY_PROBLEMS = new Map([
  [
    "entity.parse.failed",
    ["invalid_json", "The request contains invalid JSON"],
  ],
  [
    "entity.too.large",
    ["payload_too_large", "The request is too large (maximum 8 MB)"],
  ],
  [
    "encoding.unsupported",
    [
      "unsupported_media_type",
      "The request uses an unsupported content encoding",
    ],
  ],
  ["charset.unsupported", ["unsupported_media_type", "Send JSON using UTF-8"]],
  [
    "request.size.invalid",
    [
      "invalid_body",
      "The request body length does not match the declared length",
    ],
  ],
]);

function createTelemetry({
  enabled = true,
  write = (line) => process.stdout.write(`${line}\n`),
} = {}) {
  const started = Date.now();
  const counters = { requests: 0, failed: 0, active: 0, duration_ms: 0 };
  const log = (entry) =>
    enabled &&
    write(JSON.stringify({ time: new Date().toISOString(), ...entry }));
  return {
    log,
    snapshot: () => ({
      uptime_seconds: Math.floor((Date.now() - started) / 1000),
      ...counters,
    }),
    middleware(req, res, next) {
      // Generate our own IDs; never trust arbitrary client text in logs/headers.
      req.id = randomUUID();
      res.setHeader("X-Request-ID", req.id);
      const start = performance.now();
      counters.active++;
      let completed = false;
      const finish = () => {
        if (completed) return;
        completed = true;
        const duration_ms = Math.round((performance.now() - start) * 100) / 100;
        counters.active--;
        counters.requests++;
        counters.duration_ms += duration_ms;
        if (res.statusCode >= 500 || !res.writableFinished) counters.failed++;
        // Route templates only: exclude queries, IDs, credentials and request/response bodies.
        log({
          event: "http.request",
          request_id: req.id,
          method: req.method,
          route: req.route?.path || "unmatched",
          status: res.statusCode,
          duration_ms,
          aborted: !res.writableFinished,
        });
      };
      res.once("finish", finish);
      res.once("close", finish);
      next();
    },
  };
}
function security(config) {
  return helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        imgSrc: ["'self'", "data:", "blob:"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: config.production ? [] : null,
      },
    },
    strictTransportSecurity: config.production
      ? { maxAge: 31536000, includeSubDomains: false }
      : false,
    referrerPolicy: { policy: "same-origin" },
    xFrameOptions: { action: "deny" },
  });
}
function isTrustedOrigin(incoming, req, config) {
  try {
    const origin = new URL(incoming);
    if (incoming !== origin.origin) return false;
    if (config.allowedOrigins.includes(incoming)) return true;
    if (config.publicOrigin) return incoming === config.publicOrigin;
    return (
      incoming === req.protocol + "://" + req.headers.host &&
      ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname)
    );
  } catch {
    return false;
  }
}
function writeBoundary(config) {
  return (req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
    const incoming = req.headers.origin;
    const invalidOrigin =
      incoming === undefined
        ? req.headers["sec-fetch-site"] === "cross-site"
        : !isTrustedOrigin(incoming, req, config);
    if (invalidOrigin)
      throw new AtlasError(
        "Cross-site writes are not allowed",
        403,
        "invalid_origin",
      );
    const hasBody =
      req.headers["transfer-encoding"] ||
      Number(req.headers["content-length"]) > 0;
    if (hasBody && !req.is("application/json"))
      throw new AtlasError(
        "Send this request as application/json",
        415,
        "unsupported_media_type",
      );
    next();
  };
}
function limiter(limit, message, extra = {}) {
  return rateLimit({
    windowMs: 60000,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler(req, res, next) {
      next(new AtlasError(message, 429, "rate_limited"));
    },
    ...extra,
  });
}
function objectBody(req, res, next) {
  if (
    !["GET", "HEAD", "OPTIONS", "DELETE"].includes(req.method) &&
    (!req.body || Array.isArray(req.body) || typeof req.body !== "object")
  )
    throw new AtlasError(
      "Request body must be a JSON object",
      400,
      "invalid_body",
    );
  next();
}
function errors(telemetry) {
  return (err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status =
      Number.isInteger(err.status) && err.status >= 400 && err.status <= 599
        ? err.status
        : 500;
    const atlasError = err instanceof AtlasError;
    const [code, message] =
      status >= 500
        ? [
            atlasError ? err.code : "request_error",
            "Atlas could not complete this request. Try again or share the request ID with support.",
          ]
        : atlasError
          ? [err.code, err.message]
          : (BODY_PROBLEMS.get(err.type) ??
            (status === 404
              ? ["not_found", "Resource not found"]
              : ["request_error", "Atlas rejected this request"]));
    if (status >= 500)
      telemetry.log({
        event: "http.error",
        request_id: req.id,
        code: "internal_error",
      });
    res.setHeader("Cache-Control", "no-store");
    res
      .status(status)
      .type("application/problem+json")
      .json({
        type: "about:blank",
        title: message,
        status,
        detail: message,
        error: message,
        code,
        details: status < 500 && atlasError ? err.details || [] : [],
        request_id: req.id,
      });
  };
}
module.exports = {
  createTelemetry,
  security,
  writeBoundary,
  limiter,
  objectBody,
  errors,
};
