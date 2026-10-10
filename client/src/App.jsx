import { label, fmt } from "./atlas/format";
import React, { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  Compass,
  FolderOpen,
  Library,
  Calculator,
  GitCompareArrows,
  ClipboardCheck,
  ArrowRight,
  LogOut,
  Download,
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
import { TariffCategorySelect } from "./atlas/TariffLibrary";
const Scenarios = lazy(() => import("./atlas/Scenarios"));
const Review = lazy(() => import("./atlas/Review"));
const RegulatoryReview = lazy(() => import("./atlas/RegulatoryReview"));
import "./atlas/atlas.css";

const NAV = [
  ["coverage", "Coverage", Compass],
  ["workspace", "Project workspace", FolderOpen],
  ["library", "Library", Library],
  ["scenarios", "Calculations", Calculator],
  ["changes", "Changes", GitCompareArrows],
  ["review", "Data review", ClipboardCheck],
];

const TODAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(new Date());

const INITIAL = {
  state_id: "maharashtra",
  discom_id: "msedcl",
  consumer_category_id: "",
  voltage_level: "",
  generator_state_id: "",
  generator_voltage: "",
  procurement_type: "third-party",
  assessment_date: TODAY,
  mode: "published",
};

function locationState() {
  const p = new URLSearchParams(location.search);
  return {
    page: NAV.some(([key]) => key === p.get("view"))
      ? p.get("view")
      : "coverage",
    context: Object.fromEntries(
      Object.entries(INITIAL).map(([k, v]) => [k, p.get(k) || v]),
    ),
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
  function navigate(page, c = context) {
    history.pushState({}, "", `?${query({ view: page, ...c })}`);
    setLoc({ page, context: c });
    if (page !== loc.page) window.scrollTo({ top: 0, behavior: "instant" });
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
  useEffect(() => {
    main.current?.focus({ preventScroll: true });
    document.title = `${NAV.find(([key]) => key === loc.page)?.[1] || "Workspace"} · NewRa Atlas`;
  }, [loc.page, isReady]);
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
    return () => removeEventListener("popstate", onPop);
  }, []);
  useEffect(() => {
    const abort = new AbortController();
    Promise.all([
      request("/bootstrap", { signal: abort.signal }),
      request("/sources", { signal: abort.signal }),
      request("/session", { signal: abort.signal }),
    ])
      .then(([b, s, u]) => {
        setBootstrap(b);
        setSources(s.sources);
        setUser(u.user);
        setStartupError("");
      })
      .catch((e) => {
        if (e.name !== "AbortError") setStartupError(e.message);
      });
    return () => abort.abort();
  }, [refresh]);
  useEffect(() => {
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
  }, [context, fingerprint, refresh]);
  const current = resolution?.fingerprint === fingerprint ? resolution : null;
  const resolutionError =
    resolutionFailure?.fingerprint === fingerprint
      ? resolutionFailure.message
      : "";
  const reload = () => setRefresh((n) => n + 1);
  function selectSearch(item) {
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
    navigate(item.type === "Regulation" ? "library" : "workspace", c);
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
          onClick={() => navigate("coverage")}
          aria-label="NewRa Atlas home"
        >
          <span className="atlas-mark">N</span>
          <span>
            NewRa <strong>Atlas</strong>
          </span>
        </button>
        <Search onSelect={selectSearch} />
        <span className="atlas-account">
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
          <button onClick={() => navigate("review")}>Sign in</button>
        )}
      </header>
      <div className="atlas-layout">
        <aside className="atlas-sidebar">
          <nav aria-label="Main navigation">
            {NAV.map(([key, name, Icon]) => (
              <button
                key={key}
                aria-current={loc.page === key ? "page" : undefined}
                onClick={() => navigate(key)}
              >
                <Icon size={19} />
                <span>{name}</span>
                {loc.page === key && <ArrowRight size={15} />}
              </button>
            ))}
          </nav>
          <div className="atlas-sidebar-note">
            <strong>One context. Traceable rules.</strong>
            <p>
              Every result keeps its assessment date, evidence and package
              version.
            </p>
            <span>Atlas 2.1</span>
          </div>
        </aside>
        <main id="atlas-main" className="atlas-main" ref={main} tabIndex={-1}>
          <Notice error={!!startupError}>{startupError}</Notice>
          <div className="atlas-page-heading">
            <h1>{NAV.find(([key]) => key === loc.page)?.[1]}</h1>
            <p>
              {
                {
                  coverage:
                    "See what is published, what is missing and what needs review.",
                  workspace:
                    "Resolve the applicable definitions and keep a reproducible project passport.",
                  library:
                    "Browse DISCOM tariff categories, rates, time of day and source orders.",
                  scenarios:
                    "Calculate from the selected package with explicit inputs and assumptions.",
                  changes:
                    "Compare immutable versions and identify projects that need reassessment.",
                  review:
                    "Register evidence, review applicability and publish approved packages.",
                }[loc.page]
              }
            </p>
          </div>
          {!["coverage", "library"].includes(loc.page) && (
            <details
              className="atlas-context-fold"
              key={loc.page}
              open={["workspace", "scenarios"].includes(loc.page)}
            >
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
                  <TariffCategorySelect
                    context={context}
                    onChange={changeContext}
                  />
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
                  <Field name="Assessment date">
                    <input
                      type="date"
                      value={context.assessment_date}
                      onChange={(e) =>
                        changeContext({ assessment_date: e.target.value })
                      }
                    />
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
            {loc.page === "coverage" && (
              <Coverage
                data={bootstrap.coverage}
                navigate={navigate}
                context={context}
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
            {loc.page === "library" && (
              <Catalogue
                key={`${context.state_id}:${context.discom_id}`}
                user={user}
                context={context}
                bootstrap={bootstrap}
                navigate={navigate}
              />
            )}
            {loc.page === "scenarios" && (
              <Scenarios
                key={fingerprint}
                context={context}
                resolution={current}
              />
            )}
            {loc.page === "changes" && <Changes refresh={refresh} />}
            {loc.page === "review" && (
              <Review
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

function Coverage({ data, navigate, context }) {
  return (
    <>
      <div className="atlas-metrics">
        <div>
          <span>Published packages</span>
          <strong>{data.published_packages}</strong>
          <small>Exact applicability combinations</small>
        </div>
        <div>
          <span>Reviewed sources</span>
          <strong>{data.reviewed_sources}</strong>
          <small>{data.pending_sources} awaiting review</small>
        </div>
        <div>
          <span>Example tariffs</span>
          <strong>{fmt(data.example_tariffs)}</strong>
          <small>
            {data.example_discoms} DISCOMs · {data.example_states} states /
            territories
          </small>
        </div>
      </div>
      <Suspense fallback={<Loading label="Loading regulatory recheck…" />}>
        <RegulatoryReview />
      </Suspense>
      <section className="atlas-section">
        <div className="atlas-section-heading">
          <h2>
            {data.published_packages
              ? "Published coverage"
              : "Ready for evidence review"}
          </h2>
          <button className="primary" onClick={() => navigate("review")}>
            Open data review <ArrowRight size={16} />
          </button>
        </div>
        <p>
          {data.published_packages
            ? "Select a context in the workspace to check the exact applicable package."
            : "The existing catalogue was generated from templates. Atlas now keeps those records as examples while source-backed packages go through independent review."}
        </p>
        <div className="atlas-actions">
          <button onClick={() => navigate("workspace")}>
            Open project workspace
          </button>
          <button
            onClick={() =>
              navigate("workspace", {
                ...context,
                mode: "example",
                assessment_date: "2025-04-01",
                consumer_category_id: "ht-industrial-cont",
                voltage_level: "33 kV",
              })
            }
          >
            Explore a 2025 example
          </button>
        </div>
        {data.overdue_source_ids.length > 0 && (
          <Notice>
            {data.overdue_source_ids.length} source checks are overdue.
          </Notice>
        )}
      </section>
      <section className="atlas-section">
        <h2>Coverage across states and territories</h2>
        <p>
          The national list includes jurisdictions with no example records.
          Source screening and published package approval are separate.
        </p>
        <div className="atlas-table-wrap">
          <table>
            <thead>
              <tr>
                <th>State / territory</th>
                <th>Example tariffs</th>
                <th>Published packages</th>
                <th>Source screening</th>
                <th>Next step</th>
              </tr>
            </thead>
            <tbody>
              {data.state_coverage.map((s) => (
                <tr key={s.id}>
                  <td>{s.name}</td>
                  <td className="numeric">{s.example_tariffs}</td>
                  <td className="numeric">{s.published_packages}</td>
                  <td>{label(s.screening_status)}</td>
                  <td>
                    {s.in_example_catalogue ? (
                      <button
                        className="link"
                        onClick={() =>
                          navigate("library", {
                            ...context,
                            state_id: s.id,
                            discom_id: "",
                          })
                        }
                      >
                        Browse records <ArrowRight size={13} />
                      </button>
                    ) : s.source_url ? (
                      <a href={s.source_url} target="_blank" rel="noreferrer">
                        Check official source
                      </a>
                    ) : (
                      "Source review needed"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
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
    [busy, setBusy] = useState(false);
  const key = JSON.stringify(context);
  useEffect(() => {
    const abort = new AbortController();
    request(`/calendar?${query(context)}`, { signal: abort.signal })
      .then((r) => setCalendar({ ...r, key }))
      .catch((e) => {
        if (e.name !== "AbortError") setError(e.message);
      });
    return () => abort.abort();
  }, [context, key, refresh]);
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
    <>
      <section className="atlas-section">
        <div className="atlas-section-heading">
          <h2>Applicable definitions</h2>
          {resolution && (
            <button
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
              <button onClick={() => navigate("scenarios")}>
                Use in calculations <ArrowRight size={15} />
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
      <Notice error={!!error}>{error || message}</Notice>
      <section className="atlas-section">
        <h2>Project and regulatory passport</h2>
        <p>
          Save a project, then freeze its definitions and assumptions in a new
          passport. Existing passports retain their original version.
        </p>
        {!user ? (
          <Empty>
            Sign in under Data review to save projects and passports.
          </Empty>
        ) : (
          <>
            <div className="atlas-form-grid">
              <Field name="Saved project">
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
                  <option value="">New project</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field name="Project name">
                <input value={name} onChange={(e) => setName(e.target.value)} />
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
                    setMessage("Project saved.");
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
                    {p.created_at.slice(0, 10)} · Project revision{" "}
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
      <section className="atlas-section">
        <h2>Tariff and FAC timeline</h2>
        {calendar?.key === key && calendar?.entries.length ? (
          calendar.entries.map((p) => (
            <div className="atlas-record" key={p.atlas_version}>
              <Badge status={p.status} />
              <strong>
                {p.effective_from} to {p.effective_until}
              </strong>
              <p>
                Energy: {p.energy?.value} {p.energy?.unit} · FAC: {p.fac?.value}{" "}
                {p.fac?.unit}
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
                {t.financial_year} · {t.energy_charge} {t.energy_charge_unit} ·
                FAC {t.fac_fppas} · Example data
              </p>
            ))}
          </details>
        )}
      </section>
      <section className="atlas-section">
        <h2>Find approved evidence</h2>
        <p>
          Search the selected package for components and their source citations.
        </p>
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
          <button disabled={busy || !question.trim()}>Find evidence</button>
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
      <section className="atlas-section">
        <h2>Downstream contracts</h2>
        <p>
          Versioned adapters are available for Lens, Load DNA, GridFlex,
          Connect, Ledger, Guard and LFDE. App connections still need to pass
          their pilot checks.
        </p>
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
    </>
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
    <section className="atlas-section">
      <h2>Version comparison and project exposure</h2>
      <p>
        Choose two recorded versions. Refreshing a project is an explicit
        action; historic passports are preserved.
      </p>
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
            Compare versions
          </button>
        </>
      )}
      {result && (
        <>
          <p>
            {result.changes.length} changed components ·{" "}
            {result.affected_project_ids.length} linked projects ·{" "}
            {result.affected_passport_ids.length} passports
          </p>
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
