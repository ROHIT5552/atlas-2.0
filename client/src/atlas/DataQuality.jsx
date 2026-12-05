import { useEffect, useState } from "react";
import {
  ArrowRight,
  Clock3,
  Download,
  MapPin,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import { requestRead, download } from "../services/atlas";
import { AssessmentDateField, Field, Notice, PageSkeleton } from "./Common";
import MetricCards from "./MetricCards";
import { fmt, label } from "./format";

export default function DataQuality({
  context,
  navigate,
  revision,
  onContextChange,
}) {
  const day = context.assessment_date;
  const [reply, setReply] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [filter, setFilter] = useState("");
  useEffect(() => {
    if (!day) return;
    const controller = new AbortController();
    requestRead(
      "/data-quality",
      { assessment_date: day },
      {
        signal: controller.signal,
      },
    )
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
          className="atlas-button-action atlas-button-light"
          disabled={!data}
          onClick={() => download(`atlas-data-quality-${day}.json`, data)}
        >
          <Download size={16} aria-hidden="true" /> Export evidence report
        </button>
      </div>
      <div
        className="atlas-form-grid atlas-scope-grid"
        role="group"
        aria-label="Evidence filters"
      >
        <AssessmentDateField
          value={day ?? ""}
          onChange={(assessment_date) => onContextChange({ assessment_date })}
        />
        <Field name="Find a state or regulator">
          <input
            type="search"
            value={filter}
            maxLength={100}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="State or regulator"
          />
        </Field>
      </div>
      {!day ? (
        <Notice>Choose an assessment date.</Notice>
      ) : current?.error ? (
        <>
          <Notice error>{current.error}</Notice>
          <button
            className="atlas-button-action atlas-button-light"
            onClick={() => {
              setReply(null);
              setAttempt((n) => n + 1);
            }}
          >
            <RotateCcw size={15} aria-hidden="true" /> Retry evidence checks
          </button>
        </>
      ) : !data ? (
        <PageSkeleton label="Checking the evidence library…" variant="table" />
      ) : (
        <>
          <MetricCards
            label="Evidence summary"
            metrics={[
              {
                label: "Active packages",
                value: fmt(data.active_validated_packages),
                detail: "Exact approved context only",
                icon: ShieldCheck,
                tone: "green",
              },
              {
                label: "Sources awaiting review",
                value: fmt(data.pending_sources),
                detail: "Independent approval pending",
                icon: Clock3,
                tone: "gold",
              },
              {
                label: "Jurisdictions recorded",
                value: fmt(data.states.length),
                detail: "Partial coverage",
                icon: MapPin,
                tone: "blue",
              },
            ]}
          />
          {data.integrity.status !== "passed" && (
            <Notice error>
              {fmt(data.integrity.issues.length)} integrity issues need
              correction.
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
              {fmt(data.overdue_sources.length)} scheduled source checks are
              overdue.
            </Notice>
          )}
          <div className="atlas-coverage-controls">
            <span className="atlas-inline-stat" data-tone="blue" role="status">
              <MapPin
                className="atlas-tone-icon"
                size={15}
                aria-hidden="true"
              />
              <span>
                <strong>{fmt(rows.length)}</strong> of {fmt(data.states.length)}{" "}
                jurisdictions
              </span>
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
                    <td className="numeric">
                      {fmt(s.tariff_category_families)}
                    </td>
                    <td className="numeric">{fmt(s.tod_profiles)}</td>
                    <td className="numeric">{fmt(s.benefit_references)}</td>
                    <td className="numeric">{fmt(s.settlement_provisions)}</td>
                    <td className="numeric">{fmt(s.numeric_loss_rates)}</td>
                    <td className="numeric">
                      {fmt(s.active_published_packages)}
                    </td>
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
          <button
            className="primary atlas-button-action"
            onClick={() => navigate("review")}
          >
            <ShieldCheck size={16} aria-hidden="true" /> Open evidence review
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        </>
      )}
    </section>
  );
}
