import { useRef, useState } from "react";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  ReceiptText,
  RotateCcw,
} from "lucide-react";
import { download } from "../services/atlas";
import { useReference } from "../services/useReference";
import { AssessmentDateField, Empty, Field, Loading, Notice } from "./Common";
import { fmt, label } from "./format";
import { pageHref } from "./routes";
import "./incentives.css";

const DATE_LABELS = {
  within_recorded_period: "Within recorded period · review pending",
  validity_requires_confirmation: "Current validity needs confirmation",
  past_period: "Recorded period ended",
  historical_reference: "Historical reference",
  later_period: "Starts after selected date",
  proposal_only: "Proposal · entitlement not established",
};
const DEFAULTS = {
  q: "",
  kind: "",
  beneficiary: "",
  tariff_category_code: "",
  period: "date_relevant",
  offset: 0,
};

function BenefitRecord({ record, kinds, context, navigate }) {
  const r = record;
  return (
    <article className="atlas-benefit-record">
      <div className="atlas-benefit-heading">
        <div>
          <h3>{r.title}</h3>
          <p>
            {r.state_name} · {kinds[r.kind]}
          </p>
        </div>
        <strong className="atlas-benefit-amount">{r.benefit.headline}</strong>
      </div>
      <p className="atlas-benefit-basis">{r.benefit.basis}</p>
      <p
        className={`atlas-benefit-validity ${r.date_relation === "proposal_only" ? "proposal" : ""}`}
      >
        {DATE_LABELS[r.date_relation]}
        <small>
          {r.effective_from || "Start not established"} →{" "}
          {r.effective_until || "End not established"}
          {r.scope !== "discom" && " · DISCOM participation needs confirmation"}
        </small>
      </p>
      {r.slots?.length > 0 && (
        <div
          className="atlas-benefit-slots"
          aria-label={`Rebate hours for the season on ${r.slots_assessment_date}`}
        >
          {r.slots.map((slot) => (
            <span key={`${slot.slot_name}:${slot.start_time}`}>
              <strong>
                {slot.start_time}–{slot.end_time}
              </strong>
              {slot.adjustment_type === "absolute"
                ? `${slot.energy_rate} ${slot.unit}`
                : `${slot.rate_delta} ${slot.unit}`}
            </span>
          ))}
        </div>
      )}
      <details className="atlas-benefit-detail">
        <summary>Eligibility, limits and official sources</summary>
        {r.benefit.description && <p>{r.benefit.description}</p>}
        <h4>Who can qualify</h4>
        <ul>
          {r.eligibility.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        {r.discoms.length > 0 && (
          <p>
            Named utilities:{" "}
            {r.discoms
              .map((d) => d?.name || "Utility requires review")
              .join("; ")}
          </p>
        )}
        {r.tariff_category_codes?.length > 0 && (
          <p>Source tariff category: {r.tariff_category_codes.join(", ")}</p>
        )}
        {r.exclusions.length > 0 && (
          <>
            <h4>Exclusions</h4>
            <ul>
              {r.exclusions.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </>
        )}
        <h4>Combining benefits</h4>
        <p>{r.stacking_note}</p>
        <p>{r.validity_note}</p>
        <h4>How to claim or check</h4>
        <p>{r.application.method}</p>
        {r.application.url && (
          <a href={r.application.url} target="_blank" rel="noreferrer">
            Open official service <ExternalLink size={14} aria-hidden="true" />
          </a>
        )}
        {r.kind === "tod_rebate" && (
          <p>
            <a
              href={pageHref("tod", {
                ...context,
                state_id: r.state_id,
                discom_id: r.discom_ids[0],
                assessment_date: r.slots_assessment_date,
              })}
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
                navigate("tod", {
                  ...context,
                  state_id: r.state_id,
                  discom_id: r.discom_ids[0],
                  assessment_date: r.slots_assessment_date,
                });
              }}
            >
              Open the complete ToD schedule{" "}
              <ArrowRight size={14} aria-hidden="true" />
            </a>
          </p>
        )}
        <h4>Official evidence</h4>
        <ul className="atlas-benefit-sources">
          {r.source_references.map((source) => (
            <li key={source.id}>
              <a href={source.url} target="_blank" rel="noreferrer">
                {source.title} <ExternalLink size={13} aria-hidden="true" />
              </a>
              <small>
                {source.page ? `Page ${source.page} · ` : ""}
                {source.clause} · Checked {source.checked_on}
              </small>
              <small>{label(source.evidence_level)}</small>
            </li>
          ))}
        </ul>
        <small>
          Research reference · individual eligibility unconfirmed · not applied
          to calculations
        </small>
      </details>
    </article>
  );
}

