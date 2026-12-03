import React, { useEffect, useState } from "react";
import { request, download } from "../services/atlas";
import { label } from "./format";
import { Notice, Loading } from "./Common";

export default function ReviewPacket({ refresh, canWrite, onLoad }) {
  const [packet, setPacket] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const abort = new AbortController();
    request("/review-packet/msedcl", { signal: abort.signal })
      .then((p) => {
        setPacket(p);
        setError("");
      })
      .catch((e) => {
        if (e.name !== "AbortError") setError(e.message);
      });
    return () => abort.abort();
  }, [refresh]);
  if (error) return <Notice error>{error}</Notice>;
  if (!packet) return <Loading label="Loading MSEDCL review handoff…" />;
  const reviewed = packet.sources.filter(
    (s) => s.review_status === "reviewed",
  ).length;
  return (
    <section
      className="atlas-section atlas-review-packet"
      aria-label="MSEDCL review handoff"
    >
      <div className="atlas-section-heading">
        <div>
          <h2>Maharashtra / MSEDCL review handoff</h2>
          <p>
            Evidence checked {packet.checked_on}. Prepared for a second person
            to verify.
          </p>
        </div>
        <span className="atlas-badge">Pending independent review</span>
      </div>
      <div className="atlas-review-metrics">
        <div>
          <strong>3 / 3</strong>
          <span>Source links recovered</span>
        </div>
        <div>
          <strong>{packet.readiness.retrieval_gaps}</strong>
          <span>Retrieval gaps</span>
        </div>
        <div>
          <strong>
            {reviewed} / {packet.sources.length}
          </strong>
          <span>Handoff sources reviewed</span>
        </div>
      </div>
      <p>
        <strong>Proposed first release:</strong> {packet.pilot.label}. Base
        tariff definitions only.
      </p>
      <Notice>
        Publication pending: source dates and approvals, category applicability,
        and later appeals or stays must be independently checked. OA, ToD,
        settlement and losses have separate extension checklists.
      </Notice>
      <div className="atlas-actions">
        <button
          onClick={() =>
            download(
              `atlas-msedcl-review-handoff-${packet.checked_on}.json`,
              packet,
            )
          }
        >
          Download review dossier
        </button>
        <button
          onClick={() =>
            download(
              `atlas-msedcl-ht-ia-candidate-${packet.checked_on}.json`,
              packet.pilot.candidate,
            )
          }
        >
          Download tariff candidate
        </button>
        {canWrite && (
          <button
            disabled={!packet.readiness.technical_validation.valid}
            title={packet.readiness.technical_validation.reason}
            onClick={() =>
              onLoad(JSON.stringify(packet.pilot.candidate, null, 2))
            }
          >
            Load candidate after source approval
          </button>
        )}
      </div>
      <p className="atlas-muted">
        Current package check: {packet.readiness.technical_validation.reason}
      </p>
      <details className="atlas-details">
        <summary>Review checklist and publication exceptions</summary>
        <ol className="atlas-review-checklist">
          {packet.checklist.map((c) => (
            <li key={c.id}>
              <h3>{c.topic}</h3>
              <small>
                {c.owner} ·{" "}
                {c.publication_scope === "pilot"
                  ? "First release check"
                  : "Extended scope check"}{" "}
                · Attestation pending
              </small>
              <p>{c.check}</p>
              <small>PDF locators: {c.pages}</small>
            </li>
          ))}
        </ol>
        <p>
          Litigation discovery lead:{" "}
          <a
            href={packet.litigation_watch.secondary_discovery_url}
            target="_blank"
            rel="noreferrer"
          >
            {packet.litigation_watch.neutral_citation}
          </a>
          . Primary court copy and later docket status remain to verify.
        </p>
      </details>
      <details className="atlas-details">
        <summary>Source ledger, fingerprints and missing metadata</summary>
        <ul className="atlas-review-checklist">
          {packet.sources.map((s) => (
            <li key={s.reference_id}>
              <h3>
                <a href={s.url} target="_blank" rel="noreferrer">
                  {s.title}
                </a>
              </h3>
              <small>
                {label(s.review_status)} · {label(s.legal_status)} · PDF pages{" "}
                {s.page}
              </small>
              <p>
                {s.purpose}.{" "}
                {s.legal_status === "draft"
                  ? "Consultation record; no operative commencement date is inferred. Keep outside production rules."
                  : s.reference_id === "mop-geoa-aggregation-2024"
                    ? "Letter dated 12 February 2024; this correspondence does not establish a new commencement date."
                    : s.metadata_missing.length
                      ? `Metadata to confirm: ${s.metadata_missing.map(label).join(", ")}.`
                      : "Publication and effective dates recorded; independent verification still required."}
              </p>
              <code className="atlas-review-hash">
                SHA-256 {s.document_hash}
              </code>
              <small>
                Registered source: {s.source_id || "Not registered"} ·{" "}
                {s.fingerprint_matches
                  ? "Fingerprint matches preserved PDF"
                  : "Fingerprint needs reconciliation"}
              </small>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
