import { useEffect, useState } from "react";
import { requestReadWithMeta } from "./atlas";

// Only the response for the visible selection may be displayed or exported.
export function useReference(path, filters) {
  const selection = JSON.stringify(filters);
  const key = `${path}:${selection}`;
  const [reply, setReply] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const hasDate = Boolean(filters.assessment_date);
  const delay = filters.q ? 250 : 0;
  useEffect(() => {
    if (!hasDate) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      requestReadWithMeta(path, JSON.parse(selection), {
        signal: controller.signal,
      })
        .then(({ data, meta }) => {
          if (!controller.signal.aborted) setReply({ key, data, meta });
        })
        .catch((e) => {
          if (!controller.signal.aborted && e.name !== "AbortError")
            setReply({ key, error: e.message, meta: e.meta });
        });
    }, delay);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, path, selection, hasDate, delay, attempt]);
  const current = reply?.key === key ? reply : null;
  function retry() {
    setReply(null);
    setAttempt((n) => n + 1);
  }
  return {
    data: hasDate ? current?.data : null,
    previousData: reply?.data,
    error: hasDate ? current?.error || "" : "Choose an assessment date.",
    busy: hasDate && !current,
    meta: hasDate ? (current?.meta ?? null) : null,
    invalidate: retry,
    retry,
  };
}
