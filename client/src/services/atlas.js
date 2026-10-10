const BASE = "/api/v2/atlas";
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
export async function request(route, { method = "GET", body, signal } = {}) {
  const timeout = AbortSignal.timeout(30000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  // Only repeat reads. A failed save may already have committed on the server.
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(`${BASE}${route}`, {
        method,
        credentials: "same-origin",
        headers: {
          Accept: "application/json",
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: combined,
      });
      if (
        method === "GET" &&
        attempt === 0 &&
        [502, 503, 504].includes(response.status)
      ) {
        await response.body?.cancel();
        await pause(300, combined);
        continue;
      }
      const data = await response.json().catch(() => {
        throw new AtlasRequestError(
          "Atlas returned an unreadable response. Try again.",
          { status: response.status },
        );
      });
      if (!response.ok)
        throw new AtlasRequestError(
          data.error || `Request failed (${response.status})`,
          {
            status: response.status,
            code: data.code,
            details: data.details,
            requestId: data.request_id || response.headers.get("X-Request-ID"),
            retryAfter: response.headers.get("Retry-After"),
          },
        );
      return data;
    } catch (error) {
      if (signal?.aborted)
        throw new DOMException("Request cancelled", "AbortError");
      if (timeout.aborted)
        throw new AtlasRequestError(
          "Atlas took too long to respond. Try again.",
          { code: "timeout" },
        );
      if (error instanceof TypeError && method === "GET" && attempt === 0) {
        await pause(300, combined);
        continue;
      }
      if (error instanceof TypeError)
        throw new AtlasRequestError(
          "Could not reach Atlas. Check your connection and try again.",
          { code: "network_error" },
        );
      throw error;
    }
  }
}
export const query = (obj) =>
  new URLSearchParams(
    Object.entries(obj).filter(
      ([, v]) => v !== undefined && v !== null && v !== "",
    ),
  ).toString();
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
}
