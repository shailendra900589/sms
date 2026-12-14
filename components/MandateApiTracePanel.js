"use client";

function pretty(value) {
  return JSON.stringify(value, null, 2);
}

export default function MandateApiTracePanel({ traces, loading, loadError, onClose, onReload, title = "Setu API" }) {
  return (
    <section className="mandate-trace-panel" aria-labelledby="mandate-trace-title">
      <div className="mandate-trace-toolbar">
        <h3 id="mandate-trace-title">{title}</h3>
        <div className="mandate-trace-actions">
          {onReload && <button type="button" className="btn ghost" disabled={loading} onClick={onReload}>Reload</button>}
          {onClose && <button type="button" className="btn ghost" onClick={onClose}>Hide</button>}
        </div>
      </div>
      {loading && <p className="muted mandate-trace-status">Loading latest trace…</p>}
      {loadError && <p className="loan-note mandate-note bad">{loadError}</p>}
      {!loading && !traces?.length && (
        <p className="muted mandate-trace-status">No debit API yet. Use Send Execution, then Get Execution Status.</p>
      )}
      <div className="mandate-trace-body">
        {traces?.map((trace, index) => (
          <article key={`${trace.at}-${index}`} className="mandate-trace-entry">
            <p className="mandate-trace-head">
              <b>{trace.op || "call"}</b>
              {trace.path && trace.path !== "—" ? ` · ${trace.method} ${trace.path}` : ""}
              {" · "}
              <span className={trace.ok === false && !/already collected|already succeeded/i.test(String(trace.error || "")) ? "bad" : "ok"}>
                {trace.ok === false && !/already collected|already succeeded/i.test(String(trace.error || "")) ? "Failed" : "OK"}
              </span>
            </p>
            {trace.note && !/already collected|already succeeded/i.test(trace.note) && (
              <p className="muted mandate-trace-note">{trace.note}</p>
            )}
            {trace.body && (
              <>
                <p className="mandate-trace-label">Request</p>
                <pre className="mandate-trace-pre">{pretty(trace.body)}</pre>
              </>
            )}
            {trace.error && !/already collected|already succeeded/i.test(trace.error) && (
              <>
                <p className="mandate-trace-label bad">Error</p>
                <pre className="mandate-trace-pre bad">{trace.error}</pre>
              </>
            )}
            {trace.response != null && (
              <>
                <p className="mandate-trace-label">Response</p>
                <pre className="mandate-trace-pre">{pretty(trace.response)}</pre>
              </>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
