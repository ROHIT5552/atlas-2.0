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
    <section className="atlas-section" aria-label="Evidence and data quality">
      <div className="atlas-section-heading">
        <h2>What can Atlas support?</h2>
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
          <Notice error={data.integrity.status !== "passed"}>
            {data.integrity.status === "passed"
              ? `Record integrity checks passed across ${data.integrity.checks.documents} reference collections and ${data.integrity.checks.local_pdf_hashes} bundled PDF fingerprints.`
              : `${data.integrity.issues.length} integrity issues need correction.`}{" "}
            Legal completeness and current applicability still need independent
            review.
          </Notice>
          <p>
            On {day}, <strong>{data.active_validated_packages} packages</strong>{" "}
            have passed publication checks and are within their recorded dates.
            Each applies only to its approved utility, category, voltage, route
            and scope. {data.pending_sources} registered sources await review.
          </p>
          <div
            className="atlas-evidence-legend"
            aria-label="How evidence becomes usable"
          >
            <span>
              <strong>Reference</strong> Official source or partial extract
            </span>
            <ArrowRight size={16} aria-hidden="true" />
            <span>
              <strong>Independent review</strong> Dates, clauses and
              applicability checked
            </span>
            <ArrowRight size={16} aria-hidden="true" />
            <span>
              <strong>Published package</strong> Exact context approved for
              calculation
            </span>
          </div>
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
          <Field name="Find a state or regulator">
            <input
              type="search"
              value={filter}
              maxLength={100}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Maharashtra, MnERC…"
            />
          </Field>
          <p className="atlas-coverage-note">
            All jurisdictions remain partial. Tariff and ToD counts use {day};
            benefits and settlement counts include historical references. Loss
            counts show extracted allowances awaiting independent review, not
            approved routes. A zero means evidence is missing.
          </p>
          <div
            className="atlas-table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Scrollable national evidence coverage"
          >
            <table>
              <caption>
                Recorded evidence across {data.states.length} states and Union
                Territories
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
            <summary>Source-check dates and what these checks cover</summary>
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
