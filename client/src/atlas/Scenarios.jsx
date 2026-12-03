import { label, fmt } from "./format";
import React, { useState, useRef, useEffect } from "react";
import { request, download } from "../services/atlas";
import { Field, Notice, Empty, Badge, Components, Json } from "./Common";
import { LossLedger } from "./NetworkLosses";
export default function Scenarios({ context, resolution }) {
  const [kind, setKind] = useState("bill"),
    [result, setResult] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [inputs, setInputs] = useState({
      contract_demand_kva: "",
      recorded_md_kva: "",
      billed_units_kwh: "",
      billed_units_kvah: "",
      billed_amount_inr: "",
      ppa_tariff: "",
      reserved_capacity_mw: "",
      operating_days: "",
      billing_months: "1",
      ppa_payment_basis: "generated",
      settlement_mode: "no-banking",
      annual_generation_mu: "",
      annual_units_kwh: "",
      delta_css: "0",
      delta_as: "0",
      delta_wheeling: "0",
      delta_base_tariff: "0",
    }),
    [assumptions, setAssumptions] = useState({
      demand_floor_pct: "0",
      minimum_demand_kva: "0",
      overdraw_multiplier: "1",
      pf_model: "none",
      tod_required: false,
      duty_base: ["energy"],
    }),
    [thresholds, setThresholds] = useState({
      equity_pct: "",
      consumption_pct: "",
      proportionality_pct: "",
    }),
    [blocksText, setBlocksText] = useState(""),
    [usersText, setUsersText] = useState(""),
    [todText, setTodText] = useState(""),
    [assumeBank, setAssumeBank] = useState(false);
  const controller = useRef(null);
  useEffect(() => {
    return () => controller.current?.abort();
  }, [kind]);
  const change = (key, value) => {
    setInputs((v) => ({ ...v, [key]: value }));
    setResult(null);
  };
  const numeric = (key, name, hint) => (
    <Field name={name} key={key} hint={hint}>
      <input
        type="number"
        min="0"
        step="any"
        value={inputs[key]}
        onChange={(e) => change(key, e.target.value)}
      />
    </Field>
  );
  function parseRows(text, count) {
    const rows = text
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => line.split(",").map((s) => s.trim()));
    if (!rows.length || rows.some((r) => r.length !== count))
      throw new Error(`Use ${count} comma-separated values on every row.`);
    return rows;
  }
  async function run(e) {
    e.preventDefault();
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    setResult(null);
    setError("");
    try {
      const body = { context, ...inputs };
      if (kind === "bill") {
        if (context.mode === "example") body.billing_assumptions = assumptions;
        if (todText.trim())
          body.tod_units = parseRows(todText, 2).map(([slot, units]) => ({
            slot,
            units,
          }));
      }
      if (["settlement", "settlement-compare"].includes(kind)) {
        body.blocks = parseRows(blocksText, 6).map(
          ([
            timestamp,
            injection_kwh,
            load_kwh,
            grid_rate_inr_kwh,
            slot,
            settlement_period,
          ]) => ({
            timestamp,
            injection_kwh,
            load_kwh,
            grid_rate_inr_kwh,
            slot,
            settlement_period,
          }),
        );
        if (assumeBank && context.mode === "example")
          body.example_banking_policy = {
            period: "calendar-month",
            carry_forward: false,
            allowed_slots: [
              ...new Set(resolution.rules.tod_slots.map((s) => s.slot_name)),
            ],
          };
      }
      if (kind === "captive") {
        body.captive_users = parseRows(usersText, 3).map(
          ([name, equity_share_pct, annual_consumption_mu]) => ({
            name,
            equity_share_pct,
            annual_consumption_mu,
          }),
        );
        if (context.mode === "example") body.thresholds = thresholds;
      }
      setResult(
        await request(`/calculate/${kind}`, {
          method: "POST",
          body,
          signal: abort.signal,
        }),
      );
    } catch (e) {
      if (e.name !== "AbortError") setError(e.message);
    } finally {
      if (!abort.signal.aborted) setBusy(false);
    }
  }
  async function sample() {
    setError("");
    try {
      const vector = await request("/calculate/dispatch", {
        method: "POST",
        body: { context },
      });
      const date = context.assessment_date;
      setBlocksText(
        [0, 1, 2]
          .map(
            (n) =>
              `${date}T00:${String(n * 15).padStart(2, "0")}:00+05:30, ${[100, 0, 100][n]}, ${[50, 90, 50][n]}, 8, ${vector.blocks[n].slot_name}, ${date.slice(0, 7)}`,
          )
          .join("\n"),
      );
      setInputs((v) => ({
        ...v,
        ppa_tariff: "3.8",
        reserved_capacity_mw: "0",
        operating_days: "1",
        billing_months: "0",
      }));
    } catch (e) {
      setError(e.message);
    }
  }
  return (
    <>
      <section className="atlas-section">
        <h2>Calculation inputs</h2>
        <p>
          Calculations apply supported rule definitions to explicit inputs.
          Results remain limited to the assessed scope and supplied assumptions.
        </p>
        <Field name="Calculation">
          <select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
              setResult(null);
              setError("");
              setBusy(false);
            }}
          >
            {[
              ["bill", "Bill audit"],
              ["settlement", "Settlement and charge illustration"],
              ["settlement-compare", "Compare settlement regimes"],
              ["captive", "Captive numeric assessment"],
              ["dispatch", "96-block TOD and dispatch"],
              ["routes", "Network route components"],
            ].map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
        </Field>
        <form onSubmit={run}>
          {kind === "bill" && (
            <>
              <div className="atlas-form-grid">
                {numeric("contract_demand_kva", "Contract demand · kVA")}
                {numeric("recorded_md_kva", "Recorded maximum demand · kVA")}
                {numeric("billed_units_kwh", "Metered energy · kWh")}
                {numeric(
                  "billed_units_kvah",
                  "Metered apparent energy · kVAh",
                  "Required when the energy tariff is per kVAh.",
                )}
                {numeric("billed_amount_inr", "Actual bill amount · INR")}
              </div>
              {context.mode === "example" && (
                <fieldset>
                  <legend>Explicit example assumptions</legend>
                  <Notice>
                    These fields describe your scenario. They do not establish
                    the applicable tariff formula.
                  </Notice>
                  <div className="atlas-form-grid">
                    {[
                      ["demand_floor_pct", "Demand floor · % of contract"],
                      ["minimum_demand_kva", "Minimum demand · kVA"],
                      ["overdraw_multiplier", "Excess demand multiplier"],
                    ].map(([key, name]) => (
                      <Field name={name} key={key}>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={assumptions[key]}
                          onChange={(e) => {
                            setAssumptions((v) => ({
                              ...v,
                              [key]: e.target.value,
                            }));
                            setResult(null);
                          }}
                        />
                      </Field>
                    ))}
                    <Field name="Duty base">
                      <select
                        value={assumptions.duty_base.join(",")}
                        onChange={(e) => {
                          setAssumptions((v) => ({
                            ...v,
                            duty_base: e.target.value.split(","),
                          }));
                          setResult(null);
                        }}
                      >
                        <option value="energy">Energy charge only</option>
                        <option value="energy,demand,fac,pf,cess">
                          Energy, demand, FAC, PF and cess
                        </option>
                      </select>
                    </Field>
                  </div>
                  <p>
                    PF adjustment: excluded in this example scenario. Publish
                    the complete PF definition to assess an actual bill.
                  </p>
                </fieldset>
              )}
              <Field
                name="TOD meter readings"
                hint="One row per slot: slot name, metered units. Required when the package requires TOD."
              >
                <textarea
                  rows="3"
                  value={todText}
                  onChange={(e) => {
                    setTodText(e.target.value);
                    setResult(null);
                  }}
                  placeholder="Night Off-Peak, 1200"
                />
              </Field>
            </>
          )}
          {["settlement", "settlement-compare"].includes(kind) && (
            <>
              <div className="atlas-form-grid">
                {numeric("ppa_tariff", "PPA rate · INR/kWh")}
                {numeric(
                  "reserved_capacity_mw",
                  "Reserved network capacity · MW",
                )}
                {numeric("operating_days", "Chargeable operating days")}
                {numeric("billing_months", "Chargeable billing months")}
                <Field name="PPA payment basis">
                  <select
                    value={inputs.ppa_payment_basis}
                    onChange={(e) =>
                      change("ppa_payment_basis", e.target.value)
                    }
                  >
                    <option value="generated">Generated energy</option>
                    <option value="delivered">Delivered energy</option>
                    <option value="accepted">Accepted energy</option>
                  </select>
                </Field>
                {kind === "settlement" && (
                  <Field name="Settlement regime">
                    <select
                      value={inputs.settlement_mode}
                      onChange={(e) =>
                        change("settlement_mode", e.target.value)
                      }
                    >
                      <option value="no-banking">
                        Chronological · no banking
                      </option>
                      <option value="slot-banking">
                        Monthly banking · within TOD slot
                      </option>
                    </select>
                  </Field>
                )}
              </div>
              <Field
                name="15-minute energy blocks"
                hint="Each row: timestamp with timezone, injection kWh, load kWh, grid INR/kWh, TOD slot, YYYY-MM. Blocks must be contiguous."
              >
                <textarea
                  className="mono"
                  rows="6"
                  value={blocksText}
                  onChange={(e) => {
                    setBlocksText(e.target.value);
                    setResult(null);
                  }}
                  placeholder="2025-04-01T00:00:00+05:30, 100, 50, 8, Night Off-Peak, 2025-04"
                />
              </Field>
              {context.mode === "example" && (
                <>
                  <button type="button" onClick={sample}>
                    Load a three-block arithmetic example
                  </button>
                  <label className="atlas-check">
                    <input
                      type="checkbox"
                      checked={assumeBank}
                      onChange={(e) => {
                        setAssumeBank(e.target.checked);
                        setResult(null);
                      }}
                    />
                    Assume monthly expiry, no carry forward and same-slot
                    banking for this example.
                  </label>
                </>
              )}
            </>
          )}
          {kind === "captive" && (
            <>
              {numeric("annual_generation_mu", "Annual generation · MU")}
              <Field
                name="Captive users"
                hint="Each row: user name, equity %, annual consumption MU."
              >
                <textarea
                  rows="5"
                  value={usersText}
                  onChange={(e) => {
                    setUsersText(e.target.value);
                    setResult(null);
                  }}
                  placeholder="Consumer A, 30, 60"
                />
              </Field>
              {context.mode === "example" && (
                <fieldset>
                  <legend>Assessed numeric thresholds</legend>
                  <div className="atlas-form-grid">
                    {[
                      ["equity_pct", "Minimum equity · %"],
                      ["consumption_pct", "Minimum consumption · %"],
                      ["proportionality_pct", "Proportionality tolerance · %"],
                    ].map(([key, name]) => (
                      <Field name={name} key={key}>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="any"
                          value={thresholds[key]}
                          onChange={(e) => {
                            setThresholds((v) => ({
                              ...v,
                              [key]: e.target.value,
                            }));
                            setResult(null);
                          }}
                        />
                      </Field>
                    ))}
                  </div>
                </fieldset>
              )}
              <Notice>
                Numeric thresholds do not determine every captive condition or
                guarantee surcharge exemptions. Rule 3 changed in March 2026,
                with specified provisions commencing 1 April 2026. This
                calculator does not assess the full amended rules. See the
                regulatory recheck on Coverage before interpreting a
                proportionality result.
              </Notice>
            </>
          )}
          {kind === "change" && (
            <>
              <div className="atlas-form-grid">
                {numeric("annual_units_kwh", "Annual assessed volume · kWh")}
                {[
                  "delta_css",
                  "delta_as",
                  "delta_wheeling",
                  "delta_base_tariff",
                ].map((key) => (
                  <Field key={key} name={`${label(key)} · INR/kWh`}>
                    <input
                      type="number"
                      step="any"
                      value={inputs[key]}
                      onChange={(e) => change(key, e.target.value)}
                    />
                  </Field>
                ))}
              </div>
              <Notice>
                This compares assumed commercial changes. Use Changes to compare
                actual package versions and linked projects.
              </Notice>
            </>
          )}
          {kind === "dispatch" && (
            <p>
              Builds a full day of 15-minute blocks from the selected TOD
              windows. Missing or overlapping windows stop the calculation.
            </p>
          )}
          {kind === "routes" && (
            <p>
              Lists the network charges and losses in the selected package.
              Unassessed connection approvals stay visible.
            </p>
          )}
          <div className="atlas-actions">
            <button
              className="primary"
              disabled={
                busy ||
                (kind !== "change" &&
                  !["resolved", "example"].includes(resolution?.status))
              }
            >
              {busy ? "Calculating…" : "Calculate"}
            </button>
          </div>
        </form>
        <Notice error>{error}</Notice>
      </section>
      {result && (
        <section className="atlas-section">
          <div className="atlas-section-heading">
            <h2>Calculation result</h2>
            <button
              onClick={() => download(`atlas-${kind}-result.json`, result)}
            >
              Export result
            </button>
          </div>
          <Badge status={result.status || "scenario comparison"} />
          {result.atlas_version && <p>{result.atlas_version}</p>}
          {result.warnings?.map((w) => (
            <Notice key={w}>{w}</Notice>
          ))}
          {kind === "bill" && (
            <>
              <p>
                Calculated total <strong>INR {fmt(result.total_inr)}</strong> ·
                Bill difference INR {fmt(result.difference_inr)}
              </p>
              <div className="atlas-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Bill component</th>
                      <th>INR</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.lines.map((l) => (
                      <tr key={l.component_id}>
                        <td>{label(l.component_id)}</td>
                        <td className="numeric">{fmt(l.amount_inr)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p>
                Billing demand {fmt(result.billing_demand_kva)} kVA · Excess{" "}
                {fmt(result.overdraw_kva)} kVA
              </p>
              {result.tod && (
                <p>
                  ToD included in energy: surcharge INR{" "}
                  {fmt(result.tod.surcharge_inr, 2)}, rebate INR{" "}
                  {fmt(result.tod.rebate_inr, 2)}, net adjustment INR{" "}
                  {fmt(result.tod.net_adjustment_inr, 2)}.
                </p>
              )}
            </>
          )}
          {kind === "settlement" && <SettlementResult result={result} />}
          {kind === "settlement-compare" &&
            result.results.map((r) => (
              <div key={r.settlement_mode}>
                <h3>{label(r.settlement_mode)}</h3>
                {r.error ? (
                  <Notice>{r.error}</Notice>
                ) : (
                  <SettlementResult result={r} />
                )}
              </div>
            ))}
          {kind === "dispatch" && (
            <div className="atlas-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Block</th>
                    <th>Time</th>
                    <th>TOD slot</th>
                    <th>Signed adjustment</th>
                    <th>Effective energy rate</th>
                  </tr>
                </thead>
                <tbody>
                  {result.blocks.map((b) => (
                    <tr key={b.block_index}>
                      <td>{b.block_index}</td>
                      <td>
                        {b.time_start}–{b.time_end}
                      </td>
                      <td>{b.slot_name}</td>
                      <td className="numeric">
                        {b.tod_rate_delta > 0 ? "+" : ""}
                        {fmt(b.tod_rate_delta)} {b.tod_energy_unit}
                      </td>
                      <td className="numeric">
                        {fmt(b.effective_energy_rate)} {b.tod_energy_unit}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {kind === "routes" &&
            result.segments.map((s) => (
              <div className="atlas-record" key={s.segment}>
                <h3>{s.segment}</h3>
                {s.approval_status && (
                  <p>Approval: {label(s.approval_status)}</p>
                )}
                {s.components && <Components components={s.components} />}
              </div>
            ))}
          {kind === "routes" && result.network_loss_stages?.length > 0 && (
            <section>
              <h3>Losses in network order</h3>
              <Components
                components={result.network_loss_stages.map((s) => ({
                  ...s,
                  description: label(s.network),
                  value: s.loss_pct,
                  unit: "%",
                }))}
              />
            </section>
          )}
          {kind === "captive" && (
            <>
              <p>{label(result.compliance_verdict.status)}</p>
              <p>
                Captive equity{" "}
                {fmt(
                  result.spv_equity_structure.total_captive_equity_holding_pct,
                )}
                % · Generation consumed{" "}
                {fmt(result.plant_parameters.consumption_compliance_ratio_pct)}%
              </p>
            </>
          )}
          {kind === "change" && (
            <div className="atlas-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Route</th>
                    <th>Landed cost change · INR/kWh</th>
                    <th>Annual savings change · INR</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(result.routes).map(([route, value]) => (
                    <tr key={route}>
                      <td>{label(route)}</td>
                      <td>{fmt(value.landed_cost_shift_rs_kwh)}</td>
                      <td>{fmt(value.annual_delta_inr)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Json value={result} />
        </section>
      )}
      {!result && !error && (
        <Empty>
          Run a calculation to see its component totals, assumptions and export.
        </Empty>
      )}
    </>
  );
}
function SettlementResult({ result }) {
  return (
    <>
      {result.network_losses && (
        <details className="atlas-details">
          <summary>Network losses at each stage</summary>
          <LossLedger result={result.network_losses} />
        </details>
      )}
      <div className="atlas-metrics">
        <div>
          <span>Delivered energy</span>
          <strong>{fmt(result.totals.delivered_kwh)}</strong>
          <small>kWh after network losses</small>
        </div>
        <div>
          <span>Utility energy</span>
          <strong>{fmt(result.totals.grid_kwh)}</strong>
          <small>kWh across all blocks</small>
        </div>
        <div>
          <span>Total assessed cost</span>
          <strong>{fmt(result.commercial.total_inr)}</strong>
          <small>
            INR · {fmt(result.commercial.effective_inr_kwh)} per kWh
          </small>
        </div>
      </div>
      <p>
        Load reconciliation error: {result.reconciliation_error_kwh} kWh.
        Closing bank: {fmt(result.totals.closing_bank_kwh)} kWh.
      </p>
      <div className="atlas-table-wrap">
        <table>
          <thead>
            <tr>
              <th>Block</th>
              <th>Load kWh</th>
              <th>Direct kWh</th>
              <th>Bank draw kWh</th>
              <th>Grid kWh</th>
              <th>Grid cost INR</th>
            </tr>
          </thead>
          <tbody>
            {result.blocks.slice(0, 96).map((b) => (
              <tr key={b.index}>
                <td>{b.timestamp}</td>
                <td>{fmt(b.load_kwh)}</td>
                <td>{fmt(b.direct_kwh)}</td>
                <td>{fmt(b.bank_withdrawal_kwh)}</td>
                <td>{fmt(b.grid_kwh)}</td>
                <td>{fmt(b.grid_cost_inr)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {result.blocks.length > 96 && (
        <small>
          First 96 blocks displayed. Export contains the full ledger.
        </small>
      )}
    </>
  );
}
