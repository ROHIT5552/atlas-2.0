const BASE = "/api/v2/atlas";
const TRANSIENT_STATUSES = [502, 503, 504];
const REQUEST_TIMEOUT_MS = 30_000;
const RETRY_DELAY_MS = 300;
const MAX_REQUESTS = 20;
const SERVER_REQUEST_ID =
  /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
const BODY_READS = new Set([
  "/brain-map",
  "/calendar",
  "/central-laws",
  "/compare",
  "/data-quality",
  "/incentives",
  "/open-access",
  "/passports",
  "/regulatory-overview",
  "/resolve",
  "/search",
  "/settlement-rules",
  "/tariff-library",
  "/tod",
]);
const BODY_READ_COLLECTION = /^\/(?:catalogue|feed)\/[a-z][\da-z-]*$/i;
const PUBLIC_READS = new Map([
  ["/bootstrap", "bootstrap"],
  ["/coverage", "coverage"],
  ["/regulatory-overview", "overview"],
  ["/brain-map", "brain-map"],
  ["/tariff-library", "tariffs"],
  ["/tod", "time-of-day"],
  ["/incentives", "incentives"],
  ["/open-access", "open-access"],
  ["/settlement-rules", "settlement-rules"],
  ["/central-laws", "central-laws"],
  ["/regulatory-review", "regulatory-review"],
  ["/review-packet/msedcl", "review-packet"],
  ["/data-quality", "data-quality"],
  ["/health/ready", "readiness"],
  ["/search", "search"],
  ["/sources", "sources"],
  ["/packages", "packages"],
  ["/resolve", "applicability"],
  ["/calendar", "calendar"],
  ["/events", "events"],
]);
const requestListeners = new Set();
let requestSnapshot = Object.freeze([]);
let nextRequestId = 0;

export const getAtlasRequestSnapshot = () => requestSnapshot;

export function subscribeToAtlasRequests(listener) {
  requestListeners.add(listener);
  return () => requestListeners.delete(listener);
}

function publicOperation(route, method) {
  if (typeof route !== "string" || !isReadRequest(route, method))
    return undefined;
  const path = route.split(/[?#]/, 1)[0];
  return /^\/catalogue\/[a-z]+$/i.test(path)
    ? "catalogue"
    : PUBLIC_READS.get(path);
}

function isReadRequest(route, method) {
  return method === "GET" || (method === "POST" && supportsReadBody(route));
}

function supportsReadBody(path) {
  return (
    typeof path === "string" &&
    (BODY_READS.has(path) || BODY_READ_COLLECTION.test(path))
  );
}

function publishRequests(entries) {
  requestSnapshot = Object.freeze(entries);
  for (const listener of requestListeners) {
    try {
      listener();
    } catch {
      // An observer cannot interrupt the request or other observers.
    }
  }
}

export class AtlasRequestError extends Error {
  constructor(
    message,
    { status, code, details = [], requestId, retryAfter } = {},
  ) {
    super(message);
    this.name = "AtlasRequestError";
    Object.assign(this, { status, code, details, requestId, retryAfter });
  }
}
const pause = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });
export async function requestWithMeta(
  route,
  { method = "GET", body, signal } = {},
) {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const operation = publicOperation(route, method);
  const started = performance.now();
  const id = operation ? ++nextRequestId : null;
  let attempts = 0;
  let responseMeta = {};

  if (id) {
    publishRequests(
      [
        Object.freeze({ id, operation, phase: "pending", attempts }),
        ...requestSnapshot,
      ].slice(0, MAX_REQUESTS),
    );
  }

  function finish(phase) {
    const meta = Object.freeze({
      ...responseMeta,
      attempts,
      durationMs: Math.round(performance.now() - started),
    });
    if (id && requestSnapshot.some((entry) => entry.id === id)) {
      publishRequests(
        requestSnapshot.map((entry) =>
          entry.id === id ? Object.freeze({ ...entry, ...meta, phase }) : entry,
        ),
      );
    }
    return meta;
  }

  try {
    combined.throwIfAborted();
    let payload;
    if (body !== undefined) {
      try {
        payload = JSON.stringify(body);
      } catch {
        throw new AtlasRequestError("Atlas could not encode this request.", {
          code: "invalid_body",
        });
      }
    }
    // Only repeat reads. A failed save may already have committed on the server.
    for (;;) {
      combined.throwIfAborted();
      attempts++;
      responseMeta = {};
      const mayRetry = isReadRequest(route, method) && attempts === 1;
      let response;
      try {
        response = await fetch(`${BASE}${route}`, {
          method,
          credentials: "same-origin",
          headers: {
            Accept: "application/json",
            ...(body === undefined
              ? {}
              : { "Content-Type": "application/json" }),
          },
          ...(payload === undefined ? {} : { body: payload }),
          signal: combined,
        });
      } catch (error) {
        combined.throwIfAborted();
        if (!(error instanceof TypeError)) throw error;
        if (mayRetry) {
          await pause(RETRY_DELAY_MS, combined);
          continue;
        }
        throw new AtlasRequestError(
          "Could not reach Atlas. Check your connection and try again.",
          { code: "network_error" },
        );
      }
      const status = response.status;
      const requestId = response.headers.get("X-Request-ID");
      const retryAfter = response.headers.get("Retry-After");
      responseMeta = {
        status,
        ...(SERVER_REQUEST_ID.test(requestId) && { requestId }),
      };
      if (mayRetry && TRANSIENT_STATUSES.includes(status)) {
        await response.body?.cancel().catch(() => {});
        await pause(RETRY_DELAY_MS, combined);
        continue;
      }

      const data = await response.json().catch(() => {
        throw new AtlasRequestError(
          "Atlas returned an unreadable response. Try again.",
          { status, code: "invalid_response", requestId, retryAfter },
        );
      });
      combined.throwIfAborted();
      if (!response.ok) {
        const message = [data?.error, data?.detail, data?.title].find(
          (value) => typeof value === "string" && value.trim(),
        );
        throw new AtlasRequestError(message || `Request failed (${status})`, {
          status,
          code: typeof data?.code === "string" ? data.code : undefined,
          details: Array.isArray(data?.details) ? data.details : undefined,
          requestId:
            requestId ||
            (typeof data?.request_id === "string" ? data.request_id : null),
          retryAfter,
        });
      }
      return { data, meta: finish("success") };
    }
  } catch (error) {
    if (signal?.aborted || (!timeout.aborted && error?.name === "AbortError")) {
      finish("aborted");
      throw new DOMException("Request cancelled", "AbortError");
    }
    const meta = finish("error");
    if (timeout.aborted) {
      const failure = new AtlasRequestError(
        "Atlas took too long to respond. Try again.",
        { code: "timeout", requestId: meta.requestId },
      );
      failure.meta = meta;
      throw failure;
    }
    if (error instanceof AtlasRequestError) error.meta = meta;
    throw error;
  }
}
export async function request(route, options) {
  const { data } = await requestWithMeta(route, options);
  return data;
}

