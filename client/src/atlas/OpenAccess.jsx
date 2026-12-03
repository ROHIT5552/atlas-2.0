import { useEffect, useRef, useState } from "react";
import { request, download, query } from "../services/atlas";
import { Field, Notice, Badge, Loading } from "./Common";
import { label } from "./format";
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
  const [reply, setReply] = useState(null),
    [attempt, setAttempt] = useState(0);
  const selected = context.state_id || "maharashtra";
  const day = context.assessment_date;
  const fingerprint = query({
    state_id: selected,
    discom_id: context.discom_id,
    assessment_date: day,
  });
  const current = reply?.fingerprint === fingerprint ? reply : null;
  const data = current?.data,
    error = day ? current?.error : "Choose a library assessment date.";
  const heading = useRef(null);
  function selectState(id) {
    onContextChange?.({ state_id: id });
  }
  function showState(id) {
    selectState(id);
    heading.current?.scrollIntoView({ block: "start" });
    heading.current?.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (!day) return;
    const controller = new AbortController();
    request(`/open-access?${fingerprint}`, {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) setReply({ fingerprint, data });
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setReply({ fingerprint, error: e.message });
      });
    return () => controller.abort();
  }, [attempt, day, fingerprint]);
  if (error)
    return (
      <section className="atlas-section">
        <Notice error>{error}</Notice>
        <button
          onClick={() => {
            setReply(null);
            setAttempt((v) => v + 1);
          }}
        >
          Retry open-access review
        </button>
      </section>
    );
  if (!data) return <Loading label="Loading state open-access checks…" />;
  const state =
    data.jurisdictions.find((j) => j.id === selected) || data.jurisdictions[0];
  const stateSelector = (
    <div className="atlas-form-grid">
      <Field name="State or Union Territory">
        <select value={state.id} onChange={(e) => selectState(e.target.value)}>
          {data.jurisdiction_directory.map((j) => (
            <option key={j.id} value={j.id}>
              {j.name}
            </option>
          ))}
        </select>
      </Field>
      <Field
        name="DISCOM / licensee"
        hint="Utility-specific evidence follows this selection; state-wide provisions remain visible."
      >
        <select
          value={context.discom_id || ""}
          onChange={(e) => onContextChange?.({ discom_id: e.target.value })}
        >
          <option value="">All recorded utilities in this state</option>
          {data.jurisdiction_directory
            .find((j) => j.id === state.id)
            ?.discoms.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
        </select>
      </Field>
    </div>
  );
  if (section === "settlement")
    return (
      <>
        <section
          className="atlas-section"
          aria-label="State settlement provisions"
        >
          <div className="atlas-section-heading">
            <h2>State settlement context</h2>
            <button
              onClick={() =>
                download(
                  `atlas-settlement-${state.id}-${context.discom_id || "all-utilities"}.json`,
                  {
                    as_of: data.as_of,
                    state: state.id,
                    discom_id: context.discom_id || null,
                    assessment_date: day,
                    ...state.energy_settlement,
                  },
                )
              }
            >
              Export selected findings
            </button>
          </div>
          {stateSelector}
          <Notice>
            Selected clauses are research awaiting independent review. No state
            settlement policy is applied automatically.
          </Notice>
          <SectionNav
            items={[
              { id: "settlement-concept", name: "Energy flow" },
              { id: "settlement-rulebook", name: "Combined rules & logic" },
              { id: "settlement-clauses", name: "State clauses & sources" },
              { id: "settlement-calculator", name: "Try a scenario" },
            ]}
          />
          <div id="settlement-concept" tabIndex={-1}>
            <SettlementFlow />
          </div>
          <details id="settlement-clauses" className="atlas-details">
            <summary>Earlier clause inventory for {state.name}</summary>
            <p>
              Snapshot {data.as_of}. Use the combined rulebook below for the
              newer extracts, conditional branches and unresolved decisions.
            </p>
            <SettlementFindings state={state} />
          </details>
          <button onClick={() => navigate("open-access")}>
            View {state.name} open-access rules
          </button>
        </section>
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
          defaultOpen
        />
      </>
    );
  if (section === "losses")
    return (
      <>
        <section
          className="atlas-section"
          aria-label="State network loss coverage"
        >
          <h2>State loss-rate coverage</h2>
          {stateSelector}
          <Notice>
            {state.numeric_loss_rates?.length
              ? `${state.numeric_loss_rates.length} loss ${state.numeric_loss_rates.length === 1 ? "allowance has" : "allowances have"} been extracted from official orders for ${state.name}; independent route review is pending.`
              : `No numeric loss allowance has been extracted for ${state.name}.`}{" "}
            {state.published_network_packages} reviewed network packages apply
            on {data.assessment_date}. Enter independently assessed rates in the
            scenario below.
          </Notice>
          <LossFindings rows={state.official_recheck.loss_schedules} />
          <SectionNav
            items={[
              { id: "loss-methodology", name: "Methodology & sources" },
              { id: "loss-calculator", name: "Trace a scenario" },
            ]}
          />
          <details id="loss-methodology" className="atlas-details">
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
        </section>
        <NetworkLosses
          key={`${state.id}:${context.assessment_date}`}
          assessmentDate={context.assessment_date}
        />
      </>
    );
  return (
    <>
      <section
        className="atlas-section atlas-oa-review"
        aria-label="State open-access review"
      >
        <div className="atlas-section-heading">
          <h2>State access rules</h2>
          <button
            onClick={() =>
              download(`atlas-open-access-review-${data.as_of}.json`, data)
            }
          >
            Export selected findings
          </button>
        </div>
        <p>
          All 28 states and 8 Union Territories · national research snapshot{" "}
          {data.as_of}; selected Maharashtra evidence rechecked{" "}
          {state.official_recheck.checked_on}
        </p>
        <div className="atlas-state-context">
          {stateSelector}
          <div className="atlas-oa-heading" ref={heading} tabIndex={-1}>
            <h3>{state.name}</h3>
            <span>{state.authority}</span>
            <Badge status={state.evidence_level} />
          </div>
        </div>
        <SectionNav
          items={[
            { id: "oa-overview", name: "Overview" },
            { id: "oa-rules", name: "State rules" },
            { id: "oa-sources", name: "Official sources" },
            { id: "oa-checks", name: "Review checks" },
            { id: "oa-compare", name: "Compare states" },
          ]}
        />
        <div id="oa-overview" tabIndex={-1}>
          <AccessFlow context={context} navigate={navigate} />
        </div>
        <EvidenceOverview checks={state.energy_settlement.checks} />
        <div className="atlas-actions">
          <button onClick={() => navigate("settlement")}>
            Open combined settlement rules & logic
          </button>
        </div>
        <Notice>
          Research pending independent review.{" "}
          {state.numeric_loss_rates?.length || 0} numeric loss allowances are
          recorded for this jurisdiction. {state.published_network_packages}{" "}
          reviewed network packages apply on {data.assessment_date}.
        </Notice>
        <h3 id="oa-rules" tabIndex={-1}>
          Rules for {state.name}
        </h3>
        <dl className="atlas-oa-rules atlas-framework">
          <dt>Conventional open access</dt>
          <dd>{state.conventional_framework}</dd>
          <dt>Green energy open access</dt>
          <dd>{state.green_framework}</dd>
          <dt>Changes to reconcile</dt>
          <dd>{state.latest_change}</dd>
        </dl>
        <p>{state.notes}</p>
        <EvidenceFindings
          rows={state.official_recheck.oa_findings.filter(
            (r) => !["banking", "settlement"].includes(r.topic),
          )}
          title="Rechecked access conditions and charges"
        />
        <details className="atlas-details">
          <summary>Settlement clause references</summary>
          <SettlementFindings state={state} />
        </details>
        <details id="oa-checks" className="atlas-details">
          <summary>
            Distribution access and settlement checks for {state.name}
          </summary>
          <dl className="atlas-oa-rules">
            {state.energy_settlement.checks.map((c) => (
              <div key={c.id}>
                <dt>
                  {c.name} · {label(c.status)}
                </dt>
                <dd>{c.check}</dd>
              </div>
            ))}
          </dl>
        </details>
        <h3 id="oa-sources" tabIndex={-1}>
          Official evidence
        </h3>
        <ul className="atlas-oa-sources">
          {state.sources.map((s) => (
            <li key={s.url}>
              <a href={s.url} target="_blank" rel="noreferrer">
                {s.title}
              </a>
              <small>{label(s.document_status)}</small>
            </li>
          ))}
        </ul>
        <details className="atlas-details">
          <summary>What still needs checking for {state.name}</summary>
          <dl className="atlas-oa-rules">
            {data.logic_checks.map((c) => (
              <div key={c.id}>
                <dt>{c.name} · unassessed</dt>
                <dd>{c.detail}</dd>
              </div>
            ))}
          </dl>
        </details>
        <details id="oa-compare" className="atlas-details">
          <summary>Compare the review status of all 36 jurisdictions</summary>
          <div className="atlas-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>State / UT</th>
                  <th>Evidence checked</th>
                  <th>Loss rates</th>
                  <th>Settlement clauses</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {data.jurisdiction_directory.map((j) => (
                  <tr key={j.id}>
                    <td>{j.name}</td>
                    <td>{label(j.evidence_level)}</td>
                    <td>
                      {j.numeric_loss_count
                        ? `${j.numeric_loss_count} extracts; review pending`
                        : "Not extracted"}
                    </td>
                    <td>
                      {j.settlement_clause_count
                        ? "Selected clauses; review pending"
                        : "Extraction pending"}
                    </td>
                    <td>
                      <button
                        onClick={() => showState(j.id)}
                        aria-label={`Show open-access findings for ${j.name}`}
                      >
                        View findings
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
        <details className="atlas-details">
          <summary>Central framework and loss methodology</summary>
          {data.central_sources.map((s) => (
            <p key={s.url}>
              <a href={s.url} target="_blank" rel="noreferrer">
                {s.title}
              </a>
              <br />
              {s.notes}
            </p>
          ))}
          <ul>
            {data.loss_guidance.map((g) => (
              <li key={g}>{g}</li>
            ))}
          </ul>
        </details>
      </section>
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
      <h3>Official loss allowances · review pending</h3>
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

function EvidenceFindings({ rows, title }) {
  if (!rows.length) return null;
  return (
    <div className="atlas-rechecked-findings">
      <h3>{title}</h3>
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
