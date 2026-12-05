import { useEffect, useRef, useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  Calculator,
  CalendarRange,
  Clock3,
  Download,
  MapPin,
  ReceiptText,
  RotateCw,
  Scale,
} from "lucide-react";
import { request, requestRead, download } from "../services/atlas";
import {
  AssessmentDateField,
  Badge,
  Empty,
  Field,
  Notice,
  Loading,
} from "./Common";
import { fmt, signed } from "./format";
import TodSchedule from "./TodSchedule";
import MetricCards from "./MetricCards";
import { revealSection } from "./section-navigation";
import "./library-query.css";

const SCHEDULE_SECTIONS = [
  "tod-timeline",
  "tod-conditions",
  "tod-sources",
  "tod-calculator",
];

export default function TimeOfDay({ context, onContextChange }) {
  const stateId = context.state_id || "maharashtra";
  const discomId = context.discom_id || "";
  const [code, setCode] = useState("");
  const [profileId, setProfileId] = useState("");
  const day = context.assessment_date || "";
  const [reply, setReply] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const resultHeading = useRef(null);
  useEffect(() => {
    if (!day) return;
    const controller = new AbortController();
    requestRead(
      "/tod",
      { assessment_date: day },
      {
        signal: controller.signal,
      },
    )
      .then((data) => {
        if (!controller.signal.aborted) setReply({ day, data });
      })
      .catch((e) => {
        if (!controller.signal.aborted) setReply({ day, error: e.message });
      });
    return () => controller.abort();
  }, [day, attempt]);
  const current = !day
      ? { error: "Choose a ToD assessment date." }
      : reply?.day === day
        ? reply
        : null,
    data = current?.data;
  const jurisdiction = data?.jurisdictions.find((j) => j.id === stateId);
  const stateProfiles =
    data?.profiles.filter((p) => p.state_id === stateId) || [];
  const licensees = [
    ...new Map(
      stateProfiles.map((p) => [
        p.discom_id,
        { id: p.discom_id, name: p.discom_name },
      ]),
    ).values(),
  ];
  const selectedDiscom = licensees.find((d) => d.id === discomId)?.id || "";
  const licenseeProfiles = stateProfiles.filter(
    (p) => p.discom_id === selectedDiscom,
  );
  const gaps =
    data?.unextracted_categories.filter(
      (c) => c.state_id === stateId && c.discom_id === selectedDiscom,
    ) || [];
  const categories = [
    ...new Map(
      [
        ...licenseeProfiles.map((p) => ({
          code: p.tariff_category_code,
          name: p.tariff_category_name,
        })),
        ...gaps,
      ].map((c) => [c.code, c]),
    ).values(),
  ];
  const selectedCode =
    categories.find((c) => c.code === code)?.code || categories[0]?.code || "";
  const profiles = licenseeProfiles.filter(
    (p) => p.tariff_category_code === selectedCode,
  );
  const profile =
    profiles.find((p) => p.profile_id === profileId) || profiles[0];
  const activeProfileId = profile?.profile_id;

  useEffect(() => {
    if (!activeProfileId) return;
    function revealLinkedSection() {
      const id = window.location.hash.slice(1);
      if (SCHEDULE_SECTIONS.includes(id)) revealSection(id);
    }
    revealLinkedSection();
    window.addEventListener("hashchange", revealLinkedSection);
    return () => window.removeEventListener("hashchange", revealLinkedSection);
  }, [activeProfileId]);

  return (
    <section
      className="atlas-tool-grid atlas-library-query-grid"
      aria-label="Time of day library"
    >
      <section
        className="atlas-card atlas-library-filters"
        aria-labelledby="atlas-tod-filters"
      >
        <h2 id="atlas-tod-filters">Schedule filters</h2>
        <div className="atlas-form-grid atlas-scope-grid">
          <AssessmentDateField
            value={day}
            onChange={(date) => onContextChange?.({ assessment_date: date })}
          />
          <Field name="State / UT">
            <select
              value={stateId}
              onChange={(e) => {
                setCode("");
                setProfileId("");
                onContextChange?.({ state_id: e.target.value });
              }}
              disabled={!data}
            >
              {data ? (
                data.jurisdictions.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.name}
                  </option>
                ))
              ) : (
                <option value={stateId}>Loading states…</option>
              )}
            </select>
          </Field>
          <Field name="DISCOM / licensee">
            <select
              value={selectedDiscom}
              onChange={(e) => {
                setCode("");
                setProfileId("");
                onContextChange?.({ discom_id: e.target.value });
              }}
              disabled={!licensees.length}
            >
              <option value="">
                {licensees.length
                  ? "Choose a DISCOM / licensee"
                  : "No schedule extracted for this date"}
              </option>
              {licensees.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </Field>
          <Field name="Tariff category">
            <select
              value={selectedCode}
              onChange={(e) => {
                setCode(e.target.value);
                setProfileId("");
              }}
              disabled={!categories.length}
            >
              {!categories.length && (
                <option value="">
                  {licensees.length && !selectedDiscom
                    ? "Choose a DISCOM first"
                    : "Category extraction pending"}
                </option>
              )}
              {categories.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} · {c.name}
                  {c.status === "not_extracted" ? " · ToD pending" : ""}
                </option>
              ))}
            </select>
          </Field>
          {profiles.length > 1 && (
            <Field name="Connection / rate variant">
              <select
                value={profile.profile_id}
                onChange={(e) => setProfileId(e.target.value)}
              >
                {profiles.map((p) => (
                  <option key={p.profile_id} value={p.profile_id}>
                    {p.tariff_category_name}
                    {p.id === "pb-water-waste"
                      ? " · ₹5.30 floor"
                      : p.id === "pb-general"
                        ? " · ₹5.50 floor"
                        : ""}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </div>
        <p className="atlas-coverage-note">
          Split readings if a bill spans a season or rate change.
        </p>
      </section>
      <section
        className="atlas-card atlas-library-output"
        aria-labelledby="atlas-tod-result"
      >
        <div className="atlas-section-heading atlas-library-result-heading">
          <h2 id="atlas-tod-result" ref={resultHeading} tabIndex={-1}>
            {profile
              ? profile.tariff_category_code +
                " · " +
                profile.tariff_category_name
              : "Time bands"}
          </h2>
          <div className="atlas-library-actions">
            {profile && <Badge status={profile.review_status} />}
            <button
              className="atlas-button-action atlas-button-light"
              type="button"
              disabled={!data}
              onClick={() =>
                download(`atlas-tod-${stateId}-${day}.json`, {
                  ...data,
                  profiles: stateProfiles,
                })
              }
            >
              <Download size={16} aria-hidden="true" /> Export state schedules
            </button>
          </div>
        </div>
        {!current && <Loading label="Loading ToD schedules…" />}
        <Notice error>{current?.error}</Notice>
        {current?.error && (
          <button
            className="atlas-button-action"
            type="button"
            onClick={() => setAttempt((n) => n + 1)}
          >
            <RotateCw size={15} aria-hidden="true" /> Retry schedules
          </button>
        )}
        {jurisdiction && (
          <>
            {profile ? (
              <>
                <div className="atlas-library-facts">
                  <span className="atlas-inline-stat" data-tone="blue">
                    <CalendarRange
                      className="atlas-tone-icon"
                      size={16}
                      aria-hidden="true"
                    />
                    {profile.effective_from} to {profile.effective_until}
                  </span>
                  <span className="atlas-inline-stat">
                    {profile.voltage_scope}
                  </span>
                </div>
                <div id="tod-timeline" tabIndex={-1}>
                  <TodSchedule profile={profile} assessmentDate={day} />
                </div>
                <p className="atlas-coverage-note">
                  Positive adjustments are surcharges. Negative adjustments are
                  rebates. {jurisdiction.note}
                </p>
                <details id="tod-conditions" className="atlas-details">
                  <summary>Connection and meter conditions</summary>
                  <ul>
                    {profile.conditions.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                  </ul>
                </details>
                <details id="tod-sources" className="atlas-details">
                  <summary>Official sources and page references</summary>
                  <p>{data.page_convention}</p>
                  <ul>
                    {profile.source_references.map((s) => (
                      <li key={s.id}>
                        <a href={s.url} target="_blank" rel="noreferrer">
                          {s.title}
                        </a>
                        <small>
                          Page {s.page} · {s.clause}
                        </small>
                      </li>
                    ))}
                  </ul>
                </details>
                <TodIllustration
                  key={`${profile.profile_id}:${day}`}
                  profile={profile}
                  day={day}
                />
              </>
            ) : (
              <>
                <Empty>
                  {licensees.length && !selectedDiscom
                    ? "Choose a DISCOM / licensee to see its recorded tariff categories."
                    : "No ToD schedule is recorded for this selection and date. This does not establish a zero charge or exemption."}
                </Empty>
                <p>{jurisdiction.note}</p>
                {jurisdiction.references.length > 0 && (
                  <ul>
                    {jurisdiction.references.map((s) => (
                      <li key={s.url}>
                        <a href={s.url} target="_blank" rel="noreferrer">
                          {s.title}
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </>
        )}
        {data && (
          <details className="atlas-details">
            <summary>National coverage and gaps</summary>
            <p>
              The directory lists all 36 states and UTs. Snapshot checked{" "}
              {data.as_of}. Extracted schedules require independent review.
            </p>
            <MetricCards
              className="atlas-library-metric-group"
              label="Recorded ToD coverage"
              metrics={[
                {
                  label: "Category profiles",
                  value: fmt(data.summary.source_category_profiles),
                  icon: Clock3,
                  tone: "aqua",
                },
                {
                  label: "States with partial coverage",
                  value: fmt(data.summary.partially_extracted_states),
                  icon: MapPin,
                  tone: "blue",
                },
              ]}
            />
            <div
              className="atlas-table-wrap"
              tabIndex={0}
              role="region"
              aria-label="National ToD coverage"
            >
              <table>
                <thead>
                  <tr>
                    <th scope="col">State / UT</th>
                    <th scope="col">Coverage</th>
                    <th scope="col">Remaining work</th>
                  </tr>
                </thead>
                <tbody>
                  {data.jurisdictions.map((j) => (
                    <tr key={j.id}>
                      <th scope="row">
                        <button
                          className="atlas-button-action"
                          type="button"
                          onClick={() => {
                            onContextChange?.({ state_id: j.id });
                            setCode("");
                            setProfileId("");
                            resultHeading.current?.focus();
                          }}
                        >
                          <MapPin size={14} aria-hidden="true" /> {j.name}
                        </button>
                      </th>
                      <td>
                        {j.profile_count
                          ? `${j.profile_count} selected profiles · ${j.active_profile_count} on this date`
                          : "Not extracted"}
                      </td>
                      <td>{j.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
      </section>
    </section>
  );
}

function TodIllustration({ profile, day }) {
  const [base, setBase] = useState(profile.normal_energy_rate ?? "");
  const [unit, setUnit] = useState(profile.energy_units[0]);
  const [readings, setReadings] = useState({});
  const [ack, setAck] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const controller = useRef(null);
  useEffect(() => () => controller.current?.abort(), []);
  function change(fn, value) {
    controller.current?.abort();
    fn(value);
    setResult(null);
    setError("");
    setBusy(false);
  }
  async function calculate(e) {
    e.preventDefault();
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const r = await request("/tod/illustrate", {
        method: "POST",
        signal: abort.signal,
        body: {
          profile_id: profile.profile_id,
          state_id: profile.state_id,
          discom_id: profile.discom_id,
          tariff_category_code: profile.tariff_category_code,
          assessment_date: day,
          base_energy_rate: base,
          energy_unit: unit,
          conditions_acknowledged: ack,
          tod_units: profile.slots.map((s) => ({
            slot: s.slot_name,
            units: readings[s.slot_name],
          })),
        },
      });
      if (!abort.signal.aborted) setResult(r);
    } catch (e) {
      if (!abort.signal.aborted) setError(e.message);
    } finally {
      if (!abort.signal.aborted) setBusy(false);
    }
  }
  return (
    <details
      id="tod-calculator"
      className="atlas-details atlas-tod-illustration"
    >
      <summary>Estimate the ToD cost effect</summary>
      <p>
        Energy charges for the selected season only. Independent tariff review
        is still required.
      </p>
      <form onSubmit={calculate}>
        <div className="atlas-form-grid">
          <Field name="Normal energy rate">
            <input
              type="number"
              min="0"
              step="any"
              required
              value={base}
              readOnly={profile.normal_energy_rate !== undefined}
              onChange={(e) => change(setBase, e.target.value)}
            />
          </Field>
          <Field name="Metered energy unit">
            <select
              value={unit}
              onChange={(e) => change(setUnit, e.target.value)}
            >
              {profile.energy_units.map((u) => (
                <option key={u}>{u}</option>
              ))}
            </select>
          </Field>
          {profile.slots.map((s) => (
            <Field
              key={s.slot_name}
              name={`${s.slot_name} units`}
              hint={`${s.start_time}–${s.end_time}`}
            >
              <input
                type="number"
                min="0"
                step="any"
                required
                placeholder="0"
                value={readings[s.slot_name] ?? ""}
                onChange={(e) =>
                  change(setReadings, {
                    ...readings,
                    [s.slot_name]: e.target.value,
                  })
                }
              />
            </Field>
          ))}
        </div>
        <label className="atlas-check">
          <input
            type="checkbox"
            checked={ack}
            onChange={(e) => change(setAck, e.target.checked)}
            required
          />{" "}
          I have checked the connection and meter conditions above.
        </label>
        <div className="atlas-actions">
          <button className="primary atlas-button-action" disabled={busy}>
            <Calculator size={16} aria-hidden="true" />
            {busy ? "Calculating…" : "Calculate ToD effect"}
          </button>
        </div>
      </form>
      <Notice error>{error}</Notice>
      {result && (
        <div aria-live="polite">
          <div className="atlas-section-heading">
            <h3>Energy cost illustration</h3>
            <button
              className="atlas-button-action atlas-button-light"
              type="button"
              onClick={() => download("atlas-tod-illustration.json", result)}
            >
              <Download size={16} aria-hidden="true" /> Export illustration
            </button>
          </div>
          <MetricCards
            className="atlas-library-metric-group"
            label="Illustrative energy charges"
            metrics={[
              {
                label: "Surcharge",
                value: "+₹" + fmt(result.surcharge_inr, 2),
                icon: ArrowUpRight,
                tone: "gold",
              },
              {
                label: "Rebate",
                value: "−₹" + fmt(result.rebate_inr, 2),
                icon: ArrowDownRight,
                tone: "green",
              },
              {
                label: "Net ToD adjustment",
                value: signed(result.net_adjustment_inr) + " INR",
                icon: Scale,
                tone: "lavender",
              },
              {
                label: "Energy including ToD",
                value: "₹" + fmt(result.energy_inr, 2),
                icon: ReceiptText,
                tone: "aqua",
              },
            ]}
          />
          <div
            className="atlas-table-wrap"
            tabIndex={0}
            role="region"
            aria-label="ToD cost breakdown"
          >
            <table>
              <thead>
                <tr>
                  <th scope="col">Band</th>
                  <th scope="col">Units</th>
                  <th scope="col">Effective energy rate</th>
                  <th scope="col">ToD amount · INR</th>
                </tr>
              </thead>
              <tbody>
                {result.lines.map((l) => (
                  <tr key={l.slot}>
                    <th scope="row">{l.slot}</th>
                    <td className="numeric">{fmt(l.units)}</td>
                    <td className="numeric">
                      {fmt(l.effective_rate)} {l.unit}
                    </td>
                    <td className="numeric">{signed(l.adjustment_inr)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>{result.assumptions.join(" ")}</p>
        </div>
      )}
    </details>
  );
}
