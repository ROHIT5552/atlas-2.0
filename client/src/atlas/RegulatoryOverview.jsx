import { useRef, useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  CalendarDays,
  ClipboardCheck,
  FileSearch,
  MapPin,
  CheckCircle2,
  CircleDashed,
  Download,
  ExternalLink,
  FileCheck2,
  GitBranch,
  ShieldCheck,
} from "lucide-react";
import { useReference } from "../services/useReference";
import { download } from "../services/atlas";
import { Empty, Field, Notice } from "./Common";
import AtlasMap from "./AtlasMap";
import { fmt, label } from "./format";
import { coverageSummary } from "./brain-map-data";
import { pageHref } from "./routes";
import "./regulatory-overview.css";

function JumpLink({
  page,
  context,
  navigate,
  children,
  className = "",
  viewParams = {},
}) {
  const search = new URLSearchParams(location.search);
  for (const [key, value] of Object.entries(viewParams)) search.set(key, value);
  return (
    <a
      className={className}
      href={pageHref(page, context, search.toString())}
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
        navigate(page, context, viewParams);
      }}
    >
      {children}
      <ArrowRight size={15} aria-hidden="true" />
    </a>
  );
}

function ReviewStatus({ reviewed = false, missing = false, children }) {
  return (
    <span
      className={`atlas-reg-status ${reviewed ? "reviewed" : missing ? "missing" : "pending"}`}
    >
      {reviewed ? (
        <CheckCircle2 size={14} aria-hidden="true" />
      ) : (
        <CircleDashed size={14} aria-hidden="true" />
      )}
      {children}
    </span>
  );
}

function OverviewLoading() {
  return (
    <div className="atlas-reg-loading" role="status">
      <p>Reading the evidence register…</p>
      <div aria-hidden="true" />
      <div aria-hidden="true" />
      <div aria-hidden="true" />
    </div>
  );
}

function ReadError({ error, retry }) {
  return (
    <>
      <Notice error>{error}</Notice>
      <button onClick={retry}>Retry regulatory overview</button>
    </>
  );
}

function SelectionControls({ context, bootstrap, onContextChange }) {
  const today = () =>
    onContextChange({
      assessment_date: new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date()),
    });
  return (
    <div
      className="atlas-reg-context"
      role="group"
      aria-label="Library selection"
    >
      <Field name="State / Union Territory">
        <select
          value={context.state_id}
          onChange={(event) =>
            onContextChange({ state_id: event.target.value, discom_id: "" })
          }
        >
          {bootstrap.states.map((state) => (
            <option key={state.id} value={state.id}>
              {state.name}
            </option>
          ))}
        </select>
      </Field>
      <Field name="Distribution licensee">
        <select
          value={context.discom_id}
          onChange={(event) =>
            onContextChange({ discom_id: event.target.value })
          }
        >
          <option value="">All recorded utilities in this state</option>
          {bootstrap.discoms
            .filter((utility) => utility.state_id === context.state_id)
            .map((utility) => (
              <option key={utility.id} value={utility.id}>
                {utility.name || utility.id}
              </option>
            ))}
        </select>
      </Field>
      <div className="atlas-reg-date">
        <Field name="Assessment date">
          <input
            type="date"
            required
            value={context.assessment_date}
            onChange={(event) =>
              onContextChange({ assessment_date: event.target.value })
            }
          />
        </Field>
        <button type="button" className="link" onClick={today}>
          Use today’s date
        </button>
      </div>
    </div>
  );
}

