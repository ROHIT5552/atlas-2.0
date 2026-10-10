import React from "react";
import { label, fmt } from "./format";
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
export function Field({ name, children, hint }) {
  const id = React.useId();
  return (
    <div className="atlas-field">
      <label htmlFor={id}>{name}</label>
      {React.cloneElement(children, {
        id,
        "aria-describedby": hint ? `${id}-hint` : undefined,
      })}
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  );
}
export function Badge({ status }) {
  return (
    <span
      className={`atlas-badge ${["resolved", "published", "reviewed", "evidence_found"].includes(status) ? "approved" : ""}`}
    >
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
