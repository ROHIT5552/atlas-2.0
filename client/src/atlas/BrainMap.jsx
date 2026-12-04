import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUp,
  Download,
  ExternalLink,
  Search,
  BookOpen,
  Clock3,
  BadgePercent,
  Cable,
  ArrowLeftRight,
  Network,
  Scale,
  Files,
  GitBranch,
  ListTree,
  MapPin,
  Maximize2,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import { useReference } from "../services/useReference";
import { download } from "../services/atlas";
import { AssessmentDateField, Empty, Field, Loading, Notice } from "./Common";
import { fmt, label } from "./format";
import { pageHref } from "./routes";
import {
  MAP_POSITIONS,
  COVERAGE_COLUMNS,
  coverageCell,
  coverageSummary,
  matchingTopics,
  mapEdgePath,
} from "./brain-map-data";
import "./brain-map.css";

const ICONS = {
  "central-laws": Scale,
  regulations: Files,
  tariffs: BookOpen,
  tod: Clock3,
  incentives: BadgePercent,
  "open-access": Cable,
  settlement: ArrowLeftRight,
  losses: Network,
};

const COVERAGE_VISUALS = {
  tariff_category_families: { Icon: BookOpen, tone: "blue" },
  tod_profiles: { Icon: Clock3, tone: "aqua" },
  benefit_references: { Icon: BadgePercent, tone: "gold" },
  settlement_provisions: { Icon: ArrowLeftRight, tone: "lavender" },
  numeric_loss_rates: { Icon: Network, tone: "blue" },
  active_published_packages: { Icon: ShieldCheck, tone: "green" },
};
function readView() {
  const p = new URLSearchParams(location.search);
  return {
    topic: ICONS[p.get("map_topic")] ? p.get("map_topic") : "tariffs",
    panel: p.get("map_panel") === "coverage" ? "coverage" : "map",
    layout: p.get("map_layout") === "outline" ? "outline" : "diagram",
  };
}

function EvidenceLegend() {
  return (
    <div className="atlas-brain-legend" aria-label="Evidence legend">
      <span>
        <i className="reference" aria-hidden="true" />
        Research reference
      </span>
      <span>
        <i className="missing" aria-hidden="true" />
        Extract missing
      </span>
      <span>
        <i className="published" aria-hidden="true" />
        Published context available
      </span>
    </div>
  );
}

function TopicButton({ node, selected, matches, onSelect }) {
  const Icon = ICONS[node.id];
  const p = MAP_POSITIONS[node.id];
  return (
    <button
      type="button"
      className={`atlas-brain-node ${node.status} ${selected ? "selected" : ""} ${matches ? "" : "dimmed"}`}
      style={{ gridColumn: p.side === "left" ? 1 : 3, gridRow: p.row + 1 }}
      aria-pressed={selected}
      aria-controls="atlas-brain-inspector"
      onClick={() => onSelect(node.id)}
    >
      <span className="atlas-brain-node-title">
        <Icon size={18} aria-hidden="true" />
        <strong>{node.title}</strong>
      </span>
      <span className="atlas-brain-node-count">
        <b>{node.count ? fmt(node.count) : "—"}</b>{" "}
        {node.count ? node.metric : "Extract missing"}
      </span>
      <small>
        {node.published_package_count
          ? `${fmt(node.published_package_count)} published context(s)`
          : node.count
            ? "Research · review pending"
            : "Source review needed"}
      </small>
    </button>
  );
}

