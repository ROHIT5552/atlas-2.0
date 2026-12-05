import React from "react";
import {
  CheckCircle2,
  CircleDashed,
  FileClock,
  FlaskConical,
  ShieldAlert,
} from "lucide-react";
import { label, fmt, todayInIndia } from "./format";
import "./feedback.css";
export function Notice({ children, error = false }) {
  return children ? (
    <div
      className={`atlas-notice ${error ? "error" : ""}`}
      role={error ? "alert" : "status"}
    >
      {children}
    </div>
  ) : null;
}
export function Field({ name, children, hint, action }) {
  const id = React.useId();
  const control = React.cloneElement(children, {
    id,
    "aria-describedby": hint ? `${id}-hint` : undefined,
  });
  return (
    <div className="atlas-field">
      <label htmlFor={id}>
        {name}
        {children.props.required && (
          <span className="atlas-required-mark" aria-hidden="true">
            {" "}
            *
          </span>
        )}
      </label>
      {action ? (
        <div className="atlas-field-with-action">
          {control}
          {action}
        </div>
      ) : (
        control
      )}
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  );
}

export function AssessmentDateField({ value, onChange }) {
  return (
    <Field
      name="Assessment date"
      action={
        <button
          className="link"
          type="button"
          aria-label="Set assessment date to today"
          onClick={() => onChange(todayInIndia())}
        >
          Today
        </button>
      }
    >
      <input
        type="date"
        required
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  );
}

const BADGE_STYLES = {
  resolved: [CheckCircle2, "green"],
  published: [CheckCircle2, "green"],
  reviewed: [CheckCircle2, "green"],
  evidence_found: [FileClock, "blue"],
  extracted: [FileClock, "blue"],
  pending: [FileClock, "gold"],
  pending_review: [FileClock, "gold"],
  pending_independent_review: [FileClock, "gold"],
  draft: [FileClock, "gold"],
  example: [FlaskConical, "lavender"],
  unverified: [ShieldAlert, "gold"],
  withheld: [ShieldAlert, "gold"],
};

export function Badge({ status }) {
  const [Icon, tone] = Object.hasOwn(BADGE_STYLES, status)
    ? BADGE_STYLES[status]
    : [CircleDashed, "muted"];
  return (
    <span className="atlas-badge" data-tone={tone}>
      <Icon size={13} aria-hidden="true" />
      {label(status || "unassessed")}
    </span>
  );
}
export function Json({ value }) {
  return (
    <details className="atlas-details">
      <summary>View full record</summary>
      <pre>{JSON.stringify(value, null, 2)}</pre>
    </details>
  );
}
export function Empty({ children }) {
  return <p className="atlas-empty">{children}</p>;
}
export function Loading({ label = "Loading workspace…" }) {
  return (
    <div className="atlas-content-loading" role="status">
      <span className="atlas-loading-dot" aria-hidden="true" />
      {label}
    </div>
  );
}

export function PageSkeleton({
  label = "Loading workspace…",
  variant = "cards",
}) {
  return (
    <div className="atlas-page-skeleton" data-variant={variant}>
      <p className="atlas-page-skeleton-status" role="status">
        {label}
      </p>
      <div className="atlas-page-skeleton-body" aria-hidden="true">
        <div className="atlas-skeleton-heading atlas-skeleton-line" />
        {variant !== "table" && (
          <div className="atlas-skeleton-cards">
            {[0, 1, 2].map((index) => (
              <div className="atlas-skeleton-card" key={index}>
                <span className="atlas-skeleton-line" />
                <span className="atlas-skeleton-line" />
              </div>
            ))}
          </div>
        )}
        <div className="atlas-skeleton-content">
          {[0, 1, 2, 3].map((index) => (
            <span className="atlas-skeleton-line" key={index} />
          ))}
        </div>
      </div>
    </div>
  );
}

