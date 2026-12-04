import { useState } from "react";
import { ArrowUpRight, Check, Link2 } from "lucide-react";
import { PAGES, pageHref } from "./routes";
import "./context-actions.css";

const RELATED_PAGES = {
  "brain-map": ["coverage", "regulations"],
  tariffs: ["tod", "workspace"],
  tod: ["tariffs", "incentives"],
  incentives: ["tariffs", "workspace"],
  "open-access": ["settlement", "workspace"],
  settlement: ["open-access", "losses"],
  losses: ["settlement", "scenarios"],
  regulations: ["central-laws", "changes"],
  "central-laws": ["regulations", "changes"],
  workspace: ["scenarios", "tariffs"],
  scenarios: ["workspace", "settlement"],
  coverage: ["regulations", "changes"],
  changes: ["regulations", "review"],
  review: ["coverage", "changes"],
};

function contextHref(page, context) {
  const params = new URLSearchParams(location.search);
  if (page !== "review") params.delete("source_id");
  return pageHref(page, context, params);
}

export default function ContextActions({ page, context, navigate, extra }) {
  const [copy, setCopy] = useState(null);
  const feedback =
    copy?.context === context && copy?.page === page ? copy : null;
  const related = RELATED_PAGES[page];
  if (!related) return null;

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
      <nav aria-label="Related tools">
        {related.map((key) => {
          const destination = PAGES.find((item) => item.key === key);
          return (
            <a
              key={key}
              href={contextHref(key, context)}
              onClick={(event) => {
                if (
                  event.button !== 0 ||
                  event.ctrlKey ||
                  event.metaKey ||
                  event.shiftKey ||
                  event.altKey
                )
                  return;
                event.preventDefault();
                navigate(key, context);
              }}
            >
              {destination.label}
              <ArrowUpRight size={14} aria-hidden="true" />
            </a>
          );
        })}
      </nav>
      {extra}
      <button
        className="link atlas-share-action"
        type="button"
        onClick={copyLink}
      >
        {feedback?.copied ? (
          <Check size={16} aria-hidden="true" />
        ) : (
          <Link2 size={16} aria-hidden="true" />
        )}
        {feedback?.copied ? "Link copied" : "Copy view link"}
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
