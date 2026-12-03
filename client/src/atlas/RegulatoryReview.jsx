import React, { useEffect, useState } from "react";
import { request, download } from "../services/atlas";
import { Notice, Loading } from "./Common";
import { label } from "./format";

export default function RegulatoryReview() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    request("/regulatory-review", { signal: controller.signal })
      .then(setData)
      .catch((e) => {
        if (e.name !== "AbortError") setError(e.message);
      });
    return () => controller.abort();
  }, [attempt]);
  if (error)
    return (
      <section className="atlas-section">
        <Notice error>{error}</Notice>
        <button
          onClick={() => {
            setError("");
            setAttempt((v) => v + 1);
          }}
        >
          Retry regulatory recheck
        </button>
      </section>
    );
  if (!data) return <Loading label="Loading regulatory recheck…" />;
  return (
    <section className="atlas-section">
      <div className="atlas-section-heading">
        <h2>Regulatory recheck · 10 October 2026</h2>
        <button
          onClick={() =>
            download(`atlas-regulatory-recheck-${data.as_of}.json`, data)
          }
        >
          Export findings
        </button>
      </div>
      {data.updated_on && (
        <p>
          National snapshot {data.as_of} · selected official-source and tariff
          updates {data.updated_on}.
        </p>
      )}
      <Notice>
        Review incomplete. {data.summary.absent_from_example_catalogue} of{" "}
        {data.summary.total_jurisdictions} jurisdictions are absent from the
        example catalogue. Research findings and tariff extracts are awaiting
        independent review.
      </Notice>
      <p>{data.scope_note}</p>
      <h3>Material gaps</h3>
      <ul>
        {data.gaps
          .filter((g) => g.severity === "critical")
          .map((g) => (
            <li key={g.id}>
              <strong>{g.title}.</strong> {g.detail}
            </li>
          ))}
      </ul>
      <details className="atlas-details">
        <summary>
          All {data.gaps.length} findings and required corrections
        </summary>
        <ul>
          {data.gaps.map((g) => (
            <li key={g.id}>
              <strong>
                {g.id} · {g.title}.
              </strong>{" "}
              {g.detail}
            </li>
          ))}
        </ul>
      </details>
      <details className="atlas-details">
        <summary>
          {data.sources.length} official sources and document status checks
        </summary>
        <p>
          A document may be effective in law while its extraction remains
          unreviewed in Atlas. A register entry is a research lead; it does not
          establish every operative clause.
        </p>
        <ul>
          {data.sources.map((s) => (
            <li key={s.id}>
              <a href={s.url} target="_blank" rel="noreferrer">
                {s.title}
              </a>{" "}
              · {label(s.legal_status)}
              <p>{s.notes}</p>
            </li>
          ))}
        </ul>
      </details>
      <details className="atlas-details">
        <summary>
          {data.category_candidates.length} MSEDCL category families found for
          FY 2026–27
        </summary>
        <p>
          Candidate references from PDF pages 95 and 100. Codes remain specific
          to MSEDCL and this period; detailed applicability, load bands and
          subsequent orders still need review.
        </p>
        <div className="atlas-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Tariff code</th>
                <th>Category family</th>
                <th>PDF page</th>
              </tr>
            </thead>
            <tbody>
              {data.category_candidates.map((c) => (
                <tr key={c.tariff_code}>
                  <td>{c.tariff_code}</td>
                  <td>{c.name}</td>
                  <td>{c.page}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <details className="atlas-details">
        <summary>MSEDCL HT / EHV base-rate extracts · pending review</summary>
        <p>
          PDF page 100 specifies 1 April 2026 commencement for these FY 2026–27
          schedules. Energy and wheeling are INR/kVAh; demand is INR/kVA/month.
          These are base-rate references, not a complete bill or published
          package. A dash remains unassessed.
        </p>
        <div className="atlas-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Source voltage class</th>
                <th>Demand</th>
                <th>Energy</th>
                <th>Wheeling</th>
              </tr>
            </thead>
            <tbody>
              {data.tariff_extracts
                .filter((r) => r.voltage_class_as_printed !== "LT")
                .map((r) => (
                  <tr key={`${r.voltage_class_as_printed}-${r.tariff_code}`}>
                    <td>{r.tariff_code}</td>
                    <td>{r.voltage_class_as_printed}</td>
                    <td className="numeric">
                      {r.demand_charge ?? "Dash in source"}
                    </td>
                    <td className="numeric">{r.energy_charge.toFixed(2)}</td>
                    <td className="numeric">
                      {r.wheeling_charge === null
                        ? "Dash in source"
                        : r.wheeling_charge.toFixed(2)}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </details>
      <details className="atlas-details">
        <summary>
          Consumer connections and complete billing requirements
        </summary>
        <p>
          These are dimensions Atlas needs to model separately. Listed
          arrangements are subject to each jurisdiction’s notified rules and
          eligibility.
        </p>
        <ul>
          {data.connection_dimensions.map((d) => (
            <li key={d.id}>
              <strong>{d.name}:</strong> {d.examples.join("; ")}
            </li>
          ))}
        </ul>
        <h3>Charges and conditions to check</h3>
        <ul>
          {data.billing_layers.map((layer) => (
            <li key={layer}>{layer}</li>
          ))}
        </ul>
      </details>
    </section>
  );
}
