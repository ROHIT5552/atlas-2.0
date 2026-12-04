import { useEffect, useRef, useState } from "react";
import {
  Calculator,
  Download,
  Factory,
  FlaskConical,
  Network,
  PlugZap,
  Zap,
} from "lucide-react";
import { request, download } from "../services/atlas";
import { Field, Notice } from "./Common";
import { fmt } from "./format";
import { LoadBalance } from "./Infographics";
import MetricCards from "./MetricCards";

const HEADERS = "timestamp,band,delivered_kwh,load_kwh";
const BASIS_LABELS = {
  deposit: "Deduct from gross deposit",
  withdrawal_gross: "Deduct from gross bank debit at drawal",
  withdrawal_net: "Charge on usable withdrawal at drawal",
};
const LEDGER_METRICS = [
  { key: "delivered_kwh", label: "Delivered energy", icon: Zap, tone: "aqua" },
  { key: "load_kwh", label: "Consumer load", icon: Factory, tone: "blue" },
  {
    key: "direct_kwh",
    label: "Direct adjustment",
    icon: PlugZap,
    tone: "green",
  },
  { key: "grid_kwh", label: "Grid energy needed", icon: Network, tone: "gold" },
];
const OTHER_TOTALS = {
  bank_gross_deposit_kwh: "Gross bank deposits",
  bank_deposit_kwh: "Net bank deposits",
  bank_debit_kwh: "Bank debits",
  bank_withdrawal_kwh: "Usable bank withdrawals",
  bank_charge_kwh: "In-kind banking charge",
  unbanked_surplus_kwh: "Unbanked surplus",
  closing_bank_kwh: "Closing bank",
  expired_kwh: "Expired energy",
};
function readBlocks(text) {
  const lines = text.trim().split(/\r?\n/);
  if (lines[0]?.trim() !== HEADERS)
    throw new Error(`Use the CSV header: ${HEADERS}`);
  if (lines.length < 2) throw new Error("Add at least one energy block.");
  return lines.slice(1).map((line, i) => {
    const cells = line.split(",").map((c) => c.trim());
    if (cells.length !== 4 || cells.some((c) => !c))
      throw new Error(`Row ${i + 2} needs all four values.`);
    return {
      timestamp: cells[0],
      band: cells[1],
      delivered_kwh: cells[2],
      load_kwh: cells[3],
    };
  });
}

