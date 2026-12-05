import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowLeftRight,
  Building2,
  Clock3,
  Compass,
  GitCompareArrows,
  ReceiptText,
  CalendarDays,
  ChevronDown,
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
import { download, requestRead } from "../services/atlas";
import {
  AssessmentDateField,
  Empty,
  Field,
  Notice,
  PageSkeleton,
} from "./Common";
import AtlasMap from "./AtlasMap";
import MetricCards from "./MetricCards";
import { fmt, label } from "./format";
import { coverageSummary } from "./brain-map-data";
import AtlasPageLink from "./AtlasPageLink";
import "./regulatory-overview.css";

function JumpLink({
  page,
  context,
  navigate,
  children,
  className = "",
  viewParams = {},
}) {
  return (
    <AtlasPageLink
      className={className}
      page={page}
      context={context}
      navigate={navigate}
      viewParams={viewParams}
    >
      {children}
      <ArrowRight size={15} aria-hidden="true" />
    </AtlasPageLink>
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
    <PageSkeleton label="Reading the evidence register…" variant="table" />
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

function OverviewScope({ context, bootstrap, onContextChange }) {
  const states = [...bootstrap.states].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const selectedState = states.find((state) => state.id === context.state_id);
  const utilities = bootstrap.discoms
    .filter((utility) => utility.state_id === context.state_id)
    .sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id));
  return (
    <section
      id="atlas-overview-scope"
      tabIndex={-1}
      className="atlas-overview-scope"
      aria-label="Working jurisdiction"
    >
      <Field name="State or Union Territory">
        <select
          required
          value={selectedState?.id ?? ""}
          onChange={(event) =>
            onContextChange({ state_id: event.target.value, discom_id: "" })
          }
        >
          {!selectedState && <option value="">Choose a state or UT</option>}
          {states.map((state) => (
            <option key={state.id} value={state.id}>
              {state.name}
            </option>
          ))}
        </select>
      </Field>
      <Field name="Distribution licensee (optional)">
        <select
          value={context.discom_id}
          disabled={!selectedState || (!utilities.length && !context.discom_id)}
          onChange={(event) =>
            onContextChange({ discom_id: event.target.value })
          }
        >
          <option value="">
            {!selectedState
              ? "Choose a state or UT first"
              : utilities.length
                ? "All recorded licensees"
                : "No recorded licensees"}
          </option>
          {context.discom_id &&
            !utilities.some((utility) => utility.id === context.discom_id) && (
              <option value={context.discom_id} disabled>
                Unknown or out-of-state licensee
              </option>
            )}
          {utilities.map((utility) => (
            <option key={utility.id} value={utility.id}>
              {utility.name || utility.id}
            </option>
          ))}
        </select>
      </Field>
      <AssessmentDateField
        value={context.assessment_date}
        onChange={(date) => onContextChange({ assessment_date: date })}
      />
    </section>
  );
}

function OverviewCard({ title, preview, group, children, cardRef }) {
  return (
    <details
      className="atlas-card atlas-overview-card"
      name={group}
      ref={cardRef}
    >
      <summary>
        <span>
          <strong>{title}</strong>
          <small>{preview}</small>
        </span>
        <ChevronDown size={18} aria-hidden="true" />
      </summary>
      <div className="atlas-overview-card-body">{children}</div>
    </details>
  );
}

function InstrumentWatchlist({ data, context, navigate, expanded = false }) {
  const [kind, setKind] = useState("recorded");
  const watchlist = data.instrument_watchlist;
  const records = watchlist[kind];
  const counts = watchlist.counts;
  return (
    <div>
      <div className="atlas-reg-section-heading">
        <JumpLink page="central-laws" context={context} navigate={navigate}>
          Full central-law register
        </JumpLink>
      </div>
      <p className="atlas-reg-muted">
        References checked {watchlist.checked_on}. The register is a dated
        snapshot.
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
          Recorded instruments <span>{counts.recorded}</span>
        </button>
        <button
          aria-pressed={kind === "drafts"}
          onClick={() => setKind("drafts")}
        >
          Draft proposals <span>{counts.drafts}</span>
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
      {!expanded && counts[kind] > records.length && (
        <small>
          Showing {records.length} of {counts[kind]} dated references. The full
          register includes undated and historical references.
        </small>
      )}
    </div>
  );
}

