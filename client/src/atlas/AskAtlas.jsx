import { useEffect, useRef, useState } from "react";
import { request, download, knowledgeError } from "../services/atlas";
import { Field, Notice, Loading, Badge } from "./Common";
import { label, fmt, todAdjustment, researchDate } from "./format";

export default function AskAtlas({
  scope,
  period,
  category,
  user,
  navigate,
  assessmentDate,
}) {
  const [day, setDay] = useState(() => researchDate(period, assessmentDate));
  const [mode, setMode] = useState("research");
  const [question, setQuestion] = useState("");
  const [status, setStatus] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(null);
  const answerHeading = useRef(null);
  useEffect(() => {
    const abort = new AbortController();
    request("/knowledge/status", { signal: abort.signal })
      .then(setStatus)
      .catch(() => {});
    return () => {
      abort.abort();
      pending.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (result) {
      answerHeading.current?.focus({ preventScroll: true });
      answerHeading.current?.scrollIntoView({
        block: "start",
        behavior: "instant",
      });
    }
  }, [result]);
  function clear() {
    pending.current?.abort();
    setBusy(false);
    setResult(null);
    setError("");
  }
  async function run(topic, q = question, explain = false) {
    pending.current?.abort();
    const abort = new AbortController();
    pending.current = abort;
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const response = await request(
        `/knowledge/${explain ? "explain" : "ask"}`,
        {
          method: "POST",
          signal: abort.signal,
          body: {
            ...scope,
            assessment_date: day,
            evidence_mode: mode,
            topic,
            question: q.trim(),
          },
        },
      );
      if (!abort.signal.aborted) setResult(response);
    } catch (e) {
      if (!abort.signal.aborted) setError(knowledgeError(e));
    } finally {
      if (!abort.signal.aborted) setBusy(false);
    }
  }
  return (
    <details className="atlas-details atlas-ask">
      <summary>
        <strong>Ask Atlas</strong>
        <span>Rates, ToD and questions about source documents</span>
      </summary>
      <div className="atlas-ask-body">
        <p>
          Questions follow <strong>{category.code || category.name}</strong> and
          the selected tariff period. Start with a recorded fact or search the
          source evidence.
        </p>
        <div className="atlas-actions" aria-label="Tariff questions">
          <button disabled={busy || !day} onClick={() => run("rates")}>
            Show recorded rates
          </button>
          <button disabled={busy || !day} onClick={() => run("tod")}>
            Check ToD coverage
          </button>
          <button disabled={busy || !day} onClick={() => run("conditions")}>
            Conditions and gaps
          </button>
        </div>
        <details className="atlas-details">
          <summary>
            Research scope · {day} ·{" "}
            {mode === "reviewed"
              ? "Reviewed sources only"
              : "Includes pending research"}
          </summary>
          <div className="atlas-form-grid">
            <Field
              name="Research date"
              hint="Within the selected tariff period."
            >
              <input
                type="date"
                value={day}
                min={period.effective_from || undefined}
                max={period.effective_until || undefined}
                onChange={(e) => {
                  clear();
                  setDay(e.target.value);
                }}
              />
            </Field>
            <Field name="Evidence to include">
              <select
                value={mode}
                onChange={(e) => {
                  clear();
                  setMode(e.target.value);
                }}
              >
                <option value="research">
                  Research, including pending review
                </option>
                <option value="reviewed">Reviewed sources only</option>
              </select>
            </Field>
          </div>
        </details>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run("search");
          }}
        >
          <Field
            name="Question about the sources"
            hint="For example: What do the captive rules say about ownership and consumption?"
          >
            <textarea
              rows={2}
              maxLength={2000}
              value={question}
              required
              onChange={(e) => {
                clear();
                setQuestion(e.target.value);
              }}
              placeholder="Ask about a tariff condition or regulation…"
            />
          </Field>
          <div className="atlas-actions">
            <button
              className="primary"
              disabled={busy || !question.trim() || !day}
            >
              Search evidence
            </button>
            <button
              type="button"
              disabled={busy || !day}
              onClick={() => {
                const q =
                  "What are the captive ownership and consumption requirements?";
                setQuestion(q);
                run("search", q);
              }}
            >
              Try a captive rules question
            </button>
            {busy && (
              <button type="button" onClick={clear}>
                Cancel
              </button>
            )}
          </div>
        </form>
        <small>
          {status?.configured
            ? "WeKnora connection configured; document availability depends on completed source indexing."
            : "Local tariff facts and research notes are available. Connect WeKnora in Data review for document search."}{" "}
          {status?.generation_enabled
            ? "AI explanations enabled in server settings."
            : "AI model configuration is deferred."}
        </small>
        {busy && <Loading label="Checking the selected evidence…" />}
        <Notice error>{error}</Notice>
        {result && (
          <div className="atlas-answer" aria-busy={busy}>
            <div className="atlas-section-heading">
              <h4 ref={answerHeading} tabIndex={-1}>
                {result.ai_generated
                  ? "AI explanation · awaiting review"
                  : result.engine === "weknora_retrieval"
                    ? "Source passages"
                    : result.passages.some((p) => p.kind === "research_note")
                      ? "Research notes"
                      : "Atlas records"}
              </h4>
              <button
                onClick={() => download("atlas-evidence-answer.json", result)}
              >
                Export answer
              </button>
            </div>
            <small>
              {result.context.discom.name} ·{" "}
              {result.context.category?.code || "Category unselected"} · As of{" "}
              {result.context.assessment_date}
            </small>
            <p className="atlas-answer-text">{result.answer}</p>
            <Facts facts={result.facts} />
            {result.passages.map((p, i) => (
              <article className="atlas-source-passage" key={`${p.id}-${i}`}>
                <div className="atlas-section-heading">
                  <h4>
                    {i + 1}.{" "}
                    {p.kind === "research_note"
                      ? "Research note"
                      : "Document passage"}
                  </h4>
                  <Badge
                    status={
                      p.review_status === "reviewed"
                        ? "reviewed"
                        : "pending_review"
                    }
                  />
                </div>
                <p className="atlas-answer-text">{p.text}</p>
                <Source reference={p} />
              </article>
            ))}
            {!result.passages.length && result.citations.length > 0 && (
              <ul className="atlas-answer-sources">
                {result.citations.map((r, i) => (
                  <li key={i}>
                    <Source reference={r} />
                  </li>
                ))}
              </ul>
            )}
            {result.warnings.map((w, i) => (
              <Notice key={i}>{w}</Notice>
            ))}
            {result.can_explain &&
              (user ? (
                <button
                  disabled={busy}
                  onClick={() => run("search", result.question, true)}
                >
                  Explain these sources with AI
                </button>
              ) : (
                <button onClick={() => navigate("review")}>
                  Sign in for an AI explanation
                </button>
              ))}
          </div>
        )}
      </div>
    </details>
  );
}

