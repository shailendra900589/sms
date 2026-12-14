"use client";

import { useEffect, useMemo, useState } from "react";
import { Select } from "./SearchSelect";
import MandateApiTracePanel from "./MandateApiTracePanel";

function csvCell(value) {
  const text = value == null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

function downloadPdf(base64, name) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  const blob = new Blob([bytes], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name || "wrong-sequence-sms-status.pdf";
  link.click();
  URL.revokeObjectURL(url);
}

function downloadWrongSequences(rows) {
  const columns = ["loanNo", "member", "mandateId", "smsId", "op", "ourSequence", "correctSequence", "executionDate", "at", "ok", "error", "request"];
  const header = ["Loan ID", "Member", "Mandate ID", "SMS ID", "Operation", "Our Sequence", "Correct Sequence", "Execution Date", "Sent At", "OK", "Error", "Request"];
  const lines = [header.map(csvCell).join(",")];
  for (const row of rows || []) lines.push(columns.map((key) => csvCell(row[key])).join(","));
  const blob = new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "wrong-mandate-sequences.csv";
  link.click();
  URL.revokeObjectURL(url);
}

function statusReasonText(reason) {
  const raw = String(reason || "").replace(/\s+/g, " ").trim();
  if (!raw) return "";
  if (/already succeeded/i.test(raw)) return "Already collected";
  if (/duration elapsed|pre debit notification/i.test(raw)) return "Notify window (24 hrs)";
  if (/insufficient funds/i.test(raw)) return "INSUFFICIENT FUNDS";
  if (/cannot send pre-debit/i.test(raw)) return "Use Notification page with tomorrow’s date";
  if (/\/v1\/|setu post/i.test(raw)) return "Debit declined";
  return raw.slice(0, 140);
}

function StatusCell({ tone, label, reason, literal }) {
  if (!label) return <td />;
  const detail = literal ? String(reason || "").trim() : statusReasonText(reason);
  return (
    <td className={`predebit-status is-${tone || "plain"}`}>
      <strong>{label}</strong>
      {detail ? <span className={`predebit-status-reason${literal ? " is-plain" : ""}`}>{detail}</span> : null}
    </td>
  );
}

function PredebitTable({
  rows,
  selected,
  onToggleAll,
  onToggleOne,
  empty,
  statusHeader,
  literalStatus,
}) {
  const allIds = rows.map((row) => row.loanId);
  const allChecked = allIds.length > 0 && allIds.every((id) => selected.includes(id));
  return (
    <div className="predebit-table-wrap">
      <table className="predebit-table">
        <thead>
          <tr>
            <th>MEMBER</th>
            <th>LOAN ID</th>
            <th>SUBSCRIPTION ID</th>
            <th>AMOUNT</th>
            <th>SEQ NO</th>
            <th>UMN</th>
            <th>FREQUENCY</th>
            <th>DUE_DATE_</th>
            <th>{statusHeader || "STATUS"}</th>
            <th>EXECUTE PAYMENT DATE.</th>
            <th>
              <input type="checkbox" checked={allChecked} onChange={(event) => onToggleAll(event.target.checked, allIds)} aria-label="Select all" />
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={11} className="muted">{empty}</td>
            </tr>
          )}
          {rows.map((row) => (
            <tr key={`${row.loanId}-${row.dueDate}`} className={row.statusTone ? `predebit-row is-${row.statusTone}` : ""}>
              <td>{row.member}</td>
              <td>{row.loanNo}</td>
              <td className="mono">{row.subscriptionId}</td>
              <td className="num">{Number(row.amount).toFixed(2)}</td>
              <td className="num">{row.sequence}</td>
              <td className="mono">{row.umn}</td>
              <td>{row.frequency}</td>
              <td>{row.dueLabel}</td>
              <StatusCell tone={row.statusTone} label={row.status} reason={row.statusReason} literal={literalStatus} />
              <td>{row.executeLabel || row.dueLabel}</td>
              <td>
                <input
                  type="checkbox"
                  checked={selected.includes(row.loanId)}
                  onChange={(event) => onToggleOne(row.loanId, event.target.checked)}
                  aria-label={`Select ${row.loanNo}`}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function MandateEmiDebit({ data, setQuery, send, screenSlug }) {
  const isNotify = screenSlug === "mandate-predebit-notify" || data.panel === "notify";
  const sourceRows = isNotify ? (data.notifyRows || data.rows || []) : (data.executeRows || data.rows || []);
  const [executeSelected, setExecuteSelected] = useState([]);
  const [localStatus, setLocalStatus] = useState({});
  const [traces, setTraces] = useState(data.traces || []);
  const [showTraces, setShowTraces] = useState(false);
  const [banner, setBanner] = useState("");
  const [bannerTone, setBannerTone] = useState("good");
  const [busy, setBusy] = useState(false);

  const viewExecute = useMemo(() => sourceRows.map((row) => {
    const patch = localStatus[row.loanId];
    return patch ? { ...row, ...patch } : row;
  }).filter((row) => isNotify || (row.status !== "SUCCESS" && row.status !== "NOTIFY FIRST")), [sourceRows, localStatus, isNotify]);

  useEffect(() => {
    setExecuteSelected((current) => current.filter((id) => viewExecute.some((row) => row.loanId === id)));
    setTraces(data.traces || []);
  }, [data.paymentDate, data.notifyDate, data.branchId, data.loanId, data.frequency, viewExecute, sourceRows]);

  function patchQuery(patch) {
    setQuery((current) => ({ ...current, ...patch }));
  }

  function toggle(list, setList, id, checked) {
    setList(checked ? [...new Set([...list, id])] : list.filter((item) => item !== id));
  }

  async function run(action, selected, extra) {
    if (busy) return;
    if (!selected.length) {
      setBannerTone("bad");
      setBanner("Select at least one mandate on this page.");
      return;
    }
    setBusy(true);
    setBanner("");
    try {
      const result = await send({
        action,
        loanIds: selected,
        paymentDate: data.paymentDate,
        notifyDate: data.notifyDate,
        notifyNext: false,
        headId: data.headId,
        quiet: true,
        ...extra,
      });
      if (result === false) {
        setBannerTone("bad");
        setBanner("Request failed.");
        return;
      }
      const failed = (result?.results || []).filter((row) => !row.ok || row.statusTone === "failed");
      setBannerTone(failed.length ? "bad" : "good");
      if (result?.results?.length) {
        setLocalStatus((current) => {
          const next = { ...current };
          for (const row of result.results) {
            next[row.loanId] = {
              status: row.status || (row.ok ? (action.includes("notify") ? "SENT" : "PENDING") : "FAILED"),
              statusTone: row.statusTone || (row.ok ? (action.includes("notify") ? "success" : "pending") : "failed"),
              statusReason: row.statusReason || statusReasonText(row.error || ""),
              sequence: row.sequence,
            };
          }
          return next;
        });
      }
      if (failed.length) {
        setBanner(failed.map((row) => `${row.loanNo}: ${statusReasonText(row.statusReason || row.error) || row.status || "FAILED"}`).join(" | "));
      } else if (result?.message) {
        setBanner(result.message);
      }
      if (result?.traces) setTraces(result.traces);
      patchQuery({ refresh: String(Date.now()) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="predebit-page">
      <section className="predebit-toolbar">
        <div className="predebit-toolbar-row">
          <label className="predebit-bank">
            <Select
              value={data.headId || ""}
              placeholder="Select bank"
              items={data.banks || []}
              aria-label="Bank account"
              onChange={(event) => patchQuery({ headId: event.target.value })}
            />
          </label>
          <button type="button" className="btn setu-btn" disabled={busy} onClick={() => {
            setBannerTone("good");
            setBanner(data.headId ? "Bank account selected for UPI recoveries." : "Select a bank account.");
          }}>
            Bank Update
          </button>
          <label>
            <span>BRANCH</span>
            <Select
              value={data.branchId || "All"}
              items={data.branches || []}
              onChange={(event) => patchQuery({ branchId: event.target.value, loanId: "All" })}
            />
          </label>
          <label>
            <span>LOANID</span>
            <Select
              value={data.loanId || "All"}
              items={data.loans || []}
              onChange={(event) => patchQuery({ loanId: event.target.value })}
            />
          </label>
          <label>
            <span>FREQUENCY</span>
            <Select
              value={data.frequency || "All"}
              items={data.frequencies || []}
              onChange={(event) => patchQuery({ frequency: event.target.value })}
            />
          </label>
        </div>
        {banner && <p className={`banner ${bannerTone}`} role="status">{banner}</p>}
      </section>

      <section className="predebit-panel">
        <div className="predebit-panel-h">
          <span>{isNotify ? "MANDATES PREDEBIT NOTIFICATION" : "EXECUTE PAYMENT"}</span>
          <div className="predebit-panel-actions">
            <button type="button" className="btn ghost" disabled={busy} onClick={async () => {
              setBusy(true);
              setBanner("");
              try {
                const result = await send({
                  action: "mandate-align-legacy-sequences",
                  quiet: true,
                  workingLabel: "Matching the legacy system sequences",
                });
                if (!result || result === false) {
                  setBannerTone("bad");
                  setBanner("Could not match the legacy system sequences.");
                  return;
                }
                downloadWrongSequences(result.rows || []);
                setBannerTone("good");
                setBanner(result.message || "Wrong sequences exported.");
                patchQuery({ refresh: String(Date.now()) });
              } finally {
                setBusy(false);
              }
            }}>
              Export wrong sequences
            </button>
            <button type="button" className="btn ghost" disabled={busy} onClick={async () => {
              setBusy(true);
              setBanner("");
              try {
                const result = await send({
                  action: "mandate-wrong-sends-pdf",
                  quiet: true,
                  workingLabel: "Fetching Setu status and building PDF",
                });
                if (!result || result === false || !result.pdf) {
                  setBannerTone("bad");
                  setBanner("Could not build the wrong-sequence PDF.");
                  return;
                }
                downloadPdf(result.pdf, result.filename);
                setBannerTone("good");
                setBanner(result.message || "PDF downloaded.");
              } finally {
                setBusy(false);
              }
            }}>
              Export PDF
            </button>
            {isNotify ? (
              <>
                <button type="button" className="btn setu-btn" disabled={!data.canOperate || busy} onClick={() => run("mandate-notify-batch", executeSelected)}>
                  Send Notification
                </button>
                <button type="button" className="btn setu-btn" disabled={busy} onClick={() => run("mandate-notify-status-batch", executeSelected)}>
                  Get Notification Status
                </button>
              </>
            ) : (
              <>
                <button type="button" className="btn setu-btn" disabled={!data.canOperate || busy} onClick={() => run("mandate-execute-batch", executeSelected)}>
                  Execute Payment
                </button>
                <button type="button" className="btn setu-btn" disabled={busy} onClick={() => run("mandate-execute-status-batch", executeSelected)}>
                  Get Execution Status
                </button>
              </>
            )}
          </div>
        </div>
        <div className="predebit-filters">
          <p className="predebit-legend">
            {isNotify
              ? `Tomorrow’s SMS is listed here (${data.notifyLabel || "next day"}). It is sent only when you click Send Notification.`
              : `Execution date is ${data.paymentLabel || "today"}. Sequence is the one from the ${data.notifiedOn || "previous day"} notification. The mandate is cut only when you click Execute Payment.`}
          </p>
          <label>
            <span>{isNotify ? "NOTIFICATION DATE" : "EXECUTION DATE"}</span>
            <input type="text" readOnly value={isNotify ? (data.notifyLabel || data.notifyDate || "") : (data.paymentLabel || data.paymentDate || "")} />
          </label>
        </div>
        <PredebitTable
          rows={viewExecute}
          selected={executeSelected}
          onToggleAll={(checked, ids) => setExecuteSelected(checked ? ids : [])}
          onToggleOne={(id, checked) => toggle(executeSelected, setExecuteSelected, id, checked)}
          empty={isNotify
            ? "No pre-debit SMS is due for tomorrow."
            : "No sequence is waiting for a manual debit today."}
        />
        <p className="predebit-hint muted">
          {isNotify
            ? "Sequence is the one on the legacy system. SMS is sent only with Send Notification. Export wrong sequences downloads the 7:05 auto-send."
            : "Sequence is the one on the legacy system. The mandate is cut only with Execute Payment. Export wrong sequences downloads today's bad SMS and debit calls."}
        </p>
      </section>

      {showTraces ? (
        <MandateApiTracePanel traces={traces} onClose={() => setShowTraces(false)} />
      ) : (
        <button type="button" className="btn ghost" onClick={() => setShowTraces(true)}>Show Setu API JSON</button>
      )}
    </div>
  );
}
