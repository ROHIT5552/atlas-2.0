import { useEffect, useState } from "react";
import { request, query, download } from "../services/atlas";
import { Field, Notice, Loading, Empty, Badge, Json } from "./Common";
import { label } from "./format";
import AskAtlas from "./AskAtlas";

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
          loading
            ? "Loading categories from this tariff period…"
            : error ||
              (categories.length
                ? "Categories listed in this DISCOM's tariff records."
                : context.mode === "published"
                  ? "No published tariff categories for this DISCOM and date. Browse Library for pending references."
                  : "No example tariff for this DISCOM and date.")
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
      {error && <button onClick={retry}>Retry categories</button>}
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
  const { data, error, loading, retry } = useTariffs(selection);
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
  ];
  const distinctRefs = [
    ...new Map(refs.map((r) => [`${r.url || r.title}:${r.page}`, r])).values(),
  ];
  return (
    <section className="atlas-section" aria-label="Tariff library">
      <div className="atlas-section-heading">
        <h2>Find a tariff category</h2>
        <button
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
          Export category
        </button>
      </div>
      <p>
        Choose a state, DISCOM and tariff period. Consumer and connection
        categories follow that schedule.
      </p>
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
        <Field name="DISCOM">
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
      {loading && <Loading label="Loading the tariff schedule…" />}
      <Notice error>{error}</Notice>
      {error && <button onClick={retry}>Retry tariff schedule</button>}
      {!loading && !error && !detail && (
        <Empty>
          No tariff schedule is recorded for this selection. Source review is
          still required.
        </Empty>
      )}
      {detail && (
        <div aria-live="polite">
          <div className="atlas-section-heading">
            <h3>
              {detail.code ? `${detail.code} · ` : ""}
              {detail.name}
            </h3>
            <Badge status={detail.review_status} />
          </div>
          <p>
            {period.effective_from} to{" "}
            {period.effective_until || "End date not established"} ·{" "}
            {data.categories.length} categories in this schedule
          </p>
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
          <AskAtlas
            key={`${data.state.id}:${data.discom.id}:${data.selected_period_id}:${data.selected_category_id}`}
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
          <h3>Rates</h3>
          {!detail.rates.length && (
            <Empty>
              The category is identified in the order; its rate bands have not
              yet been extracted.
            </Empty>
          )}
          {detail.rates.map((r) => (
            <div key={r.id} className="atlas-tariff-variant">
              <h4>
                {r.voltage || "Voltage not recorded"}
                {r.context?.procurement_type
                  ? ` · ${label(r.context.procurement_type)}`
                  : ""}
              </h4>
              <div
                className="atlas-table-wrap"
                tabIndex={0}
                role="region"
                aria-label={`Rates for ${r.voltage || "category"}`}
              >
                <table>
                  <caption className="atlas-sr-only">
                    {detail.code} rates at {r.voltage}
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
                  <summary>Conditions and adjustments · {r.voltage}</summary>
                  <ul>
                    {r.conditions.map((v, i) => (
                      <li key={i}>{v}</li>
                    ))}
                  </ul>
                </details>
              )}
              {r.context && (
                <button
                  onClick={() =>
                    navigate("workspace", {
                      ...context,
                      ...r.context,
                      procurement_type:
                        r.context.procurement_type || context.procurement_type,
                    })
                  }
                >
                  {period.source_type === "example"
                    ? "Explore this example"
                    : "Use for assessment"}
                </button>
              )}
            </div>
          ))}
          <h3>Time of day</h3>
          {!detail.tod.length ? (
            <Empty>
              No ToD schedule is linked to this category and period. This does
              not establish a zero ToD charge.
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
                <div
                  className="atlas-table-wrap"
                  tabIndex={0}
                  role="region"
                  aria-label="Category time of day slots"
                >
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">Slot</th>
                        <th scope="col">Time</th>
                        <th scope="col">Adjustment</th>
                      </tr>
                    </thead>
                    <tbody>
                      {t.slots.map((s, i) => (
                        <tr key={i}>
                          <td>{s.slot_name}</td>
                          <td>
                            {s.start_time}–{s.end_time}
                          </td>
                          <td>
                            {s.rate_delta ?? "Not recorded"}{" "}
                            {s.unit || "Unit not recorded"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))
          )}
          {detail.conditions.length > 0 && <p>{detail.conditions.join(" ")}</p>}
          <h3>Source order</h3>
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
          <Json value={{ period, category: detail }} />
        </div>
      )}
    </section>
  );
}
