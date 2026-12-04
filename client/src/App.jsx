import { label, fmt } from "./atlas/format";
import React, { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  Boxes,
  Calculator,
  Download,
  FileSearch,
  Files,
  GitCompareArrows,
  LockKeyhole,
  LogIn,
  LogOut,
  PackageCheck,
} from "lucide-react";
import { request, query, download } from "./services/atlas";
import {
  Field,
  Notice,
  Badge,
  Empty,
  Json,
  Components,
  Loading,
} from "./atlas/Common";
import Search from "./atlas/Search";
import Catalogue from "./atlas/Library";
import Navigation, { Breadcrumbs } from "./atlas/Navigation";
import DataQuality from "./atlas/DataQuality";
import ContextActions from "./atlas/ContextActions";
import LibraryTabs from "./atlas/LibraryTabs";
import {
  PAGES,
  LIBRARY_PAGES,
  libraryGroupFor,
  pageFromLocation,
  pageHref,
} from "./atlas/routes";
const TariffCategorySelect = lazy(() =>
  import("./atlas/TariffLibrary").then((module) => ({
    default: module.TariffCategorySelect,
  })),
);
const Scenarios = lazy(() => import("./atlas/Scenarios"));
const Review = lazy(() => import("./atlas/Review"));
const RegulatoryReview = lazy(() => import("./atlas/RegulatoryReview"));
const RegulatoryOverview = lazy(() => import("./atlas/RegulatoryOverview"));
const ChangeRegister = lazy(() =>
  import("./atlas/RegulatoryOverview").then((module) => ({
    default: module.ChangeRegister,
  })),
);
import "./atlas/atlas.css";
import "./atlas/workbench.css";
import "./atlas/visual-system.css";
import MetricCards from "./atlas/MetricCards";

const assessmentDateFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const today = () => assessmentDateFormat.format(new Date());

const ASSESSMENT_PAGES = ["workspace", "scenarios"];
const SHARED_DATE_PAGES = [
  "open-access",
  "settlement",
  "losses",
  "coverage",
  "tod",
  "incentives",
  "central-laws",
  "brain-map",
];

const WORKSPACE_TOOLS = [
  { id: "saved", label: "Saved assessments", Icon: Files, tone: "blue" },
  { id: "timeline", label: "Tariff timeline", Icon: BookOpen, tone: "gold" },
  { id: "evidence", label: "Find evidence", Icon: FileSearch, tone: "aqua" },
  {
    id: "contracts",
    label: "App contracts",
    Icon: PackageCheck,
    tone: "lavender",
  },
];

const INITIAL = {
  state_id: "maharashtra",
  discom_id: "msedcl",
  consumer_category_id: "",
  voltage_level: "",
  generator_state_id: "",
  generator_voltage: "",
  procurement_type: "third-party",
  assessment_date: today(),
  mode: "published",
};

function locationState() {
  const p = new URLSearchParams(location.search);
  const page = pageFromLocation(location.search, location.hash);
  const context = Object.fromEntries(
    Object.entries(INITIAL).map(([key, value]) => [
      key,
      p.has(key) ? p.get(key) : value,
    ]),
  );
  if (p.get("view") === "library" && page === "tariffs") {
    context.state_id = p.get("tariff_state_id") || context.state_id;
    context.discom_id = p.get("tariff_discom_id") || context.discom_id;
  }
  return {
    page,
    context,
  };
}

