import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Download,
  FileCheck2,
  Files,
  Network,
  RotateCw,
  Waypoints,
} from "lucide-react";
import { requestRead, download } from "../services/atlas";
import { AssessmentDateField, Field, Notice, Badge, Loading } from "./Common";
import { fmt, label } from "./format";
import MetricCards from "./MetricCards";
import NetworkLosses from "./NetworkLosses";
import EnergySettlement from "./EnergySettlement";
import SettlementRulebook from "./SettlementRulebook";
import {
  AccessFlow,
  EvidenceOverview,
  SectionNav,
  SettlementFlow,
} from "./Infographics";

export default function OpenAccess({
  context,
  section = "open-access",
  navigate,
  onContextChange,
}) {
  const [reply, setReply] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const selected = context.state_id || "maharashtra";
  const day = context.assessment_date;
  const utilityId = context.discom_id || "";
  const fingerprint = JSON.stringify({
    state_id: selected,
    discom_id: utilityId,
    assessment_date: day,
  });
  const current = reply?.fingerprint === fingerprint ? reply : null;
  const data = day ? current?.data : null;
  const error = day ? current?.error : "Choose a library assessment date.";
  const directory = reply?.directory;
  const jurisdiction = directory?.find((entry) => entry.id === selected);
  const state = data?.jurisdictions.find((entry) => entry.id === selected);
  const filters = useRef(null);

  function selectState(id) {
    onContextChange?.({ state_id: id });
  }

  function showState(id) {
    selectState(id);
    filters.current?.scrollIntoView({ block: "start" });
    filters.current?.querySelector("select")?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (!day) return;
    const controller = new AbortController();
    requestRead("/open-access", JSON.parse(fingerprint), {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted)
          setReply({
            fingerprint,
            data,
            directory: data.jurisdiction_directory,
          });
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setReply((previous) => ({
            fingerprint,
            error: e.message,
            directory: previous?.directory,
          }));
      });
    return () => controller.abort();
  }, [attempt, day, fingerprint]);

  return (
    <div className="atlas-workbench">
      <section
        id="oa-scope"
        className="atlas-filter-card"
        aria-label="Jurisdiction filters"
        ref={filters}
      >
        <div className="atlas-form-grid atlas-scope-grid">
          <AssessmentDateField
            value={day}
            onChange={(assessment_date) =>
              onContextChange?.({ assessment_date })
            }
          />
          {directory && (
            <>
              <Field name="State or Union Territory">
                <select
                  value={selected}
                  onChange={(e) => selectState(e.target.value)}
                >
                  {!jurisdiction && (
                    <option value={selected}>Unknown jurisdiction</option>
                  )}
                  {directory.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field name="DISCOM / licensee" hint="Includes state-wide rules.">
                <select
                  value={utilityId}
                  onChange={(e) =>
                    onContextChange?.({ discom_id: e.target.value })
                  }
                >
                  <option value="">All recorded utilities in this state</option>
                  {utilityId &&
                    !jurisdiction?.discoms.some(
                      (entry) => entry.id === utilityId,
                    ) && (
                      <option value={utilityId}>
                        Unknown or out-of-state utility
                      </option>
                    )}
                  {jurisdiction?.discoms.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.name}
                    </option>
                  ))}
                </select>
              </Field>
            </>
          )}
        </div>
        {error ? (
          <>
            <Notice error>{error}</Notice>
            {day && (
              <button
                className="atlas-button-action"
                data-tone="blue"
                type="button"
                onClick={() => {
                  setReply((previous) => ({ directory: previous?.directory }));
                  setAttempt((value) => value + 1);
                }}
              >
                <RotateCw
                  className="atlas-tone-icon"
                  size={16}
                  aria-hidden="true"
                />
                Retry findings
              </button>
            )}
          </>
        ) : (
          !state && <Loading label="Loading jurisdiction findings…" />
        )}
      </section>
      {state && section === "settlement" && (
        <SettlementResearch
          state={state}
          data={data}
          context={context}
          onContextChange={onContextChange}
        />
      )}
      {state && section === "losses" && (
        <NetworkLossCoverage state={state} data={data} />
      )}
      {state && section === "open-access" && (
        <StateAccessRules
          state={state}
          data={data}
          context={context}
          navigate={navigate}
          showState={showState}
        />
      )}
    </div>
  );
}

