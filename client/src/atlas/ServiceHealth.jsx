import { useState } from "react";
import { request } from "../services/atlas";
import { Notice } from "./Common";

export default function ServiceHealth() {
  const [report, setReport] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function check() {
    setBusy(true);
    setError("");
    setReport(null);
    try {
      const [health, operations] = await Promise.all([
        request("/health/ready"),
        request("/operations"),
      ]);
      setReport({ health, operations, time: new Date().toLocaleTimeString() });
    } catch (e) {
      setError(e.message + (e.requestId ? ` Request ID: ${e.requestId}` : ""));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="atlas-section">
      <div className="atlas-section-heading">
        <h2>Service health</h2>
        <button disabled={busy} onClick={check}>
          {busy ? "Checking…" : "Check service health"}
        </button>
      </div>
      <p>Check the workspace and database before a review session.</p>
      <Notice error>{error}</Notice>
      {report && (
        <>
          <Notice>
            Workspace and database ready. Checked at {report.time}.
          </Notice>
          <dl className="atlas-health-facts">
            <div>
              <dt>Version</dt>
              <dd>{report.operations.version}</dd>
            </div>
            <div>
              <dt>Running for</dt>
              <dd>
                {Math.floor(report.operations.runtime.uptime_seconds / 60)}{" "}
                minutes
              </dd>
            </div>
            <div>
              <dt>Requests served</dt>
              <dd>{report.operations.runtime.requests}</dd>
            </div>
            <div>
              <dt>Server failures</dt>
              <dd>{report.operations.runtime.failed}</dd>
            </div>
          </dl>
          <small>
            Counts cover this process since its last restart. This check is a
            snapshot.
          </small>
        </>
      )}
    </section>
  );
}