function App() {
  const [loc, setLoc] = useState(locationState),
    [bootstrap, setBootstrap] = useState(null),
    [startupError, setStartupError] = useState(""),
    [user, setUser] = useState(null),
    [resolution, setResolution] = useState(null),
    [resolutionFailure, setResolutionFailure] = useState(null),
    [sources, setSources] = useState([]),
    [refresh, setRefresh] = useState(0),
    [online, setOnline] = useState(navigator.onLine);
  const main = useRef(null);
  const context = loc.context,
    fingerprint = JSON.stringify(context),
    isReady = !!bootstrap;
  const currentPage = PAGES.find((page) => page.key === loc.page);
  const needsResolution = ASSESSMENT_PAGES.includes(loc.page);
  const needsSources = loc.page === "workspace";
  const libraryView = LIBRARY_PAGES.includes(loc.page);
  const libraryGroup = libraryGroupFor(loc.page);
  const workspaceKey = libraryGroup?.key ?? loc.page;
  function navigate(page, c = context, viewParams = {}, hash = "") {
    const destination = page === "library" ? "tariffs" : page;
    const search = new URLSearchParams(location.search);
    if (destination !== "review") search.delete("source_id");
    for (const [key, value] of Object.entries(viewParams))
      search.set(key, value);
    history.pushState(
      {},
      "",
      pageHref(destination, c, search.toString()) + hash,
    );
    setLoc({ page: destination, context: c });
    if (destination !== loc.page)
      window.scrollTo({ top: 0, behavior: "instant" });
  }
  function openCoverageMap() {
    if (loc.page !== "overview") {
      navigate("overview", context, {}, "#india-coverage");
      return;
    }
    if (location.hash !== "#india-coverage") location.hash = "india-coverage";
    const map = document.getElementById("india-coverage");
    map?.scrollIntoView({ block: "start" });
    map?.focus({ preventScroll: true });
  }
  function changeBrowseContext(fields) {
    const next = { ...context, ...fields };
    if (fields.state_id && fields.state_id !== context.state_id)
      next.discom_id =
        fields.discom_id ??
        bootstrap.discoms.find((d) => d.state_id === fields.state_id)?.id ??
        "";
    if (
      next.state_id !== context.state_id ||
      next.discom_id !== context.discom_id ||
      next.assessment_date !== context.assessment_date
    ) {
      next.consumer_category_id = "";
      next.voltage_level = "";
      delete next.connection_type;
    }
    if (JSON.stringify(next) !== fingerprint)
      navigate(
        loc.page,
        next,
        {},
        location.hash === "#india-coverage" ? location.hash : "",
      );
    else setLoc((currentLocation) => ({ ...currentLocation }));
  }
  function changeContext(fields) {
    const next = { ...context, ...fields };
    if (
      ["state_id", "discom_id", "assessment_date", "mode"].some(
        (k) => k in fields,
      )
    ) {
      next.consumer_category_id = fields.consumer_category_id || "";
      next.voltage_level = fields.voltage_level || "";
    }
    delete next.financial_year;
    if (
      ["state_id", "discom_id", "consumer_category_id", "voltage_level"].some(
        (k) => k in fields,
      )
    )
      delete next.connection_type;
    navigate(loc.page, next);
  }
  function changeAssessmentDate(assessment_date) {
    const update = needsResolution ? changeContext : changeBrowseContext;
    update({ assessment_date });
  }
  useEffect(() => {
    if (new URLSearchParams(location.search).get("view") === "library") {
      const currentLocation = locationState();
      history.replaceState(
        {},
        "",
        pageHref(
          currentLocation.page,
          currentLocation.context,
          location.search,
        ),
      );
    }
    if (location.hash !== "#india-coverage") {
      main.current?.focus({ preventScroll: true });
    }
  }, [workspaceKey, isReady]);
  useEffect(() => {
    document.title = `${currentPage?.title || "Workspace"} · NewRa Atlas`;
  }, [currentPage]);
  useEffect(() => {
    const connected = () => setOnline(true),
      disconnected = () => setOnline(false);
    addEventListener("online", connected);
    addEventListener("offline", disconnected);
    return () => {
      removeEventListener("online", connected);
      removeEventListener("offline", disconnected);
    };
  }, []);
  useEffect(() => {
    const onPop = () => setLoc(locationState());
    addEventListener("popstate", onPop);
    addEventListener("hashchange", onPop);
    return () => {
      removeEventListener("popstate", onPop);
      removeEventListener("hashchange", onPop);
    };
  }, []);
  useEffect(() => {
    const abort = new AbortController();
    Promise.all([
      request("/bootstrap", { signal: abort.signal }),
      request("/session", { signal: abort.signal }),
    ])
      .then(([b, u]) => {
        setBootstrap(b);
        setUser(u.user);
        setStartupError("");
      })
      .catch((e) => {
        if (e.name !== "AbortError") setStartupError(e.message);
      });
    return () => abort.abort();
  }, [refresh]);
  useEffect(() => {
    if (!needsSources) return;
    const abort = new AbortController();
    request("/sources", { signal: abort.signal })
      .then((result) => setSources(result.sources))
      .catch((error) => {
        if (error.name !== "AbortError") setStartupError(error.message);
      });
    return () => abort.abort();
  }, [needsSources, refresh]);
  useEffect(() => {
    if (!needsResolution) return;
    const abort = new AbortController();
    request(`/resolve?${query(context)}`, { signal: abort.signal })
      .then((r) => {
        setResolution({ ...r, fingerprint });
        setResolutionFailure(null);
      })
      .catch((e) => {
        if (e.name !== "AbortError")
          setResolutionFailure({ fingerprint, message: e.message });
      });
    return () => abort.abort();
  }, [context, fingerprint, needsResolution, refresh]);
  const current = resolution?.fingerprint === fingerprint ? resolution : null;
  const resolutionError =
    resolutionFailure?.fingerprint === fingerprint
      ? resolutionFailure.message
      : "";
  const reload = () => setRefresh((n) => n + 1);
  function selectSearch(item) {
    if (item.type === "Source") {
      navigate("review", context, { source_id: item.source_id });
      return;
    }
    if (["Tariff reference", "Published tariff"].includes(item.type)) {
      const next = {
        ...context,
        state_id: item.state_id,
        discom_id: item.discom_id,
        consumer_category_id: "",
        voltage_level: "",
      };
      navigate("tariffs", next, {
        tariff_state_id: item.state_id,
        tariff_discom_id: item.discom_id,
        tariff_period_id: item.period_id,
        tariff_category_id: item.category_id,
      });
      return;
    }
    const c = { ...context };
    if (item.state_id) {
      c.state_id = item.state_id;
      c.discom_id =
        item.discom_id ||
        bootstrap.discoms.find((d) => d.state_id === item.state_id)?.id ||
        "";
    }
    if (item.discom_id) c.discom_id = item.discom_id;
    if (item.type === "Tariff") {
      c.consumer_category_id = item.record.consumer_category_id;
      c.voltage_level = item.record.voltage_level;
      c.assessment_date = item.record.effective_from;
      c.mode = "example";
    }
    navigate(item.type === "Regulation" ? "regulations" : "workspace", c);
  }
  if (!bootstrap)
    return (
      <div className="atlas-loading">
        <h1>NewRa Atlas</h1>
        <Notice error={!!startupError}>
          {startupError || "Opening the regulatory workspace…"}
        </Notice>
        {startupError && <button onClick={reload}>Try again</button>}
      </div>
    );
  return (
    <div className="atlas-app">
      <a className="atlas-skip" href="#atlas-main">
        Skip to content
      </a>
      <header className="atlas-header">
        <button
          className="atlas-brand"
          onClick={() => navigate("overview")}
          aria-label="NewRa Atlas home"
        >
          <img
            className="atlas-mark"
            src="/brand/newra-symbol-aqua.png"
            alt=""
            width="32"
            height="32"
          />
          <span>
            NewRa <strong>Atlas</strong>
          </span>
        </button>
        <Search
          onSelect={selectSearch}
          onNavigate={navigate}
          onCoverageMap={openCoverageMap}
          currentPage={loc.page}
        />
        <span className="atlas-account">
          <LockKeyhole size={13} aria-hidden="true" />
          {user ? `${user.username} · ${user.role}` : "Read-only access"}
        </span>
        {user ? (
          <button
            className="icon"
            aria-label="Sign out"
            onClick={async () => {
              try {
                await request("/session", { method: "DELETE" });
                setUser(null);
                setStartupError("");
              } catch (e) {
                setStartupError(e.message);
              }
            }}
          >
            <LogOut size={17} />
          </button>
        ) : (
          <button
            className="atlas-button-action"
            onClick={() => navigate("review")}
          >
            <LogIn size={16} className="atlas-tone-icon" aria-hidden="true" />{" "}
            Sign in
          </button>
        )}
      </header>
      <div className="atlas-layout">
        <Navigation page={loc.page} context={context} navigate={navigate} />
        <main id="atlas-main" className="atlas-main" ref={main} tabIndex={-1}>
          <Notice error={!!startupError}>{startupError}</Notice>
          {loc.page !== "overview" && (
            <header
              className={
                libraryGroup
                  ? "atlas-page-heading atlas-library-heading"
                  : "atlas-page-heading"
              }
            >
              <Breadcrumbs
                page={loc.page}
                context={context}
                navigate={navigate}
              />
              <h1>{libraryGroup?.title ?? currentPage?.title}</h1>
              <ContextActions
                page={loc.page}
                context={context}
                extra={
                  <>
                    {libraryGroup && (
                      <LibraryTabs
                        group={libraryGroup}
                        page={loc.page}
                        context={context}
                        navigate={navigate}
                      />
                    )}
                    {(needsResolution ||
                      SHARED_DATE_PAGES.includes(loc.page)) && (
                      <div className="atlas-assessment-date">
                        <Field name="Assessment date">
                          <input
                            type="date"
                            required
                            value={context.assessment_date}
                            onChange={(event) =>
                              changeAssessmentDate(event.target.value)
                            }
                          />
                        </Field>
                        <button
                          className="link"
                          type="button"
                          onClick={() => changeAssessmentDate(today())}
                        >
                          Today
                        </button>
                      </div>
                    )}
                  </>
                }
              />
            </header>
          )}
          {needsResolution && (
            <details className="atlas-context-fold" key={loc.page} open>
              <summary>
                <strong>Assessment context</strong>
                <span>
                  {bootstrap.states.find((s) => s.id === context.state_id)
                    ?.name || context.state_id}{" "}
                  · {context.discom_id.toUpperCase()} · {context.voltage_level}{" "}
                  · {context.assessment_date}
                </span>
              </summary>
              <section
                className="atlas-context"
                aria-label="Assessment context"
              >
                <div className="atlas-form-grid">
                  <Field name="State">
                    <select
                      value={context.state_id}
                      onChange={(e) =>
                        changeContext({
                          state_id: e.target.value,
                          discom_id:
                            bootstrap.discoms.find(
                              (d) => d.state_id === e.target.value,
                            )?.id || "",
                        })
                      }
                    >
                      {bootstrap.states.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field name="DISCOM">
                    <select
                      value={context.discom_id}
                      onChange={(e) =>
                        changeContext({ discom_id: e.target.value })
                      }
                    >
                      {bootstrap.discoms
                        .filter((d) => d.state_id === context.state_id)
                        .map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name || d.short_name || d.id}
                          </option>
                        ))}
                    </select>
                  </Field>
                  <Suspense
                    fallback={<small>Loading tariff categories…</small>}
                  >
                    <TariffCategorySelect
                      context={context}
                      onChange={changeContext}
                    />
                  </Suspense>
                  <Field name="Voltage">
                    <select
                      value={context.voltage_level}
                      onChange={(e) =>
                        changeContext({ voltage_level: e.target.value })
                      }
                    >
                      <option value="">Choose voltage</option>
                      {bootstrap.voltages.map((v) => (
                        <option key={v.id}>{v.code}</option>
                      ))}
                    </select>
                  </Field>
                  <Field name="Procurement route">
                    <select
                      value={context.procurement_type}
                      onChange={(e) =>
                        changeContext({ procurement_type: e.target.value })
                      }
                    >
                      {["third-party", "green", "captive", "group-captive"].map(
                        (r) => (
                          <option key={r} value={r}>
                            {label(r)}
                          </option>
                        ),
                      )}
                    </select>
                  </Field>
                  <Field name="Injection state, if assessed">
                    <select
                      value={context.generator_state_id || ""}
                      onChange={(e) =>
                        changeContext({ generator_state_id: e.target.value })
                      }
                    >
                      <option value="">Unassessed</option>
                      {bootstrap.states.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field name="Injection voltage, if assessed">
                    <select
                      value={context.generator_voltage || ""}
                      onChange={(e) =>
                        changeContext({ generator_voltage: e.target.value })
                      }
                    >
                      <option value="">Unassessed</option>
                      {bootstrap.voltages.map((v) => (
                        <option key={v.id}>{v.code}</option>
                      ))}
                    </select>
                  </Field>
                </div>
                <div className="atlas-mode">
                  <Field name="Data mode">
                    <select
                      value={context.mode}
                      onChange={(e) => changeContext({ mode: e.target.value })}
                    >
                      <option value="published">Published and reviewed</option>
                      <option value="example">Generated examples</option>
                    </select>
                  </Field>
                  {context.mode === "example" ? (
                    <p className="atlas-warning">
                      Example mode. Values are unverified and must not be used
                      for a final quotation.
                    </p>
                  ) : (
                    <p>
                      Only published packages can supply commercial definitions.
                    </p>
                  )}
                  <Badge status={current?.status || "resolving"} />
                </div>
                <Notice error={!!resolutionError}>
                  {resolutionError ||
                    current?.conflicts?.join(" ") ||
                    (current?.missing_fields?.length
                      ? `Needs verification: ${current.missing_fields.map(label).join(", ")}.`
                      : null)}
                </Notice>
              </section>
            </details>
          )}
          {!online && (
            <Notice error>
              You appear to be offline. Reconnect before saving or running a
              calculation.
            </Notice>
          )}
          <Suspense fallback={<Loading />}>
            {loc.page === "overview" && (
              <RegulatoryOverview
                key={refresh}
                context={context}
                bootstrap={bootstrap}
                onContextChange={changeBrowseContext}
                navigate={navigate}
              />
            )}
            {loc.page === "coverage" && (
              <Coverage
                data={bootstrap.coverage}
                navigate={navigate}
                context={context}
                revision={refresh}
              />
            )}
            {loc.page === "workspace" && (
              <Workspace
                context={context}
                resolution={current}
                user={user}
                sources={sources}
                refresh={refresh}
                navigate={navigate}
              />
            )}
            {libraryView && (
              <div
                id={libraryGroup ? "atlas-library-panel" : undefined}
                role={libraryGroup ? "tabpanel" : undefined}
                aria-labelledby={
                  libraryGroup ? `atlas-tab-${loc.page}` : undefined
                }
                tabIndex={libraryGroup ? 0 : undefined}
              >
                <Catalogue
                  section={loc.page}
                  user={user}
                  context={context}
                  bootstrap={bootstrap}
                  navigate={navigate}
                  onContextChange={changeBrowseContext}
                />
              </div>
            )}
            {loc.page === "scenarios" && (
              <Scenarios
                key={fingerprint}
                context={context}
                resolution={current}
              />
            )}
            {loc.page === "changes" && (
              <div className="atlas-card-grid">
                <ChangeRegister key={refresh} context={context} />
                <Changes refresh={refresh} />
              </div>
            )}
            {loc.page === "review" && (
              <Review
                bootstrap={bootstrap}
                context={context}
                user={user}
                setUser={setUser}
                reload={reload}
                refresh={refresh}
              />
            )}
          </Suspense>
        </main>
      </div>
    </div>
  );
}

