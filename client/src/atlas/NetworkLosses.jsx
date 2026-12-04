import { useEffect, useRef, useState } from "react";
import {
  Calculator,
  Download,
  FlaskConical,
  Gauge,
  Minus,
  PlugZap,
  Plus,
  TrendingDown,
  Zap,
} from "lucide-react";
import { request, download } from "../services/atlas";
import { Field, Notice } from "./Common";
import { fmt, label } from "./format";
import { LossWaterfall } from "./Infographics";
import MetricCards from "./MetricCards";

const networks = [
  "injection-distribution",
  "injection-transmission",
  "ists",
  "delivery-transmission",
  "delivery-distribution",
  "dedicated-line",
];
const stage = (network) => ({ network, loss_pct: "", basis: "stage_input" });
const networkName = (network) =>
  network === "ists" ? "Inter-state transmission (ISTS)" : label(network);
export function LossLedger({ result, collapseBreakdown = false }) {
  const breakdown = (
    <div
      className="atlas-table-wrap"
      tabIndex={0}
      role="region"
      aria-label="Network loss breakdown"
    >
      <table>
        <caption>Network loss breakdown · kWh</caption>
        <thead>
          <tr>
            <th>Network</th>
            <th>Loss rate</th>
            <th>Energy basis</th>
            <th>Input</th>
            <th>Loss</th>
            <th>Output</th>
          </tr>
        </thead>
        <tbody>
          {result.stages.map((s) => (
            <tr key={s.component_id}>
              <td>{networkName(s.name || s.network)}</td>
              <td className="numeric">{fmt(s.loss_pct, 6)}%</td>
              <td>{label(s.basis)}</td>
              <td className="numeric">{fmt(s.input_kwh)}</td>
              <td className="numeric">{fmt(s.loss_kwh)}</td>
              <td className="numeric">{fmt(s.output_kwh)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <>
      <MetricCards
        label="Energy delivered and lost"
        metrics={[
          {
            label: "Injected energy",
            value: fmt(result.injection_kwh),
            detail: "kWh",
            icon: Zap,
            tone: "blue",
          },
          {
            label: "Delivered energy",
            value: fmt(result.delivered_kwh),
            detail: "kWh",
            icon: PlugZap,
            tone: "green",
          },
          {
            label: "Energy deducted",
            value: fmt(result.loss_kwh),
            detail: "kWh",
            icon: TrendingDown,
            tone: "gold",
          },
          {
            label: "Effective loss",
            value: `${fmt(result.effective_loss_pct, 4)}%`,
            icon: Gauge,
            tone: "lavender",
          },
        ]}
      />
      <LossWaterfall result={result} />
      {collapseBreakdown ? (
        <details className="atlas-details">
          <summary>View loss breakdown by network</summary>
          {breakdown}
        </details>
      ) : (
        breakdown
      )}
    </>
  );
}

export default function NetworkLosses({ assessmentDate }) {
  const [dateOverride, setDateOverride] = useState("");
  const [injection, setInjection] = useState("");
  const [route, setRoute] = useState("intra-state");
  const [stages, setStages] = useState([
    stage("delivery-transmission"),
    stage("delivery-distribution"),
  ]);
  const [result, setResult] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const controller = useRef(null);
  const resultView = useRef(null);
  const date = dateOverride || assessmentDate;
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (result) {
      resultView.current?.scrollIntoView({
        block: "start",
        behavior: "instant",
      });
      resultView.current?.focus({ preventScroll: true });
    }
  }, [result]);
  function invalidate() {
    controller.current?.abort();
    setResult(null);
    setError("");
    setBusy(false);
  }
  function update(index, fields) {
    invalidate();
    setStages((rows) =>
      rows.map((r, i) => (i === index ? { ...r, ...fields } : r)),
    );
  }
  async function run(e) {
    e.preventDefault();
    invalidate();
    if (!date) {
      setError("Choose a network loss scenario date.");
      return;
    }
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    try {
      const data = await request("/calculate/loss-scenario", {
        method: "POST",
        body: { assessment_date: date, injection_kwh: injection, stages },
        signal: abort.signal,
      });
      if (!abort.signal.aborted) setResult(data);
    } catch (e) {
      if (!abort.signal.aborted) setError(e.message);
    } finally {
      if (!abort.signal.aborted) setBusy(false);
    }
  }
  return (
    <section
      id="loss-calculator"
      tabIndex={-1}
      className="atlas-workbench"
      aria-labelledby="loss-scenario-heading"
    >
      <div className="atlas-tool-grid">
        <form className="atlas-card" onSubmit={run}>
          <div className="atlas-section-heading">
            <h2 id="loss-scenario-heading">Trace a network route</h2>
            <button
              className="atlas-button-action atlas-button-light"
              type="button"
              onClick={() => {
                invalidate();
                setRoute("intra-state");
                setInjection("1000");
                setStages([
                  { ...stage("delivery-transmission"), loss_pct: "3" },
                  { ...stage("delivery-distribution"), loss_pct: "5" },
                ]);
              }}
            >
              <FlaskConical size={16} aria-hidden="true" />
              Load an arithmetic example
            </button>
          </div>
          <p>
            Enter independently assessed rates in injection-to-delivery order.
          </p>
          <div className="atlas-form-grid">
            <Field name="Energy injected · kWh">
              <input
                type="number"
                min="0"
                step="any"
                required
                value={injection}
                onChange={(e) => {
                  invalidate();
                  setInjection(e.target.value);
                }}
              />
            </Field>
            <Field
              name="Starting network path"
              hint="Adjust the stages to match the actual networks used."
            >
              <select
                value={route}
                onChange={(e) => {
                  invalidate();
                  const v = e.target.value;
                  setRoute(v);
                  setStages(
                    (v === "inter-state"
                      ? networks.slice(0, 5)
                      : v === "dedicated"
                        ? ["dedicated-line"]
                        : networks.slice(3, 5)
                    ).map(stage),
                  );
                }}
              >
                <option value="intra-state">Within one state</option>
                <option value="inter-state">Across states</option>
                <option value="dedicated">Dedicated line</option>
              </select>
            </Field>
          </div>
          <details className="atlas-details">
            <summary>Scenario date · {date || "choose date"}</summary>
            <Field
              name="Scenario date override"
              hint={
                assessmentDate &&
                `Leave blank to use ${assessmentDate}, the library assessment date.`
              }
            >
              <input
                type="date"
                value={dateOverride}
                onChange={(e) => {
                  invalidate();
                  setDateOverride(e.target.value);
                }}
              />
            </Field>
          </details>
          {stages.map((s, i) => (
            <fieldset className="atlas-loss-stage" key={i}>
              <legend>
                Stage {i + 1} · {networkName(s.network)}
              </legend>
              <div className="atlas-form-grid">
                <Field name={`Stage ${i + 1} network`}>
                  <select
                    value={s.network}
                    onChange={(e) => update(i, { network: e.target.value })}
                  >
                    {networks.map((n) => (
                      <option key={n} value={n}>
                        {networkName(n)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field name={`Stage ${i + 1} loss (%)`}>
                  <input
                    type="number"
                    min="0"
                    max="99.999999"
                    step="any"
                    required
                    value={s.loss_pct}
                    onChange={(e) => update(i, { loss_pct: e.target.value })}
                  />
                </Field>
                <Field name={`Stage ${i + 1} energy basis`}>
                  <select
                    value={s.basis}
                    onChange={(e) => update(i, { basis: e.target.value })}
                  >
                    <option value="stage_input">
                      Energy entering this stage
                    </option>
                    <option value="stage_output">
                      Energy leaving this stage
                    </option>
                    <option value="injected_energy">
                      Original injected energy
                    </option>
                  </select>
                </Field>
              </div>
              <button
                className="atlas-button-action"
                data-tone="muted"
                type="button"
                disabled={stages.length === 1}
                onClick={() => {
                  invalidate();
                  setStages((rows) => rows.filter((_, j) => j !== i));
                }}
              >
                <Minus
                  className="atlas-tone-icon"
                  size={16}
                  aria-hidden="true"
                />
                Remove stage {i + 1}
              </button>
            </fieldset>
          ))}
          <div className="atlas-actions">
            <button
              className="atlas-button-action"
              data-tone="aqua"
              type="button"
              disabled={stages.length >= 12}
              onClick={() => {
                invalidate();
                setStages((rows) => [...rows, stage("delivery-distribution")]);
              }}
            >
              <Plus className="atlas-tone-icon" size={16} aria-hidden="true" />
              Add network stage
            </button>
            <button className="primary" type="submit" disabled={busy}>
              <Calculator size={16} aria-hidden="true" />
              {busy ? "Tracing energy…" : "Calculate network losses"}
            </button>
          </div>
          <p>
            Enter 0% only when a zero loss has been assessed. Scenario inputs
            are treated as assumptions.
          </p>
          <Notice error>{error}</Notice>
        </form>
        <div
          className="atlas-card"
          ref={resultView}
          tabIndex={-1}
          role="region"
          aria-label="Network loss result"
        >
          <div className="atlas-section-heading">
            <h3>Network loss result</h3>
            {result && (
              <button
                className="atlas-button-action"
                data-tone="aqua"
                type="button"
                onClick={() =>
                  download(`atlas-network-loss-scenario-${date}.json`, result)
                }
              >
                <Download
                  className="atlas-tone-icon"
                  size={16}
                  aria-hidden="true"
                />
                Export loss breakdown
              </button>
            )}
          </div>
          {result ? (
            <>
              <Notice>
                Scenario assumptions · {result.assessment_date}. Use approved
                open-access settlement losses. Charge waivers and AT&amp;C
                targets cannot determine route losses.
              </Notice>
              <LossLedger result={result} collapseBreakdown />
            </>
          ) : (
            <p>
              Calculate a route to see delivered energy and deductions at each
              network stage.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