function PublicationActivity({ data }) {
  return (
    <>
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
        <Empty>No publication events recorded yet.</Empty>
      )}
    </>
  );
}

export function ChangeRegister({ context, navigate }) {
  const { data, error, busy, retry } = useReference("/regulatory-overview", {
    state_id: context.state_id,
    discom_id: context.discom_id,
    assessment_date: context.assessment_date,
    representation: "changes",
  });
  return (
    <div className="atlas-reg-overview">
      <p className="atlas-reg-scope">
        Reference cut-off {context.assessment_date} · Publication activity
        reflects the current register.
      </p>
      {error ? (
        <ReadError error={error} retry={retry} />
      ) : busy ? (
        <OverviewLoading />
      ) : (
        <div className="atlas-card-grid atlas-overview-grid">
          <OverviewCard
            title="Dated central instruments"
            preview={`${fmt(data.instrument_watchlist.counts.recorded)} recorded · ${fmt(data.instrument_watchlist.counts.drafts)} draft proposals`}
            group="atlas-change-register"
          >
            <InstrumentWatchlist
              data={data}
              context={context}
              navigate={navigate}
              expanded
            />
          </OverviewCard>
          <OverviewCard
            title="Publication activity"
            preview={`${fmt(data.activity_count)} rule-set workflow events`}
            group="atlas-change-register"
          >
            <PublicationActivity data={data} />
          </OverviewCard>
        </div>
      )}
    </div>
  );
}

function LibraryMetrics({ bootstrap, overview, reviewedShare, loading }) {
  const catalogue = bootstrap.coverage;
  const metrics = [
    {
      label: "States covered",
      value: catalogue.example_states,
      detail: "With example tariffs",
      Icon: MapPin,
      tone: "aqua",
    },
    {
      label: "DISCOMs",
      value: catalogue.example_discoms,
      detail: "In the example catalogue",
      Icon: Building2,
      tone: "blue",
    },
    {
      label: "Tariffs",
      value: catalogue.example_tariffs,
      detail: "Generated example records",
      Icon: ReceiptText,
      tone: "gold",
    },
    {
      label: "Orders & acts",
      value: overview?.instrument_watchlist.counts.recorded,
      detail: "Recorded central instruments",
      Icon: FileCheck2,
      tone: "lavender",
    },
    {
      label: "Sources reviewed",
      value: reviewedShare,
      detail: "Independently reviewed",
      Icon: CheckCircle2,
      tone: "green",
    },
    {
      label: "Under review",
      value: overview?.registry.pending_sources ?? catalogue.pending_sources,
      detail: "Sources awaiting review",
      Icon: Clock3,
      tone: "muted",
    },
  ];
  return (
    <MetricCards
      className="atlas-library-metrics"
      label="Library at a glance"
      busy={loading}
      metrics={metrics.map(({ Icon: icon, value, ...item }) => ({
        ...item,
        icon,
        value: typeof value === "number" ? fmt(value) : value,
      }))}
    />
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
      className="atlas-reg-metric atlas-metric-card"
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

function OverviewExport({ disabled, filters }) {
  const active = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => active.current?.abort(), []);

  async function exportReport() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError("");
    try {
      const report = await requestRead(
        "/regulatory-overview",
        { ...filters, representation: "full" },
        { signal: controller.signal },
      );
      if (!controller.signal.aborted)
        download(
          `atlas-regulatory-overview-${filters.assessment_date}.json`,
          report,
        );
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure.message);
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <div>
      <button
        type="button"
        disabled={disabled || busy}
        onClick={exportReport}
        aria-busy={busy}
      >
        <Download size={16} aria-hidden="true" />
        {busy ? "Preparing export…" : "Export overview"}
      </button>
      <Notice error>{error}</Notice>
    </div>
  );
}