export default function EnergySettlement({
  stateId,
  stateName,
  assessmentDate,
}) {
  const [form, setForm] = useState({
    assessment_date: "",
    mode: "no-banking",
    rate: "",
    basis: "deposit",
    transfers: "same",
    cap: "",
    close: false,
    acknowledged: false,
    readings: `${HEADERS}\n`,
  });
  const [result, setResult] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const active = useRef(null);
  const resultView = useRef(null);
  const scenarioDate = form.assessment_date || assessmentDate;
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (result) {
      resultView.current?.scrollIntoView({
        block: "start",
        behavior: "instant",
      });
      resultView.current?.focus({ preventScroll: true });
    }
  }, [result]);
  function change(key, value) {
    active.current?.abort();
    setBusy(false);
    setResult(null);
    setError("");
    setForm((f) => ({ ...f, [key]: value }));
  }
  function example() {
    active.current?.abort();
    setBusy(false);
    setResult(null);
    setError("");
    const day = scenarioDate;
    if (!day) {
      setError(
        "Choose a settlement assessment date before loading an example.",
      );
      return;
    }
    setForm((f) => ({
      ...f,
      mode: "banking",
      rate: "8",
      basis: "deposit",
      transfers: "same",
      cap: "",
      close: false,
      acknowledged: false,
      readings: `${HEADERS}\n${day}T12:00:00+05:30,off-peak,100,20\n${day}T12:15:00+05:30,off-peak,0,50\n${day}T12:30:00+05:30,off-peak,0,20`,
    }));
  }
  async function calculate(e) {
    e.preventDefault();
    if (!scenarioDate) {
      setError("Choose a settlement scenario date.");
      return;
    }
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const banking =
        form.mode === "banking"
          ? {
              period: "calendar-month",
              carry_forward: false,
              bands: ["off-peak", "peak"],
              transfer_pairs: [
                { from: "off-peak", to: "off-peak" },
                { from: "peak", to: "peak" },
                ...(form.transfers === "peak-to-off"
                  ? [{ from: "peak", to: "off-peak" }]
                  : []),
              ],
              withdrawal_order: ["off-peak", "peak"],
              charge: {
                type: "in_kind",
                basis: form.basis,
                rate_pct: form.rate,
              },
              cap:
                form.cap === ""
                  ? { type: "none" }
                  : { type: "gross_deposit_kwh", value: form.cap },
            }
          : undefined;
      const r = await request("/calculate/settlement-scenario", {
        method: "POST",
        signal: controller.signal,
        body: {
          state_id: stateId,
          assessment_date: scenarioDate,
          billing_month: scenarioDate.slice(0, 7),
          assumptions_acknowledged: form.acknowledged,
          mode: form.mode,
          close_period: form.close,
          banking,
          blocks: readBlocks(form.readings),
        },
      });
      if (!controller.signal.aborted) setResult(r);
    } catch (err) {
      if (!controller.signal.aborted) setError(err.message);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <section
      className="atlas-workbench"
      aria-labelledby="settlement-scenario-heading"
      id="settlement-calculator"
      tabIndex={-1}
    >
      {stateId === "punjab" && (
        <Notice>
          Punjab’s recorded 2026 provision carries bank credit through a
          June–May settlement year. This calculator supports a single calendar
          month without carry-forward, so it cannot reproduce that state regime.
        </Notice>
      )}
      {stateId === "gujarat" && (
        <Notice>
          Gujarat’s recorded September 2026–March 2027 banking charge is
          monetary. This calculator supports in-kind deductions only, so it
          cannot calculate that charge.
        </Notice>
      )}
      <div className="atlas-tool-grid">
        <form className="atlas-card" onSubmit={calculate}>
          <div className="atlas-section-heading">
            <h2 id="settlement-scenario-heading">Settlement scenario</h2>
            <button
              className="atlas-button-action atlas-button-light"
              type="button"
              onClick={example}
            >
              <FlaskConical size={16} aria-hidden="true" /> Load arithmetic
              example
            </button>
          </div>
          <p>
            Use consecutive 15-minute readings for {stateName} after losses,
            within one Indian calendar month. The illustrated bank opens with
            zero credit.
          </p>
          <div className="atlas-form-grid">
            <Field name="Energy adjustment mode">
              <select
                value={form.mode}
                onChange={(e) => change("mode", e.target.value)}
              >
                <option value="no-banking">
                  Direct use with unbanked surplus
                </option>
                <option value="banking">Direct use with assumed banking</option>
              </select>
            </Field>
            {form.mode === "banking" && (
              <>
                <Field name="Banking charge (%)">
                  <input
                    type="number"
                    min="0"
                    max="99.999999"
                    step="any"
                    required
                    value={form.rate}
                    onChange={(e) => change("rate", e.target.value)}
                  />
                </Field>
                <Field name="Banking charge basis">
                  <select
                    value={form.basis}
                    onChange={(e) => change("basis", e.target.value)}
                  >
                    {Object.entries(BASIS_LABELS).map(([key, text]) => (
                      <option key={key} value={key}>
                        {text}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field name="Permitted bank transfers">
                  <select
                    value={form.transfers}
                    onChange={(e) => change("transfers", e.target.value)}
                  >
                    <option value="same">Same band only</option>
                    <option value="peak-to-off">
                      Same band, plus peak → off-peak
                    </option>
                  </select>
                </Field>
                <Field name="Gross-deposit cap (kWh; blank = none)">
                  <input
                    type="number"
                    min="0"
                    max="1000000000000"
                    step="any"
                    value={form.cap}
                    onChange={(e) => change("cap", e.target.value)}
                  />
                </Field>
              </>
            )}
          </div>
          <details className="atlas-details">
            <summary>Scenario date · {scenarioDate || "choose date"}</summary>
            <Field
              name="Scenario date override"
              hint={
                assessmentDate &&
                `Leave blank to use ${assessmentDate}, the library assessment date.`
              }
            >
              <input
                type="date"
                value={form.assessment_date}
                onChange={(e) => change("assessment_date", e.target.value)}
              />
            </Field>
          </details>
          {form.mode === "banking" && (
            <details className="atlas-details">
              <summary>How the banking assumptions work</summary>
              <p>
                This example uses calendar-month banking without carry-forward.
                Off-peak bank is used before peak bank when both are permitted.
                An 8% gross-debit charge supplies 92 kWh from 100 banked kWh. An
                8% usable-withdrawal charge supplies 100 ÷ 1.08 kWh. Convert any
                percentage cap to a separately assessed kWh value.
              </p>
            </details>
          )}
          <Field name="Energy readings (CSV)">
            <textarea
              className="atlas-energy-input"
              rows={7}
              required
              spellCheck={false}
              value={form.readings}
              onChange={(e) => change("readings", e.target.value)}
            />
          </Field>
          <details className="atlas-details">
            <summary>Readings and example format</summary>
            <p>
              Use an explicit timezone, for example 2026-10-10T12:00:00+05:30.
              Enter “off-peak” or “peak” based on the clock hours you assume.
              The API supports additional named bands and transfer directions.
            </p>
            <p>
              The arithmetic example uses fictional readings and an illustrative
              8% deposit charge. Use approved evidence for state policy.
            </p>
          </details>
          <label className="atlas-check">
            <input
              type="checkbox"
              checked={form.close}
              onChange={(e) => change("close", e.target.checked)}
            />
            Expire the closing bank at month end (last reading must be the final
            23:45 block).
          </label>
          <label className="atlas-check">
            <input
              type="checkbox"
              required
              checked={form.acknowledged}
              onChange={(e) => change("acknowledged", e.target.checked)}
            />
            I acknowledge these assumptions and that this is an energy
            illustration awaiting policy and meter review.
          </label>
          <div className="atlas-actions">
            <button className="primary" type="submit" disabled={busy}>
              <Calculator size={16} aria-hidden="true" />
              {busy ? "Calculating energy ledger…" : "Calculate energy ledger"}
            </button>
          </div>
          <Notice error>{error}</Notice>
        </form>
        <div
          ref={resultView}
          tabIndex={-1}
          className="atlas-card"
          role="region"
          aria-labelledby="settlement-ledger-title"
          aria-live="polite"
        >
          <div className="atlas-section-heading">
            <h3 id="settlement-ledger-title">
              Energy ledger{result ? ` · ${result.billing_month}` : ""}
            </h3>
            {result && (
              <button
                className="atlas-button-action"
                data-tone="aqua"
                type="button"
                onClick={() =>
                  download(
                    `atlas-energy-settlement-${stateId}-${result.billing_month}.json`,
                    result,
                  )
                }
              >
                <Download
                  className="atlas-tone-icon"
                  size={16}
                  aria-hidden="true"
                />
                Export energy ledger
              </button>
            )}
          </div>
          {result ? (
            <>
              <Notice>
                Illustration only · {result.blocks.length} supplied blocks ·
                zero opening bank. A complete utility settlement requires a full
                month, reviewed meter data and approved policy.
              </Notice>
              <MetricCards
                label="Energy ledger totals"
                metrics={LEDGER_METRICS.map(({ key, ...metric }) => ({
                  ...metric,
                  value: fmt(result.totals[key], 6),
                  detail: "kWh",
                }))}
              />
              <LoadBalance totals={result.totals} />
              <dl className="atlas-tod-totals">
                {Object.entries(OTHER_TOTALS).map(([key, text]) => (
                  <div key={key}>
                    <dt>{text}</dt>
                    <dd>{fmt(result.totals[key], 6)} kWh</dd>
                  </div>
                ))}
              </dl>
              <details className="atlas-details">
                <summary>View adjustment for each 15-minute block</summary>
                <div
                  className="atlas-table-wrap"
                  tabIndex={0}
                  role="region"
                  aria-label="Scrollable energy ledger"
                >
                  <table>
                    <caption>Block energy adjustment (kWh)</caption>
                    <thead>
                      <tr>
                        <th scope="col">Timestamp / band</th>
                        <th scope="col">Delivered / load</th>
                        <th scope="col">Direct</th>
                        <th scope="col">Net deposit</th>
                        <th scope="col">Usable withdrawal</th>
                        <th scope="col">Charge</th>
                        <th scope="col">Grid</th>
                        <th scope="col">Unbanked</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.blocks.slice(0, 96).map((b) => (
                        <tr key={b.index}>
                          <td>
                            {b.timestamp}
                            <small>{b.band || "No band applied"}</small>
                          </td>
                          <td>
                            {fmt(b.delivered_kwh)} / {fmt(b.load_kwh)}
                          </td>
                          <td>{fmt(b.direct_kwh)}</td>
                          <td>{fmt(b.bank_deposit_kwh)}</td>
                          <td>{fmt(b.bank_withdrawal_kwh)}</td>
                          <td>{fmt(b.bank_charge_kwh)}</td>
                          <td>{fmt(b.grid_kwh)}</td>
                          <td>{fmt(b.unbanked_surplus_kwh)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {result.blocks.length > 96 && (
                  <p>
                    Showing the first 96 blocks. Export includes every block and
                    the source-band withdrawal trace.
                  </p>
                )}
              </details>
              <p>
                Energy reconciliation: supply residual{" "}
                {fmt(result.reconciliation.supply_residual_kwh, 9)} kWh · load
                residual {fmt(result.reconciliation.load_residual_kwh, 9)} kWh.
              </p>
              <details className="atlas-details">
                <summary>Assumptions and exclusions</summary>
                <ul>
                  {result.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
                <pre>{JSON.stringify(result.assumptions, null, 2)}</pre>
              </details>
            </>
          ) : (
            <p>
              Calculate with your readings to see direct use, bank withdrawals
              and grid supply. Schedule deviations and utility bills require
              separate calculations.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
