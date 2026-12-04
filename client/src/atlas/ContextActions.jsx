import { useState } from "react";
import { Check, Link2 } from "lucide-react";
import { pageHref } from "./routes";
import "./context-actions.css";

function contextHref(page, context) {
  const params = new URLSearchParams(location.search);
  if (page !== "review") params.delete("source_id");
  return pageHref(page, context, params);
}

export default function ContextActions({ page, context, extra }) {
  const [copy, setCopy] = useState(null);
  const feedback =
    copy?.context === context && copy?.page === page ? copy : null;
  async function copyLink() {
    const href = new URL(contextHref(page, context), location.href).href;
    try {
      await navigator.clipboard.writeText(href);
      setCopy({ page, context, copied: true });
    } catch {
      setCopy({ page, context, href });
    }
  }

  return (
    <div className="atlas-context-actions">
      {extra}
      <button
        className="link atlas-share-action"
        type="button"
        aria-label="Copy view link"
        onClick={copyLink}
      >
        {feedback?.copied ? (
          <Check size={16} aria-hidden="true" />
        ) : (
          <Link2 size={16} aria-hidden="true" />
        )}
      </button>
      <span className="atlas-sr-only" role="status">
        {feedback?.copied ? "View link copied to clipboard." : ""}
      </span>
      {feedback?.href && (
        <label className="atlas-context-link">
          Copy this view URL
          <input
            type="url"
            readOnly
            value={feedback.href}
            onFocus={(event) => event.currentTarget.select()}
          />
        </label>
      )}
    </div>
  );
}
