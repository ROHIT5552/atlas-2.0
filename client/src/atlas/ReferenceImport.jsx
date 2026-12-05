import { Download, FileCheck2, FileUp, Send } from "lucide-react";
import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { download, referenceImports } from "../services/atlas";
import { Badge, Field, Notice } from "./Common";

const MAX_FILE_SIZE = 8 * 1024 * 1024;
const PREVIEW_LIMIT = 12_000;
const WRITE_ROLES = ["editor", "reviewer", "publisher"];
const uploadedDate = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});

export default function ReferenceImport({ user, reload }) {
  const [formats, setFormats] = useState(null);
  const [formatError, setFormatError] = useState("");
  const [formatAttempt, setFormatAttempt] = useState(0);
  const [dataset, setDataset] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    referenceImports
      .formats({ signal: controller.signal })
      .then(setFormats, (error) => {
        if (!controller.signal.aborted) setFormatError(error.message);
      });
    return () => controller.abort();
  }, [formatAttempt]);

  const selected = formats?.formats.find(({ id }) => id === dataset);
  const canSave =
    formats?.draft_storage_available && WRITE_ROLES.includes(user?.role);

  return (
    <>
      <h2>Import JSON</h2>
      <p>
        Download an example for your dataset, replace the sample records, and
        save the validated file as a draft for review.
      </p>
      {formatError ? (
        <>
          <Notice error>{formatError}</Notice>
          <button
            type="button"
            onClick={() => {
              setFormatError("");
              setFormatAttempt((attempt) => attempt + 1);
            }}
          >
            Retry formats
          </button>
        </>
      ) : !formats ? (
        <Notice>Loading import formats…</Notice>
      ) : (
        <>
          <Field name="Reference dataset">
            <select
              value={dataset}
              onChange={(event) => setDataset(event.currentTarget.value)}
              disabled={busy}
            >
              <option value="">Choose a dataset</option>
              {formats.formats.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          {selected && (
            <div className="atlas-actions">
              <a
                className="atlas-button-action atlas-button-light"
                href={referenceImports.exampleUrl(selected.id)}
                download={selected.example_filename}
              >
                <Download size={16} aria-hidden="true" />
                Download example JSON
              </a>
            </div>
          )}
          {!formats.draft_storage_available ? (
            <Notice>Saving import drafts requires PostgreSQL storage.</Notice>
          ) : !canSave ? (
            <Notice>
              {user
                ? "An editor, reviewer, or publisher can save import drafts."
                : "Sign in with an editor, reviewer, or publisher account to save a draft."}
            </Notice>
          ) : (
            selected && (
              <DraftUpload
                key={selected.id}
                dataset={selected}
                user={user}
                reload={reload}
                busy={busy}
                setBusy={setBusy}
              />
            )
          )}
        </>
      )}
    </>
  );
}

