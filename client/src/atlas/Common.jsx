import React from "react";
import {
  CheckCircle2,
  CircleDashed,
  FileClock,
  FlaskConical,
  ShieldAlert,
} from "lucide-react";
import { label, fmt, todayInIndia } from "./format";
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