function Coverage({ data, navigate, context, revision }) {
  const [openedRecheck, setOpenedRecheck] = useState(false);
  return (
    <div className="atlas-workbench">
      <DataQuality context={context} navigate={navigate} revision={revision} />
      <section className="atlas-card">
        <div className="atlas-section-heading">
          <h2>Research and examples</h2>
          <button
            className="atlas-button-action"
            onClick={() => navigate("brain-map")}
          >
            Open brain map <ArrowRight size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="atlas-card-grid">
          <details
            className="atlas-details"
            onToggle={(event) => {
              if (event.currentTarget.open) setOpenedRecheck(true);
            }}
          >
            <summary>Regulatory recheck and remaining findings</summary>
            {openedRecheck && (
              <Suspense
                fallback={<Loading label="Loading regulatory recheck…" />}
              >
                <RegulatoryReview />
              </Suspense>
            )}
          </details>
          <details className="atlas-details">
            <summary>Generated examples for learning</summary>
            <p>
              {fmt(data.example_tariffs)} generated tariffs across{" "}
              {data.example_discoms} utilities and {data.example_states}{" "}
              jurisdictions. These records are unverified and excluded from
              normal tariff browsing. The example below uses Maharashtra /
              MSEDCL and supplied arithmetic assumptions.
            </p>
            <button
              onClick={() =>
                navigate("workspace", {
                  ...context,
                  state_id: "maharashtra",
                  discom_id: "msedcl",
                  mode: "example",
                  assessment_date: "2025-04-01",
                  consumer_category_id: "ht-industrial-cont",
                  voltage_level: "33 kV",
                })
              }
            >
              Explore a 2025 example
            </button>
          </details>
        </div>
      </section>
    </div>
  );
}