export default function Incentives({ context, onContextChange, navigate }) {
  const [stored, setFilters] = useState(() => ({
    ...DEFAULTS,
    date: context.assessment_date || "",
  }));
  const [nationwide, setNationwide] = useState(false);
  const results = useRef(null);
  const state = context.state_id || "",
    discom = context.discom_id || "",
    day = context.assessment_date || "";
  const { date, ...storedFilters } = stored;
  const filters =
    date === day
      ? storedFilters
      : { ...storedFilters, offset: 0, tariff_category_code: "" };
  if (date !== day) setFilters({ ...filters, date: day });
  const { data, previousData, error, busy, retry } = useReference(
    "/incentives",
    {
      ...filters,
      state_id: nationwide ? "" : state,
      discom_id: nationwide ? "" : discom,
      assessment_date: day,
    },
  );
  const options = data || previousData;
  function change(key, value) {
    setFilters((previous) => ({
      ...previous,
      [key]: value,
      offset: key === "offset" ? value : 0,
    }));
  }
  function changeContext(fields) {
    if ("state_id" in fields || "discom_id" in fields) setNationwide(false);
    setFilters((previous) => ({
      ...previous,
      offset: 0,
      tariff_category_code: "",
    }));
    onContextChange(fields);
  }
  function chooseState(id) {
    changeContext({ state_id: id, discom_id: "" });
  }
  function move(offset) {
    change("offset", offset);
    results.current?.focus({ preventScroll: true });
    results.current?.scrollIntoView({ behavior: "instant", block: "start" });
  }
  const local = data?.selected_jurisdiction;
  return (
    <section
      className="atlas-workbench atlas-incentives"
      aria-label="Incentives, rebates and subsidies"
    >
      <div
        className="atlas-form-grid atlas-scope-grid atlas-benefit-filters atlas-filter-card"
        role="group"
        aria-label="Benefit filters"
      >
        <AssessmentDateField
          value={day}
          onChange={(assessment_date) => changeContext({ assessment_date })}
        />
        <Field name="State or union territory">
          <select
            value={nationwide ? "all" : state}
            onChange={(event) => {
              if (event.target.value === "all") {
                setNationwide(true);
                setFilters((previous) => ({
                  ...previous,
                  offset: 0,
                  tariff_category_code: "",
                }));
              } else chooseState(event.target.value);
            }}
          >
            <option value="all">All states and Union Territories</option>
            {options?.jurisdictions.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </Field>
        <Field
          name="Distribution licensee"
          hint="Named utility references plus relevant state and central frameworks."
        >
          <select
            disabled={nationwide}
            value={nationwide ? "" : discom}
            onChange={(event) =>
              changeContext({ discom_id: event.target.value })
            }
          >
            <option value="">All recorded utilities in this state</option>
            {options?.licensees
              .filter((item) => item.state_id === state)
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
          </select>
        </Field>
        <Field name="Benefit type">
          <select
            value={filters.kind}
            onChange={(event) => change("kind", event.target.value)}
          >
            <option value="">All benefit types</option>
            {Object.entries(options?.kinds || {}).map(([key, value]) => (
              <option key={key} value={key}>
                {value}
              </option>
            ))}
          </select>
        </Field>
        <Field name="Search benefits">
          <input
            type="search"
            maxLength={300}
            value={filters.q}
            onChange={(event) => change("q", event.target.value)}
            placeholder="Solar, agriculture, payment…"
          />
        </Field>
      </div>
      <div className="atlas-benefit-options">
        <details className="atlas-benefit-detail atlas-benefit-more">
          <summary>More filters · consumer, tariff category and period</summary>
          <div className="atlas-form-grid">
            <Field
              name="Beneficiary group"
              hint="A scheme eligibility group; exact tariff categories remain source-defined."
            >
              <select
                value={filters.beneficiary}
                onChange={(event) => change("beneficiary", event.target.value)}
              >
                <option value="">All groups</option>
                {Object.entries(options?.beneficiaries || {}).map(
                  ([key, value]) => (
                    <option key={key} value={key}>
                      {value}
                    </option>
                  ),
                )}
              </select>
            </Field>
            <Field name="Exact source tariff category">
              <select
                value={filters.tariff_category_code}
                onChange={(event) =>
                  change("tariff_category_code", event.target.value)
                }
              >
                <option value="">
                  All categories / scheme-level references
                </option>
                {options?.categories.map((code) => (
                  <option key={code}>{code}</option>
                ))}
              </select>
            </Field>
            <Field name="Source period">
              <select
                value={filters.period}
                onChange={(event) => change("period", event.target.value)}
              >
                <option value="date_relevant">
                  Selected date + validity unconfirmed
                </option>
                <option value="all">All periods, including proposals</option>
                <option value="historical">Recorded past periods only</option>
                <option value="proposals">Drafts and proposals only</option>
              </select>
            </Field>
          </div>
          <button
            className="atlas-button-action atlas-button-light"
            onClick={() => {
              setFilters({ ...DEFAULTS, date: day });
            }}
          >
            <RotateCcw size={15} aria-hidden="true" /> Clear benefit filters
          </button>
        </details>
        <details className="atlas-benefit-detail">
          <summary>Types of electricity benefits</summary>
          <div
            className="atlas-benefit-guide"
            aria-label="How electricity benefits are paid"
          >
            <div>
              <strong>Bill rebates</strong>
              <span>Eligible payment, metering or tariff behaviour</span>
              <small>Adjusts specified bill components</small>
            </div>
            <div>
              <strong>Government support</strong>
              <span>Household, agricultural or business eligibility</span>
              <small>Subject to the subsidy order and limits</small>
            </div>
            <div>
              <strong>Installation assistance</strong>
              <span>Eligible solar, pumps or connection expenditure</span>
              <small>Grant or reimbursement after verification</small>
            </div>
          </div>
        </details>
      </div>
      <Notice error>{error}</Notice>
      {error && (
        <button
          className="atlas-button-action atlas-button-light"
          onClick={retry}
        >
          <RotateCcw size={15} aria-hidden="true" /> Retry benefit references
        </button>
      )}
      <div
        ref={results}
        tabIndex={-1}
        className="atlas-benefit-results"
        aria-busy={busy}
      >
        <h2 className="atlas-sr-only">Benefit references</h2>
        <div className="atlas-benefit-results-bar">
          {data && !busy && !error && (
            <p className="atlas-inline-stat" data-tone="blue" role="status">
              <ReceiptText
                size={15}
                className="atlas-tone-icon"
                aria-hidden="true"
              />
              <span>
                {data.page.total ? (
                  <>
                    <strong>
                      {fmt(data.page.offset + 1)}–
                      {fmt(
                        Math.min(
                          data.page.offset + data.page.limit,
                          data.page.total,
                        ),
                      )}
                    </strong>{" "}
                    of {fmt(data.page.total)} references
                  </>
                ) : (
                  <>
                    <strong>0</strong> matches
                  </>
                )}{" "}
                · {day}
              </span>
            </p>
          )}
          <button
            className="atlas-button-action atlas-button-light"
            disabled={busy || !!error || !data?.records.length}
            onClick={() => download("atlas-benefits-filtered-page.json", data)}
          >
            <Download size={16} aria-hidden="true" /> Export this page
          </button>
        </div>
        {busy ? (
          <Loading label="Loading benefit references…" />
        ) : (
          !error &&
          data && (
            <>
              <p className="atlas-benefit-review-note">
                Source checks: 12 October 2026; linked ToD extracts: 10 October.
                Independent review is pending. Benefits are not automatically
                deducted from calculations.
              </p>
              {data.records.length ? (
                data.records.map((record) => (
                  <BenefitRecord
                    key={record.id}
                    record={record}
                    kinds={data.kinds}
                    context={context}
                    navigate={navigate}
                  />
                ))
              ) : (
                <Empty>
                  No extracted benefit matches these filters. Try another
                  benefit type or Source period. This does not mean no subsidy
                  exists.
                </Empty>
              )}
              <nav
                className="atlas-pagination"
                aria-label="Benefit result pages"
              >
                <button
                  className="atlas-button-action atlas-button-light"
                  disabled={!data.page.offset}
                  onClick={() =>
                    move(Math.max(0, data.page.offset - data.page.limit))
                  }
                >
                  <ChevronLeft size={15} aria-hidden="true" /> Previous page
                </button>
                <span>
                  Page {Math.floor(data.page.offset / data.page.limit) + 1} of{" "}
                  {Math.max(1, Math.ceil(data.page.total / data.page.limit))}
                </span>
                <button
                  className="atlas-button-action atlas-button-light"
                  disabled={!data.page.has_more}
                  onClick={() => move(data.page.offset + data.page.limit)}
                >
                  Next page <ChevronRight size={15} aria-hidden="true" />
                </button>
              </nav>
            </>
          )
        )}
      </div>
      {data && !busy && !error && (
        <details className="atlas-card atlas-benefit-coverage">
          <summary>
            {local && !nationwide
              ? `${local.name}: coverage still in progress`
              : "Nationwide coverage still in progress"}
          </summary>
          <p>{data.scope_note}</p>
          {local && !nationwide && (
            <p>
              {fmt(local.non_tod_reference_count)} non-ToD references recorded.{" "}
              {local.missing_benefit_types.length > 0 &&
                `Not yet extracted here: ${local.missing_benefit_types.map((kind) => data.kinds[kind]).join(", ")}.`}
            </p>
          )}
          {!nationwide && (
            <details className="atlas-benefit-detail">
              <summary>Recorded utilities and direct benefit coverage</summary>
              <p>{data.directory_note}</p>
              <ul>
                {data.licensees.map((item) => (
                  <li key={item.id}>
                    {item.name}{" "}
                    <small>
                      {fmt(item.direct_reference_count)} direct references ·
                      utility coverage incomplete
                    </small>
                  </li>
                ))}
              </ul>
              {!data.licensees.length && (
                <Empty>
                  Utility directory not yet extracted for this jurisdiction.
                </Empty>
              )}
            </details>
          )}
          <details className="atlas-benefit-detail">
            <summary>
              All 36 states and Union Territories: extraction status
            </summary>
            <p>
              Counts include partial and historical references. Central scheme
              entries are not counted as state coverage.
            </p>
            <div
              className="atlas-table-wrap"
              tabIndex={0}
              role="region"
              aria-label="State benefit coverage table"
            >
              <table>
                <caption className="atlas-sr-only">
                  Incentive extraction coverage by state
                </caption>
                <thead>
                  <tr>
                    <th scope="col">State / UT</th>
                    <th scope="col">Non-ToD refs</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.jurisdictions.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <button
                          onClick={() => {
                            chooseState(item.id);
                            window.scrollTo({ top: 0, behavior: "instant" });
                          }}
                        >
                          {item.name}
                        </button>
                      </td>
                      <td className="numeric">
                        {fmt(item.non_tod_reference_count)}
                      </td>
                      <td>
                        {item.coverage_status === "partial"
                          ? "Partially extracted"
                          : "Not yet extracted"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </details>
      )}
    </section>
  );
}
