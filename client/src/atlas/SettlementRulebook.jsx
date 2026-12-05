import { useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CircleHelp,
  Download,
  FileCheck2,
  RotateCw,
  TriangleAlert,
} from "lucide-react";
import { requestRead, download } from "../services/atlas";
import { Field, Notice, Loading } from "./Common";
import { fmt } from "./format";
import MetricCards from "./MetricCards";
import "./settlement-rulebook.css";

const statuses = {
  extracted_pending_review: "Extracted · review pending",
  needs_context: "Connection details needed",
  commencement_unconfirmed: "Commencement to confirm",
  conflict: "Conflicting clauses",
  clause_only: "Clause recorded · logic incomplete",
  requires_extraction: "Clause missing",
  not_applicable: "Banking excluded",
};
const names = {
  power_type: "Power source",
  procurement_type: "Procurement arrangement",
  technology: "Generation technology",
  route: "Transaction route",
  installation: "Plant configuration",
  capacity_pct: "RE capacity / contract demand · %",
  commissioned_on: "Project commissioned on",
  oa_granted_on: "OA granted on",
  banking_commenced_on: "Banking commenced on",
  discom_id: "DISCOM / licensee",
};
function Sources({ refs }) {
  return (
    <ul className="atlas-rule-sources">
      {refs.map((s, i) => (
        <li key={`${s.url}:${s.page}:${i}`}>
          <a href={s.url} target="_blank" rel="noreferrer">
            {s.title || "Official instrument"} · PDF p. {s.page || "to confirm"}
          </a>
          <small>{s.clause}</small>
        </li>
      ))}
    </ul>
  );
}
function Transfers({ value }) {
  if (!value) return null;
  return (
    <div className="atlas-rule-transfers">
      {value.seasonal ? (
        <ul>
          {value.seasonal.map((s) => (
            <li key={s.months.join(",")}>
              <strong>
                {s.months
                  .map((m) =>
                    new Date(2024, m - 1, 1).toLocaleString("en-IN", {
                      month: "short",
                    }),
                  )
                  .join(" / ")}
              </strong>
              <span>{s.rule.replaceAll("_", " ").replaceAll(";", "; ")}</span>
            </li>
          ))}
        </ul>
      ) : (
        <div
          className="atlas-table-wrap"
          tabIndex={0}
          role="region"
          aria-label="Permitted banking transfer directions"
        >
          <table>
            <caption>
              Banking direction: generation band → withdrawal band
            </caption>
            <thead>
              <tr>
                <th>From bank</th>
                <th>Draw in</th>
                <th>Condition</th>
              </tr>
            </thead>
            <tbody>
              {value.pairs?.map((p, i) => (
                <tr key={`${p.from_band}:${p.to_band}:${i}`}>
                  <th scope="row">{p.from_band.replaceAll("_", " ")}</th>
                  <td>
                    <ArrowRight size={14} aria-hidden="true" />{" "}
                    {p.to_band.replaceAll("_", " ")}
                  </td>
                  <td>
                    {value.conditional_pairs?.find(
                      (c) =>
                        c.from_band === p.from_band && c.to_band === p.to_band,
                    )?.condition || "As recorded in the clause"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p>
        Clock hours and seasonal bands must come from the selected utility’s
        applicable tariff. A transfer permission does not establish a ToD price.
      </p>
    </div>
  );
}
export default function SettlementRulebook({ context, onContextChange }) {
  const [filters, setFilters] = useState({
    power_type: "green",
    procurement_type: context.procurement_type || "third-party",
    technology: "",
    route: "",
    installation: "",
    capacity_pct: "",
    commissioned_on: "",
    oa_granted_on: "",
    banking_commenced_on: "",
  });
  const [reply, setReply] = useState(null),
    [attempt, setAttempt] = useState(0);
  const fingerprint = JSON.stringify({
    ...filters,
    procurement_type: context.procurement_type || "third-party",
    state_id: context.state_id,
    discom_id: context.discom_id,
    assessment_date: context.assessment_date,
  });
  const current = reply?.fingerprint === fingerprint ? reply : null;
  const data = current?.data,
    error = current?.error;
  function update(key, value) {
    if (key === "procurement_type") {
      onContextChange({ procurement_type: value });
      return;
    }
    setFilters((f) => ({ ...f, [key]: value }));
  }
  useEffect(() => {
    const abort = new AbortController();
    requestRead("/settlement-rules", JSON.parse(fingerprint), {
      signal: abort.signal,
    })
      .then((data) => {
        if (!abort.signal.aborted) setReply({ fingerprint, data });
      })
      .catch((e) => {
        if (!abort.signal.aborted) setReply({ fingerprint, error: e.message });
      });
    return () => abort.abort();
  }, [fingerprint, attempt]);
  const choices = {
    power_type: [
      ["green", "Renewable / green OA"],
      ["conventional", "Conventional OA"],
    ],
    procurement_type: [
      ["third-party", "Third-party purchase"],
      ["captive", "Captive"],
      ["group-captive", "Group captive"],
    ],
    technology: [
      ["", "Choose technology"],
      ["solar", "Solar"],
      ["wind", "Wind"],
      ["hybrid", "Wind–solar hybrid"],
      ["hydro", "Hydro"],
      ["biomass", "Biomass"],
      ["other_RE", "Other renewable source"],
    ],
    route: [
      ["", "Choose route"],
      ["intra_state", "Within this state"],
      ["inter_state", "Across states"],
    ],
    installation: [
      ["", "Choose configuration"],
      ["grid_connected", "Grid-connected plant"],
      ["behind_meter", "Behind the consumer meter"],
    ],
  };
  return (
    <section
      className="atlas-section atlas-settlement-rulebook"
      id="settlement-rulebook"
      aria-label="Combined state settlement rulebook"
    >
      <div className="atlas-section-heading">
        <h2 data-tone="lavender">
          <BookOpen className="atlas-tone-icon" size={21} aria-hidden="true" />
          Settlement rulebook
        </h2>
        <button
          className="atlas-button-action"
          data-tone="aqua"
          type="button"
          disabled={!data || !!error}
          onClick={() =>
            download(
              `atlas-settlement-logic-${context.state_id}-${context.discom_id || "all"}-${context.assessment_date}.json`,
              data,
            )
          }
        >
          <Download className="atlas-tone-icon" size={16} aria-hidden="true" />
          Export rules & logic
        </button>
      </div>
      <p>
        Combine the central framework, state amendments, tariff directions and
        operating procedures for this connection. Each derived decision retains
        its clauses and unresolved dependencies.
      </p>
      <div className="atlas-form-grid">
        {Object.entries(choices).map(([key, options]) => (
          <Field key={key} name={names[key]}>
            <select
              value={
                key === "procurement_type"
                  ? context.procurement_type || "third-party"
                  : filters[key]
              }
              onChange={(e) => update(key, e.target.value)}
            >
              {options.map(([value, name]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </select>
          </Field>
        ))}
      </div>
      <details className="atlas-details">
        <summary>Project dates and capacity for conditional rules</summary>
        <p>
          These details distinguish legacy and capacity-based regimes. Leave
          unknown facts blank; Atlas will identify the branch it cannot resolve.
        </p>
        <div className="atlas-form-grid">
          <Field
            name={names.capacity_pct}
            hint="Installed RE capacity divided by contract demand, in compatible units. No kW/kVA conversion is inferred."
          >
            <input
              type="number"
              min="0.000001"
              max="10000"
              step="any"
              value={filters.capacity_pct}
              onChange={(e) => update("capacity_pct", e.target.value)}
            />
          </Field>
          {["commissioned_on", "oa_granted_on", "banking_commenced_on"].map(
            (key) => (
              <Field key={key} name={names[key]}>
                <input
                  type="date"
                  max={context.assessment_date}
                  value={filters[key]}
                  onChange={(e) => update(key, e.target.value)}
                />
              </Field>
            ),
          )}
        </div>
      </details>
      {error ? (
        <>
          <Notice error>{error}</Notice>
          <button
            className="atlas-button-action"
            data-tone="blue"
            type="button"
            onClick={() => setAttempt((n) => n + 1)}
          >
            <RotateCw
              className="atlas-tone-icon"
              size={16}
              aria-hidden="true"
            />
            Retry settlement rulebook
          </button>
        </>
      ) : !data ? (
        <Loading label="Combining settlement clauses…" />
      ) : (
        <>
          <MetricCards
            label="Settlement evidence summary"
            metrics={[
              {
                label: "Extracted decisions",
                value: fmt(data.summary.extracted_decisions),
                icon: FileCheck2,
                tone: "aqua",
              },
              {
                label: "Unresolved decisions",
                value: fmt(data.summary.unresolved_decisions),
                icon: CircleHelp,
                tone: "lavender",
              },
              {
                label: "Conflicts and reconciliation issues",
                value: fmt(data.summary.conflicts),
                icon: TriangleAlert,
                tone: "gold",
              },
            ]}
          />
          <Notice>
            Research checked through {data.as_of}; assessment date{" "}
            {context.assessment_date}. Independent approval and the complete
            amendment/procedure chain are pending. No approved settlement policy
            or definitive bill is produced.
          </Notice>
          {data.banking_prohibited && (
            <div className="atlas-rule-prohibition" role="status">
              <AlertCircle size={22} aria-hidden="true" />
              <div>
                <strong>Banking is excluded for this selected case</strong>
                <p>
                  See the eligibility clause below. Another technology,
                  procurement arrangement or project cohort’s bank must not be
                  applied here.
                </p>
              </div>
            </div>
          )}
          {data.blocking_issues.some((i) => i.code === "missing_context") && (
            <p className="atlas-rule-context-needed">
              <strong>To resolve the conditional branches:</strong>{" "}
              {[
                ...new Set(
                  data.blocking_issues
                    .filter((i) => i.code === "missing_context")
                    .map((i) => i.field),
                ),
              ]
                .map((k) => names[k] || k)
                .join("; ")}
              .
            </p>
          )}
          {data.banking_period && (
            <div className="atlas-rule-period">
              <h3>Derived banking period</h3>
              {data.banking_period.start ? (
                <p>
                  <strong>
                    {data.banking_period.start} → {data.banking_period.end}
                  </strong>{" "}
                  ·{" "}
                  {data.banking_period.status === "outside_recorded_period"
                    ? "Assessment is outside this recorded banking period"
                    : "Period derived · independent review pending"}
                </p>
              ) : (
                <p>{data.banking_period.detail}</p>
              )}
              <small>
                Calendar boundaries only; no bank balance or energy bill is
                calculated.
              </small>
            </div>
          )}
          <ol
            className="atlas-rule-flow"
            aria-label="Settlement decision sequence"
          >
            {[
              "Confirm permission",
              "Reconcile meters & losses",
              "Allocate direct energy",
              "Determine eligible bank",
              "Apply charges & transfers",
              "Close bank & attributes",
              "Reconcile utility supply & DSM",
            ].map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          <div className="atlas-rule-decisions">
            {data.parameters.map((p) => (
              <article
                key={p.id}
                className="atlas-rule-decision"
                data-status={p.status}
              >
                <div className="atlas-rule-decision-heading">
                  <h3>{p.name}</h3>
                  <span>{statuses[p.status]}</span>
                </div>
                <p>{p.display}</p>
                {p.value && (
                  <div className="atlas-rule-operation">
                    <strong>Derived operation</strong>
                    <p>{p.operation}</p>
                  </div>
                )}
                {p.id === "transfer_rules" && <Transfers value={p.value} />}
                <details className="atlas-details">
                  <summary>Clauses, branches and dependencies</summary>
                  {p.issues.length > 0 && (
                    <Notice>
                      {p.issues.map((s) => s.replaceAll("_", " ")).join("; ")}
                    </Notice>
                  )}
                  {p.candidates.map((r) => (
                    <div key={r.id} className="atlas-rule-branch">
                      <p>
                        <strong>{r.display}</strong>
                      </p>
                      <p>
                        {r.temporal_status === "commencement_unconfirmed"
                          ? "Commencement is unconfirmed; excluded from the dated decision."
                          : r.missing_context.length
                            ? `Still needs: ${r.missing_context.map((k) => names[k] || k).join(", ")}`
                            : "Matches the selected context; independent review pending."}
                      </p>
                      {(r.effective_from || r.effective_until) && (
                        <small>
                          Recorded period:{" "}
                          {r.effective_from || "commencement to confirm"} to{" "}
                          {r.effective_until || "later changes to confirm"}
                        </small>
                      )}
                      <Sources refs={r.source_references} />
                    </div>
                  ))}
                  {p.observations.map((r, i) => (
                    <div key={`${r.topic}:${i}`} className="atlas-rule-branch">
                      <p>{r.finding}</p>
                      <Sources refs={r.source_references} />
                    </div>
                  ))}
                  {!p.candidates.length && !p.observations.length && (
                    <p>
                      No clause is filled from another state or a central
                      template. Extract the operative regulation and procedure
                      for this decision.
                    </p>
                  )}
                </details>
              </article>
            ))}
          </div>
          <details className="atlas-details">
            <summary>Combined instrument chain and publication gates</summary>
            <p>{data.jurisdiction.remaining_research}</p>
            <h3>Official registers and source leads</h3>
            <ul>
              {data.jurisdiction.official_registers.map((s, i) => (
                <li key={`${s.url}:${i}`}>
                  <a href={s.url} target="_blank" rel="noreferrer">
                    {s.title}
                  </a>
                </li>
              ))}
            </ul>
            <p>
              Earlier framework inventory, checked{" "}
              {data.jurisdiction.framework_checked_on}:{" "}
              {data.jurisdiction.framework}
            </p>
            <Sources refs={data.central_references} />
            <ul>
              {data.sources
                .filter((s) => s.jurisdiction !== "central")
                .map((s) => (
                  <li key={s.id}>
                    <a href={s.url} target="_blank" rel="noreferrer">
                      {s.title}
                    </a>
                    <small>
                      Checked {s.checked_on};{" "}
                      {s.commencement_status?.replaceAll("_", " ") ||
                        "independent source review pending"}
                    </small>
                  </li>
                ))}
            </ul>
            <ul>
              {data.blocking_issues.map((s, i) => (
                <li key={`${s.code}:${i}`}>{s.detail}</li>
              ))}
            </ul>
            <p>
              Logic fingerprint{" "}
              <code className="atlas-rule-fingerprint">
                {data.derived_logic_fingerprint}
              </code>
            </p>
          </details>
          <details className="atlas-details">
            <summary>
              All states & Union Territories · {data.national_coverage.length}{" "}
              entries
            </summary>
            <p>
              {data.summary.jurisdictions_with_typed_rules} jurisdictions have
              structured clause extracts. Every entry remains incomplete and
              pending independent review. An entry count is not verified legal
              coverage.
            </p>
            <div
              className="atlas-table-wrap"
              tabIndex={0}
              role="region"
              aria-label="National settlement extraction coverage"
            >
              <table>
                <caption>
                  Settlement research coverage and remaining extraction
                </caption>
                <thead>
                  <tr>
                    <th>Jurisdiction</th>
                    <th>Regulator</th>
                    <th>Structured extracts</th>
                    <th>Review</th>
                    <th>Open</th>
                  </tr>
                </thead>
                <tbody>
                  {data.national_coverage.map((j) => (
                    <tr key={j.id}>
                      <th scope="row">{j.name}</th>
                      <td>{j.authority}</td>
                      <td>{j.typed_rules || "Not extracted"}</td>
                      <td>Pending</td>
                      <td>
                        <button
                          className="atlas-button-action"
                          data-tone="aqua"
                          type="button"
                          onClick={() => onContextChange({ state_id: j.id })}
                          aria-label={`Open settlement rules for ${j.name}`}
                        >
                          View rules
                          <ArrowUpRight
                            className="atlas-tone-icon"
                            size={14}
                            aria-hidden="true"
                          />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  );
}
