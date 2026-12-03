import { useEffect } from "react";
import {
  ArrowRight,
  ChevronRight,
  Factory,
  Network,
  Zap,
  Clock3,
  ArrowLeftRight,
} from "lucide-react";
import { pageHref } from "./routes";
import { fmt, label } from "./format";
import "./infographics.css";

function SubjectLink({ page, context, navigate, children, className }) {
  return (
    <a
      className={className}
      href={pageHref(page, context, window.location.search)}
      onClick={(event) => {
        if (
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        event.preventDefault();
        navigate(page);
      }}
    >
      {children}
    </a>
  );
}

function revealSection(id) {
  const target = document.getElementById(id);
  if (!target) return;
  if (target.tagName === "DETAILS") target.open = true;
  target.scrollIntoView({ block: "start", behavior: "instant" });
  const focus =
    target.tagName === "DETAILS" ? target.querySelector("summary") : target;
  focus?.focus({ preventScroll: true });
}

function sectionClick(event, id) {
  if (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  event.preventDefault();
  const url = new URL(window.location.href);
  url.hash = id;
  history.replaceState(history.state, "", url);
  revealSection(id);
}

export function SectionNav({ items, label: navLabel = "On this page" }) {
  const ids = items.map((item) => item.id).join(",");
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (ids.split(",").includes(id)) revealSection(id);
  }, [ids]);
  return (
    <nav className="atlas-section-nav" aria-label={navLabel}>
      <span>{navLabel}</span>
      {items.map(({ id, name }) => (
        <a
          key={id}
          href={`#${id}`}
          onClick={(event) => sectionClick(event, id)}
        >
          {name}
        </a>
      ))}
    </nav>
  );
}

export function AccessFlow({ context, navigate }) {
  return (
    <figure className="atlas-access-flow" aria-label="Open-access energy route">
      <figcaption>
        <h3>From source to settlement</h3>
        <span>Explore the parts of an open-access assessment</span>
      </figcaption>
      <div className="atlas-power-route">
        <div>
          <Zap aria-hidden="true" />
          <strong>Power source</strong>
          <span>Generation & procurement</span>
        </div>
        <ArrowRight className="atlas-route-arrow" aria-hidden="true" />
        <div>
          <Network aria-hidden="true" />
          <strong>Network route</strong>
          <span>Transmission / distribution</span>
        </div>
        <ArrowRight className="atlas-route-arrow" aria-hidden="true" />
        <div>
          <Factory aria-hidden="true" />
          <strong>Consumer connection</strong>
          <span>Tariff category & metering</span>
        </div>
      </div>
      <div className="atlas-route-topics">
        <SubjectLink page="losses" context={context} navigate={navigate}>
          <Network aria-hidden="true" />
          <span>
            Account for losses<small>Injected → delivered energy</small>
          </span>
          <ChevronRight aria-hidden="true" />
        </SubjectLink>
        <SubjectLink page="tod" context={context} navigate={navigate}>
          <Clock3 aria-hidden="true" />
          <span>
            Match time bands<small>Surcharges & rebates</small>
          </span>
          <ChevronRight aria-hidden="true" />
        </SubjectLink>
        <SubjectLink page="settlement" context={context} navigate={navigate}>
          <ArrowLeftRight aria-hidden="true" />
          <span>
            Settle energy<small>Direct use, banking & grid</small>
          </span>
          <ChevronRight aria-hidden="true" />
        </SubjectLink>
      </div>
      <p>
        Conceptual route. Network use, eligibility and settlement depend on the
        selected state, licensee and connection.
      </p>
    </figure>
  );
}

export function EvidenceOverview({ checks }) {
  const read = checks.filter(
    (check) => check.status === "selected_clauses_only",
  ).length;
  return (
    <div className="atlas-evidence-overview">
      <div className="atlas-evidence-copy">
        <strong>Evidence for this state</strong>
        <a
          href="#oa-checks"
          onClick={(event) => sectionClick(event, "oa-checks")}
        >
          Inspect {checks.length} checks{" "}
          <ChevronRight size={15} aria-hidden="true" />
        </a>
      </div>
      <div className="atlas-evidence-track" aria-hidden="true">
        {checks.map((check) => (
          <span
            key={check.id}
            className={
              check.status === "selected_clauses_only"
                ? "has-clauses"
                : "needs-extraction"
            }
          />
        ))}
      </div>
      <div className="atlas-chart-legend">
        <span>
          <i className="has-clauses" />
          {read} with selected clauses
        </span>
        <span>
          <i className="needs-extraction" />
          {checks.length - read} awaiting extraction
        </span>
        <span>Independent review pending</span>
      </div>
    </div>
  );
}