function InstrumentWatchlist({ data, expanded = false }) {
  const [kind, setKind] = useState("recorded");
  const watchlist = data.instrument_watchlist;
  const records = watchlist[kind];
  return (
    <section
      className="atlas-reg-section"
      aria-label="Dated central instruments"
    >
      <div className="atlas-reg-section-heading">
        <h2>Dated central instruments</h2>
        <a
          href={pageHref("central-laws", data.scope.selection, location.search)}
        >
          Full central-law register <ArrowRight size={15} aria-hidden="true" />
        </a>
      </div>
      <p className="atlas-reg-muted">
        Research checked {watchlist.checked_on}. This is a dated reference
        register; continuous change detection is not connected.
      </p>
      <div
        className="atlas-reg-tabs"
        role="group"
        aria-label="Instrument status"
      >
        <button
          aria-pressed={kind === "recorded"}
          onClick={() => setKind("recorded")}
        >
          Recorded instruments <span>{watchlist.recorded.length}</span>
        </button>
        <button
          aria-pressed={kind === "drafts"}
          onClick={() => setKind("drafts")}
        >
          Draft proposals <span>{watchlist.drafts.length}</span>
        </button>
      </div>
      {kind === "drafts" && (
        <p className="atlas-reg-caution">
          Draft proposals do not establish operative rules. Date-unconfirmed
          proposals remain discovery leads; their historical timing requires
          review.
        </p>
      )}
      <ol className="atlas-reg-timeline">
        {(expanded ? records : records.slice(0, 4)).map((record) => (
          <li key={record.id}>
            <time dateTime={record.notification_date || undefined}>
              {record.notification_date || "Date unconfirmed"}
            </time>
            <div>
              <a href={record.sources[0]?.url} target="_blank" rel="noreferrer">
                {record.title}
                <ExternalLink size={13} aria-hidden="true" />
              </a>
              <p>
                {expanded
                  ? record.summary
                  : `Recorded commencement: ${record.effective_from || "requires review"}`}
              </p>
              <div className="atlas-reg-instrument-status">
                <ReviewStatus>Pending independent review</ReviewStatus>
                <span>
                  {kind === "drafts"
                    ? "Draft proposal"
                    : label(record.legal_status)}
                  {record.date_relation === "later_commencement"
                    ? " · future commencement"
                    : ""}
                </span>
              </div>
              {expanded && (
                <small>
                  Commencement: {record.effective_from || "requires review"} ·{" "}
                  {record.sources[0]?.page
                    ? `Page ${record.sources[0].page} · `
                    : ""}
                  {record.sources[0]?.clause || "Locator needs review"}
                </small>
              )}
            </div>
          </li>
        ))}
      </ol>
      {!records.length && (
        <Empty>
          No dated {kind === "drafts" ? "draft proposals" : "instruments"} are
          recorded on or before this assessment date.
        </Empty>
      )}
      {!expanded && records.length > 4 && (
        <small>
          Showing 4 of {records.length} dated references. The full register
          includes undated and historical references.
        </small>
      )}
    </section>
  );
}