function Workspace({ context, resolution, user, sources, refresh, navigate }) {
  const [name, setName] = useState(""),
    [ges, setGes] = useState(""),
    [generator, setGenerator] = useState(""),
    [projects, setProjects] = useState([]),
    [project, setProject] = useState(null),
    [passports, setPassports] = useState([]),
    [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [question, setQuestion] = useState(""),
    [answer, setAnswer] = useState(null),
    [calendar, setCalendar] = useState(null),
    [tool, setTool] = useState("evidence"),
    [busy, setBusy] = useState(false);
  const key = JSON.stringify(context);
  useEffect(() => {
    if (tool !== "timeline") return;
    const abort = new AbortController();
    request(`/calendar?${query(context)}`, { signal: abort.signal })
      .then((r) => setCalendar({ ...r, key }))
      .catch((e) => {
        if (e.name !== "AbortError") setError(e.message);
      });
    return () => abort.abort();
  }, [context, key, refresh, tool]);
  useEffect(() => {
    const abort = new AbortController();
    if (user)
      request("/projects", { signal: abort.signal })
        .then((r) => setProjects(r.projects))
        .catch((e) => {
          if (e.name !== "AbortError") setError(e.message);
        });
    return () => abort.abort();
  }, [user, refresh]);
  useEffect(() => {
    if (!project || !user) return;
    const abort = new AbortController();
    request(`/passports?project_id=${project.id}`, { signal: abort.signal })
      .then((r) => setPassports(r.passports))
      .catch((e) => {
        if (e.name !== "AbortError") setError(e.message);
      });
    return () => abort.abort();
  }, [project, user]);
  async function action(fn) {
    setError("");
    setMessage("");
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="atlas-tool-grid">
      <section className="atlas-card">
        <div className="atlas-section-heading">
          <h2>Applicable definitions</h2>
          {resolution && (
            <button
              className="atlas-button-action"
              onClick={() => download("atlas-resolution.json", resolution)}
            >
              <Download size={15} />
              Export definitions
            </button>
          )}
        </div>
        {resolution?.components?.length ? (
          <>
            <p>
              {resolution.atlas_version || resolution.example_snapshot}
              <br />
              <small>
                {resolution.effective_from} to {resolution.effective_until} ·
                Calculation version {resolution.calculation_version}
              </small>
            </p>
            <Components components={resolution.components} sources={sources} />
            <details className="atlas-details">
              <summary>Scheduling, banking and other definitions</summary>
              <Json value={resolution.rules} />
            </details>
            <div className="atlas-actions">
              <button className="primary" onClick={() => navigate("scenarios")}>
                <Calculator size={15} aria-hidden="true" /> Use in calculations
              </button>
            </div>
          </>
        ) : (
          <Empty>
            No applicable definitions are available. Complete the context or
            publish a reviewed package. You can select generated examples for
            exploration.
          </Empty>
        )}
      </section>
      <div className="atlas-card">
        <h2>Assessment tools</h2>
        <div
          className="atlas-view-tabs"
          role="group"
          aria-label="Assessment tools"
        >
          {WORKSPACE_TOOLS.map(({ id, label, Icon, tone }) => (
            <button
              key={id}
              type="button"
              aria-pressed={tool === id}
              aria-controls={`atlas-workspace-${id}`}
              onClick={() => setTool(id)}
            >
              <Icon
                size={15}
                className="atlas-tone-icon"
                data-tone={tone}
                aria-hidden="true"
              />
              {label}
            </button>
          ))}
        </div>
        <Notice error={!!error}>{error || message}</Notice>
        <section
          className="atlas-tool-panel"
          id="atlas-workspace-saved"
          hidden={tool !== "saved"}
        >
          <h3>Save an assessment or passport</h3>
          {!user ? (
            <div className="atlas-actions">
              <button type="button" onClick={() => navigate("review")}>
                Sign in to save an assessment
              </button>
            </div>
          ) : (
            <>
              <div className="atlas-form-grid">
                <Field name="Saved assessment">
                  <select
                    value={project?.id || ""}
                    onChange={(e) => {
                      const p = projects.find((p) => p.id === e.target.value);
                      setProject(p || null);
                      setPassports([]);
                      setName(p?.name || "");
                      setGes(p?.ges_id || "");
                      setGenerator(p?.generator_id || "");
                      if (p) navigate("workspace", p.context);
                    }}
                  >
                    <option value="">New assessment</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field name="Assessment name">
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </Field>
                <Field name="GES ID">
                  <input value={ges} onChange={(e) => setGes(e.target.value)} />
                </Field>
                <Field name="Generator ID">
                  <input
                    value={generator}
                    onChange={(e) => setGenerator(e.target.value)}
                  />
                </Field>
              </div>
              <div className="atlas-actions">
                <button
                  disabled={busy || !name.trim()}
                  onClick={() =>
                    action(async () => {
                      const p = await request("/projects", {
                        method: "POST",
                        body: {
                          ...(project || {}),
                          name,
                          ges_id: ges,
                          generator_id: generator,
                          context,
                        },
                      });
                      setProject(p);
                      setProjects((ps) => [
                        p,
                        ...ps.filter((x) => x.id !== p.id),
                      ]);
                      setMessage("Assessment saved.");
                    })
                  }
                >
                  Save current context
                </button>
                <button
                  disabled={
                    busy ||
                    !project ||
                    !["resolved", "example"].includes(resolution?.status) ||
                    Object.keys(context).some(
                      (k) => project.context[k] !== context[k],
                    )
                  }
                  onClick={() =>
                    action(async () => {
                      const p = await request(
                        `/projects/${project.id}/passports`,
                        { method: "POST", body: {} },
                      );
                      setPassports((ps) => [p, ...ps]);
                      setMessage("New passport saved.");
                    })
                  }
                >
                  Create passport
                </button>
              </div>
              {project && (
                <small>
                  Save the current context before creating a passport.
                </small>
              )}
              {passports.map((p) => (
                <div className="atlas-record" key={p.id}>
                  <div>
                    <Badge status={p.resolution.status} />
                    <strong>
                      {p.created_at.slice(0, 10)} · Assessment revision{" "}
                      {p.resolution.project_revision}
                    </strong>
                    <small>
                      {p.resolution.atlas_version ||
                        p.resolution.example_snapshot}
                    </small>
                  </div>
                  <button
                    onClick={() => download(`atlas-passport-${p.id}.json`, p)}
                  >
                    Export passport
                  </button>
                  <Json value={p} />
                </div>
              ))}
            </>
          )}
        </section>
        <section
          className="atlas-tool-panel"
          id="atlas-workspace-timeline"
          hidden={tool !== "timeline"}
        >
          <h3>Tariff and FAC timeline</h3>
          {calendar?.key !== key && !error ? (
            <Loading label="Loading the tariff timeline…" />
          ) : calendar?.entries.length ? (
            calendar.entries.map((p) => (
              <div className="atlas-record" key={p.atlas_version}>
                <Badge status={p.status} />
                <strong>
                  {p.effective_from} to {p.effective_until}
                </strong>
                <p>
                  Energy: {p.energy?.value} {p.energy?.unit} · FAC:{" "}
                  {p.fac?.value} {p.fac?.unit}
                </p>
                <small>{p.atlas_version}</small>
              </div>
            ))
          ) : (
            <Empty>
              No reviewed tariff or FAC periods have been published for this
              combination.
            </Empty>
          )}
          {calendar?.key === key && calendar?.examples.length > 0 && (
            <details>
              <summary>
                {calendar.examples.length} generated historical examples
              </summary>
              {calendar.examples.map((t) => (
                <p key={t.id}>
                  {t.financial_year} · {t.energy_charge} {t.energy_charge_unit}{" "}
                  · FAC {t.fac_fppas} · Example data
                </p>
              ))}
            </details>
          )}
        </section>
        <section
          className="atlas-tool-panel"
          id="atlas-workspace-evidence"
          hidden={tool !== "evidence"}
        >
          <h3>Search the approved package</h3>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              action(async () =>
                setAnswer({
                  ...(await request("/assistant", {
                    method: "POST",
                    body: { context, question },
                  })),
                  key,
                }),
              );
            }}
            className="atlas-inline-form"
          >
            <input
              aria-label="Question about the approved package"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="For example: What is the wheeling charge?"
            />
            <button className="primary" disabled={busy || !question.trim()}>
              <FileSearch size={15} aria-hidden="true" /> Find evidence
            </button>
          </form>
          {answer?.key === key && (
            <>
              <Notice>{answer.answer}</Notice>
              <Components
                components={answer.components || []}
                sources={sources}
              />
            </>
          )}
        </section>
        <section
          className="atlas-tool-panel"
          id="atlas-workspace-contracts"
          hidden={tool !== "contracts"}
        >
          <h3>Export downstream contracts</h3>
          <p>App connections require pilot validation.</p>
          <div className="atlas-actions">
            {[
              "lens",
              "load-dna",
              "gridflex",
              "connect",
              "ledger",
              "guard",
              "lfde",
            ].map((product) => (
              <button
                key={product}
                onClick={() =>
                  action(async () =>
                    download(
                      `atlas-${product}-contract.json`,
                      await request(`/feed/${product}?${query(context)}`),
                    ),
                  )
                }
              >
                {label(product)} contract
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

function Changes({ refresh }) {
  const [packages, setPackages] = useState([]),
    [before, setBefore] = useState(""),
    [after, setAfter] = useState(""),
    [result, setResult] = useState(null),
    [error, setError] = useState("");
  useEffect(() => {
    const a = new AbortController();
    request("/packages", { signal: a.signal })
      .then((r) => setPackages(r.packages))
      .catch((e) => {
        if (e.name !== "AbortError") setError(e.message);
      });
    return () => a.abort();
  }, [refresh]);
  return (
    <section className="atlas-card">
      <h2>Compare rule-set versions</h2>
      <Notice error>{error}</Notice>
      {packages.length < 2 ? (
        <Empty>
          At least two reviewed package versions are needed to compare a
          regulatory change.
        </Empty>
      ) : (
        <>
          <div className="atlas-form-grid">
            {[
              ["Base version", before, setBefore],
              ["Comparison version", after, setAfter],
            ].map(([name, value, setter]) => (
              <Field key={name} name={name}>
                <select
                  value={value}
                  onChange={(e) => {
                    setter(e.target.value);
                    setResult(null);
                  }}
                >
                  <option value="">Select version</option>
                  {packages.map((p) => (
                    <option key={p.atlas_version} value={p.atlas_version}>
                      {p.atlas_version} · {p.publication_status}
                    </option>
                  ))}
                </select>
              </Field>
            ))}
          </div>
          <button
            className="primary"
            disabled={!before || !after}
            onClick={async () => {
              try {
                setResult(
                  await request(`/compare?${query({ before, after })}`),
                );
              } catch (e) {
                setError(e.message);
              }
            }}
          >
            <GitCompareArrows size={16} aria-hidden="true" /> Compare versions
          </button>
        </>
      )}
      {result && (
        <>
          <MetricCards
            label="Version change results"
            metrics={[
              {
                label: "Changed components",
                value: fmt(result.changes.length),
                icon: Boxes,
                tone: "gold",
              },
              {
                label: "Linked assessments",
                value: fmt(result.affected_project_ids.length),
                icon: Files,
                tone: "blue",
              },
              {
                label: "Linked passports",
                value: fmt(result.affected_passport_ids.length),
                icon: PackageCheck,
                tone: "lavender",
              },
            ]}
          />
          <div className="atlas-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Component</th>
                  <th>Before</th>
                  <th>After</th>
                  <th>Change</th>
                </tr>
              </thead>
              <tbody>
                {result.changes.map((c) => (
                  <tr key={c.component_id}>
                    <td>{label(c.component_id)}</td>
                    <td>
                      {c.before?.value} {c.before?.unit}
                    </td>
                    <td>
                      {c.after?.value} {c.after?.unit}
                    </td>
                    <td>{fmt(c.delta)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Notice>{result.action}</Notice>
          <Json value={result} />
        </>
      )}
    </section>
  );
}
export default App;
