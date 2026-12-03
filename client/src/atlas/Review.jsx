import { label } from "./format";
import React, { useEffect, useRef, useState } from "react";
import { request } from "../services/atlas";
import { Field, Notice, Badge, Empty, Components, Json } from "./Common";
import ServiceHealth from "./ServiceHealth";
import KnowledgeSetup from "./KnowledgeSetup";
import ReviewPacket from "./ReviewPacket";
export default function Review({
  context,
  bootstrap,
  user,
  setUser,
  reload,
  refresh,
}) {
  const registration = useRef(null),
    sourceRecord = useRef(null);
  const [registrationOpen, setRegistrationOpen] = useState(false);
  const searchSourceId =
    new URLSearchParams(location.search).get("source_id") || "";
  const [sourceFocusOverride, setSourceFocusOverride] = useState(null);
  const focusedSource =
    sourceFocusOverride?.urlId === searchSourceId
      ? sourceFocusOverride.sourceId
      : searchSourceId;
  function setFocusedSource(sourceId) {
    setSourceFocusOverride({ urlId: searchSourceId, sourceId });
  }
  const [username, setUsername] = useState("admin"),
    [password, setPassword] = useState(""),
    [sources, setSources] = useState([]),
    [packages, setPackages] = useState([]),
    [audit, setAudit] = useState([]),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [notes, setNotes] = useState(""),
    [source, setSource] = useState({
      title: "",
      url: "",
      authority: "",
      jurisdiction: context.state_id,
      legal_status: "unassessed",
      publication_date: "",
      effective_from: "",
      effective_until: "",
      document_hash: "",
      next_check_date: "",
      excerpt: "",
      page: "",
      clause: "",
      applicability_scope: "unassessed",
      discom_ids: [],
      supersedes: "",
      correction_reason: "",
    }),
    [draft, setDraft] = useState(""),
    [account, setAccount] = useState({
      username: "",
      password: "",
      role: "reviewer",
    });
  useEffect(() => {
    const a = new AbortController();
    Promise.all([
      request("/sources", { signal: a.signal }),
      request("/packages", { signal: a.signal }),
    ])
      .then(([s, p]) => {
        setSources(s.sources);
        setPackages(p.packages);
      })
      .catch((e) => {
        if (e.name !== "AbortError") setError(e.message);
      });
    if (user)
      request("/audit", { signal: a.signal })
        .then((r) => setAudit(r.audit_logs))
        .catch((e) => {
          if (e.name !== "AbortError") setError(e.message);
        });
    return () => a.abort();
  }, [refresh, user]);
  useEffect(() => {
    if (focusedSource && sources.some((s) => s.id === focusedSource))
      sourceRecord.current?.scrollIntoView({ block: "start" });
  }, [focusedSource, sources]);
  useEffect(() => {
    if (registrationOpen) {
      registration.current?.scrollIntoView({ block: "start" });
      registration.current
        ?.querySelector("input")
        ?.focus({ preventScroll: true });
    }
  }, [registrationOpen, source.supersedes]);
  function prepareCorrection(record) {
    setSource({
      ...source,
      ...record,
      publication_date: record.publication_date || "",
      effective_from: record.effective_from || "",
      effective_until: record.effective_until || "",
      next_check_date: record.next_check_date || "",
      document_hash: record.document_hash || "",
      page: record.page || "",
      clause: record.clause || "",
      applicability_scope: record.applicability_scope || "unassessed",
      discom_ids: record.discom_ids || [],
      supersedes: record.id,
      correction_reason: "",
    });
    setRegistrationOpen(true);
  }
  async function action(fn, success) {
    setBusy(true);
    setMessage("");
    setError("");
    try {
      await fn();
      setMessage(success);
      reload();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const canWrite = user && user.role !== "reader",
    canReview = ["reviewer", "publisher"].includes(user?.role);
  function newDraft() {
    const reviewed = sources.find((s) => s.review_status === "reviewed");
    setDraft(
      JSON.stringify(
        {
          context: { ...context, mode: "published" },
          effective_from: context.assessment_date,
          effective_until: context.assessment_date,
          scope: ["tariff"],
          components: [
            {
              component_id: "tariff.energy",
              value: null,
              unit: "INR/kWh",
              basis: "metered_energy",
              description: "Enter the reviewed tariff definition",
              source_references: [
                {
                  source_id: reviewed?.id || "select-a-reviewed-source-id",
                  page: "",
                  clause: "",
                },
              ],
            },
          ],
          rules: {},
          interpretation_notes: "",
        },
        null,
        2,
      ),
    );
  }
  return (
    <>
      <Notice error={!!error}>{error || message}</Notice>
      <ReviewPacket refresh={refresh} canWrite={canWrite} onLoad={setDraft} />
      {user?.role === "publisher" && <ServiceHealth />}
      {!user ? (
        <section className="atlas-section atlas-signin">
          <h2>Sign in to review and save</h2>
          <p>
            The local account details are stored in{" "}
            <code>server/data/local-admin.txt</code> after first startup. Keep
            that file private.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              action(async () => {
                const r = await request("/session", {
                  method: "POST",
                  body: { username, password },
                });
                setUser(r.user);
                setPassword("");
              }, "Signed in.");
            }}
          >
            <Field name="Username">
              <input
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </Field>
            <Field name="Password">
              <input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
            <button className="primary" disabled={busy || !password}>
              {busy ? "Signing in…" : "Sign in"}
            </button>
          </form>
        </section>
      ) : (
        <Notice>
          Signed in as {user.username} · {user.role}. Sources and packages
          require a second person's review before publication.
        </Notice>
      )}
      <KnowledgeSetup user={user} context={context} />
      <section className="atlas-section">
        <h2>Source register</h2>
        <p>
          Legal document status and NewRa review status are recorded separately.
          Registration does not verify the document.
        </p>
        {canWrite && (
          <details
            className="atlas-details"
            ref={registration}
            open={registrationOpen}
            onToggle={(e) => setRegistrationOpen(e.currentTarget.open)}
          >
            <summary>
              {source.supersedes
                ? "Register an evidenced source correction"
                : "Register a source document"}
            </summary>
            {source.supersedes && (
              <Notice>
                Correction to source {source.supersedes}. The original record
                stays intact. This creates a new pending record requiring
                another person’s review.
              </Notice>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                action(async () => {
                  const saved = await request("/sources", {
                    method: "POST",
                    body: source,
                  });
                  setFocusedSource(saved.id);
                  setRegistrationOpen(false);
                }, "Source registered for independent review.");
              }}
            >
              <div className="atlas-form-grid">
                {[
                  ["title", "Document title"],
                  ["url", "Official document URL"],
                  ["authority", "Issuing authority"],
                  ["jurisdiction", "Jurisdiction"],
                ].map(([key, name]) => (
                  <Field key={key} name={name}>
                    <input
                      type={key === "url" ? "url" : "text"}
                      required
                      readOnly={Boolean(source.supersedes && key === "url")}
                      value={source[key]}
                      onChange={(e) =>
                        setSource((v) => ({ ...v, [key]: e.target.value }))
                      }
                    />
                  </Field>
                ))}
                <Field name="Legal document status">
                  <select
                    value={source.legal_status}
                    onChange={(e) =>
                      setSource((v) => ({ ...v, legal_status: e.target.value }))
                    }
                  >
                    {[
                      "unassessed",
                      "draft",
                      "notified",
                      "effective",
                      "superseded",
                      "withdrawn",
                    ].map((s) => (
                      <option key={s} value={s}>
                        {label(s)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field
                  name="Source applicability"
                  hint="This controls which utilities may retrieve and use the document; it does not establish legal eligibility."
                >
                  <select
                    value={source.applicability_scope}
                    onChange={(e) =>
                      setSource((s) => ({
                        ...s,
                        applicability_scope: e.target.value,
                        discom_ids: [],
                        jurisdiction:
                          e.target.value === "central"
                            ? "central"
                            : s.jurisdiction === "central"
                              ? context.state_id
                              : s.jurisdiction,
                      }))
                    }
                  >
                    <option value="unassessed">Not assessed</option>
                    <option value="central">Central / national</option>
                    <option value="state">State-wide framework</option>
                    <option value="discom">Specific DISCOMs / licensees</option>
                  </select>
                </Field>
                {source.applicability_scope === "discom" && (
                  <Field
                    name="Applicable DISCOMs / licensees"
                    hint="Choose every named licensee covered by this document."
                  >
                    <select
                      multiple
                      required
                      value={source.discom_ids}
                      onChange={(e) =>
                        setSource((s) => ({
                          ...s,
                          discom_ids: [...e.target.selectedOptions].map(
                            (o) => o.value,
                          ),
                        }))
                      }
                    >
                      {bootstrap.discoms
                        .filter((d) => d.state_id === source.jurisdiction)
                        .map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                    </select>
                  </Field>
                )}
                {[
                  ["publication_date", "Publication date"],
                  ["effective_from", "Effective from"],
                  ["effective_until", "Effective until, if specified"],
                  ["next_check_date", "Next source check"],
                ].map(([key, name]) => (
                  <Field key={key} name={name}>
                    <input
                      type="date"
                      value={source[key]}
                      onChange={(e) =>
                        setSource((v) => ({ ...v, [key]: e.target.value }))
                      }
                    />
                  </Field>
                ))}
              </div>
              <Field
                name="Document SHA-256"
                hint="Used to identify the exact document bytes reviewed."
              >
                <input
                  value={source.document_hash}
                  readOnly={Boolean(
                    source.supersedes &&
                    sources.find((s) => s.id === source.supersedes)
                      ?.document_hash,
                  )}
                  onChange={(e) =>
                    setSource((v) => ({ ...v, document_hash: e.target.value }))
                  }
                />
              </Field>
              <div className="atlas-form-grid">
                <Field name="PDF page locator">
                  <input
                    value={source.page}
                    onChange={(e) =>
                      setSource((s) => ({ ...s, page: e.target.value }))
                    }
                  />
                </Field>
                <Field name="Clause locator">
                  <input
                    value={source.clause}
                    onChange={(e) =>
                      setSource((s) => ({ ...s, clause: e.target.value }))
                    }
                  />
                </Field>
              </div>
              {source.supersedes && (
                <Field
                  name="Correction reason and supporting evidence"
                  hint="At least 20 characters. Cite the official evidence supporting the date or applicability correction; leave unknown dates blank."
                >
                  <textarea
                    required
                    minLength={20}
                    rows={3}
                    value={source.correction_reason}
                    onChange={(e) =>
                      setSource((s) => ({
                        ...s,
                        correction_reason: e.target.value,
                      }))
                    }
                  />
                </Field>
              )}
              <Field name="Extraction notes">
                <textarea
                  rows="3"
                  value={source.excerpt}
                  onChange={(e) =>
                    setSource((v) => ({ ...v, excerpt: e.target.value }))
                  }
                />
              </Field>
              <div className="atlas-actions">
                <button
                  disabled={
                    busy ||
                    Boolean(
                      source.supersedes &&
                      source.correction_reason.trim().length < 20,
                    )
                  }
                >
                  Register for review
                </button>
                {source.supersedes && (
                  <button
                    type="button"
                    onClick={() => {
                      setSource((s) => ({
                        ...s,
                        supersedes: "",
                        correction_reason: "",
                      }));
                      setRegistrationOpen(false);
                    }}
                  >
                    Cancel correction
                  </button>
                )}
              </div>
            </form>
          </details>
        )}
        {!sources.length && (
          <Empty>
            No official evidence has been registered yet. The generated
            catalogue remains available as examples.
          </Empty>
        )}
        {focusedSource && (
          <div className="atlas-actions">
            <p>
              {sources.find((s) => s.id === focusedSource)?.title ||
                "The selected source is not registered."}
            </p>
            <button onClick={() => setFocusedSource("")}>
              Show all registered sources
            </button>
          </div>
        )}
        {sources
          .filter((s) => !focusedSource || s.id === focusedSource)
          .map((s) => (
            <article
              className="atlas-record"
              key={s.id}
              ref={s.id === focusedSource ? sourceRecord : undefined}
            >
              <div className="atlas-section-heading">
                <h3>
                  <a
                    href={s.official_check?.resolved_url || s.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {s.title}
                  </a>
                </h3>
                <Badge status={s.review_status} />
              </div>
              <p>
                {s.authority} · Legal status: {s.legal_status} · Effective{" "}
                {s.effective_from || "not assessed"}
              </p>
              <small>
                Source ID: {s.id} · Registered by {s.created_by}
                {s.reviewed_by ? ` · Reviewed by ${s.reviewed_by}` : ""}
              </small>
              <p>
                Applicability: {label(s.applicability_scope || "unassessed")}
                {s.discom_ids?.length
                  ? ` · ${s.discom_ids.map((id) => bootstrap.discoms.find((d) => d.id === id)?.name || id).join(", ")}`
                  : ""}
                .
              </p>
              {s.supersedes && (
                <p>
                  Correction to source {s.supersedes}: {s.correction_reason}
                </p>
              )}
              {s.review_status !== "reviewed" &&
                s.review_prerequisites?.length > 0 && (
                  <Notice>
                    Before source review: {s.review_prerequisites.join(", ")}.
                    Dates must come from official evidence.
                  </Notice>
                )}
              {canWrite && (
                <button disabled={busy} onClick={() => prepareCorrection(s)}>
                  Register evidenced correction
                </button>
              )}
              {canReview && s.review_status !== "reviewed" && (
                <p>
                  <a href="#review-decision-notes">
                    Write review decision notes
                  </a>
                  . Another person must review this record.
                </p>
              )}
              {canReview && s.review_status !== "reviewed" && (
                <button
                  disabled={
                    busy ||
                    Boolean(s.review_prerequisites?.length) ||
                    s.created_by === user.username ||
                    notes.trim().length < 20
                  }
                  onClick={() =>
                    action(
                      () =>
                        request(`/sources/${s.id}/review`, {
                          method: "POST",
                          body: { notes },
                        }),
                      "Source review recorded.",
                    )
                  }
                >
                  Record independent source review
                </button>
              )}
              <Json value={s} />
            </article>
          ))}
      </section>
      {canReview && (
        <section className="atlas-section" id="review-decision-notes">
          <h2>Review decision notes</h2>
          <Field
            name="Evidence and applicability checks"
            hint="At least 20 characters. These notes are attached to each review, publication or withdrawal action."
          >
            <textarea
              rows="3"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Record the document, page, clause, period and applicability checks performed."
            />
          </Field>
        </section>
      )}
      <section className="atlas-section">
        <div className="atlas-section-heading">
          <h2>Immutable packages</h2>
          {canWrite && (
            <button onClick={newDraft}>Prepare a new package</button>
          )}
        </div>
        <p>
          A correction creates a new version. Reviewers cannot approve their own
          extracted package, and only publishers can publish or withdraw it.
        </p>
        {canWrite && draft && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              action(async () => {
                await request("/packages", {
                  method: "POST",
                  body: JSON.parse(draft),
                });
                setDraft("");
              }, "New package created. It requires independent review.");
            }}
          >
            <Field
              name="Package definition"
              hint="Each component needs a value, unit, basis and reviewed source page and clause. Formula definitions belong under rules."
            >
              <textarea
                className="mono"
                rows="18"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
            </Field>
            <button disabled={busy}>Submit package for review</button>
          </form>
        )}
        {!packages.length && (
          <Empty>
            No packages have been created. Publishing starts with reviewed
            source evidence.
          </Empty>
        )}
        {packages.map((p) => (
          <article className="atlas-record" key={p.atlas_version}>
            <div className="atlas-section-heading">
              <h3>
                {p.context.discom_id} · {p.context.voltage_level}
              </h3>
              <Badge status={p.publication_status} />
            </div>
            <p>
              {p.effective_from} to {p.effective_until} ·{" "}
              {p.context.consumer_category_id} · {p.context.procurement_type}
            </p>
            <small>
              {p.atlas_version} · Extracted by {p.created_by} · Reviewer{" "}
              {p.reviewed_by || "pending"}
            </small>
            <details className="atlas-details">
              <summary>Inspect component values and evidence</summary>
              <Components components={p.components} sources={sources} />
              <Json value={p} />
            </details>
            <div className="atlas-actions">
              {canReview && p.publication_status === "draft" && (
                <button
                  disabled={
                    busy ||
                    p.created_by === user.username ||
                    notes.trim().length < 20
                  }
                  onClick={() =>
                    action(
                      () =>
                        request(`/packages/${p.atlas_version}/review`, {
                          method: "POST",
                          body: { notes },
                        }),
                      "Package independently reviewed.",
                    )
                  }
                >
                  Approve review
                </button>
              )}
              {user?.role === "publisher" &&
                ["reviewed", "published"].includes(p.publication_status) && (
                  <button
                    disabled={busy || notes.trim().length < 20}
                    onClick={() =>
                      action(
                        () =>
                          request(
                            `/packages/${p.atlas_version}/${p.publication_status === "reviewed" ? "publish" : "withdraw"}`,
                            { method: "POST", body: { notes } },
                          ),
                        p.publication_status === "reviewed"
                          ? "Package published."
                          : "Package withdrawn from current resolution.",
                      )
                    }
                  >
                    {p.publication_status === "reviewed"
                      ? "Publish package"
                      : "Withdraw package"}
                  </button>
                )}
            </div>
          </article>
        ))}
      </section>
      {canWrite && <RecordEditor action={action} busy={busy} />}
      {user?.role === "publisher" && (
        <section className="atlas-section">
          <h2>Review accounts</h2>
          <p>
            Create a separate reviewer account for the person who checks the
            evidence.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              action(async () => {
                await request("/users", { method: "POST", body: account });
                setAccount({ username: "", password: "", role: "reviewer" });
              }, "Review account saved.");
            }}
          >
            <div className="atlas-form-grid">
              <Field name="Account username">
                <input
                  value={account.username}
                  onChange={(e) =>
                    setAccount((v) => ({ ...v, username: e.target.value }))
                  }
                  required
                  autoComplete="off"
                />
              </Field>
              <Field name="Account password · at least 12 characters">
                <input
                  type="password"
                  minLength="12"
                  value={account.password}
                  onChange={(e) =>
                    setAccount((v) => ({ ...v, password: e.target.value }))
                  }
                  required
                  autoComplete="new-password"
                />
              </Field>
              <Field name="Role">
                <select
                  value={account.role}
                  onChange={(e) =>
                    setAccount((v) => ({ ...v, role: e.target.value }))
                  }
                >
                  {["reader", "editor", "reviewer", "publisher"].map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
              </Field>
            </div>
            <button disabled={busy}>Save account</button>
          </form>
        </section>
      )}
      {user && (
        <section className="atlas-section">
          <h2>Recent audit history</h2>
          <div className="atlas-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Actor</th>
                  <th>Action</th>
                  <th>Record</th>
                </tr>
              </thead>
              <tbody>
                {audit.slice(0, 30).map((a) => (
                  <tr key={a.id}>
                    <td>{a.timestamp}</td>
                    <td>{a.user}</td>
                    <td>{label(a.action)}</td>
                    <td>{a.entity_id}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
function RecordEditor({ action, busy }) {
  const [kind, setKind] = useState("tariffs"),
    [rows, setRows] = useState([]),
    [id, setId] = useState(""),
    [payload, setPayload] = useState(""),
    [error, setError] = useState("");
  useEffect(() => {
    const a = new AbortController();
    request(`/records/${kind}`, { signal: a.signal })
      .then((r) => setRows(r.records))
      .catch((e) => {
        if (e.name !== "AbortError") setError(e.message);
      });
    return () => a.abort();
  }, [kind]);
  return (
    <section className="atlas-section">
      <h2>Extracted record corrections</h2>
      <p>
        Edits are saved as pending review and do not modify existing published
        packages.
      </p>
      <Notice error>{error}</Notice>
      <div className="atlas-form-grid">
        <Field name="Collection">
          <select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
              setId("");
              setPayload("");
              setRows([]);
            }}
          >
            {[
              "states",
              "discoms",
              "consumerCategories",
              "voltageLevels",
              "tariffs",
              "todProfiles",
              "oaCharges",
              "lossRules",
              "bankingRules",
              "meteringRules",
              "schedulingRules",
              "dsmRules",
              "regulatoryDocuments",
            ].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </Field>
        <Field name="Record">
          <select
            value={id}
            onChange={(e) => {
              if (e.target.value === "__new") {
                setId("__new");
                setPayload(
                  JSON.stringify({ id: "", name: "", state_id: "" }, null, 2),
                );
                return;
              }
              const row = rows.find((r) => r.id === e.target.value);
              setId(row?.id || "");
              setPayload(row ? JSON.stringify(row, null, 2) : "");
            }}
          >
            <option value="">Choose a record</option>
            <option value="__new">Create a new pending record</option>
            {rows.map((r) => (
              <option key={r.id} value={r.id}>
                {r.id}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {id && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            action(async () => {
              const row = rows.find((r) => r.id === id),
                fields = JSON.parse(payload);
              if (id === "__new") {
                const created = await request(`/records/${kind}`, {
                  method: "POST",
                  body: fields,
                });
                const record = {
                  ...created.record,
                  revision: created.revision,
                };
                setRows((rs) => [record, ...rs]);
                setId(record.id);
                setPayload(JSON.stringify(record, null, 2));
                return;
              }
              const updated = await request(`/records/${kind}/${id}`, {
                method: "PATCH",
                body: { revision: row.revision, fields },
              });
              setRows((rs) =>
                rs.map((r) =>
                  r.id === id
                    ? { ...updated.record, revision: updated.revision }
                    : r,
                ),
              );
              setPayload(
                JSON.stringify(
                  { ...updated.record, revision: updated.revision },
                  null,
                  2,
                ),
              );
            }, "Correction saved as pending review.");
          }}
        >
          <Field name="Extracted fields">
            <textarea
              className="mono"
              rows="12"
              value={payload}
              onChange={(e) => setPayload(e.target.value)}
            />
          </Field>
          <button disabled={busy}>Save pending correction</button>
        </form>
      )}
    </section>
  );
}