export function Tooltip({ content, children, className }) {
  const id = React.useId();
  const anchor = React.useRef(null);
  const popup = React.useRef(null);
  const [hovered, setHovered] = React.useState(false);
  const [focused, setFocused] = React.useState(false);
  const [tapped, setTapped] = React.useState(false);
  const [dismissed, setDismissed] = React.useState(false);
  const usable =
    content != null && content !== "" && React.isValidElement(children);
  const open = usable && !dismissed && (hovered || focused || tapped);

  React.useLayoutEffect(() => {
    if (!open) return;
    function place() {
      const tip = popup.current;
      const rect = anchor.current?.getBoundingClientRect();
      if (!rect || !tip) return;
      const gap = 8;
      const tipWidth = tip.offsetWidth;
      const tipHeight = tip.offsetHeight;
      const below =
        rect.top < tipHeight + gap * 2 &&
        window.innerHeight - rect.bottom > rect.top;
      const left = Math.max(
        gap,
        Math.min(
          rect.left + (rect.width - tipWidth) / 2,
          window.innerWidth - tipWidth - gap,
        ),
      );
      const y = below ? rect.bottom + gap : rect.top - tipHeight - gap;
      const top = Math.max(
        gap,
        Math.min(y, window.innerHeight - tipHeight - gap),
      );
      tip.style.left = `${left}px`;
      tip.style.top = `${top}px`;
      tip.style.visibility =
        rect.bottom <= 0 || rect.top >= window.innerHeight ? "hidden" : "";
      tip.dataset.side = below ? "below" : "above";
    }
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open, content]);

  React.useEffect(() => {
    if (!open) return;
    function dismiss(event) {
      if (
        event.key === "Escape" ||
        (event.type === "pointerdown" &&
          !anchor.current?.contains(event.target))
      ) {
        setTapped(false);
        setDismissed(true);
      }
    }
    document.addEventListener("keydown", dismiss);
    document.addEventListener("pointerdown", dismiss);
    return () => {
      document.removeEventListener("keydown", dismiss);
      document.removeEventListener("pointerdown", dismiss);
    };
  }, [open]);

  if (!usable) return children;
  const describedBy = [children.props["aria-describedby"], id]
    .filter(Boolean)
    .join(" ");
  return (
    <span
      className={
        className ? `atlas-tooltip-anchor ${className}` : "atlas-tooltip-anchor"
      }
      ref={anchor}
      onFocus={() => {
        setFocused(true);
        setDismissed(false);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setFocused(false);
          setTapped(false);
        }
      }}
      onPointerEnter={(event) => {
        if (event.pointerType === "touch") return;
        setHovered(true);
        setDismissed(false);
      }}
      onPointerLeave={() => setHovered(false)}
      onPointerUp={(event) => {
        if (event.pointerType !== "touch") return;
        setTapped(true);
        setDismissed(false);
      }}
    >
      {React.cloneElement(children, { "aria-describedby": describedBy })}
      <span
        className="atlas-feedback-tooltip"
        id={id}
        role="tooltip"
        ref={popup}
        hidden={!open}
      >
        {content}
      </span>
    </span>
  );
}

export function Components({ components = [], sources = [] }) {
  return (
    <div className="atlas-table-wrap">
      <table>
        <thead>
          <tr>
            <th>Component</th>
            <th>Value</th>
            <th>Basis</th>
            <th>Evidence</th>
          </tr>
        </thead>
        <tbody>
          {components.map((c) => (
            <tr key={c.component_id}>
              <td>
                <strong>{label(c.component_id)}</strong>
                {c.description && <small>{c.description}</small>}
              </td>
              <td className="numeric">
                {fmt(Number(c.value))} <small>{c.unit}</small>
              </td>
              <td>{label(c.basis)}</td>
              <td>
                {c.source_references?.length
                  ? c.source_references.map((ref, i) => {
                      const source = sources.find(
                        (s) => s.id === ref.source_id,
                      );
                      return (
                        <div key={i}>
                          {source ? (
                            <a
                              href={source.url}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {source.title}
                            </a>
                          ) : (
                            ref.document || ref.source_id
                          )}
                          <small>
                            {ref.page
                              ? `Page ${ref.page} · ${ref.clause}`
                              : "Example reference · unreviewed"}
                          </small>
                        </div>
                      );
                    })
                  : "Source not recorded"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