function Facts({ facts }) {
  if (!facts.length) return null;
  if (facts[0].text !== undefined)
    return (
      <ul>
        {facts.map((f, i) => (
          <li key={i}>{f.text}</li>
        ))}
      </ul>
    );
  const tod = facts[0].slot_name !== undefined;
  return (
    <div
      className="atlas-table-wrap"
      tabIndex={0}
      role="region"
      aria-label="Recorded tariff facts"
    >
      <table>
        <thead>
          <tr>
            <th scope="col">{tod ? "Slot / time" : "Charge"}</th>
            <th scope="col">Value / unit</th>
            <th scope="col">Voltage / review</th>
          </tr>
        </thead>
        <tbody>
          {facts.map((f, i) => (
            <tr key={i}>
              <th scope="row">
                {tod
                  ? `${f.slot_name} · ${f.start_time}–${f.end_time}`
                  : label(f.name)}
                {tod && f.months && (
                  <small>Months: {f.months.join(", ")}</small>
                )}
              </th>
              <td className="numeric">
                {tod
                  ? todAdjustment(f, f.normal_energy_rate)
                  : f.value === null
                    ? "Not assessed / dash in source"
                    : fmt(f.value)}{" "}
                <small>
                  {!tod && f.unit}
                  {!tod && f.basis ? ` · ${label(f.basis)}` : ""}
                </small>
              </td>
              <td>
                {f.voltage || f.voltage_scope || "Not recorded"}
                {f.band && <small>{f.band}</small>}
                <small>{label(f.review_status)}</small>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Source({ reference: r }) {
  const pages = [...new Set((r.source_locators || []).map((l) => l.page))];
  const location = pages.length
    ? `PDF page ${pages.join(", ")}`
    : r.kind === "document_passage"
      ? "Passage page not supplied"
      : r.page
        ? `Recorded source page ${r.page}`
        : "Page not recorded";
  const href =
    r.url && pages.length === 1
      ? `${r.url.split("#")[0]}#page=${pages[0]}`
      : r.url;
  return (
    <div className="atlas-source-reference">
      {href ? (
        <a href={href} target="_blank" rel="noreferrer">
          {r.title}
        </a>
      ) : (
        r.title
      )}
      <small>
        {location}
        {r.clause ? ` · ${r.clause}` : ""}
        {r.review_status ? ` · ${label(r.review_status)}` : ""}
      </small>
      {r.kind && (
        <small>
          {r.effective_from
            ? `Recorded effective date: ${r.effective_from}`
            : "Effective date not established"}
          {r.effective_until ? ` to ${r.effective_until}` : ""}
        </small>
      )}
    </div>
  );
}
