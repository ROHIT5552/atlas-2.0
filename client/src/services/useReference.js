import { useEffect, useState } from "react";
import { request, query } from "./atlas";

// Only the response for the visible selection may be displayed or exported.
export function useReference(path, filters) {
  const key = `${path}?${query(filters)}`;
  const [reply, setReply] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const hasDate = Boolean(filters.assessment_date);
  const delay = filters.q ? 250 : 0;
  useEffect(() => {
    if (!hasDate) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      request(key, { signal: controller.signal })
        .then((data) => {
          if (!controller.signal.aborted) setReply({ key, data });
        })
        .catch((e) => {
          if (!controller.signal.aborted) setReply({ key, error: e.message });
        });
    }, delay);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, hasDate, delay, attempt]);
  const current = reply?.key === key ? reply : null;
  return {
    data: hasDate ? current?.data : null,
    previousData: reply?.data,
    error: hasDate ? current?.error || "" : "Choose an assessment date.",
    busy: hasDate && !current,
    invalidate: () => setReply(null),
    retry: () => {
      setReply(null);
      setAttempt((n) => n + 1);
    },
  };
}