const REFERENCE_IMPORTS = "/reference-imports";
const referenceImportPath = (dataset) =>
  REFERENCE_IMPORTS + "/" + encodeURIComponent(dataset);
const referenceDraftPath = (dataset, id) =>
  referenceImportPath(dataset) + "/" + encodeURIComponent(id);

export const referenceImports = {
  formats: (options) => request(REFERENCE_IMPORTS + "/formats", options),
  exampleUrl: (dataset) =>
    BASE +
    REFERENCE_IMPORTS +
    "/formats/" +
    encodeURIComponent(dataset) +
    "/example",
  drafts: (dataset, options) => request(referenceImportPath(dataset), options),
  draft: (dataset, id, options) =>
    request(referenceDraftPath(dataset, id), options),
  save: (dataset, document) =>
    request(referenceImportPath(dataset), {
      method: "POST",
      body: { document },
    }),
  approve: (dataset, id) =>
    request(referenceDraftPath(dataset, id) + "/approve", {
      method: "POST",
      body: {},
    }),
  publish: (dataset, id) =>
    request(referenceDraftPath(dataset, id) + "/publish", {
      method: "POST",
      body: {},
    }),
};

export function requestReadWithMeta(path, filters, { signal } = {}) {
  if (!supportsReadBody(path)) {
    throw new AtlasRequestError(
      "This Atlas route does not accept JSON filters.",
      {
        code: "unsupported_filter_route",
      },
    );
  }
  return requestWithMeta(path, {
    method: "POST",
    body: Object.fromEntries(
      Object.entries(filters).filter(([, value]) => value != null),
    ),
    signal,
  });
}

export async function requestRead(path, filters, options) {
  const { data } = await requestReadWithMeta(path, filters, options);
  return data;
}
export function knowledgeError(error) {
  return (
    {
      weknora_unavailable:
        "Could not use WeKnora. Check its service address, credential permissions and model settings, then try again.",
      weknora_not_configured:
        "Set the WeKnora address and credential in Atlas's server configuration, then restart Atlas.",
      model_not_configured:
        "AI explanations are off. Configure the chat model in WeKnora, then enable explanations in Atlas's server settings.",
      scope_mismatch:
        "The service returned a reference outside this document scope. The AI answer was withheld; try source search instead.",
      incomplete_answer:
        "The AI answer was incomplete. Try source search to inspect the evidence directly.",
      uncited_answer:
        "No complete, cited AI answer was returned. Try source search instead.",
      invalid_answer:
        "The AI answer could not be read. Try source search instead.",
    }[error.code] || error.message
  );
}
export function download(name, data) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  if (typeof window !== "undefined" && typeof window.CustomEvent === "function")
    window.dispatchEvent(new window.CustomEvent("atlas:export-started"));
}
