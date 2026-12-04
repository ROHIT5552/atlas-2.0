import { useEffect, useState } from "react";
import {
  ArrowRight,
  CalendarRange,
  Download,
  ListFilter,
  RotateCw,
} from "lucide-react";
import { request, query, download } from "../services/atlas";
import { Field, Notice, Loading, Empty, Badge, Json } from "./Common";
import { fmt, label } from "./format";
import AskAtlas from "./AskAtlas";
import TodSchedule from "./TodSchedule";
import "./library-query.css";

function useTariffs(filters) {
  const fingerprint = query(filters);
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    request(`/tariff-library?${fingerprint}`, { signal: abort.signal })
      .then((data) => {
        if (!abort.signal.aborted) setResult({ fingerprint, data });
      })
      .catch((error) => {
        if (error.name !== "AbortError" && !abort.signal.aborted)
          setResult({ fingerprint, error: error.message });
      });
    return () => abort.abort();
  }, [fingerprint, attempt]);
  const current = result?.fingerprint === fingerprint ? result : null;
  return {
    data: current?.data,
    error: current?.error,
    retry: () => setAttempt((n) => n + 1),
    loading: !current,
  };
}

// Assessment category options come from tariffs, never the generic entity master.
export function TariffCategorySelect({ context, onChange }) {
  const { data, error, loading, retry } = useTariffs({
    state_id: context.state_id,
    discom_id: context.discom_id,
    assessment_date: context.assessment_date,
    mode: context.mode,
  });
  const categories = data?.assessment_categories || [];
  const selected = categories.find(
    (c) => c.consumer_category_id === context.consumer_category_id,
  );
  return (
    <div>
      <Field
        name="Consumer / connection category"
        hint={
          error ||
          (!loading && !categories.length
            ? context.mode === "published"
              ? "Browse the library for pending tariff references."
              : "No example tariff for this DISCOM and date."
            : undefined)
        }
      >
        <select
          value={selected?.id || ""}
          disabled={loading || !categories.length}
          onChange={(e) => {
            const c = categories.find((c) => c.id === e.target.value);
            if (!c) {
              onChange({ consumer_category_id: "", voltage_level: "" });
              return;
            }
            const voltage = c.voltage_levels.includes(context.voltage_level)
              ? context.voltage_level
              : c.voltage_levels.length === 1
                ? c.voltage_levels[0]
                : "";
            onChange({
              consumer_category_id: c.consumer_category_id,
              voltage_level: voltage,
            });
          }}
        >
          <option value="">
            {loading ? "Loading categories…" : "Choose a tariff category"}
          </option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.code ? `${c.code} · ` : ""}
              {c.name}
            </option>
          ))}
        </select>
      </Field>
      {error && (
        <button className="atlas-button-action" type="button" onClick={retry}>
          <RotateCw size={15} aria-hidden="true" /> Retry categories
        </button>
      )}
    </div>
  );
}