export default function RegulatoryOverview({
  context,
  bootstrap,
  onContextChange,
  navigate,
}) {
  const filters = {
    state_id: context.state_id,
    discom_id: context.discom_id,
    assessment_date: context.assessment_date,
  };
  const { data, previousData, error, busy, retry } = useReference(
    "/regulatory-overview",
    { ...filters, representation: "dashboard" },
  );
  const [sourceFilter, setSourceFilter] = useState("pending");
  const [search, setSearch] = useState("");
  const [sourceLimit, setSourceLimit] = useState(6);
  const register = useRef(null);
  const published = useRef(null);
  function focus(ref) {
    const card = ref.current;
    if (!card) return;
    card.open = true;
    card.scrollIntoView({ behavior: "auto", block: "start" });
    card.querySelector("summary")?.focus({ preventScroll: true });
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
  const reviewedShare = registry?.registered_sources
    ? `${Math.round((100 * registry.reviewed_sources) / registry.registered_sources)}%`
    : null;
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
            Choose a jurisdiction to find electricity tariffs, requirements and
            official sources.
          </p>
        </div>
        <a href="#atlas-register-heading" className="atlas-overview-status">
          Example tariffs
          {reviewedShare &&
            ` · ${reviewedShare} of sources independently reviewed`}
        </a>
      </section>
      <div className="atlas-filter-card atlas-overview-filters">
        <OverviewScope
          context={context}
          bootstrap={bootstrap}
          onContextChange={onContextChange}
        />
        <div
          className="atlas-overview-pills"
          role="group"
          aria-label="Open the selected jurisdiction"
        >
          <JumpLink
            page="workspace"
            context={context}
            navigate={navigate}
            className="atlas-button-action primary"
          >
            <Compass size={17} aria-hidden="true" /> Regulatory Explorer
          </JumpLink>
          <JumpLink
            page="settlement"
            context={context}
            navigate={navigate}
            className="atlas-button-action"
          >
            <ArrowLeftRight size={17} aria-hidden="true" /> Energy Settlement
          </JumpLink>
          <JumpLink
            page="brain-map"
            context={context}
            navigate={navigate}
            viewParams={{ map_panel: "coverage" }}
            className="atlas-button-action"
          >
            <GitCompareArrows size={16} aria-hidden="true" /> Compare
            Jurisdictions
          </JumpLink>
          <a href="#india-coverage" className="atlas-overview-map-link">
            <MapPin size={15} aria-hidden="true" /> India coverage map
          </a>
        </div>
      </div>
      <LibraryMetrics
        bootstrap={bootstrap}
        overview={nationalOverview}
        reviewedShare={reviewedShare}
        loading={busy}
      />
      <section
        className="atlas-overview-group"
        aria-labelledby="atlas-explore-heading"
      >
        <h2 id="atlas-explore-heading" className="atlas-sr-only">
          Explore the library
        </h2>
        <div className="atlas-card-grid atlas-overview-grid">
          <div className="atlas-card-wide">
            <AtlasMap
              bootstrap={bootstrap}
              context={context}
              onContextChange={onContextChange}
              navigate={navigate}
              coverage={data?.coverage}
            />
          </div>
          {data && (
            <>
              <OverviewCard
                title="Selected context"
                preview={`${data.selection.state.name} · ${data.selection.discom?.name || "All recorded utilities"}`}
                group="atlas-overview-explore"
              >
                <JumpLink
                  page="workspace"
                  context={{ ...context, mode: "published" }}
                  navigate={navigate}
                >
                  Check exact applicability
                </JumpLink>
                <p className="atlas-reg-scope">
                  <strong>{data.selection.state.name}</strong> ·{" "}
                  {data.selection.discom?.name || "All recorded utilities"}.
                  Categories follow the utility tariff schedule.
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
                          Source check: {topic.checked_on || "Not recorded"}.
                          Counts do not establish applicability.
                        </p>
                        <ul>
                          {topic.gaps.map((gap) => (
                            <li key={gap}>{gap}</li>
                          ))}
                        </ul>
                        <ul>
                          {topic.sources.map((source, index) => (
                            <li key={`${source.url}:${index}`}>
                              <a
                                href={source.url}
                                target="_blank"
                                rel="noreferrer"
                              >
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
              </OverviewCard>
              <OverviewCard
                title="Research availability"
                preview={`${fmt(data.coverage.length)} jurisdictions across tariff, access and settlement topics`}
                group="atlas-overview-explore"
              >
                <JumpLink
                  page="brain-map"
                  context={context}
                  navigate={navigate}
                >
                  <GitBranch size={15} aria-hidden="true" /> Brain map
                </JumpLink>
                <p className="atlas-reg-muted">
                  Counts show recorded evidence by jurisdiction. Coverage
                  remains partial.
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
                  Benefits and access/settlement include historical references.
                </p>
              </OverviewCard>
              <OverviewCard
                title="Dated central instruments"
                preview={`${fmt(data.instrument_watchlist.counts.recorded)} recorded · ${fmt(data.instrument_watchlist.counts.drafts)} draft proposals`}
                group="atlas-overview-explore"
              >
                <InstrumentWatchlist
                  data={data}
                  context={context}
                  navigate={navigate}
                />
              </OverviewCard>
              <section
                className="atlas-card atlas-overview-tile"
                aria-label="Changes and versions"
              >
                <div>
                  <strong>Changes &amp; versions</strong>
                  <small>Publication activity and rule-set differences</small>
                </div>
                <JumpLink page="changes" context={context} navigate={navigate}>
                  Open register
                </JumpLink>
              </section>
            </>
          )}
        </div>
      </section>
      <section
        className="atlas-overview-group"
        aria-labelledby="atlas-register-heading"
      >
        <div className="atlas-section-heading">
          <h2 id="atlas-register-heading" tabIndex={-1}>
            Evidence register
          </h2>
          <OverviewExport
            key={JSON.stringify(filters)}
            filters={filters}
            disabled={!data}
          />
        </div>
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
                detail="Active on the selected date"
                icon={ShieldCheck}
                tone="blue"
                disabled={busy}
                onClick={() => focus(published)}
              />
              <OverviewMetric
                label="Independently reviewed"
                value={registry.reviewed_sources}
                total={registry.registered_sources}
                detail="Of registered sources"
                icon={ClipboardCheck}
                tone="green"
                disabled={busy}
                onClick={() => showSources("reviewed")}
              />
              <OverviewMetric
                label="Sources awaiting review"
                value={registry.pending_sources}
                detail="Pending independent review"
                icon={FileSearch}
                tone="gold"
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
      </section>
      {data && (
        <section
          className="atlas-overview-group"
          aria-labelledby="atlas-evidence-heading"
        >
          <h2 id="atlas-evidence-heading">Evidence &amp; oversight</h2>
          {registry.invalid_published_packages > 0 && (
            <Notice error>
              {registry.invalid_published_packages} published rule sets failed
              validation. Open evidence review to resolve them.
            </Notice>
          )}
          <div className="atlas-card-grid atlas-overview-grid">
            <OverviewCard
              title="Published applicability"
              preview={`${fmt(registry.active_validated_packages)} active on the selected date`}
              group="atlas-overview-evidence"
              cardRef={published}
            >
              <p className="atlas-reg-muted">
                National register · {registry.packages.draft} draft ·{" "}
                {registry.packages.reviewed} reviewed awaiting publication ·{" "}
                {registry.packages.withdrawn} withdrawn rule sets. Active
                versions remain limited to their approved scope.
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
                              {rule.context.state_id} · {rule.context.discom_id}{" "}
                              · {rule.context.consumer_category_id} ·{" "}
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
                      An approved assessment requires independently reviewed
                      rules published for the exact context.
                    </p>
                    <JumpLink
                      page="review"
                      context={context}
                      navigate={navigate}
                    >
                      Inspect the review workflow
                    </JumpLink>
                  </div>
                </div>
              )}
            </OverviewCard>
            <OverviewCard
              title="Source review register"
              preview={`${fmt(registry.registered_sources)} registered · ${fmt(registry.pending_sources)} pending review`}
              group="atlas-overview-evidence"
              cardRef={register}
            >
              <JumpLink page="review" context={context} navigate={navigate}>
                Review workspace
              </JumpLink>
              <p className="atlas-reg-muted">
                All jurisdictions · current review status. Missing metadata
                identifies review prerequisites.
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
                      {source.authority} · {label(source.jurisdiction)} ·
                      document status: {label(source.legal_status)}
                    </small>
                    <details className="atlas-details atlas-reg-source-details">
                      <summary>Source checks and metadata</summary>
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
                            {source.fingerprint_recorded
                              ? "Recorded"
                              : "Missing"}
                          </dd>
                        </div>
                        <div>
                          <dt>Next check</dt>
                          <dd>
                            {source.next_check_date || "Not scheduled"}
                            {["overdue", "due_today"].includes(
                              source.check_status,
                            )
                              ? ` · ${label(source.check_status)}`
                              : ""}
                          </dd>
                        </div>
                      </dl>
                      {source.official_check && (
                        <div className="atlas-reg-source-check">
                          <strong>
                            Official check · {source.official_check.checked_on}{" "}
                            · {label(source.official_check.check_result)}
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
                    </details>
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
            </OverviewCard>
            <OverviewCard
              title="Official-source recheck"
              preview={`${fmt(data.official_recheck.original_inventory.checked)} records checked · ${data.official_recheck.checked_on}`}
              group="atlas-overview-evidence"
            >
              <p>
                All {data.official_recheck.original_inventory.checked} original
                pending records assessed:{" "}
                {data.official_recheck.original_inventory.documents_checked}{" "}
                document checks,{" "}
                {data.official_recheck.original_inventory.registers_screened}{" "}
                register / directory checks and{" "}
                {data.official_recheck.original_inventory.retrieval_gaps}{" "}
                retrieval gaps.{" "}
                {data.official_recheck.original_inventory.recovered} broken
                links recovered through official replacements.{" "}
                {data.official_recheck.additional_primary_documents} additional
                primary PDFs are retained for review.
              </p>
              <p className="atlas-reg-caution">
                Retrieved material has been screened and selected clauses
                checked. Independent approval and exact-context publication
                remain pending.
              </p>
              <JumpLink page="review" context={context} navigate={navigate}>
                Open Maharashtra / MSEDCL review handoff
              </JumpLink>
              <details className="atlas-details">
                <summary>Read the check results and remaining gaps</summary>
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
                                <a
                                  href={d.url}
                                  target="_blank"
                                  rel="noreferrer"
                                >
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
              {data.official_recheck.loss_schedule_count > 0 && (
                <div className="atlas-reg-recheck-links">
                  <JumpLink page="losses" context={context} navigate={navigate}>
                    Read {data.official_recheck.loss_schedule_count} loss
                    allowances
                  </JumpLink>
                  <JumpLink
                    page="open-access"
                    context={context}
                    navigate={navigate}
                  >
                    Read access and charge findings
                  </JumpLink>
                  <JumpLink
                    page="tariffs"
                    context={context}
                    navigate={navigate}
                  >
                    Read tariff bands
                  </JumpLink>
                </div>
              )}
            </OverviewCard>
            <OverviewCard
              title="Evidence workflow"
              preview="Register sources, review evidence and publish exact rule sets"
              group="atlas-overview-evidence"
            >
              <div className="atlas-reg-readiness">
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
              </div>
            </OverviewCard>
            <OverviewCard
              title="Measurements and method"
              preview="Scope, traceability and source-check dates"
              group="atlas-overview-evidence"
            >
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

              <details className="atlas-details atlas-reg-method">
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
                  verify record consistency, not legal currentness or live
                  source availability.
                </p>
              </details>
            </OverviewCard>
          </div>
        </section>
      )}
    </div>
  );
}