export function SettlementFlow() {
  return (
    <figure className="atlas-settlement-flow">
      <figcaption>
        <h3>Where delivered energy goes</h3>
      </figcaption>
      <div className="atlas-settlement-path">
        <strong>Delivered energy</strong>
        <ArrowRight aria-hidden="true" />
        <div>
          <strong>Direct use</strong>
          <span>Matched with load in the same block</span>
        </div>
      </div>
      <div className="atlas-settlement-branches">
        <div>
          <span>Surplus</span>
          <ArrowRight aria-hidden="true" />
          <strong>Bank or unbanked surplus</strong>
        </div>
        <div>
          <span>Shortfall</span>
          <ArrowRight aria-hidden="true" />
          <strong>Eligible bank drawal, then grid</strong>
        </div>
      </div>
      <p>
        Banking, deductions and expiry follow your explicit scenario
        assumptions. No state policy is applied automatically.
      </p>
    </figure>
  );
}

export function LoadBalance({ totals }) {
  const parts = [
    { key: "direct_kwh", name: "Direct use", tone: "direct" },
    { key: "bank_withdrawal_kwh", name: "Bank withdrawal", tone: "bank" },
    { key: "grid_kwh", name: "Grid supply", tone: "grid" },
  ];
  return (
    <figure className="atlas-load-balance">
      <figcaption>
        <h3>How the load is met</h3>
        <strong>{fmt(totals.load_kwh)} kWh load</strong>
      </figcaption>
      <div className="atlas-balance-bar" aria-hidden="true">
        {parts.map((part) => (
          <span
            key={part.key}
            className={part.tone}
            style={{
              width: `${totals.load_kwh > 0 ? (totals[part.key] / totals.load_kwh) * 100 : 0}%`,
            }}
          />
        ))}
      </div>
      <div className="atlas-chart-legend">
        {parts.map((part) => (
          <span key={part.key}>
            <i className={part.tone} />
            {part.name} <strong>{fmt(totals[part.key])} kWh</strong>
          </span>
        ))}
      </div>
      <p>
        Banking charge: {fmt(totals.bank_charge_kwh)} kWh · Closing bank:{" "}
        {fmt(totals.closing_bank_kwh)} kWh · Expired: {fmt(totals.expired_kwh)}{" "}
        kWh
      </p>
    </figure>
  );
}

export function LossWaterfall({ result }) {
  const max = result.injection_kwh;
  return (
    <figure className="atlas-loss-waterfall">
      <figcaption>
        <h3>Energy remaining at each stage</h3>
        <span>All bars use the injected energy as their scale</span>
      </figcaption>
      <ol>
        <li>
          <div>
            <strong>Injected energy</strong>
            <span>{fmt(max)} kWh</span>
          </div>
          <div className="atlas-waterfall-track" aria-hidden="true">
            <span
              className="retained"
              style={{ width: max > 0 ? "100%" : "0%" }}
            />
          </div>
        </li>
        {result.stages.map((stage, i) => (
          <li key={stage.component_id || i}>
            <div>
              <strong>
                {stage.network === "ists"
                  ? "Inter-state transmission (ISTS)"
                  : label(stage.name || stage.network)}
              </strong>
              <span>
                {fmt(stage.output_kwh)} kWh{" "}
                <small>−{fmt(stage.loss_kwh)} kWh at this stage</small>
              </span>
            </div>
            <div className="atlas-waterfall-track" aria-hidden="true">
              <span
                className="retained"
                style={{
                  width: `${max > 0 ? (stage.output_kwh / max) * 100 : 0}%`,
                }}
              />
              <span
                className="deducted"
                style={{
                  width: `${max > 0 ? (stage.loss_kwh / max) * 100 : 0}%`,
                }}
              />
            </div>
          </li>
        ))}
      </ol>
      <div className="atlas-chart-legend">
        <span>
          <i className="retained" />
          Energy remaining
        </span>
        <span>
          <i className="deducted" />
          Deduction at this stage
        </span>
      </div>
    </figure>
  );
}
