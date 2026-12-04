import { useState } from "react";
import { download } from "../services/atlas";
import { useReference } from "../services/useReference";
import { Badge, Empty, Field, Loading, Notice } from "./Common";
import { label } from "./format";

const INITIAL_FILTERS = { q: "", topic: "", legal_status: "" };

const TOPICS = [
  "act",
  "open_access",
  "settlement",
  "network_losses",
  "captive",
  "consumer_rights",
  "metering",
  "tariff",
  "renewable_attributes",
];
const DATE_LABELS = {
  later_instrument: "Issued after the selected date",
  proposal_only: "Proposal only",
  later_commencement: "Recorded commencement is after the selected date",
  recorded_commencement_reached:
    "Recorded commencement reached; amendment review remains pending",
  commencement_requires_review: "Commencement needs review",
  recorded_period_ended:
    "Recorded period ended; check the successor instrument",
  historical_reference:
    "Historical instrument; current applicability is not established",
};

export default function CentralLaws({ assessmentDate, onDateChange }) {
  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const { data, error, busy, retry } = useReference("/central-laws", {
    ...filters,
    assessment_date: assessmentDate,
  });
  function change(key, value) {
    setFilters((f) => ({ ...f, [key]: value }));
  }
  return (
    <section
      className="atlas-workbench"
      aria-label="Electricity Act and central rules"
    >
      <div className="atlas-section-heading">
        <h2>Find an instrument</h2>
        <div className="atlas-actions">
          <button
            className="link"
            disabled={!Object.values(filters).some(Boolean)}
            onClick={() => setFilters(INITIAL_FILTERS)}
          >
            Clear filters
          </button>
          <button
            disabled={busy || !!error || !data}
            onClick={() => download("atlas-central-law-references.json", data)}
          >
            Export filtered references
          </button>
        </div>
      </div>
      <Notice>
        Research checked 10 October 2026. Drafts are proposals. Confirm
        commencement for each instrument.
      </Notice>
      <div className="atlas-form-grid atlas-filter-card">
        <Field name="Search central law">
          <input
            type="search"
            maxLength={300}
            value={filters.q}
            onChange={(e) => change("q", e.target.value)}
            placeholder="Act, banking, captive, meter…"
          />
        </Field>
        <Field name="Legal topic">
          <select
            value={filters.topic}
            onChange={(e) => change("topic", e.target.value)}
          >
            <option value="">All topics</option>
            {TOPICS.map((t) => (
              <option key={t} value={t}>
                {label(t)}
              </option>
            ))}
          </select>
        </Field>
        <Field name="Instrument status">
          <select
            value={filters.legal_status}
            onChange={(e) => change("legal_status", e.target.value)}
          >
            <option value="">All statuses</option>
            {["effective", "notified", "draft", "reference", "historical"].map(
              (s) => (
                <option key={s} value={s}>
                  {label(s)}
                </option>
              ),
            )}
          </select>
        </Field>
        <Field name="Legal assessment date">
          <input
            type="date"
            required
            value={assessmentDate}
            onChange={(e) => onDateChange(e.target.value)}
          />
        </Field>
      </div>
      <Notice error>{error}</Notice>
      {error && <button onClick={retry}>Retry legal references</button>}
      <div aria-busy={busy}>
        {busy ? (
          <Loading label="Loading central law references…" />
        ) : (
          !error &&
          data && (
            <>
              <p role="status">
                {data.summary.matching_references} of{" "}
                {data.summary.total_references} references ·{" "}
                {data.summary.drafts} drafts in the register · complete
                consolidation pending
              </p>
              <details className="atlas-subject-options">
                <summary>How to read instrument dates</summary>
                <p>{data.date_note}</p>
              </details>
              {data.records.length ? (
                <div className="atlas-law-list">
                  {data.records.map((r) => (
                    <details className="atlas-details" key={r.id}>
                      <summary>
                        {r.title}{" "}
                        <span className="atlas-law-status">
                          {label(r.legal_status)}
                        </span>
                      </summary>
                      <p>{r.summary}</p>
                      <dl className="atlas-oa-rules">
                        <dt>Instrument</dt>
                        <dd>
                          {label(r.instrument_type)} · {label(r.topic)}
                        </dd>
                        <dt>Dates</dt>
                        <dd>
                          Notification: {r.notification_date || "To verify"} ·
                          Commencement:{" "}
                          {r.effective_from || "To verify / clause dependent"}
                          {r.effective_until
                            ? ` · Ends: ${r.effective_until}`
                            : ""}
                        </dd>
                        <dt>Selected date</dt>
                        <dd>{DATE_LABELS[r.date_relation]}</dd>
                        {r.parent_id && (
                          <>
                            <dt>Related instrument</dt>
                            <dd>{label(r.parent_id)}</dd>
                          </>
                        )}
                        <dt>Evidence</dt>
                        <dd>
                          {label(r.evidence_level)}{" "}
                          <Badge status={r.review_status} />
                        </dd>
                      </dl>
                      {r.sections && (
                        <>
                          <h3>Sections to navigate</h3>
                          <dl className="atlas-oa-rules">
                            {r.sections.map((s) => (
                              <div key={s.clause}>
                                <dt>
                                  Section {s.clause} · {s.title}
                                </dt>
                                <dd>{s.summary}</dd>
                              </div>
                            ))}
                          </dl>
                        </>
                      )}
                      <ul className="atlas-oa-sources">
                        {r.sources.map((s, i) => (
                          <li key={`${s.url}:${i}`}>
                            <a href={s.url} target="_blank" rel="noreferrer">
                              {s.title}
                            </a>
                            {(s.page || s.clause) && (
                              <small>
                                {s.page ? `PDF page ${s.page}. ` : ""}
                                {s.clause}
                              </small>
                            )}
                          </li>
                        ))}
                      </ul>
                      <p>
                        <strong>Still to reconcile:</strong>{" "}
                        {r.remaining_checks}
                      </p>
                    </details>
                  ))}
                </div>
              ) : (
                <Empty>
                  No references match. Clear the search or choose all topics and
                  statuses.
                </Empty>
              )}
            </>
          )
        )}
      </div>
    </section>
  );
}
