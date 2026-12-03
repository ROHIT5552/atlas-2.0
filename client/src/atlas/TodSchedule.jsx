import { useState } from "react";
import { fmt, todAdjustment } from "./format";
import { todDaySegments, todTone } from "./visual-data";
import "./infographics.css";
const monthNames = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
export default function TodSchedule({ profile, assessmentDate }) {
  return (
    <>
      <TodDay
        key={`${profile.profile_id || profile.id}:${assessmentDate}`}
        profile={profile}
        day={assessmentDate}
      />
      <details className="atlas-details">
        <summary>
          Full schedule · {profile.slots.length} recorded bands and seasonal
          dates
        </summary>
        <div
          className="atlas-table-wrap"
          tabIndex={0}
          role="region"
          aria-label="Time of day prices"
        >
          <table>
            <caption className="atlas-sr-only">
              Time of day bands, signed surcharges and rebates
            </caption>
            <thead>
              <tr>
                <th scope="col">Band</th>
                <th scope="col">Hours</th>
                <th scope="col">Surcharge / rebate</th>
                <th scope="col">Season / dates</th>
              </tr>
            </thead>
            <tbody>
              {profile.slots.map((s, i) => (
                <tr key={`${s.slot_name}-${i}`}>
                  <th scope="row">{s.slot_name}</th>
                  <td>
                    {s.start_time}–{s.end_time}
                    {s.end_time < s.start_time && <small>Ends next day</small>}
                  </td>
                  <td className="numeric">
                    {todAdjustment(s, profile.normal_energy_rate)}
                    {s.minimum_energy_rate !== undefined && (
                      <small>
                        Rebate floor: {fmt(s.minimum_energy_rate)} {s.unit}
                      </small>
                    )}
                  </td>
                  <td>
                    {s.months
                      ? s.months.map((m) => monthNames[m - 1]).join(", ")
                      : s.effective_from
                        ? `${s.effective_from} to ${s.effective_until}`
                        : "All seasons"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}

function TodDay({ profile, day }) {
  const [selected, setSelected] = useState(0);
  const { active, segments, invalid } = todDaySegments(profile.slots, day);
  const seasonal = profile.slots.some(
    (slot) => slot.months || slot.effective_from || slot.effective_until,
  );
  const slot = active[selected];
  if (seasonal && !day)
    return <p>Choose an assessment date to visualize the applicable season.</p>;
  return (
    <figure className="atlas-tod-day" aria-label="24-hour tariff timeline">
      <figcaption>
        <h3>Your day at a glance</h3>
        <span>{day || "Daily schedule"} · 00:00–24:00</span>
      </figcaption>
      {invalid ? (
        <p>
          The recorded hours cannot be plotted. Read the full schedule below.
        </p>
      ) : (
        <>
          <div className="atlas-tod-axis" aria-hidden="true">
            {["00:00", "06:00", "12:00", "18:00", "24:00"].map((time) => (
              <span key={time}>{time}</span>
            ))}
          </div>
          <div className="atlas-tod-timeline" aria-label="Select a time band">
            {segments.map((segment) => {
              const s = active[segment.index];
              const style = {
                width: `${((segment.end - segment.start) / 1440) * 100}%`,
              };
              return s ? (
                <button
                  key={segment.start}
                  type="button"
                  className={todTone(s, profile.normal_energy_rate)}
                  style={style}
                  aria-pressed={selected === segment.index}
                  aria-label={`${s.slot_name}, ${s.start_time} to ${s.end_time}, ${todAdjustment(s, profile.normal_energy_rate)}`}
                  onClick={() => setSelected(segment.index)}
                >
                  <span aria-hidden="true">
                    {segment.end - segment.start >= 180 ? s.slot_name : ""}
                  </span>
                </button>
              ) : (
                <span
                  key={segment.start}
                  style={style}
                  className={segment.conflict ? "conflict" : "unknown"}
                  title={
                    segment.conflict
                      ? "Overlapping recorded bands"
                      : "No recorded band"
                  }
                >
                  <span className="atlas-sr-only">
                    {segment.conflict
                      ? "Overlapping bands"
                      : "Hours not recorded"}
                  </span>
                </span>
              );
            })}
          </div>
          <div
            className="atlas-tod-band-controls"
            aria-label="Time band details"
          >
            {active.map((s, i) => (
              <button
                key={`${s.slot_name}:${i}`}
                type="button"
                aria-pressed={selected === i}
                onClick={() => setSelected(i)}
              >
                <i
                  className={todTone(s, profile.normal_energy_rate)}
                  aria-hidden="true"
                />
                {s.slot_name}
              </button>
            ))}
          </div>
          {slot && (
            <div className="atlas-tod-band-detail" aria-live="polite">
              <strong>
                {slot.slot_name} · {slot.start_time}–{slot.end_time}
                {slot.end_time < slot.start_time ? " (next day)" : ""}
              </strong>
              <span>
                {todAdjustment(slot, profile.normal_energy_rate)}
                {slot.minimum_energy_rate !== undefined &&
                  ` · rebate floor ${fmt(slot.minimum_energy_rate)} ${slot.unit}`}
              </span>
            </div>
          )}
          <div className="atlas-chart-legend" style={{ marginTop: 16 }}>
            <span>
              <i className="rebate" />
              Rebate
            </span>
            <span>
              <i className="surcharge" />
              Surcharge
            </span>
            <span>
              <i className="neutral" />
              No adjustment
            </span>
            {active.some(
              (s) => todTone(s, profile.normal_energy_rate) === "rate",
            ) && (
              <span>
                <i className="rate" />
                Total energy rate
              </span>
            )}
          </div>
          <p>
            Band width shows hours, not price. Select a band for its recorded
            rate; connection conditions and rebate floors still apply.
            {segments.some((s) => s.index === null) &&
              " Dark segments have missing or overlapping bands; they do not establish a zero rate."}
          </p>
        </>
      )}
    </figure>
  );
}