function SettlementResearch({ state, data, context, onContextChange }) {
  return (
    <>
      <SectionNav
        items={[
          { id: "settlement-rulebook", name: "Combined rulebook" },
          { id: "settlement-calculator", name: "Try a scenario" },
          { id: "settlement-clauses", name: "Earlier clause inventory" },
          { id: "settlement-concept", name: "Energy flow" },
        ]}
      />
      <SettlementRulebook
        key={`${state.id}:${context.discom_id}`}
        context={context}
        onContextChange={onContextChange}
      />
      <EnergySettlement
        key={`${state.id}:${context.discom_id}:${context.assessment_date}`}
        stateId={state.id}
        stateName={state.name}
        assessmentDate={context.assessment_date}
      />
      <div className="atlas-card-grid">
        <details id="settlement-clauses" className="atlas-card atlas-details">
          <summary>Earlier clause inventory for {state.name}</summary>
          <p>
            Research snapshot {data.as_of}, awaiting independent review. The
            combined rulebook includes newer extracts and conditional branches.
          </p>
          <button
            className="atlas-button-action"
            data-tone="aqua"
            type="button"
            onClick={() =>
              download(
                `atlas-settlement-${state.id}-${context.discom_id || "all-utilities"}.json`,
                {
                  as_of: data.as_of,
                  state: state.id,
                  discom_id: context.discom_id || null,
                  assessment_date: context.assessment_date,
                  ...state.energy_settlement,
                },
              )
            }
          >
            <Download
              className="atlas-tone-icon"
              size={16}
              aria-hidden="true"
            />
            Export clause inventory
          </button>
          <SettlementFindings state={state} />
        </details>
        <details id="settlement-concept" className="atlas-card atlas-details">
          <summary>Where delivered energy goes</summary>
          <SettlementFlow />
        </details>
      </div>
    </>
  );
}

function NetworkLossCoverage({ state, data }) {
  const count = state.numeric_loss_rates?.length || 0;
  return (
    <>
      <SectionNav
        items={[
          { id: "loss-calculator", name: "Trace a scenario" },
          { id: "loss-methodology", name: "Methodology & sources" },
        ]}
      />
      <section className="atlas-card" aria-label="State network loss coverage">
        <h2>Loss allowances in {state.name}</h2>
        <MetricCards
          label="Network loss evidence"
          metrics={[
            {
              label: "Loss allowances from official orders",
              value: fmt(count),
              detail: count
                ? "Independent route review pending"
                : "Numeric allowances still need extraction",
              icon: Waypoints,
              tone: "gold",
            },
            {
              label: "Reviewed network packages",
              value: fmt(state.published_network_packages),
              detail: `Applicable on ${data.assessment_date}`,
              icon: Network,
              tone: "aqua",
            },
          ]}
        />
        <LossFindings rows={state.official_recheck.loss_schedules} />
      </section>
      <NetworkLosses
        key={`${state.id}:${data.assessment_date}`}
        assessmentDate={data.assessment_date}
      />
      <details id="loss-methodology" className="atlas-card atlas-details">
        <summary>Network loss methodology and central sources</summary>
        <ul>
          {data.loss_guidance.map((guidance) => (
            <li key={guidance}>{guidance}</li>
          ))}
        </ul>
        {data.central_sources.map((source) => (
          <p key={source.url}>
            <a href={source.url} target="_blank" rel="noreferrer">
              {source.title}
            </a>
            <br />
            {source.notes}
          </p>
        ))}
      </details>
    </>
  );
}

