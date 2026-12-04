import { useEffect, useRef, useState } from "react";
import { ArrowRight, FileText, MapPin, Network, Zap } from "lucide-react";
import { fmt } from "./format";
import { indiaStateMap } from "./india-state-map";
import { pageHref } from "./routes";
import "./atlas-map.css";

const DIRECTORY_IDS = {
  "andaman-and-nicobar": "andaman-nicobar",
  "dadra-and-nagar-haveli-and-daman-and-diu": "dadra-nagar-haveli-daman-diu",
  "jammu-and-kashmir": "jammu-kashmir",
};

const regions = indiaStateMap.map((region) => ({
  ...region,
  id: DIRECTORY_IDS[region.id] ?? region.id,
}));

const shortcuts = [
  { page: "tariffs", label: "Browse tariffs", Icon: Zap },
  { page: "regulations", label: "Read state regulations", Icon: FileText },
  { page: "open-access", label: "Check open access", Icon: Network },
];

function coverageStatus(entry) {
  if (!entry) return "Coverage unavailable";
  return entry.in_example_catalogue ? "Covered" : "Not covered";
}

function JurisdictionMap({
  states,
  catalogue,
  utilityCounts,
  selectedId,
  onSelect,
}) {
  const canvas = useRef(null);
  const [focusId, setFocusId] = useState("");
  const [tooltip, setTooltip] = useState(null);
  const statesById = new Map(states.map((state) => [state.id, state]));
  const mapStateIds = states
    .filter((state) => regions.some((region) => region.id === state.id))
    .map((state) => state.id);
  const tabId =
    focusId || (mapStateIds.includes(selectedId) ? selectedId : mapStateIds[0]);
  const selectedRegion = regions.find((region) => region.id === selectedId);
  const tooltipEntry = catalogue.get(tooltip?.id);
  const tooltipName = statesById.get(tooltip?.id)?.name;

  function placeTooltip(id, x, y) {
    const bounds = canvas.current?.getBoundingClientRect();
    if (bounds) setTooltip({ id, x: x - bounds.left, y: y - bounds.top });
  }

  function showPointerTooltip(event, id) {
    if (event.pointerType !== "touch" || event.type === "pointerdown") {
      placeTooltip(id, event.clientX, event.clientY);
    }
  }

  function keyDown(event, id) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(id);
      return;
    }
    const step = {
      ArrowUp: -1,
      ArrowLeft: -1,
      ArrowDown: 1,
      ArrowRight: 1,
    }[event.key];
    if (!step) return;
    event.preventDefault();
    const next =
      (mapStateIds.indexOf(id) + step + mapStateIds.length) %
      mapStateIds.length;
    event.currentTarget.ownerSVGElement
      ?.querySelector(`[data-state-id="${mapStateIds[next]}"]`)
      ?.focus();
  }

  return (
    <div className="atlas-map-canvas" ref={canvas}>
      <svg
        className="atlas-map-geometry"
        viewBox="0 12 520 575"
        role="group"
        aria-label="India map. Highlighted states are covered by the example tariff catalogue."
        aria-describedby="atlas-map-keys"
        onKeyDown={(event) => {
          if (event.key === "Escape") setTooltip(null);
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            setFocusId("");
            setTooltip(null);
          }
        }}
      >
        <desc id="atlas-map-keys">
          Use the arrow keys to move between jurisdictions and Enter or Space to
          select.
        </desc>
        {regions.map((region) => {
          const { id } = region;
          const state = statesById.get(id);
          const entry = catalogue.get(id);
          const selected = selectedId === id;
          const showingTooltip = tooltip?.id === id;
          return (
            <path
              key={id}
              data-state-id={id}
              d={region.d}
              className={`atlas-map-region${entry?.in_example_catalogue ? " is-covered" : ""}${selected ? " is-selected" : ""}`}
              role={state ? "button" : undefined}
              tabIndex={state ? (tabId === id ? 0 : -1) : undefined}
              aria-label={state?.name}
              aria-pressed={state ? selected : undefined}
              aria-hidden={state ? undefined : true}
              aria-describedby={
                showingTooltip ? "atlas-map-tooltip-detail" : undefined
              }
              aria-description={
                showingTooltip
                  ? undefined
                  : `${coverageStatus(entry)} in the example tariff catalogue`
              }
              onFocus={
                state
                  ? (event) => {
                      setFocusId(id);
                      const bounds =
                        event.currentTarget.getBoundingClientRect();
                      placeTooltip(
                        id,
                        bounds.left + bounds.width / 2,
                        bounds.top + bounds.height / 2,
                      );
                    }
                  : undefined
              }
              onPointerEnter={
                state ? (event) => showPointerTooltip(event, id) : undefined
              }
              onPointerMove={
                state ? (event) => showPointerTooltip(event, id) : undefined
              }
              onPointerDown={
                state
                  ? (event) => {
                      if (event.pointerType === "touch")
                        showPointerTooltip(event, id);
                    }
                  : undefined
              }
              onPointerLeave={(event) => {
                if (event.pointerType !== "touch") setTooltip(null);
              }}
              onClick={state ? () => onSelect(id) : undefined}
              onKeyDown={state ? (event) => keyDown(event, id) : undefined}
            />
          );
        })}
        {selectedRegion && (
          <path
            d={selectedRegion.d}
            className="atlas-map-selection-outline"
            aria-hidden="true"
          />
        )}
      </svg>
      {tooltipName && (
        <div
          role="tooltip"
          className={`atlas-map-tooltip${tooltip.y < 106 ? " is-below" : ""}`}
          style={{
            "--tooltip-x": `${tooltip.x}px`,
            "--tooltip-y": `${tooltip.y}px`,
          }}
        >
          <strong>{tooltipName}</strong>
          <div id="atlas-map-tooltip-detail">
            <span
              className={tooltipEntry?.in_example_catalogue ? "is-covered" : ""}
            >
              {coverageStatus(tooltipEntry)}
            </span>
            <small>
              {tooltipEntry &&
                `${fmt(tooltipEntry.example_tariffs)} example tariffs · `}
              {fmt(utilityCounts.get(tooltip.id) ?? 0)} recorded licensees
            </small>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AtlasMap({
  bootstrap,
  context,
  onContextChange,
  navigate,
  coverage,
}) {
  const section = useRef(null);
  useEffect(() => {
    if (location.hash !== "#india-coverage") return;
    section.current?.scrollIntoView({ block: "start" });
    section.current?.focus({ preventScroll: true });
  }, []);
  const states = [...bootstrap.states].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const catalogue = new Map(
    (bootstrap.coverage?.state_coverage ?? []).map((entry) => [
      entry.id,
      entry,
    ]),
  );
  const coveredStates = states.filter(
    (state) => catalogue.get(state.id)?.in_example_catalogue,
  ).length;
  const stateIds = new Set(states.map((state) => state.id));
  const utilityCounts = new Map();
  for (const utility of bootstrap.discoms) {
    if (stateIds.has(utility.state_id)) {
      utilityCounts.set(
        utility.state_id,
        (utilityCounts.get(utility.state_id) ?? 0) + 1,
      );
    }
  }
  const selected = states.find((state) => state.id === context.state_id);
  const selectedCoverage = coverage?.find((row) => row.id === selected?.id);
  const utilities = bootstrap.discoms
    .filter((utility) => utility.state_id === context.state_id)
    .sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id));

  function selectState(id) {
    if (id !== context.state_id)
      onContextChange({ state_id: id, discom_id: "" });
  }

  return (
    <section
      id="india-coverage"
      ref={section}
      tabIndex={-1}
      className="atlas-map"
      aria-labelledby="india-coverage-heading"
    >
      <div className="atlas-map-heading">
        <div>
          <h2 id="india-coverage-heading">
            <MapPin size={21} aria-hidden="true" />
            India coverage map
          </h2>
          <p>
            Hover or tap a jurisdiction to see its example tariff coverage.
            Select it to open the available references.
          </p>
        </div>
        <span className="atlas-map-total">
          {catalogue.size
            ? `${coveredStates} / ${states.length} covered`
            : "Coverage unavailable"}
        </span>
      </div>
      <div className="atlas-map-layout">
        <div className="atlas-map-figure">
          <JurisdictionMap
            states={states}
            catalogue={catalogue}
            utilityCounts={utilityCounts}
            selectedId={context.state_id}
            onSelect={selectState}
          />
          <ul className="atlas-map-legend" aria-label="Coverage legend">
            <li>
              <i className="is-covered" aria-hidden="true" />
              Covered
            </li>
            <li>
              <i aria-hidden="true" />
              Not covered
            </li>
            <li>
              <i className="is-selected" aria-hidden="true" />
              Selected
            </li>
          </ul>
        </div>
        <div className="atlas-map-panel">
          <div className="atlas-map-controls">
            <label>
              <span>State or union territory</span>
              <select
                value={selected?.id ?? ""}
                onChange={(event) => selectState(event.target.value)}
              >
                {!selected && (
                  <option value="" disabled>
                    Choose a jurisdiction
                  </option>
                )}
                {states.map((state) => (
                  <option key={state.id} value={state.id}>
                    {state.name}
                  </option>
                ))}
              </select>
            </label>
            {utilities.length > 0 && (
              <label>
                <span>Distribution licensee</span>
                <select
                  value={context.discom_id}
                  onChange={(event) =>
                    onContextChange({ discom_id: event.target.value })
                  }
                >
                  <option value="">All recorded licensees</option>
                  {utilities.map((utility) => (
                    <option key={utility.id} value={utility.id}>
                      {utility.name || utility.id}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {selected && (
            <div className="atlas-map-profile">
              <h3>{selected.name}</h3>
              {selected.authority && <p>{selected.authority}</p>}
              <dl className="atlas-map-stats">
                {catalogue.has(selected.id) && (
                  <div>
                    <dt>Example tariffs</dt>
                    <dd>{fmt(catalogue.get(selected.id).example_tariffs)}</dd>
                  </div>
                )}
                <div>
                  <dt>Recorded licensees</dt>
                  <dd>{fmt(utilities.length)}</dd>
                </div>
                {selectedCoverage && (
                  <div>
                    <dt>Active published rule sets</dt>
                    <dd>{fmt(selectedCoverage.active_published_packages)}</dd>
                  </div>
                )}
              </dl>
              <nav
                className="atlas-map-links"
                aria-label={`Library shortcuts for ${selected.name}`}
              >
                {shortcuts.map(({ page, label, Icon }) => (
                  <a
                    key={page}
                    href={pageHref(page, context, location.search)}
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
                      navigate(page);
                    }}
                  >
                    <Icon size={16} aria-hidden="true" />
                    {label}
                    <ArrowRight size={15} aria-hidden="true" />
                  </a>
                ))}
              </nav>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
