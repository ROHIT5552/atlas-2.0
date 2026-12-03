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

function JurisdictionMap({ states, utilityCounts, selectedId, onSelect }) {
  const [focusId, setFocusId] = useState("");
  const statesById = new Map(states.map((state) => [state.id, state]));
  const mapStateIds = states
    .filter((state) => regions.some((region) => region.id === state.id))
    .map((state) => state.id);
  const tabId =
    focusId || (mapStateIds.includes(selectedId) ? selectedId : mapStateIds[0]);
  const selectedRegion = regions.find((region) => region.id === selectedId);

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
    <svg
      className="atlas-map-geometry"
      viewBox="0 12 520 575"
      role="group"
      aria-label="India state and union territory map"
      aria-describedby="atlas-map-keys"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocusId("");
      }}
    >
      <desc id="atlas-map-keys">
        Use the arrow keys to move between jurisdictions and Enter or Space to
        select.
      </desc>
      {regions.map((region) => {
        const state = statesById.get(region.id);
        const name = state?.name ?? region.name;
        const hasUtility = utilityCounts.has(region.id);
        const selected = selectedId === region.id;
        return (
          <path
            key={region.id}
            data-state-id={region.id}
            d={region.d}
            className={`atlas-map-region${hasUtility ? " has-utilities" : ""}${selected ? " is-selected" : ""}`}
            role={state ? "button" : undefined}
            tabIndex={state ? (tabId === region.id ? 0 : -1) : undefined}
            aria-label={state ? name : undefined}
            aria-pressed={state ? selected : undefined}
            aria-hidden={state ? undefined : true}
            onFocus={state ? () => setFocusId(region.id) : undefined}
            onClick={state ? () => onSelect(region.id) : undefined}
            onKeyDown={state ? (event) => keyDown(event, region.id) : undefined}
          >
            <title>
              {name}
              {hasUtility
                ? " · Recorded licensees"
                : " · In the state directory"}
            </title>
          </path>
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
            Choose a state or union territory to jump to its tariff and
            regulatory references.
          </p>
        </div>
        <span className="atlas-map-total">
          {utilityCounts.size} of {states.length} with recorded licensees
        </span>
      </div>
      <div className="atlas-map-layout">
        <div className="atlas-map-figure">
          <div className="atlas-map-canvas">
            <JurisdictionMap
              states={states}
              utilityCounts={utilityCounts}
              selectedId={context.state_id}
              onSelect={selectState}
            />
          </div>
          <ul className="atlas-map-legend" aria-label="Coverage legend">
            <li>
              <i className="has-utilities" aria-hidden="true" />
              Recorded licensees
            </li>
            <li>
              <i aria-hidden="true" />
              Directory only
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