function StateAccessRules({ state, data, context, navigate, showState }) {
  const rechecked = state.official_recheck.oa_findings.filter(
    (row) => !["banking", "settlement"].includes(row.topic),
  );
  return (
    <>
      <div className="atlas-card-grid">
        <section className="atlas-card" aria-labelledby="oa-rules">
          <div className="atlas-section-heading">
            <h2 id="oa-rules" tabIndex={-1}>
              Rules for {state.name}
            </h2>
            <Badge status={state.evidence_level} />
          </div>
          <p>{state.authority}</p>
          <dl className="atlas-oa-rules atlas-framework">
            <dt>Conventional open access</dt>
            <dd>{state.conventional_framework}</dd>
            <dt>Green energy open access</dt>
            <dd>{state.green_framework}</dd>
            <dt>Changes to reconcile</dt>
            <dd>{state.latest_change}</dd>
          </dl>
          <p>{state.notes}</p>
        </section>
        <section className="atlas-card" aria-labelledby="oa-sources">
          <div className="atlas-section-heading">
            <h2 id="oa-sources" tabIndex={-1}>
              Official sources
            </h2>
            <button
              className="atlas-button-action"
              data-tone="aqua"
              type="button"
              onClick={() =>
                download(`atlas-open-access-review-${data.as_of}.json`, data)
              }
            >
              <Download
                className="atlas-tone-icon"
                size={16}
                aria-hidden="true"
              />
              Export review
            </button>
          </div>
          <p>
            Research snapshot {data.as_of} · independent review pending.
            {rechecked.length > 0 &&
              ` Clauses rechecked ${state.official_recheck.checked_on}.`}
          </p>
          <MetricCards
            label="Official open-access evidence"
            metrics={[
              {
                label: "Source references",
                value: fmt(state.sources.length),
                icon: Files,
                tone: "blue",
              },
              {
                label: "Rechecked access findings",
                value: fmt(rechecked.length),
                icon: FileCheck2,
                tone: "lavender",
              },
            ]}
          />
          <ul className="atlas-oa-sources">
            {state.sources.map((source) => (
              <li key={source.url}>
                <a href={source.url} target="_blank" rel="noreferrer">
                  {source.title}
                </a>
                <small>{label(source.document_status)}</small>
              </li>
            ))}
          </ul>
          <EvidenceOverview checks={state.energy_settlement.checks} />
        </section>
      </div>
      <SectionNav
        items={[
          { id: "oa-rules", name: "State rules" },
          { id: "oa-sources", name: "Official sources" },
          { id: "oa-checks", name: "Review checks" },
          { id: "oa-compare", name: "Compare states" },
          { id: "oa-overview", name: "How access works" },
        ]}
      />
      <div className="atlas-card-grid">
        {rechecked.length > 0 && (
          <details className="atlas-card atlas-card-wide atlas-details">
            <summary>
              Rechecked access conditions and charges ({rechecked.length})
            </summary>
            <EvidenceFindings rows={rechecked} />
          </details>
        )}
        <details id="oa-checks" className="atlas-card atlas-details">
          <summary>Distribution access and settlement review checks</summary>
          <dl className="atlas-oa-rules">
            {state.energy_settlement.checks.map((check) => (
              <div key={check.id}>
                <dt>
                  {check.name} · {label(check.status)}
                </dt>
                <dd>{check.check}</dd>
              </div>
            ))}
          </dl>
        </details>
        <details className="atlas-card atlas-details">
          <summary>Settlement clauses and network evidence</summary>
          <p>
            {state.numeric_loss_rates?.length || 0} numeric loss allowances are
            recorded. {state.published_network_packages} reviewed network
            packages apply on {data.assessment_date}.
          </p>
          <SettlementFindings state={state} />
        </details>
        <details
          id="oa-compare"
          className="atlas-card atlas-card-wide atlas-details"
        >
          <summary>
            Compare the review status of all{" "}
            {data.jurisdiction_directory.length} jurisdictions
          </summary>
          <div
            className="atlas-table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Jurisdiction review comparison"
          >
            <table>
              <thead>
                <tr>
                  <th scope="col">State / UT</th>
                  <th scope="col">Evidence checked</th>
                  <th scope="col">Loss rates</th>
                  <th scope="col">Settlement clauses</th>
                  <th scope="col">Details</th>
                </tr>
              </thead>
              <tbody>
                {data.jurisdiction_directory.map((entry) => (
                  <tr key={entry.id}>
                    <th scope="row">{entry.name}</th>
                    <td>{label(entry.evidence_level)}</td>
                    <td>
                      {entry.numeric_loss_count
                        ? `${entry.numeric_loss_count} extracts; review pending`
                        : "Not extracted"}
                    </td>
                    <td>
                      {entry.settlement_clause_count
                        ? "Selected clauses; review pending"
                        : "Extraction pending"}
                    </td>
                    <td>
                      <button
                        className="atlas-button-action"
                        data-tone="aqua"
                        type="button"
                        onClick={() => showState(entry.id)}
                        aria-label={`Show open-access findings for ${entry.name}`}
                      >
                        View findings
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
        <details
          id="oa-overview"
          className="atlas-card atlas-card-wide atlas-details"
        >
          <summary>How open access works</summary>
          <AccessFlow context={context} navigate={navigate} />
        </details>
        <details className="atlas-card atlas-details">
          <summary>What still needs checking for {state.name}</summary>
          <dl className="atlas-oa-rules">
            {data.logic_checks.map((check) => (
              <div key={check.id}>
                <dt>{check.name} · unassessed</dt>
                <dd>{check.detail}</dd>
              </div>
            ))}
          </dl>
        </details>
        <details className="atlas-card atlas-details">
          <summary>Central framework and loss methodology</summary>
          {data.central_sources.map((source) => (
            <p key={source.url}>
              <a href={source.url} target="_blank" rel="noreferrer">
                {source.title}
              </a>
              <br />
              {source.notes}
            </p>
          ))}
          <ul>
            {data.loss_guidance.map((guidance) => (
              <li key={guidance}>{guidance}</li>
            ))}
          </ul>
        </details>
      </div>
    </>
  );
}

function SourceLinks({ refs }) {
  return (
    <ul className="atlas-oa-sources">
      {refs.map((s, i) => (
        <li key={`${s.url}:${i}`}>
          <a href={s.url} target="_blank" rel="noreferrer">
            {s.title || "Official document"} · page {s.page}
          </a>
          <small>
            {s.clause} · checked {s.checked_on || "date not recorded"}
          </small>
        </li>
      ))}
    </ul>
  );
}

function LossFindings({ rows }) {
  if (!rows.length) return null;
  return (
    <div aria-label="Extracted official loss allowances">
      <div
        className="atlas-table-wrap"
        tabIndex={0}
        role="region"
        aria-label="Loss allowances and source references"
      >
        <table>
          <caption>
            Separate network allowances. These rows do not establish a combined
            route loss.
          </caption>
          <thead>
            <tr>
              <th scope="col">Network / scope</th>
              <th scope="col">Allowance</th>
              <th scope="col">Period</th>
              <th scope="col">Official evidence</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <th scope="row">
                  {r.network}
                  <small>{r.voltage_scope}</small>
                </th>
                <td className="numeric">{r.rate_percent}%</td>
                <td>
                  {r.effective_from} to {r.effective_until}
                </td>
                <td>
                  <SourceLinks refs={r.source_references} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        Confirm the injection and drawal points, networks used, loss denominator
        and accounting procedure before applying these allowances. No ISTS rate,
        EHV exemption or combined loss is assumed.
      </p>
    </div>
  );
}

function EvidenceFindings({ rows }) {
  if (!rows.length) return null;
  return (
    <div className="atlas-rechecked-findings">
      <p>
        Selected official clauses · pending independent review. Utility scope
        and recorded dates apply to each finding.
      </p>
      <dl className="atlas-oa-rules atlas-settlement-findings">
        {rows.map((r) => (
          <div key={r.id}>
            <dt>{r.title}</dt>
            <dd>
              {r.finding}
              <p>
                <small>
                  {r.discom_ids.length
                    ? r.discom_ids.join(", ").toUpperCase()
                    : "Maharashtra framework / InSTS"}{" "}
                  · {r.effective_from || "Commencement to confirm"}
                  {r.effective_until ? ` to ${r.effective_until}` : ""} ·
                  checked {r.checked_on}
                </small>
              </p>
              <SourceLinks refs={r.source_references} />
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function SettlementFindings({ state }) {
  return (
    <>
      <p>{state.energy_settlement.framework_note}</p>
      {state.energy_settlement.provisions.length ? (
        <dl className="atlas-oa-rules atlas-settlement-findings">
          {state.energy_settlement.provisions.map((p, i) => (
            <div key={`${p.topic}:${i}`}>
              <dt>
                {state.energy_settlement.checks.find((c) => c.id === p.topic)
                  ?.name || label(p.topic)}
              </dt>
              <dd>
                {p.finding}
                <ul className="atlas-oa-sources">
                  {p.source_references.map((s, n) => (
                    <li key={`${s.url}:${n}`}>
                      <a href={s.url} target="_blank" rel="noreferrer">
                        Official source · PDF page {s.page || "to verify"}
                      </a>
                      <small>{s.clause}</small>
                    </li>
                  ))}
                </ul>
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <Notice>
          No settlement clauses have been extracted for this jurisdiction. The
          checks below remain open; no banking or settlement values are assumed.
        </Notice>
      )}
    </>
  );
}