export default function TariffLibrary({
  bootstrap,
  context,
  navigate,
  selection,
  setSelection,
  user,
}) {
  const [showExamples, setShowExamples] = useState(() => {
    const p = new URLSearchParams(location.search);
    return (
      p.get("tariff_show_examples") === "true" ||
      p.get("tariff_period_id")?.startsWith("example:") ||
      false
    );
  });
  useEffect(() => {
    const sync = () => {
      const p = new URLSearchParams(location.search);
      setShowExamples(
        p.get("tariff_show_examples") === "true" ||
          p.get("tariff_period_id")?.startsWith("example:") ||
          false,
      );
    };
    addEventListener("popstate", sync);
    return () => removeEventListener("popstate", sync);
  }, []);
  const { data, error, loading, retry } = useTariffs({
    ...selection,
    mode: showExamples ? "" : "reference",
  });
  const detail = data?.detail;
  const period = data?.periods.find((p) => p.id === data.selected_period_id);
  useEffect(() => {
    const url = new URL(location.href);
    const current = {
      ...selection,
      period_id: data?.selected_period_id || selection.period_id,
      category_id: data?.selected_category_id || selection.category_id,
    };
    for (const key of ["state_id", "discom_id", "period_id", "category_id"]) {
      if (current[key]) url.searchParams.set(`tariff_${key}`, current[key]);
      else url.searchParams.delete(`tariff_${key}`);
    }
    history.replaceState({}, "", url);
  }, [selection, data]);
  const refs = [
    ...(detail?.sources || []),
    ...(detail?.rates.flatMap((r) => r.source_references) || []),
    ...(detail?.tod.flatMap((t) => t.source_references || []) || []),
  ];
  const distinctRefs = [
    ...new Map(refs.map((r) => [`${r.url || r.title}:${r.page}`, r])).values(),
  ];
  return (
    <section
      className="atlas-tool-grid atlas-library-query-grid"
      aria-label="Tariff library"
    >
      <section
        className="atlas-card atlas-library-filters"
        aria-labelledby="atlas-tariff-filters"
      >
        <h2 id="atlas-tariff-filters">Tariff filters</h2>
        <div className="atlas-form-grid atlas-tariff-controls">
          <Field name="State">
            <select
              value={selection.state_id}
              onChange={(e) =>
                setSelection({
                  state_id: e.target.value,
                  discom_id:
                    bootstrap.discoms.find((d) => d.state_id === e.target.value)
                      ?.id || "",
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
          <Field
            name="DISCOM"
            hint="Recorded utilities only; licensed areas and current names still need review."
          >
            <select
              value={selection.discom_id}
              onChange={(e) =>
                setSelection({
                  state_id: selection.state_id,
                  discom_id: e.target.value,
                })
              }
            >
              {bootstrap.discoms
                .filter((d) => d.state_id === selection.state_id)
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name || d.short_name || d.id}
                  </option>
                ))}
            </select>
          </Field>
          <Field name="Tariff period">
            <select
              disabled={loading || !data?.periods.length}
              value={data?.selected_period_id || ""}
              onChange={(e) =>
                setSelection((s) => ({
                  state_id: s.state_id,
                  discom_id: s.discom_id,
                  period_id: e.target.value,
                }))
              }
            >
              {!data?.periods.length && (
                <option value="">
                  {loading ? "Loading periods…" : "No tariff periods recorded"}
                </option>
              )}
              {data?.periods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </Field>
          <Field name="Consumer / connection category">
            <select
              disabled={loading || !data?.categories.length}
              value={data?.selected_category_id || ""}
              onChange={(e) =>
                setSelection((s) => ({
                  ...s,
                  period_id: data.selected_period_id,
                  category_id: e.target.value,
                }))
              }
            >
              {!data?.categories.length && (
                <option value="">
                  {loading
                    ? "Loading categories…"
                    : "No tariff categories recorded"}
                </option>
              )}
              {data?.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code ? `${c.code} · ` : ""}
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <label className="atlas-check">
          <input
            type="checkbox"
            checked={showExamples}
            onChange={(e) => {
              const enabled = e.target.checked;
              const url = new URL(location.href);
              if (enabled) url.searchParams.set("tariff_show_examples", "true");
              else url.searchParams.delete("tariff_show_examples");
              for (const key of ["tariff_period_id", "tariff_category_id"])
                url.searchParams.delete(key);
              history.replaceState({}, "", url);
              setShowExamples(enabled);
              setSelection({
                state_id: selection.state_id,
                discom_id: selection.discom_id,
              });
            }}
          />
          Include generated examples
        </label>
      </section>
      <section
        className="atlas-card atlas-library-output"
        aria-labelledby="atlas-tariff-result"
      >
        <div className="atlas-section-heading atlas-library-result-heading">
          <h2 id="atlas-tariff-result">
            {detail
              ? detail.code
                ? detail.code + " · " + detail.name
                : detail.name
              : "Category rates"}
          </h2>
          <div className="atlas-library-actions">
            {detail && <Badge status={detail.review_status} />}
            <button
              className="atlas-button-action atlas-button-light"
              type="button"
              disabled={!detail}
              onClick={() =>
                download(`atlas-tariff-category-${selection.discom_id}.json`, {
                  state: data.state,
                  discom: data.discom,
                  period,
                  category: detail,
                  commercial_use: detail.commercial_use,
                  warnings: data.warnings,
                })
              }
            >
              <Download size={16} aria-hidden="true" /> Export category
            </button>
          </div>
        </div>
        {loading && <Loading label="Loading the tariff schedule…" />}
        <Notice error>{error}</Notice>
        {data?.warnings
          .filter((w) => w.includes("failed current evidence"))
          .map((w) => (
            <Notice error key={w}>
              {w}
            </Notice>
          ))}
        {error && (
          <button className="atlas-button-action" type="button" onClick={retry}>
            <RotateCw size={15} aria-hidden="true" /> Retry tariff schedule
          </button>
        )}
        {!loading && !error && !detail && (
          <Empty>
            No tariff schedule is recorded for this selection. Source review is
            still required.
          </Empty>
        )}
        {detail && (
          <div aria-live="polite">
            <div className="atlas-library-facts">
              <span className="atlas-inline-stat" data-tone="blue">
                <CalendarRange
                  className="atlas-tone-icon"
                  size={16}
                  aria-hidden="true"
                />
                {period.effective_from} to{" "}
                {period.effective_until || "End date not established"}
              </span>
              <span className="atlas-inline-stat" data-tone="aqua">
                <ListFilter
                  className="atlas-tone-icon"
                  size={16}
                  aria-hidden="true"
                />
                <span>
                  <strong>{fmt(data.categories.length)}</strong> categories in
                  this schedule
                </span>
              </span>
            </div>
            {period.source_type === "example" ? (
              <Notice>
                Generated example. Codes, values and reference titles are
                unverified.
              </Notice>
            ) : (
              period.source_type !== "published" && (
                <Notice>
                  Source extract awaiting review. These base references cannot
                  supply an approved calculation.
                </Notice>
              )
            )}
            {!detail.rates.length && (
              <Empty>
                The category is identified in the order; its rate bands have not
                yet been extracted.
              </Empty>
            )}
            {detail.rates.map((r) => (
              <div key={r.id} className="atlas-tariff-variant">
                <h3>
                  {r.voltage || "Voltage not recorded"}
                  {r.band ? ` · ${r.band}` : ""}
                  {r.context?.procurement_type
                    ? ` · ${label(r.context.procurement_type)}`
                    : ""}
                </h3>
                <div
                  className="atlas-table-wrap"
                  tabIndex={0}
                  role="region"
                  aria-label={`Rates for ${r.band || r.voltage || "category"}`}
                >
                  <table>
                    <caption className="atlas-sr-only">
                      {detail.code} rates at {r.voltage} {r.band || ""}
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Charge</th>
                        <th scope="col">Value</th>
                        <th scope="col">Unit / basis</th>
                      </tr>
                    </thead>
                    <tbody>
                      {r.charges.map((v, i) => (
                        <tr key={`${v.name}-${i}`}>
                          <th scope="row">{label(v.name)}</th>
                          <td className="numeric">
                            {v.value === null
                              ? "Not assessed / dash in source"
                              : v.value.toLocaleString("en-IN", {
                                  maximumFractionDigits: 6,
                                })}
                          </td>
                          <td>
                            {v.unit}
                            {v.basis && <small>{label(v.basis)}</small>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {r.conditions.length > 0 && (
                  <details className="atlas-details">
                    <summary>
                      Conditions and adjustments · {r.band || r.voltage}
                    </summary>
                    <ul>
                      {r.conditions.map((v, i) => (
                        <li key={i}>{v}</li>
                      ))}
                    </ul>
                  </details>
                )}
                {r.context && (
                  <button
                    className="atlas-button-action atlas-button-light"
                    type="button"
                    onClick={() =>
                      navigate("workspace", {
                        ...context,
                        ...r.context,
                        procurement_type:
                          r.context.procurement_type ||
                          context.procurement_type,
                      })
                    }
                  >
                    {period.source_type === "example"
                      ? "Explore this example"
                      : "Use for assessment"}
                    <ArrowRight size={16} aria-hidden="true" />
                  </button>
                )}
              </div>
            ))}
            <AskAtlas
              key={`${data.state.id}:${data.discom.id}:${data.selected_period_id}:${data.selected_category_id}:${context.assessment_date}`}
              assessmentDate={context.assessment_date}
              scope={{
                state_id: data.state.id,
                discom_id: data.discom.id,
                period_id: data.selected_period_id,
                category_id: data.selected_category_id,
              }}
              period={period}
              category={detail}
              user={user}
              navigate={navigate}
            />
            <details className="atlas-details">
              <summary>Time-of-day schedules</summary>
              {!detail.tod.length ? (
                <Empty>
                  No ToD schedule is linked to this category and period. This
                  does not establish a zero ToD charge.
                </Empty>
              ) : (
                detail.tod.map((t) => (
                  <div key={t.profile_id}>
                    {(t.voltage || t.season) && (
                      <p>
                        {t.voltage || t.season}
                        {t.route ? ` · ${label(t.route)}` : ""}
                      </p>
                    )}
                    {t.effective_from && (
                      <p>
                        {t.voltage_scope} · {t.effective_from} to{" "}
                        {t.effective_until}
                      </p>
                    )}
                    <TodSchedule
                      profile={t}
                      assessmentDate={
                        context.assessment_date < period.effective_from ||
                        (period.effective_until &&
                          context.assessment_date > period.effective_until)
                          ? period.effective_from
                          : context.assessment_date
                      }
                    />
                    {t.conditions?.length > 0 && (
                      <ul>
                        {t.conditions.map((c) => (
                          <li key={c}>{c}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))
              )}
            </details>
            <details className="atlas-details">
              <summary>Source order and category conditions</summary>
              {detail.conditions.length > 0 && (
                <p>{detail.conditions.join(" ")}</p>
              )}
              {distinctRefs.length ? (
                <ul>
                  {distinctRefs.map((ref, i) => (
                    <li key={i}>
                      {ref.url ? (
                        <a href={ref.url} target="_blank" rel="noreferrer">
                          {ref.title}
                        </a>
                      ) : (
                        ref.title
                      )}
                      <small>
                        {ref.page ? `Page ${ref.page}` : "Page not recorded"}
                        {ref.clause ? ` · ${ref.clause}` : ""}
                      </small>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>Source references are not recorded.</Empty>
              )}
            </details>
            <Json value={{ period, category: detail }} />
          </div>
        )}
      </section>
    </section>
  );
}
