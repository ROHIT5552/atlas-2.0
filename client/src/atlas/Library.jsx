import { lazy, useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { request, query, download } from "../services/atlas";
import { Badge, Empty, Field, Notice, Loading } from "./Common";
import { label } from "./format";
const TariffLibrary = lazy(() => import("./TariffLibrary"));
const OpenAccess = lazy(() => import("./OpenAccess"));
const TimeOfDay = lazy(() => import("./TimeOfDay"));
const CentralLaws = lazy(() => import("./CentralLaws"));
const Incentives = lazy(() => import("./Incentives"));
const BrainMap = lazy(() => import("./BrainMap"));

const COLLECTIONS = {
  tariffs: "Tariffs",
  regulatoryDocuments: "Regulation templates",
  todProfiles: "Time of day",
  oaCharges: "Open access charges",
  bankingRules: "Banking",
  captiveRules: "Captive",
  lossRules: "Network losses",
  meteringRules: "Metering",
  schedulingRules: "Scheduling",
  dsmRules: "DSM",
  states: "States",
  discoms: "DISCOMs",
};

export default function Library({
  section = "tariffs",
  context,
  bootstrap,
  navigate,
  user,
  onContextChange,
}) {
  const states = bootstrap.coverage.state_coverage;
  const defaultDiscom =
    context.discom_id ||
    bootstrap.discoms.find((discom) => discom.state_id === context.state_id)
      ?.id ||
    "";
  const [selection, setSelection] = useState(() => {
    const params = new URLSearchParams(location.search);
    return Object.fromEntries(
      ["state_id", "discom_id", "period_id", "category_id"].map((key) => [
        key,
        params.get(`tariff_${key}`) ||
          (key === "discom_id" ? defaultDiscom : context[key]) ||
          "",
      ]),
    );
  });
  const tariffLocationKey = [
    "state_id",
    "discom_id",
    "period_id",
    "category_id",
  ]
    .map(
      (key) => new URLSearchParams(location.search).get(`tariff_${key}`) || "",
    )
    .join("|");
  useEffect(() => {
    if (section !== "tariffs") return;
    const sync = () => {
      const params = new URLSearchParams(location.search);
      const matches =
        params.get("tariff_state_id") === context.state_id &&
        params.get("tariff_discom_id") === defaultDiscom;
      setSelection({
        state_id: context.state_id,
        discom_id: defaultDiscom,
        period_id: matches ? params.get("tariff_period_id") || "" : "",
        category_id: matches ? params.get("tariff_category_id") || "" : "",
      });
    };
    sync();
    addEventListener("popstate", sync);
    return () => removeEventListener("popstate", sync);
  }, [context.state_id, defaultDiscom, tariffLocationKey, section]);
  function selectTariff(update) {
    const next = typeof update === "function" ? update(selection) : update;
    setSelection(next);
    const url = new URL(location.href);
    for (const key of ["state_id", "discom_id", "period_id", "category_id"]) {
      if (next[key]) url.searchParams.set(`tariff_${key}`, next[key]);
      else url.searchParams.delete(`tariff_${key}`);
    }
    history.replaceState({}, "", url);
    onContextChange?.({ state_id: next.state_id, discom_id: next.discom_id });
  }
  return (
    <>
      {section === "brain-map" ? (
        <BrainMap
          context={context}
          bootstrap={bootstrap}
          onContextChange={onContextChange}
          navigate={navigate}
        />
      ) : section === "tod" ? (
        <TimeOfDay context={context} onContextChange={onContextChange} />
      ) : section === "incentives" ? (
        <Incentives
          context={context}
          onContextChange={onContextChange}
          navigate={navigate}
        />
      ) : ["open-access", "settlement", "losses"].includes(section) ? (
        <OpenAccess
          context={context}
          section={section}
          navigate={navigate}
          onContextChange={onContextChange}
        />
      ) : section === "central-laws" ? (
        <CentralLaws
          assessmentDate={context.assessment_date}
          onDateChange={(date) => onContextChange?.({ assessment_date: date })}
        />
      ) : section === "regulations" ? (
        <section
          className="atlas-card atlas-record-catalogue"
          aria-label="Library records"
        >
          <div className="atlas-form-grid atlas-record-jurisdiction">
            <Field name="Regulation state / UT">
              <select
                value={context.state_id}
                onChange={(e) => onContextChange({ state_id: e.target.value })}
              >
                {states.map((state) => (
                  <option key={state.id} value={state.id}>
                    {state.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field name="Regulation DISCOM">
              <select
                value={context.discom_id}
                onChange={(e) => onContextChange({ discom_id: e.target.value })}
              >
                <option value="">All DISCOMs in this state</option>
                {bootstrap.discoms
                  .filter((discom) => discom.state_id === context.state_id)
                  .map((discom) => (
                    <option key={discom.id} value={discom.id}>
                      {discom.name || discom.short_name || discom.id}
                    </option>
                  ))}
              </select>
            </Field>
          </div>
          <RecordCatalogue
            key={`${context.state_id}:${context.discom_id}`}
            context={context}
          />
        </section>
      ) : !bootstrap.discoms.some((d) => d.state_id === context.state_id) ? (
        <section className="atlas-card" aria-label="Tariff catalogue gap">
          <h2>Tariff references still needed</h2>
          <Field name="State">
            <select
              value={context.state_id}
              onChange={(event) =>
                onContextChange({ state_id: event.target.value })
              }
            >
              {states.map((state) => (
                <option key={state.id} value={state.id}>
                  {state.name}
                </option>
              ))}
            </select>
          </Field>
          <Empty>
            No utility tariff catalogue is recorded yet for{" "}
            {states.find((state) => state.id === context.state_id)?.name ||
              label(context.state_id)}
            . Rates and connection categories remain unavailable until its
            tariff schedule is added.
          </Empty>
          <button onClick={() => navigate("open-access")}>
            Browse this state’s open-access references
          </button>
        </section>
      ) : (
        <TariffLibrary
          bootstrap={{ ...bootstrap, states }}
          context={context}
          navigate={navigate}
          user={user}
          selection={selection}
          setSelection={selectTariff}
        />
      )}
    </>
  );
}

function RecordCatalogue({ context }) {
  const inspector = useRef(null);
  const openedFrom = useRef(null);
  const [kind, setKind] = useState("regulatoryDocuments");
  const [filter, setFilter] = useState("");
  const [scope, setScope] = useState("context");
  const [offset, setOffset] = useState(0);
  const [limit, setLimit] = useState(25);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [selected, setSelected] = useState(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    const timer = setTimeout(
      () => {
        request(
          `/catalogue/${kind}?${query({
            q: filter.trim(),
            limit,
            offset,
            ...(scope === "context"
              ? { state_id: context.state_id, discom_id: context.discom_id }
              : {}),
          })}`,
          { signal: abort.signal },
        )
          .then((r) => {
            setData(r);
            setError("");
            setBusy(false);
          })
          .catch((e) => {
            if (e.name !== "AbortError") {
              setError(e.message);
              setBusy(false);
            }
          });
      },
      filter ? 250 : 0,
    );
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [
    kind,
    filter,
    limit,
    offset,
    scope,
    context.state_id,
    context.discom_id,
    retry,
  ]);
  function change(setter, value) {
    setter(value);
    setOffset(0);
    setSelected(null);
    setBusy(true);
    setError("");
    setData(null);
  }
  function move(next) {
    setOffset(next);
    setBusy(true);
    setError("");
    setSelected(null);
  }
  useEffect(() => {
    if (selected) inspector.current?.focus();
  }, [selected]);
  const rows = data?.records || [],
    page = data?.pagination;
  return (
    <>
      <div className="atlas-form-grid atlas-record-filters">
        <Field name="Record collection">
          <select
            value={kind}
            onChange={(e) => change(setKind, e.target.value)}
          >
            {Object.entries(COLLECTIONS).map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
        </Field>
        <Field name="Filter records">
          <input
            type="search"
            value={filter}
            onChange={(e) => change(setFilter, e.target.value)}
            placeholder="Name, year or category"
          />
        </Field>
        <Field name="Library scope">
          <select
            value={scope}
            onChange={(e) => change(setScope, e.target.value)}
          >
            <option value="context">Current state and DISCOM</option>
            <option value="all">All states and DISCOMs</option>
          </select>
        </Field>
        <Field name="Records per page">
          <select
            value={limit}
            onChange={(e) => change(setLimit, Number(e.target.value))}
          >
            {[25, 50, 100].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <small>Generated records have no verified document link.</small>
      <Notice error>{error}</Notice>
      {error && (
        <button
          onClick={() => {
            setBusy(true);
            setError("");
            setRetry((n) => n + 1);
          }}
        >
          Try again
        </button>
      )}
      <div className={selected ? "atlas-tool-grid" : undefined}>
        <div aria-busy={busy} className="atlas-library-content">
          {busy ? (
            <Loading label="Loading matching records…" />
          ) : (
            !error && (
              <>
                <div className="atlas-section-heading">
                  <p role="status">
                    {page?.total
                      ? `${offset + 1}–${Math.min(offset + limit, page.total)} of ${page.total} matching records`
                      : "0 matching records"}
                  </p>
                  <button
                    disabled={!rows.length}
                    onClick={() =>
                      download(
                        `atlas-${kind}-page-${Math.floor(offset / limit) + 1}.json`,
                        {
                          collection: kind,
                          scope,
                          filters: {
                            q: filter,
                            ...(scope === "context"
                              ? {
                                  state_id: context.state_id,
                                  discom_id: context.discom_id,
                                }
                              : {}),
                          },
                          ...data,
                        },
                      )
                    }
                  >
                    <Download size={16} /> Export this page
                  </button>
                </div>
                {rows.length ? (
                  <div
                    className="atlas-table-wrap"
                    tabIndex={0}
                    role="region"
                    aria-label="Scrollable library table"
                  >
                    <table>
                      <caption className="atlas-sr-only">
                        {COLLECTIONS[kind]} matching the selected filters
                      </caption>
                      <thead>
                        <tr>
                          <th scope="col">Record</th>
                          <th scope="col">Period / scope</th>
                          <th scope="col">Review status</th>
                          <th scope="col">Details</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((r) => (
                          <tr key={r.id}>
                            <td>
                              {r.name ||
                                r.tariff_category_name ||
                                r.title ||
                                r.document_title ||
                                r.oa_type ||
                                r.id}
                              <small>{r.id}</small>
                            </td>
                            <td>
                              {r.financial_year ||
                                r.voltage_level ||
                                r.effective_from ||
                                r.state_id ||
                                "—"}
                            </td>
                            <td>
                              <Badge status={r.review_status} />
                            </td>
                            <td>
                              <button
                                onClick={(event) => {
                                  openedFrom.current = event.currentTarget;
                                  setSelected(r);
                                }}
                                aria-expanded={selected?.id === r.id}
                                aria-controls="library-record-details"
                              >
                                Open record
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <Empty>
                    No records match. Clear the filter or browse all states and
                    DISCOMs.
                  </Empty>
                )}
                <nav className="atlas-pagination" aria-label="Library pages">
                  <button
                    disabled={offset === 0}
                    onClick={() => move(Math.max(0, offset - limit))}
                  >
                    Previous page
                  </button>
                  <span>
                    Page {Math.floor(offset / limit) + 1} of{" "}
                    {Math.max(1, Math.ceil((page?.total || 0) / limit))}
                  </span>
                  <button
                    disabled={!page?.has_more}
                    onClick={() => move(offset + limit)}
                  >
                    Next page
                  </button>
                </nav>
              </>
            )
          )}
        </div>
        {selected && (
          <section
            className="atlas-inspector atlas-card"
            ref={inspector}
            tabIndex={-1}
            id="library-record-details"
            aria-label="Record details"
          >
            <div className="atlas-section-heading">
              <h2>Record details</h2>
              <button
                onClick={() => {
                  setSelected(null);
                  openedFrom.current?.focus();
                }}
              >
                Close details
              </button>
            </div>
            <p>
              {selected.id} · Revision {selected.revision}
            </p>
            <pre>{JSON.stringify(selected, null, 2)}</pre>
          </section>
        )}
      </div>
    </>
  );
}
