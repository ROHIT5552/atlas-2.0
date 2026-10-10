import { useEffect, useState } from "react";
import { request, knowledgeError } from "../services/atlas";
import { Field, Notice, Loading, Empty } from "./Common";
import { label } from "./format";

export default function KnowledgeSetup({ user, context }) {
  const [status, setStatus] = useState(null);
  const [data, setData] = useState({ sources: [], documents: [] });
  const [bases, setBases] = useState([]);
  const [sourceId, setSourceId] = useState("");
  const [kbId, setKbId] = useState("");
  const [scope, setScope] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const writer = user && user.role !== "reader";
  const selected = data.sources.find((s) => s.id === sourceId);
  useEffect(() => {
    const abort = new AbortController();
    Promise.all([
      request("/knowledge/status", { signal: abort.signal }),
      user
        ? request("/knowledge/documents", { signal: abort.signal })
        : Promise.resolve({ sources: [], documents: [] }),
    ])
      .then(([s, d]) => {
        setStatus(s);
        setData(d);
      })
      .catch((e) => {
        if (!abort.signal.aborted) setError(e.message);
      });
    return () => abort.abort();
  }, [user]);
  async function act(fn) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await fn();
      const [s, d] = await Promise.all([
        request("/knowledge/status"),
        request("/knowledge/documents"),
      ]);
      setStatus(s);
      setData(d);
    } catch (e) {
      setError(knowledgeError(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="atlas-section" aria-label="Ask Atlas connection">
      <div className="atlas-section-heading">
        <h2>Ask Atlas connection</h2>
        {writer && (
          <button
            disabled={busy || !status?.configured}
            onClick={() =>
              act(async () => {
                const r = await request("/knowledge/check", {
                  method: "POST",
                  body: {},
                });
                setBases(r.knowledge_bases);
                setKbId(r.knowledge_bases[0]?.id || "");
                setMessage(
                  r.knowledge_bases.length
                    ? "WeKnora responded. Choose a knowledge base and source PDF below."
                    : "WeKnora responded, but this credential has no visible knowledge bases. Create or permit one in WeKnora, then check again.",
                );
              })
            }
          >
            Check WeKnora connection
          </button>
        )}
      </div>
      <p>{status?.message || "Loading connection settings…"}</p>
      <small>
        {status?.indexed_documents || 0} linked documents ·{" "}
        {status?.generation_enabled
          ? "AI explanations enabled in settings"
          : "AI model setup deferred"}
      </small>
      <details className="atlas-details">
        <summary>Setup steps</summary>
        <ol className="atlas-setup-steps">
          <li>
            Run a private WeKnora service and create an Atlas knowledge base.
            Choose its parsing and search models when ready.
          </li>
          <li>
            Set the service address and API credential in Atlas's local server
            configuration, then restart Atlas. Credentials stay on the server.
          </li>
          <li>
            Sign in, check the connection, and index a preserved source PDF.
            Only documents whose file hash matches the source register can be
            added here.
          </li>
          <li>
            Refresh until parsing is complete. Return to Library → Ask Atlas to
            search passages. Enable AI explanations only after configuring and
            checking a chat model.
          </li>
        </ol>
        <p>
          The full setup guide is <code>docs/WEKNORA.md</code> in the Atlas
          project. Indexing a source leaves its review and publication status
          unchanged.
        </p>
      </details>
      {!user && (
        <Notice>
          Sign in above to manage source indexing. Library → Ask Atlas works
          with local records now.
        </Notice>
      )}
      {user?.role === "reader" && (
        <Notice>
          An editor, reviewer or publisher can check the service and index
          documents.
        </Notice>
      )}
      {busy && <Loading label="Working with the source index…" />}
      <Notice error>{error}</Notice>
      <Notice>{message}</Notice>
      {writer && status?.configured && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            act(async () => {
              const r = await request("/knowledge/documents", {
                method: "POST",
                body: {
                  source_id: sourceId,
                  kb_id: kbId,
                  ...(scope === "state"
                    ? { state_wide: true }
                    : scope
                      ? { discom_id: scope }
                      : {}),
                },
              });
              setMessage(
                r.already_indexed
                  ? "This source revision is already linked. Refresh its parsing status below."
                  : "Source PDF linked. Refresh its status after WeKnora finishes parsing.",
              );
            });
          }}
        >
          <div className="atlas-form-grid">
            <Field name="Preserved source PDF">
              <select
                required
                value={sourceId}
                onChange={(e) => {
                  setSourceId(e.target.value);
                  setScope("");
                }}
              >
                <option value="">Choose a registered source</option>
                {data.sources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              name="WeKnora knowledge base"
              hint="Check the connection to load permitted knowledge bases."
            >
              <select
                required
                disabled={!bases.length}
                value={kbId}
                onChange={(e) => setKbId(e.target.value)}
              >
                {!bases.length && (
                  <option value="">Check the connection first</option>
                )}
                {bases.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </Field>
            {selected?.state_id && !selected.discom_id && (
              <Field
                name="Source scope"
                hint="Use state-wide only when the document applies across licensees."
              >
                <select
                  required
                  value={scope}
                  onChange={(e) => setScope(e.target.value)}
                >
                  <option value="">Choose applicability scope</option>
                  {context.state_id === selected.state_id && (
                    <option value={context.discom_id}>
                      Selected DISCOM · {context.discom_id}
                    </option>
                  )}
                  <option value="state">State-wide regulation</option>
                </select>
              </Field>
            )}
          </div>
          {selected?.discom_id && (
            <small>
              Source scope: {selected.discom_id}. Other DISCOMs will not
              retrieve this document.
            </small>
          )}
          <div className="atlas-actions">
            <button className="primary" disabled={busy || !kbId || !sourceId}>
              Index selected source PDF
            </button>
          </div>
        </form>
      )}
      {user &&
        (data.documents.length ? (
          <div
            className="atlas-table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Indexed source documents"
          >
            <table>
              <thead>
                <tr>
                  <th scope="col">Source</th>
                  <th scope="col">Parsing status</th>
                  <th scope="col">Scope</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {data.documents.map((d) => (
                  <tr key={d.source_id}>
                    <th scope="row">{d.title}</th>
                    <td>
                      {label(d.parse_status)}
                      {!d.current_revision && (
                        <small>
                          Source revision changed. Index the current PDF again.
                        </small>
                      )}
                    </td>
                    <td>{d.discom_id || d.state_id || "Central"}</td>
                    <td>
                      {writer && (
                        <button
                          disabled={busy}
                          onClick={() =>
                            act(async () => {
                              const r = await request(
                                `/knowledge/documents/${encodeURIComponent(d.source_id)}/refresh`,
                                { method: "POST", body: {} },
                              );
                              setMessage(
                                `Parsing status: ${label(r.document.parse_status)}.`,
                              );
                            })
                          }
                        >
                          Refresh status
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>No source PDFs have been linked to this connection yet.</Empty>
        ))}
    </section>
  );
}