function DraftUpload({ dataset, user, reload, busy, setBusy }) {
  const fileControl = useRef(null);
  const [file, setFile] = useState(null);
  const [status, setStatus] = useState(null);
  const [drafts, setDrafts] = useState(null);
  const [draftError, setDraftError] = useState("");
  const [draftAttempt, setDraftAttempt] = useState(0);
  const [openDraftId, setOpenDraftId] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    referenceImports.drafts(dataset.id, { signal: controller.signal }).then(
      ({ drafts }) => {
        if (!controller.signal.aborted) setDrafts(drafts);
      },
      (error) => {
        if (!controller.signal.aborted) setDraftError(error.message);
      },
    );
    return () => controller.abort();
  }, [dataset, draftAttempt]);

  async function submit(event) {
    event.preventDefault();
    if (!file || busy) return;
    setBusy(true);
    setStatus(null);
    try {
      if (!/\.json$/i.test(file.name)) throw new Error("Choose a .json file.");
      if (file.size > MAX_FILE_SIZE)
        throw new Error("Choose a JSON file of 8 MB or less.");
      const text = await file.text();
      let document;
      try {
        document = JSON.parse(text.replace(/^\uFEFF/, ""));
      } catch {
        throw new Error("This file contains invalid JSON. Check its syntax.");
      }
      if (!document || typeof document !== "object" || Array.isArray(document))
        throw new Error("The file must contain a JSON object.");
      const { draft, created } = await referenceImports.save(
        dataset.id,
        document,
      );
      const reference = draft.id.slice(0, 8);
      setStatus({
        message: created
          ? "Draft " + reference + " was saved."
          : "The same file is already saved as draft " + reference + ".",
      });
      setFile(null);
      if (fileControl.current) fileControl.current.value = "";
      reloadDrafts();
    } catch (error) {
      setStatus({ message: error.message, error: true });
    } finally {
      setBusy(false);
    }
  }

  function reloadDrafts() {
    setDraftError("");
    setDraftAttempt((attempt) => attempt + 1);
  }

  function onDraftChanged(draft) {
    setDrafts((current) =>
      current.map((item) => {
        if (item.id === draft.id) return draft;
        return draft.active && item.active ? { ...item, active: false } : item;
      }),
    );
    reloadDrafts();
    reload();
  }

  return (
    <>
      <form onSubmit={submit} aria-busy={busy}>
        <Field
          name="JSON file"
          hint="Accepted files end in .json and are up to 8 MB."
        >
          <input
            ref={fileControl}
            type="file"
            accept=".json,application/json"
            required
            disabled={busy}
            onChange={(event) => {
              setFile(event.currentTarget.files?.[0] || null);
              setStatus(null);
            }}
          />
        </Field>
        <div className="atlas-actions">
          <button
            className="atlas-button-action primary"
            type="submit"
            disabled={!file || busy}
          >
            <FileUp size={16} aria-hidden="true" />
            {busy ? "Validating and saving…" : "Save import draft"}
          </button>
        </div>
      </form>
      <Notice error={Boolean(status?.error)}>{status?.message}</Notice>
      <section className="atlas-section">
        <h3>Import history</h3>
        {draftError && (
          <>
            <Notice error>{draftError}</Notice>
            <button type="button" onClick={reloadDrafts}>
              Retry drafts
            </button>
          </>
        )}
        {drafts?.length ? (
          <ul className="atlas-reference-drafts">
            {drafts.map((draft) => (
              <ImportDraftRow
                key={draft.id}
                dataset={dataset}
                draft={draft}
                user={user}
                open={openDraftId === draft.id}
                onToggle={() =>
                  setOpenDraftId((id) => (id === draft.id ? null : draft.id))
                }
                onChanged={onDraftChanged}
                onRefresh={reloadDrafts}
                busy={busy}
                setBusy={setBusy}
              />
            ))}
          </ul>
        ) : (
          !draftError && (
            <Notice>
              {drafts ? "No drafts saved for this dataset." : "Loading drafts…"}
            </Notice>
          )
        )}
      </section>
    </>
  );
}

function ImportDraftRow({ open, onToggle, busy, draft, ...reviewProps }) {
  const panelId = useId();
  const draftName = "Import " + draft.id.slice(0, 8);
  const state =
    draft.status === "published" && draft.active === false
      ? "previously_published"
      : draft.status;

  return (
    <li>
      <div className="atlas-reference-draft-heading">
        <span>
          <strong>{draftName}</strong>
          <Badge status={state} />
          <ImportDate value={draft.uploaded_at} />
        </span>
        <button
          type="button"
          className="atlas-button-action"
          aria-label={(open ? "Close " : "Review ") + draftName}
          aria-controls={panelId}
          aria-expanded={open}
          disabled={busy}
          onClick={onToggle}
        >
          {open ? "Close" : "Review"}
        </button>
      </div>
      <div id={panelId} hidden={!open}>
        {open && (
          <ImportDraftReview draft={draft} busy={busy} {...reviewProps} />
        )}
      </div>
    </li>
  );
}

function ImportDate({ value }) {
  if (!value) return null;
  return <time dateTime={value}>{uploadedDate.format(new Date(value))}</time>;
}

