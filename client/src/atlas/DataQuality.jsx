import { useEffect, useState } from "react";
import { Download, ArrowRight } from "lucide-react";
import { request, query, download } from "../services/atlas";
import { Field, Loading, Notice } from "./Common";
import { label } from "./format";

export default function DataQuality({ context, navigate, revision }) {
  const day = context.assessment_date;
  const [reply, setReply] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [filter, setFilter] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    request(`/data-quality?${query({ assessment_date: day })}`, {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) setReply({ day, data });
      })
      .catch((e) => {
        if (!controller.signal.aborted) setReply({ day, error: e.message });
      });
    return () => controller.abort();
  }, [day, revision, attempt]);
  const current = reply?.day === day ? reply : null;
  const data = current?.data;
  const rows =
    data?.states.filter((s) =>
      `${s.name} ${s.authority}`
        .toLowerCase()
        .includes(filter.toLowerCase().trim()),
    ) || [];
  return (
    <section className="atlas-card" aria-label="Evidence and data quality">
      <div className="atlas-section-heading">
        <h2>Evidence by jurisdiction</h2>
        <button
          disabled={!data}
          onClick={() => download(`atlas-data-quality-${day}.json`, data)}
        >
          <Download size={16} aria-hidden="true" /> Export evidence report
        </button>
      </div>
      {current?.error ? (
        <>
          <Notice error>{current.error}</Notice>
          <button
            onClick={() => {
              setReply(null);
              setAttempt((n) => n + 1);
            }}
          >
            Retry evidence checks
          </button>
        </>
      ) : !data ? (
        <Loading label="Checking the evidence library…" />
      ) : (
        <>
          <div className="atlas-metrics" aria-label="Evidence summary">
            <div>
              <span>Active packages</span>
              <strong>{data.active_validated_packages}</strong>
              <small>Exact approved context only</small>
            </div>
            <div>
              <span>Sources awaiting review</span>
              <strong>{data.pending_sources}</strong>
              <small>Independent approval pending</small>
            </div>
            <div>
              <span>Jurisdictions recorded</span>
              <strong>{data.states.length}</strong>
              <small>Partial coverage</small>
            </div>
          </div>
          {data.integrity.status !== "passed" && (
            <Notice error>
              {data.integrity.issues.length} integrity issues need correction.
            </Notice>
          )}
          {data.integrity.issues.length > 0 && (
            <ul>
              {data.integrity.issues.map((i, n) => (
                <li key={n}>
                  {i.collection} · {i.location}: {i.message}
                </li>
              ))}
            </ul>
          )}
          {data.overdue_sources.length > 0 && (
            <Notice>
              {data.overdue_sources.length} scheduled source checks are overdue.
            </Notice>
          )}
          <div className="atlas-coverage-controls">
            <Field name="Find a state or regulator">
              <input
                type="search"
                value={filter}
                maxLength={100}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="State or regulator"
              />
            </Field>
            <span role="status">
              {rows.length} of {data.states.length} jurisdictions
            </span>
          </div>
          <div
            className="atlas-table-wrap atlas-coverage-table"
            tabIndex={0}
            role="region"
            aria-label="Scrollable national evidence coverage"
          >
            <table>
              <caption className="atlas-sr-only">
                Recorded evidence by jurisdiction
              </caption>
              <thead>
                <tr>
                  <th scope="col">State / regulator</th>
                  <th scope="col">Tariff families</th>
                  <th scope="col">ToD profiles</th>
                  <th scope="col">Benefit references</th>
                  <th scope="col">Access / settlement references</th>
                  <th scope="col">Loss allowances</th>
                  <th scope="col">Active packages</th>
                  <th scope="col">Explore</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={s.id}>
                    <th scope="row">
                      {s.name}
                      <small>{s.authority} · partial</small>
                    </th>
                    <td className="numeric">{s.tariff_category_families}</td>
                    <td className="numeric">{s.tod_profiles}</td>
                    <td className="numeric">{s.benefit_references}</td>
                    <td className="numeric">{s.settlement_provisions}</td>
                    <td className="numeric">{s.numeric_loss_rates}</td>
                    <td className="numeric">{s.active_published_packages}</td>
                    <td>
                      <button
                        className="link"
                        onClick={() =>
                          navigate("open-access", {
                            ...context,
                            state_id: s.id,
                            discom_id: "",
                            consumer_category_id: "",
                            voltage_level: "",
                          })
                        }
                      >
                        State sources{" "}
                        <ArrowRight size={13} aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!rows.length && <p role="status">No state matches this search.</p>}
          <details className="atlas-details">
            <summary>Coverage limits and source checks</summary>
            <p>
              Tariff and ToD counts use {day}. Benefits and settlement include
              historical references. Loss allowances await independent review. A
              zero marks missing evidence.
            </p>
            <p>
              Integrity checks cover {data.integrity.checks.documents} reference
              collections and {data.integrity.checks.local_pdf_hashes} PDF
              fingerprints. Legal completeness and current applicability still
              need independent review.
            </p>
            <ul>
              {data.snapshots.map((s) => (
                <li key={s.id}>
                  {label(s.id)} · checked {s.checked_on}
                  {s.corrections_on
                    ? ` · selected updates ${s.corrections_on}`
                    : ""}
                  {s.assessment_after_snapshot
                    ? " · selected date is later; subsequent changes need review"
                    : ""}
                </li>
              ))}
            </ul>
            {data.notes.map((note) => (
              <p key={note}>{note}</p>
            ))}
          </details>
          <button onClick={() => navigate("review")}>
            Open evidence review <ArrowRight size={16} aria-hidden="true" />
          </button>
        </>
      )}
    </section>
  );
}