function PublicationActivity({ data }) {
  return (
    <section className="atlas-reg-section" aria-label="Publication activity">
      <h2>Recorded publication activity</h2>
      <p className="atlas-reg-muted">
        Rule-set workflow events from the current register. These are not a
        nationwide legal-change feed.
      </p>
      {data.activity.length ? (
        <ol className="atlas-reg-timeline">
          {data.activity.slice(0, 20).map((event) => (
            <li key={event.id}>
              <time dateTime={event.at}>{event.at.slice(0, 10)}</time>
              <div>
                <strong>
                  {label(event.type.replace("package.", "Rule set "))}
                </strong>
                <small>{event.version}</small>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <Empty>
          No publication events have been recorded. Reviewed versions will
          appear here when the evidence workflow is completed.
        </Empty>
      )}
    </section>
  );
}

export function ChangeRegister({ context }) {
  const { data, error, busy, retry } = useReference("/regulatory-overview", {
    state_id: context.state_id,
    discom_id: context.discom_id,
    assessment_date: context.assessment_date,
  });
  return (
    <div className="atlas-reg-overview">
      <p className="atlas-reg-scope">
        Reference cut-off: {context.assessment_date}. Publication activity shows
        current register events.
      </p>
      {error ? (
        <ReadError error={error} retry={retry} />
      ) : busy ? (
        <OverviewLoading />
      ) : (
        <>
          <InstrumentWatchlist data={data} expanded />
          <PublicationActivity data={data} />
        </>
      )}
    </div>
  );
}

function OverviewMetric({
  label,
  value,
  total,
  detail,
  icon: Icon,
  tone,
  onClick,
  disabled,
}) {
  return (
    <button
      className="atlas-reg-metric"
      data-tone={tone}
      onClick={onClick}
      disabled={disabled}
    >
      <span className="atlas-reg-metric-label">
        {label}
        <Icon size={16} aria-hidden="true" />
      </span>
      <strong>
        {fmt(value)}
        {total !== undefined && <em> / {fmt(total)}</em>}
      </strong>
      <small>{detail}</small>
    </button>
  );
}

export default function RegulatoryOverview({
  context,
  bootstrap,
  onContextChange,
  navigate,
}) {
  const { data, previousData, error, busy, retry } = useReference(
    "/regulatory-overview",
    {
      state_id: context.state_id,
      discom_id: context.discom_id,
      assessment_date: context.assessment_date,
    },
  );
  const [sourceFilter, setSourceFilter] = useState("pending");
  const [search, setSearch] = useState("");
  const [sourceLimit, setSourceLimit] = useState(6);
  const register = useRef(null),
    published = useRef(null),
    explorer = useRef(null);
  function focus(ref) {
    ref.current?.scrollIntoView({ behavior: "auto", block: "start" });
    ref.current?.focus({ preventScroll: true });
  }
  function showSources(filter) {
    setSourceFilter(filter);
    setSearch("");
    setSourceLimit(6);
    focus(register);
  }
  const nationalOverview =
    data ??
    (busy && previousData?.assessment_date === context.assessment_date
      ? previousData
      : null);
  const registry = nationalOverview?.registry;
  const sources =
    data?.sources.filter(
      (source) =>
        (sourceFilter === "all" ||
          (sourceFilter === "reviewed"
            ? source.review_status === "reviewed"
            : sourceFilter === "pending"
              ? source.review_status !== "reviewed"
              : source.check_status !== "scheduled")) &&
        `${source.title} ${source.authority} ${source.jurisdiction}`
          .toLowerCase()
          .includes(search.trim().toLowerCase()),
    ) || [];
  const summaries = data ? coverageSummary(data.coverage) : [];
  return (
    <div className="atlas-reg-overview">
      <section
        className="atlas-overview-intro"
        aria-labelledby="atlas-overview-title"
      >
        <div>
          <h1 id="atlas-overview-title">Regulatory overview</h1>
          <p>
            Find applicable electricity rules, tariff schedules and official
            evidence across India.
          </p>
        </div>
        <div className="atlas-overview-actions">
          <JumpLink
            page="workspace"
            context={context}
            navigate={navigate}
            className="atlas-overview-primary"
          >
            Explore applicability
          </JumpLink>
          <a href="#india-coverage" className="atlas-overview-secondary">
            <MapPin size={16} aria-hidden="true" /> India coverage map
            <ArrowDown size={15} aria-hidden="true" />
          </a>
        </div>
      </section>
      <div className="atlas-reg-toolbar">
        <p>
          <ShieldCheck size={18} aria-hidden="true" />
          Shared regulatory evidence. Exact applicability stays with each
          published rule set.
        </p>
        <button
          disabled={!data || busy || !!error}
          onClick={() =>
            download(
              `atlas-regulatory-overview-${context.assessment_date}.json`,
              data,
            )
          }
        >
          <Download size={16} aria-hidden="true" />
          Export overview
        </button>
      </div>
      <SelectionControls
        context={context}
        bootstrap={bootstrap}
        onContextChange={onContextChange}
      />
      {error ? (
        <ReadError error={error} retry={retry} />
      ) : !nationalOverview ? (
        <OverviewLoading />
      ) : (
        <>
          <div className="atlas-reg-position">
            <ReviewStatus reviewed={registry.active_validated_packages > 0}>
              {registry.active_validated_packages > 0
                ? "Published contexts available"
                : "Research library · review pending"}
            </ReviewStatus>
            <span>
              All-India register · validity on{" "}
              {nationalOverview.assessment_date}
            </span>
          </div>
          <div
            className="atlas-reg-metrics"
            aria-label="National regulatory KPIs"
            aria-busy={busy}
          >
            <OverviewMetric
              label="Published rule sets"
              value={registry.active_validated_packages}
              detail="Active and validated on the selected date"
              icon={ShieldCheck}
              tone="blue"
              disabled={busy}
              onClick={() => focus(published)}
            />
            <OverviewMetric
              label="Independently reviewed"
              value={registry.reviewed_sources}
              total={registry.registered_sources}
              detail="Documents in the registered-source inventory"
              icon={ClipboardCheck}
              tone="green"
              disabled={busy}
              onClick={() => showSources("reviewed")}
            />
            <OverviewMetric
              label="Sources awaiting review"
              value={registry.pending_sources}
              detail="Research registration does not approve a rule"
              icon={FileSearch}
              tone="amber"
              disabled={busy}
              onClick={() => showSources("pending")}
            />
            <OverviewMetric
              label="Review calendar gaps"
              value={registry.checks_without_schedule}
              detail={`No check date · ${registry.overdue_checks} overdue · ${registry.checks_due_today} due today`}
              icon={CalendarDays}
              tone="lavender"
              disabled={busy}
              onClick={() => showSources("checks")}
            />
          </div>
        </>
      )}
      <AtlasMap
        bootstrap={bootstrap}
        context={context}
        onContextChange={onContextChange}
        navigate={navigate}
        coverage={data?.coverage}
      />
      {data && (
        <>
          <section
            className="atlas-reg-recheck"
            aria-label="Official-source recheck results"
          >
            <div className="atlas-reg-section-heading">
              <h2>Official-source recheck</h2>
              <span>{data.official_recheck.checked_on}</span>
            </div>
            <p>
              All {data.official_recheck.original_inventory.checked} original
              pending records assessed:{" "}
              {data.official_recheck.original_inventory.documents_checked}{" "}
              document checks,{" "}
              {data.official_recheck.original_inventory.registers_screened}{" "}
              register / directory checks and{" "}
              {data.official_recheck.original_inventory.retrieval_gaps}{" "}
              retrieval gaps.{" "}
              {data.official_recheck.original_inventory.recovered} broken links
              recovered through official replacements.{" "}
              {data.official_recheck.additional_primary_documents} additional
              primary PDFs are retained for review.
            </p>
            <p className="atlas-reg-caution">
              Retrieved material has been screened and selected clauses checked.
              Independent approval and exact-context publication remain pending.
            </p>
            <JumpLink page="review" context={context} navigate={navigate}>
              Open Maharashtra / MSEDCL review handoff
            </JumpLink>
            <details className="atlas-details">
              <summary>
                Read all 18 check results and remaining demo gaps
              </summary>
              <ol className="atlas-reg-audit-list">
                {data.official_recheck.checks.map((c) => (
                  <li key={c.id}>
                    <a
                      href={c.resolved_url || c.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {c.title}
                    </a>
                    <strong>
                      {label(c.check_result)} · {label(c.classification)}
                    </strong>
                    <p>{c.finding}</p>
                    {c.retrieval_status === "recovered" && (
                      <details>
                        <summary>
                          Recovery evidence and original failure
                        </summary>
                        <p>{c.initial_observation.retrieval_error}</p>
                        <a href={c.url} target="_blank" rel="noreferrer">
                          Original registered URL
                        </a>
                        <ul>
                          {c.recovery_documents.map((d) => (
                            <li key={d.id}>
                              <a href={d.url} target="_blank" rel="noreferrer">
                                {label(d.id)}
                              </a>
                              <small>
                                {" "}
                                · PDF pages {d.page} · SHA-256{" "}
                                {d.document_hash.slice(0, 12)}…
                              </small>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                    {c.fingerprint_matches === true && (
                      <small>
                        Live PDF matches the registered fingerprint.
                      </small>
                    )}
                  </li>
                ))}
              </ol>
              <h3>Remaining review work</h3>
              <dl className="atlas-reg-definitions">
                {data.official_recheck.gaps.map((g) => (
                  <div key={g.id}>
                    <dt>{g.title}</dt>
                    <dd>{g.detail}</dd>
                  </div>
                ))}
              </dl>
            </details>
            {data.official_recheck.loss_schedules.length > 0 && (
              <div className="atlas-reg-recheck-links">
                <JumpLink page="losses" context={context} navigate={navigate}>
                  Read {data.official_recheck.loss_schedules.length} loss
                  allowances
                </JumpLink>
                <JumpLink
                  page="open-access"
                  context={context}
                  navigate={navigate}
                >
                  Read access and charge findings
                </JumpLink>
                <JumpLink page="tariffs" context={context} navigate={navigate}>
                  Read tariff bands
                </JumpLink>
              </div>
            )}
          </section>
          {registry.invalid_published_packages > 0 && (
            <Notice error>
              {registry.invalid_published_packages} published rule sets failed
              validation and are excluded from usable counts. Open evidence
              review to resolve them.
            </Notice>
          )}
          <div className="atlas-reg-summary-grid">
            <section aria-label="National research availability">
              <div className="atlas-reg-section-heading">
                <h2>Research availability</h2>
                <JumpLink
                  page="brain-map"
                  context={context}
                  navigate={navigate}
                >
                  <GitBranch size={15} aria-hidden="true" />
                  Brain map
                </JumpLink>
              </div>
              <p className="atlas-reg-muted">
                Jurisdictions with recorded evidence out of{" "}
                {data.coverage.length}. These bars measure availability, not
                legal completeness.
              </p>
              <div className="atlas-reg-bars">
                {summaries.map((item) => (
                  <JumpLink
                    key={item.key}
                    page="brain-map"
                    viewParams={{
                      map_panel: "coverage",
                      map_topic:
                        item.topic === "coverage" ? "tariffs" : item.topic,
                    }}
                    context={context}
                    navigate={navigate}
                    className="atlas-reg-bar-link"
                  >
                    <span>{item.title}</span>
                    <span className="atlas-reg-bar" aria-hidden="true">
                      <i
                        style={{
                          width: `${(item.jurisdictions / item.total) * 100}%`,
                        }}
                      />
                    </span>
                    <strong>
                      {item.jurisdictions}
                      <em> / {item.total}</em>
                    </strong>
                  </JumpLink>
                ))}
              </div>
              <p className="atlas-reg-footnote">
                Benefit and access/settlement references include partial and
                historical material. No jurisdiction is marked complete.
              </p>
            </section>
            <section
              className="atlas-reg-readiness"
              aria-label="Evidence readiness"
            >
              <h2>Evidence to applicable rule</h2>
              <ol>
                <li>
                  <FileCheck2 size={19} aria-hidden="true" />
                  <div>
                    <strong>Register the official source</strong>
                    <span>
                      {registry.registered_sources} documents ·{" "}
                      {registry.fingerprints_recorded} fingerprints recorded
                    </span>
                  </div>
                </li>
                <li>
                  <ShieldCheck size={19} aria-hidden="true" />
                  <div>
                    <strong>Review independently</strong>
                    <span>
                      {registry.reviewed_sources} reviewed documents ·{" "}
                      {registry.packages.reviewed} rule sets awaiting
                      publication
                    </span>
                  </div>
                </li>
                <li>
                  <CheckCircle2 size={19} aria-hidden="true" />
                  <div>
                    <strong>Publish an exact context</strong>
                    <span>
                      {registry.active_validated_packages} active rule sets ·
                      category, voltage, route, period and scope
                    </span>
                  </div>
                </li>
              </ol>
              <JumpLink page="review" context={context} navigate={navigate}>
                Open evidence review
              </JumpLink>
              <p className="atlas-reg-footnote">
                Document counts and rule-set counts are separate units. Source
                review alone does not establish applicability.
              </p>
            </section>
          </div>
          <section
            className="atlas-reg-section"
            aria-label="Regulatory context explorer"
          >
            <div className="atlas-reg-section-heading">
              <h2 ref={explorer} tabIndex={-1}>
                Explore a regulatory context
              </h2>
              <JumpLink
                page="workspace"
                context={{ ...context, mode: "published" }}
                navigate={navigate}
              >
                Check exact applicability
              </JumpLink>
            </div>
            <p className="atlas-reg-scope">
              <strong>{data.selection.state.name}</strong> ·{" "}
              {data.selection.discom?.name || "All recorded utilities"}. The KPI
              register above remains national. Categories come from the selected
              utility’s tariff schedule.
            </p>
            <div className="atlas-reg-topic-list">
              {data.selection.topics.map((topic) => (
                <div className="atlas-reg-topic" key={topic.id}>
                  <JumpLink
                    page={topic.id}
                    context={context}
                    navigate={navigate}
                  >
                    {topic.title}
                  </JumpLink>
                  <div>
                    <strong>
                      {topic.count
                        ? `${fmt(topic.count)} ${topic.metric}`
                        : "Extract missing"}
                    </strong>
                    <small>{topic.scope}</small>
                  </div>
                  <ReviewStatus
                    reviewed={topic.published_package_count > 0}
                    missing={!topic.count && !topic.published_package_count}
                  >
                    {topic.published_package_count
                      ? `${topic.published_package_count} published context(s)`
                      : topic.count
                        ? "Research · pending review"
                        : "Gap · requires extraction"}
                  </ReviewStatus>
                  <details>
                    <summary>Evidence & remaining checks</summary>
                    <p>
                      Source check: {topic.checked_on || "Not recorded"}. Counts
                      do not establish applicability.
                    </p>
                    <ul>
                      {topic.gaps.map((gap) => (
                        <li key={gap}>{gap}</li>
                      ))}
                    </ul>
                    <ul>
                      {topic.sources.map((source, index) => (
                        <li key={`${source.url}:${index}`}>
                          <a href={source.url} target="_blank" rel="noreferrer">
                            {source.title}
                            <ExternalLink size={12} aria-hidden="true" />
                          </a>
                          <small>
                            {source.page ? `Page ${source.page} · ` : ""}
                            {source.clause || "Clause locator needs review"}
                          </small>
                        </li>
                      ))}
                    </ul>
                    {!topic.sources.length && (
                      <p>
                        No source extract is linked for this topic and
                        selection.
                      </p>
                    )}
                  </details>
                </div>
              ))}
            </div>
          </section>
          <section
            className="atlas-reg-section"
            aria-label="Published applicability"
          >
            <h2 ref={published} tabIndex={-1}>
              Published applicability
            </h2>
            <p className="atlas-reg-muted">
              National register · {registry.packages.draft} draft ·{" "}
              {registry.packages.reviewed} reviewed awaiting publication ·{" "}
              {registry.packages.withdrawn} withdrawn rule sets. Active versions
              remain limited to their approved scope.
            </p>
            {data.active_rule_sets.length ? (
              <div
                className="atlas-table-wrap"
                role="region"
                tabIndex={0}
                aria-label="Published rule-set contexts"
              >
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Version / context</th>
                      <th scope="col">Validity</th>
                      <th scope="col">Approved scope</th>
                      <th scope="col">Explore</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.active_rule_sets.map((rule) => (
                      <tr key={rule.atlas_version}>
                        <th scope="row">
                          {rule.atlas_version}
                          <small>
                            {rule.context.state_id} · {rule.context.discom_id} ·{" "}
                            {rule.context.consumer_category_id} ·{" "}
                            {rule.context.voltage_level} ·{" "}
                            {rule.context.procurement_type}
                          </small>
                        </th>
                        <td>
                          {rule.effective_from} → {rule.effective_until}
                        </td>
                        <td>{rule.scope.join(", ")}</td>
                        <td>
                          <JumpLink
                            page="workspace"
                            context={{
                              ...rule.context,
                              assessment_date: data.assessment_date,
                              mode: "published",
                            }}
                            navigate={navigate}
                          >
                            Inspect applicability
                          </JumpLink>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="atlas-reg-empty">
                <ShieldCheck size={24} aria-hidden="true" />
                <div>
                  <strong>
                    No published rule sets are usable on this date.
                  </strong>
                  <p>
                    Official references and research extracts can be explored.
                    Exact rules need independent review and publication before
                    they supply an approved assessment.
                  </p>
                  <JumpLink page="review" context={context} navigate={navigate}>
                    Inspect the review workflow
                  </JumpLink>
                </div>
              </div>
            )}
          </section>
          <section
            className="atlas-reg-section"
            aria-label="Source review register"
          >
            <div className="atlas-reg-section-heading">
              <h2 ref={register} tabIndex={-1}>
                Source review register
              </h2>
              <JumpLink page="review" context={context} navigate={navigate}>
                Review workspace
              </JumpLink>
            </div>
            <p className="atlas-reg-muted">
              All registered jurisdictions · current review status. Missing
              metadata identifies review prerequisites; completing it does not
              itself approve a source.
            </p>
            <div className="atlas-reg-register-filters">
              <Field name="Review status">
                <select
                  value={sourceFilter}
                  onChange={(event) => {
                    setSourceFilter(event.target.value);
                    setSourceLimit(6);
                  }}
                >
                  <option value="all">All registered sources</option>
                  <option value="pending">Pending independent review</option>
                  <option value="reviewed">Independently reviewed</option>
                  <option value="checks">
                    Unscheduled, due or overdue checks
                  </option>
                </select>
              </Field>
              <Field name="Find a source">
                <input
                  type="search"
                  value={search}
                  maxLength={150}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setSourceLimit(6);
                  }}
                  placeholder="Document, regulator or jurisdiction…"
                />
              </Field>
            </div>
            <p className="atlas-reg-scope" role="status">
              {sources.length} of {registry.registered_sources} registered
              sources match.
            </p>
            <div className="atlas-reg-source-list">
              {sources.slice(0, sourceLimit).map((source) => (
                <article key={source.id}>
                  <div className="atlas-reg-source-title">
                    <a
                      href={source.official_check?.resolved_url || source.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {source.title}
                      <ExternalLink size={13} aria-hidden="true" />
                    </a>
                    <ReviewStatus
                      reviewed={source.review_status === "reviewed"}
                    >
                      {source.review_status === "reviewed"
                        ? "Independently reviewed"
                        : "Pending review"}
                    </ReviewStatus>
                  </div>
                  <small>
                    {source.authority} · {label(source.jurisdiction)} · document
                    status: {label(source.legal_status)}
                  </small>
                  <dl>
                    <div>
                      <dt>Publication</dt>
                      <dd>{source.publication_date || "Not recorded"}</dd>
                    </div>
                    <div>
                      <dt>Effective from</dt>
                      <dd>{source.effective_from || "Not recorded"}</dd>
                    </div>
                    <div>
                      <dt>Fingerprint</dt>
                      <dd>
                        {source.fingerprint_recorded ? "Recorded" : "Missing"}
                      </dd>
                    </div>
                    <div>
                      <dt>Next check</dt>
                      <dd>
                        {source.next_check_date || "Not scheduled"}
                        {["overdue", "due_today"].includes(source.check_status)
                          ? ` · ${label(source.check_status)}`
                          : ""}
                      </dd>
                    </div>
                  </dl>
                  {source.official_check && (
                    <div className="atlas-reg-source-check">
                      <strong>
                        Official check · {source.official_check.checked_on} ·{" "}
                        {label(source.official_check.check_result)}
                      </strong>
                      <p>{source.official_check.finding}</p>
                      {source.official_check.alternative_url && (
                        <a
                          href={source.official_check.alternative_url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Accessible discovery portal{" "}
                          <ExternalLink size={13} aria-hidden="true" />
                        </a>
                      )}
                    </div>
                  )}
                  {source.review_metadata_missing.length > 0 && (
                    <p className="atlas-reg-caution">
                      Review prerequisites missing:{" "}
                      {source.review_metadata_missing.join(", ")}.
                    </p>
                  )}
                </article>
              ))}
            </div>
            {sources.length > sourceLimit && (
              <button onClick={() => setSourceLimit((count) => count + 12)}>
                Show more sources · {sources.length - sourceLimit} remaining
              </button>
            )}
            {!sources.length && (
              <Empty>
                {sourceFilter === "reviewed" && !registry.reviewed_sources
                  ? "No registered sources have completed independent review. Pending research remains available in the library."
                  : "No sources match these filters. Change the review status or clear the search."}
              </Empty>
            )}
          </section>
          <section
            className="atlas-reg-section"
            aria-label="Measurement definitions"
          >
            <h2>What these KPIs establish</h2>
            <dl className="atlas-reg-definitions">
              <div>
                <dt>
                  Scope completeness <span>Not assessed</span>
                </dt>
                <dd>{data.measurements.scope_completeness.reason}</dd>
              </div>
              <div>
                <dt>
                  Published component traceability{" "}
                  <span>
                    {data.measurements.published_component_traceability
                      .percentage === null
                      ? "Not assessed"
                      : `${data.measurements.published_component_traceability.with_locator} / ${data.measurements.published_component_traceability.total} components`}
                  </span>
                </dt>
                <dd>
                  {
                    data.measurements.published_component_traceability
                      .definition
                  }
                </dd>
              </div>
              <div>
                <dt>
                  Update turnaround <span>Not measured</span>
                </dt>
                <dd>{data.measurements.update_turnaround.reason}</dd>
              </div>
            </dl>
          </section>
          <InstrumentWatchlist data={data} />
          <details className="atlas-reg-section atlas-reg-method">
            <summary>Source-check dates and measurement method</summary>
            <ul>
              {data.snapshots.map((snapshot) => (
                <li key={snapshot.id}>
                  {label(snapshot.id)} · checked {snapshot.checked_on}
                  {snapshot.corrections_on
                    ? ` · corrections ${snapshot.corrections_on}`
                    : ""}
                  {snapshot.assessment_after_snapshot
                    ? " · subsequent changes need review"
                    : ""}
                </li>
              ))}
            </ul>
            <p>{data.scope.date_note}</p>
            {data.notes.map((note) => (
              <p key={note}>{note}</p>
            ))}
            <p>
              Local integrity checks: {data.integrity.status}. These checks
              verify record consistency, not legal currentness or live source
              availability.
            </p>
          </details>
        </>
      )}
    </div>
  );
}