function ImportDraftReview({
  dataset,
  draft,
  user,
  onChanged,
  onRefresh,
  busy,
  setBusy,
}) {
  const heading = useRef(null);
  const publishConfirmation = useRef(null);
  const [detail, setDetail] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [actionResult, setActionResult] = useState(null);
  const [pending, setPending] = useState(null);
  const [confirmPublish, setConfirmPublish] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    referenceImports
      .draft(dataset.id, draft.id, { signal: controller.signal })
      .then(
        (result) => {
          if (!controller.signal.aborted) setDetail(result);
        },
        (error) => {
          if (!controller.signal.aborted) setLoadError(error.message);
        },
      );
    return () => controller.abort();
  }, [dataset.id, draft.id, attempt]);

  useEffect(() => {
    if (confirmPublish) publishConfirmation.current?.focus();
  }, [confirmPublish]);

  const document = detail?.document;
  const preview = useMemo(
    () =>
      document
        ? JSON.stringify(document, null, 2).slice(0, PREVIEW_LIMIT + 1)
        : "",
    [document],
  );
  const sample = detail?.draft?.sample;
  const canReview = ["reviewer", "publisher"].includes(user.role);
  const isUploader = draft.uploaded_by === user.username;
  const canApprove =
    detail && !sample && draft.status === "draft" && canReview && !isUploader;
  const canPublish =
    detail &&
    !sample &&
    draft.status === "approved" &&
    user.role === "publisher";

  async function transition(action) {
    if (busy) return;
    setBusy(true);
    setPending(action);
    setActionResult(null);
    try {
      const { draft: updated } = await referenceImports[action](
        dataset.id,
        draft.id,
      );
      setConfirmPublish(false);
      onChanged(updated);
      setActionResult({
        message:
          action === "approve"
            ? "Import approved."
            : "Published. This is now the active dataset.",
      });
      heading.current?.focus();
    } catch (error) {
      setActionResult({ message: error.message, error: true });
      if (error.status === 409) onRefresh();
    } finally {
      setPending(null);
      setBusy(false);
    }
  }

  return (
    <div className="atlas-reference-draft-body" aria-busy={Boolean(pending)}>
      <h4 ref={heading} tabIndex={-1}>
        Imported JSON
      </h4>
      <p>
        Uploaded by <strong>{draft.uploaded_by}</strong>
      </p>
      {draft.approved_by && (
        <p>
          Approved by <strong>{draft.approved_by}</strong>{" "}
          <ImportDate value={draft.approved_at} />
        </p>
      )}
      {draft.published_by && (
        <p>
          Published by <strong>{draft.published_by}</strong>{" "}
          <ImportDate value={draft.published_at} />
        </p>
      )}
      {loadError ? (
        <>
          <Notice error>{loadError}</Notice>
          <button
            type="button"
            onClick={() => {
              setLoadError("");
              setAttempt((count) => count + 1);
            }}
          >
            Retry JSON
          </button>
        </>
      ) : !detail ? (
        <Notice>Loading imported JSON…</Notice>
      ) : (
        <>
          {sample && (
            <Notice>
              This file contains sample records. Upload a completed file for
              approval.
            </Notice>
          )}
          {draft.status === "draft" && canReview && isUploader && !sample && (
            <Notice>Another reviewer must approve this import.</Notice>
          )}
          {preview.length > PREVIEW_LIMIT && (
            <p>
              Preview shows the first 12,000 characters. Download the full JSON
              to review the rest.
            </p>
          )}
          <pre tabIndex={0} aria-label="Imported JSON preview">
            {preview.slice(0, PREVIEW_LIMIT)}
          </pre>
          <div className="atlas-actions">
            <button
              type="button"
              onClick={() =>
                download(dataset.id + "-import-" + draft.id + ".json", document)
              }
            >
              <Download size={16} aria-hidden="true" />
              Download full JSON
            </button>
            {canApprove && (
              <button
                className="atlas-button-action primary"
                type="button"
                disabled={busy}
                onClick={() => transition("approve")}
              >
                <FileCheck2 size={16} aria-hidden="true" />
                {pending === "approve" ? "Approving…" : "Approve"}
              </button>
            )}
            {canPublish && !confirmPublish && (
              <button
                className="atlas-button-action primary"
                type="button"
                disabled={busy}
                onClick={() => setConfirmPublish(true)}
              >
                <Send size={16} aria-hidden="true" />
                Publish
              </button>
            )}
          </div>
          {canPublish && confirmPublish && (
            <>
              <Notice>
                Atlas will use this full file as the live reference for{" "}
                {dataset.label} immediately.
              </Notice>
              <div className="atlas-actions">
                <button
                  className="atlas-button-action primary"
                  type="button"
                  ref={publishConfirmation}
                  disabled={busy}
                  onClick={() => transition("publish")}
                >
                  {pending === "publish" ? "Publishing…" : "Publish dataset"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setConfirmPublish(false);
                    heading.current?.focus();
                  }}
                >
                  Cancel
                </button>
              </div>
            </>
          )}
        </>
      )}
      <Notice error={Boolean(actionResult?.error)}>
        {actionResult?.message}
      </Notice>
    </div>
  );
}