function CoverageMatrix({ data, selectedState, choose }) {
  const [search, setSearch] = useState("");
  const rows = data.coverage.filter((s) =>
    `${s.name} ${s.authority}`
      .toLowerCase()
      .includes(search.toLowerCase().trim()),
  );
  return (
    <section
      className="atlas-brain-coverage"
      aria-label="National evidence visualization"
    >
      <div className="atlas-section-heading">
        <h2>Evidence across India</h2>
        <span className="atlas-inline-stat" data-tone="blue">
          <MapPin size={15} className="atlas-tone-icon" aria-hidden="true" />
          <span>
            <strong>{fmt(data.coverage.length)}</strong> states &amp; Union
            Territories
          </span>
        </span>
      </div>
      <p>
        See where Atlas has recorded evidence. Counts describe extraction, not
        legal completeness. Click a cell to explore that state and topic.
      </p>
      <figure
        className="atlas-brain-bars"
        aria-label="Jurisdictions with recorded evidence by topic"
      >
        <figcaption>Jurisdictions with recorded evidence</figcaption>
        {coverageSummary(data.coverage).map((item) => {
          const { Icon, tone } = COVERAGE_VISUALS[item.key];
          return (
            <div
              className="atlas-brain-bar-row"
              key={item.key}
              data-tone={tone}
            >
              <span className="atlas-brain-bar-label">
                <Icon
                  size={15}
                  className="atlas-tone-icon"
                  aria-hidden="true"
                />
                {item.title}
              </span>
              <span className="atlas-brain-bar-track" aria-hidden="true">
                <i
                  style={{
                    width: `${item.total ? (item.jurisdictions / item.total) * 100 : 0}%`,
                  }}
                />
              </span>
              <strong>
                {fmt(item.jurisdictions)} / {fmt(item.total)}
              </strong>
            </div>
          );
        })}
      </figure>
      <div className="atlas-brain-matrix-controls">
        <Field name="Find a state or regulator in the matrix">
          <input
            type="search"
            maxLength={100}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Maharashtra, Kerala, MERC…"
          />
        </Field>
        <EvidenceLegend />
      </div>
      <p className="atlas-coverage-note">
        Tariff and ToD counts use {data.assessment_date}. Benefit and
        access/settlement counts include partial and historical references. A
        dash means evidence is missing; it never means a zero tariff or loss
        rate.
      </p>
      <div
        className="atlas-brain-matrix-wrap"
        tabIndex={0}
        role="region"
        aria-label="Scrollable state evidence matrix"
      >
        <table className="atlas-brain-matrix">
          <caption>Evidence by state and topic</caption>
          <thead>
            <tr>
              <th scope="col">State / UT</th>
              {COVERAGE_COLUMNS.map((column) => (
                <th scope="col" key={column.key}>
                  {column.title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.id}
                className={row.id === selectedState ? "current" : ""}
              >
                <th scope="row">
                  {row.name}
                  <small>{row.authority}</small>
                </th>
                {COVERAGE_COLUMNS.map((column) => {
                  const cell = coverageCell(row, column);
                  return (
                    <td key={column.key}>
                      <button
                        className={`atlas-brain-cell ${cell.status}`}
                        onClick={() => choose(row.id, column.topic)}
                        title={cell.text}
                        aria-label={`${row.name}, ${column.title}: ${cell.text}. Explore this topic.`}
                      >
                        {cell.count > 0 ? fmt(cell.count) : "—"}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && (
        <Empty>
          No state matches this search. Clear the search to see all
          jurisdictions.
        </Empty>
      )}
    </section>
  );
}

export default function BrainMap({
  context,
  bootstrap,
  onContextChange,
  navigate,
}) {
  const [view, setView] = useState(readView);
  const [search, setSearch] = useState("");
  const mapRef = useRef(null),
    inspectorRef = useRef(null),
    reveal = useRef(false);
  const { data, error, busy, retry } = useReference("/brain-map", {
    state_id: context.state_id,
    discom_id: context.discom_id,
    assessment_date: context.assessment_date,
  });
  useEffect(() => {
    const sync = () => setView(readView());
    addEventListener("popstate", sync);
    return () => removeEventListener("popstate", sync);
  }, []);
  useEffect(() => {
    if (data && view.panel === "map" && reveal.current) {
      reveal.current = false;
      inspectorRef.current?.scrollIntoView({
        block: "start",
        behavior: "instant",
      });
      inspectorRef.current?.focus({ preventScroll: true });
    }
  }, [data, view.topic, view.panel]);
  function updateView(fields) {
    const next = { ...view, ...fields };
    setView(next);
    const url = new URL(location.href);
    for (const key of ["topic", "panel", "layout"])
      url.searchParams.set(`map_${key}`, next[key]);
    history.replaceState({}, "", url);
  }
  function selectTopic(id) {
    reveal.current = true;
    updateView({ topic: id, panel: "map" });
    if (view.topic === id && view.panel === "map") {
      inspectorRef.current?.scrollIntoView({
        block: "start",
        behavior: "instant",
      });
      inspectorRef.current?.focus({ preventScroll: true });
      reveal.current = false;
    }
  }
  function showMap() {
    const canvas = mapRef.current?.querySelector(".atlas-brain-canvas");
    canvas?.scrollIntoView({ block: "start", behavior: "instant" });
    canvas?.focus({ preventScroll: true });
  }
  function chooseCell(stateId, topicId) {
    const next = {
      ...context,
      state_id: stateId,
      discom_id: "",
      consumer_category_id: "",
      voltage_level: "",
    };
    if (topicId === "coverage") {
      navigate("coverage", next);
      return;
    }
    reveal.current = true;
    updateView({ panel: "map", topic: topicId });
    onContextChange({ state_id: stateId, discom_id: "" });
  }
  function goToTopic(event, id) {
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    navigate(id);
  }
  const node = data?.nodes.find((n) => n.id === view.topic);
  const matches = data ? matchingTopics(data.nodes, search) : [];
  const stateName =
    bootstrap.states.find((s) => s.id === context.state_id)?.name ||
    "Choose a state";
  return (
    <div className="atlas-brain">
      <div
        className="atlas-brain-controls atlas-filter-card atlas-form-grid atlas-scope-grid"
        role="group"
        aria-label="Map filters"
      >
        <AssessmentDateField
          value={context.assessment_date}
          onChange={(assessment_date) => onContextChange({ assessment_date })}
        />
        <Field name="Map state / UT">
          <select
            value={context.state_id}
            onChange={(e) =>
              onContextChange({ state_id: e.target.value, discom_id: "" })
            }
          >
            {bootstrap.states.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
        <Field name="Map DISCOM">
          <select
            value={context.discom_id}
            onChange={(e) => onContextChange({ discom_id: e.target.value })}
          >
            <option value="">All recorded utilities in this state</option>
            {bootstrap.discoms
              .filter((d) => d.state_id === context.state_id)
              .map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name || d.id}
                </option>
              ))}
          </select>
        </Field>
      </div>
      <div className="atlas-brain-toolbar">
        <div
          className="atlas-brain-switch atlas-view-tabs"
          role="group"
          aria-label="Choose visualization"
        >
          <button
            aria-pressed={view.panel === "map"}
            onClick={() => updateView({ panel: "map" })}
          >
            <GitBranch size={16} aria-hidden="true" />
            Brain map
          </button>
          <button
            aria-pressed={view.panel === "coverage"}
            onClick={() => updateView({ panel: "coverage" })}
          >
            <MapPin size={16} aria-hidden="true" />
            State coverage
          </button>
        </div>
        <button
          className="atlas-button-action atlas-button-light"
          disabled={!data || busy || !!error}
          onClick={() =>
            download(
              `atlas-brain-map-${context.state_id}-${context.discom_id || "all-utilities"}-${context.assessment_date}.json`,
              data,
            )
          }
        >
          <Download size={16} aria-hidden="true" />
          Export map & evidence
        </button>
      </div>
      {error ? (
        <>
          <Notice error>{error}</Notice>
          {context.assessment_date && (
            <button
              className="atlas-button-action atlas-button-light"
              onClick={retry}
            >
              <RotateCcw size={15} aria-hidden="true" /> Retry map
            </button>
          )}
        </>
      ) : busy ? (
        <div className="atlas-brain-loading">
          <Loading label="Connecting Atlas’s evidence…" />
          <div aria-hidden="true" />
        </div>
      ) : (
        data && (
          <>
            {data.integrity_status !== "passed" && (
              <Notice error>
                The evidence library has integrity issues. Check Coverage & gaps
                before relying on any record.
              </Notice>
            )}
            {view.panel === "coverage" ? (
              <CoverageMatrix
                data={data}
                selectedState={context.state_id}
                choose={chooseCell}
              />
            ) : (
              <>
                <section
                  className="atlas-brain-explorer"
                  aria-label="Atlas topic brain map"
                  ref={mapRef}
                  tabIndex={-1}
                >
                  <div className="atlas-section-heading">
                    <div>
                      <h2>Explore connected topics</h2>
                      <p>
                        Select a branch to inspect its evidence and open the
                        library.
                      </p>
                    </div>
                    <div
                      className="atlas-brain-switch"
                      role="group"
                      aria-label="Map presentation"
                    >
                      <button
                        aria-pressed={view.layout === "diagram"}
                        onClick={() => updateView({ layout: "diagram" })}
                      >
                        <GitBranch size={15} aria-hidden="true" />
                        Diagram
                      </button>
                      <button
                        aria-pressed={view.layout === "outline"}
                        onClick={() => updateView({ layout: "outline" })}
                      >
                        <ListTree size={15} aria-hidden="true" />
                        Outline
                      </button>
                      <button onClick={showMap}>
                        <Maximize2 size={15} aria-hidden="true" /> View whole
                        map
                      </button>
                    </div>
                  </div>
                  <div className="atlas-brain-search">
                    <Search size={17} aria-hidden="true" />
                    <input
                      aria-label="Find a topic in the brain map"
                      type="search"
                      maxLength={100}
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Find tariffs, banking, losses…"
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && matches.length === 1)
                          selectTopic(matches[0]);
                      }}
                    />
                    <span role="status">
                      {search
                        ? `${fmt(matches.length)} matching topics`
                        : `${fmt(data.nodes.length)} connected topics`}
                    </span>
                  </div>
                  <div
                    className={`atlas-brain-canvas ${view.layout}`}
                    tabIndex={-1}
                    role="group"
                    aria-label={`Connected topics for ${stateName}`}
                  >
                    <svg
                      viewBox="0 0 1000 520"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                      className="atlas-brain-edges"
                    >
                      {data.edges.map((edge) => (
                        <path
                          key={`${edge.source}:${edge.target}`}
                          d={mapEdgePath(edge)}
                          className={
                            edge.source === view.topic ||
                            edge.target === view.topic
                              ? "active"
                              : ""
                          }
                        />
                      ))}
                    </svg>
                    <div className="atlas-brain-hub">
                      <span className="atlas-brain-hub-mark">
                        <GitBranch size={21} aria-hidden="true" />
                      </span>
                      <strong>{stateName}</strong>
                      <span>
                        {data.discom?.id.toUpperCase() ||
                          "All recorded utilities"}
                      </span>
                      <small>
                        {fmt(data.summary.active_published_packages)} published
                        contexts
                      </small>
                    </div>
                    {data.nodes.map((n) => (
                      <TopicButton
                        key={n.id}
                        node={n}
                        selected={n.id === view.topic}
                        matches={matches.includes(n.id)}
                        onSelect={selectTopic}
                      />
                    ))}
                  </div>
                  <div className="atlas-brain-map-caption">
                    <EvidenceLegend />
                    <span>Tab between topics; Enter opens details.</span>
                  </div>
                  <p className="atlas-brain-scope-note">
                    Connections show related research tasks. They do not
                    establish legal applicability. Research remains pending
                    independent review.
                  </p>
                </section>
                {node && (
                  <section
                    id="atlas-brain-inspector"
                    ref={inspectorRef}
                    tabIndex={-1}
                    className="atlas-brain-inspector"
                    aria-labelledby="atlas-brain-topic-title"
                  >
                    <div className="atlas-section-heading">
                      <div>
                        <h2 id="atlas-brain-topic-title">{node.title}</h2>
                        <p>{node.summary}</p>
                      </div>
                      <button
                        className="atlas-button-action atlas-button-light"
                        onClick={showMap}
                      >
                        <ArrowUp size={15} aria-hidden="true" />
                        Back to map
                      </button>
                    </div>
                    <div className="atlas-brain-inspector-meta">
                      <strong>
                        {node.count
                          ? `${fmt(node.count)} ${node.metric}`
                          : "Extract not available"}
                      </strong>
                      <span>{node.scope}</span>
                      <span>
                        Source check:{" "}
                        {node.checked_on || "Package-specific evidence"}
                      </span>
                    </div>
                    <div className="atlas-brain-inspector-columns">
                      <div>
                        <h3>What still needs checking</h3>
                        <ul>
                          {node.gaps.map((gap) => (
                            <li key={gap}>{gap}</li>
                          ))}
                        </ul>
                        {node.published_package_count > 0 && (
                          <Notice>
                            {fmt(node.published_package_count)} published
                            context(s) exist. Confirm the exact category,
                            voltage, route and scope in the workspace.
                          </Notice>
                        )}
                        <a
                          className="atlas-brain-open primary atlas-button-action"
                          href={pageHref(node.id, context, location.search)}
                          onClick={(e) => goToTopic(e, node.id)}
                        >
                          Open {node.title.toLowerCase()}
                          <ArrowRight size={16} aria-hidden="true" />
                        </a>
                        {node.related.length > 0 && (
                          <div className="atlas-brain-related">
                            <h3>Related topics</h3>
                            {node.related.map((id) => (
                              <button key={id} onClick={() => selectTopic(id)}>
                                {data.nodes.find((n) => n.id === id)?.title}
                                <ArrowRight size={13} aria-hidden="true" />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      <div>
                        <h3>Recorded evidence</h3>
                        {!node.records.length ? (
                          <Empty>
                            No structured extract is recorded for this
                            selection. Use the library to inspect source leads
                            and the available scenario tools.
                          </Empty>
                        ) : (
                          <ul
                            className="atlas-brain-records"
                            tabIndex={0}
                            aria-label="Scrollable evidence preview"
                          >
                            {node.records.map((r) => (
                              <li key={r.id}>
                                <strong>{r.title}</strong>
                                <p>{r.detail}</p>
                                {r.status && <small>{label(r.status)}</small>}
                                {r.effective_from && (
                                  <small>
                                    {r.effective_from} →{" "}
                                    {r.effective_until || "End not established"}
                                  </small>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                        {node.count > node.records.length && (
                          <p className="atlas-coverage-note">
                            Showing {fmt(node.records.length)} preview records.
                            Open the library for the full selection.
                          </p>
                        )}
                        <details className="atlas-details">
                          <summary>
                            {fmt(node.sources.length)} linked official sources
                          </summary>
                          {node.sources.length ? (
                            <ul className="atlas-brain-sources">
                              {node.sources.map((s, i) => (
                                <li key={`${s.url}:${i}`}>
                                  <a
                                    href={s.url}
                                    target="_blank"
                                    rel="noreferrer"
                                  >
                                    {s.title}
                                    <ExternalLink
                                      size={12}
                                      aria-hidden="true"
                                    />
                                  </a>
                                  <small>
                                    {s.page ? `Page ${s.page} · ` : ""}
                                    {s.clause ||
                                      "Register or document reference"}
                                  </small>
                                  <small>
                                    Checked{" "}
                                    {s.checked_on || "date not recorded"}
                                  </small>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p>
                              No source-backed numeric extract is recorded for
                              this selection.
                            </p>
                          )}
                        </details>
                      </div>
                    </div>
                  </section>
                )}
              </>
            )}
            <details className="atlas-details atlas-brain-notes">
              <summary>How to read the map and its dates</summary>
              {data.warnings.map((w) => (
                <p key={w}>{w}</p>
              ))}
              <p>
                Recorded utilities are an incomplete discovery directory. State
                and central references do not confirm a particular utility’s
                participation. Generated examples and user scenario assumptions
                are excluded.
              </p>
              <ul>
                {data.snapshots.map((s) => (
                  <li key={s.id}>
                    {label(s.id)} · checked {s.checked_on}
                    {s.assessment_after_snapshot
                      ? " · later changes need review"
                      : ""}
                  </li>
                ))}
              </ul>
            </details>
          </>
        )
      )}
    </div>
  );
}
