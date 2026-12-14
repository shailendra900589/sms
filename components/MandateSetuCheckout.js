"use client";

import { useEffect, useState } from "react";

const MERCHANT_NAME = "Super Bond Micro Services Foundation";

const UPI_APPS = [
  { id: "phonepe", label: "PhonePe", color: "#5f259f" },
  { id: "paytm", label: "Paytm", color: "#00baf2" },
  { id: "whatsapp", label: "WhatsApp", color: "#25d366" },
  { id: "gpay", label: "Google Pay", color: "#4285f4" },
  { id: "cred", label: "CRED", color: "#1a1a1a" },
];

function setuDate(iso) {
  const [year, month, day] = String(iso || "").split("-");
  if (!year || !month || !day) return "—";
  return `${day.padStart(2, "0")}-${month.padStart(2, "0")}-${year}`;
}

function ddmmyyyy(iso) {
  const [year, month, day] = String(iso || "").split("-");
  if (!year || !month || !day) return "";
  return `${day}${month}${year}`;
}

function frequencyHeadline(upiFrequency, loanFrequency) {
  const raw = String(upiFrequency || loanFrequency || "as presented").trim();
  if (/presented/i.test(raw)) return "as presented";
  return raw.toLowerCase();
}

function frequencyLabel(upiFrequency, loanFrequency) {
  const h = frequencyHeadline(upiFrequency, loanFrequency);
  return h.replace(/\b\w/g, (c) => c.toUpperCase());
}

function moneyInr(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "₹0.00";
  return `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function MandateQrLarge({ value, qrDataUrl = "", size = 360 }) {
  const [src, setSrc] = useState(qrDataUrl || "");
  useEffect(() => {
    if (qrDataUrl) {
      setSrc(qrDataUrl);
      return undefined;
    }
    if (!value) {
      setSrc("");
      return undefined;
    }
    let cancelled = false;
    import("qrcode").then((mod) => {
      const QR = mod.default || mod;
      QR.toDataURL(value, { width: size, margin: 2, errorCorrectionLevel: "M" })
        .then((url) => {
          if (!cancelled) setSrc(url);
        })
        .catch(() => {
          if (!cancelled) setSrc("");
        });
    });
    return () => {
      cancelled = true;
    };
  }, [value, qrDataUrl, size]);
  if (!src) return <p className="setu-qr-loading muted">Preparing QR code…</p>;
  return (
    <div className="setu-qr-wrap">
      <img className="setu-qr-img" src={src} alt="Scan to approve UPI mandate" width={size} height={size} />
      <span className="setu-qr-badge" aria-hidden="true">S</span>
    </div>
  );
}

const INSTALL_MODES = [
  { value: "select", label: "select" },
  { value: "as presented", label: "as presented" },
];

function planFrequencyLabel(mandateView) {
  return mandateView?.planFrequency || mandateView?.frequency || "Monthly";
}

/** Top row like the legacy system: installment mode, EMI cap, dates, create on button only. */
export function MandateOpsBar({
  mandateView,
  mandateBusy,
  onCreate,
  onSync,
  onSkip,
}) {
  const planEmi = mandateView?.emiAmount ?? mandateView?.mandateMaxAmount ?? "";
  const locked = Boolean(
    mandateView?.mandateId && !["Rejected", "Revoked", "Not started"].includes(mandateView?.mandateStatus || ""),
  );
  const canCreate = !mandateView?.mandateId
    || ["Rejected", "Revoked"].includes(mandateView.mandateStatus);
  const canSkip = Boolean(onSkip) && canCreate && !mandateBusy;
  const [installMode, setInstallMode] = useState("select");
  const [maxEmiInput, setMaxEmiInput] = useState(
    planEmi !== "" ? Number(planEmi).toFixed(2) : "",
  );

  useEffect(() => {
    if (mandateView?.mandateInstallMode === "as presented") setInstallMode("as presented");
    else if (mandateView?.mandateInstallMode === "select") setInstallMode("select");
  }, [mandateView?.mandateInstallMode, mandateView?.mandateId]);

  useEffect(() => {
    if (installMode === "select" && planEmi !== "") {
      setMaxEmiInput(Number(planEmi).toFixed(2));
    }
  }, [installMode, planEmi]);

  const asPresented = installMode === "as presented";
  const start = ddmmyyyy(mandateView?.firstDueDate);
  const end = ddmmyyyy(mandateView?.lastDueDate);
  const statusText = mandateBusy
    ? "Working…"
    : mandateView?.mandateStatus || "Not started";
  const planLabel = planFrequencyLabel(mandateView);

  function handleCreate() {
    if (asPresented) {
      const amount = Number(maxEmiInput);
      if (!Number.isFinite(amount) || amount <= 0) {
        window.alert("Enter a valid max EMI amount for as presented mandate.");
        return;
      }
      onCreate({ mandateInstallMode: "as presented", mandateMaxEmiAmount: amount });
      return;
    }
    onCreate({ mandateInstallMode: "select" });
  }

  return (
    <div className="setu-ops">
      <div className="setu-subscription-head">CREATE SUBSCRIPTION DETAILS</div>
      {mandateView && (
        <table className="setu-loan-table">
          <thead>
            <tr>
              <th>Customer ID</th>
              <th>Customer name</th>
              <th>Loan ID</th>
              <th>Principal</th>
              <th>Total repayment</th>
              <th>EMI (plan)</th>
              <th>Installments</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>{mandateView.borrowerCode || "—"}</td>
              <td>{mandateView.borrowerName || "—"}</td>
              <td>{mandateView.loanNo || mandateView.applicationNo || "—"}</td>
              <td>{mandateView.loanAmount != null ? Number(mandateView.loanAmount).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "—"}</td>
              <td>{mandateView.totalRepayment != null ? moneyInr(mandateView.totalRepayment).replace("₹", "") : "—"}</td>
              <td>{planEmi !== "" ? Number(planEmi).toFixed(2) : "—"}</td>
              <td>
                {mandateView.installmentCount || "—"}
                {installMode === "select" ? ` (${planLabel})` : ""}
              </td>
            </tr>
          </tbody>
        </table>
      )}
      <form className="setu-ops-grid" onSubmit={(e) => e.preventDefault()}>
        <label className="setu-field">
          <span>ENTER MAX EMI AMOUNT</span>
          <input
            type="number"
            min="0.01"
            step="0.01"
            readOnly={!asPresented || locked}
            disabled={!asPresented || locked}
            value={maxEmiInput}
            onChange={(e) => setMaxEmiInput(e.target.value)}
            title={asPresented ? "Edit cap before Create Mandate" : "Locked to plan EMI when installment mode is select"}
          />
        </label>
        <label className="setu-field">
          <span>ENTER START DATE (DDMMYYYY)</span>
          <input readOnly value={start} />
        </label>
        <label className="setu-field">
          <span>ENTER END DATE (DDMMYYYY)</span>
          <input readOnly value={end} />
        </label>
        <label className="setu-field">
          <span>INSTALLMENT MODE</span>
          <select
            value={installMode}
            disabled={locked}
            onChange={(e) => setInstallMode(e.target.value)}
            className="setu-select"
          >
            {INSTALL_MODES.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
          {installMode === "select" && (
            <span className="setu-plan-hint">Plan frequency: <strong>{planLabel}</strong> (Daily / Weekly / Monthly)</span>
          )}
          {installMode === "as presented" && (
            <span className="setu-plan-hint">UPI as presented — set max EMI above, then create mandate.</span>
          )}
        </label>
      </form>
      <div className="setu-ops-actions">
        <button type="button" className="btn setu-btn" disabled={mandateBusy || !canCreate || locked} onClick={handleCreate}>
          Create Mandate
        </button>
        <button type="button" className="btn setu-btn" disabled={mandateBusy || !mandateView?.mandateId} onClick={onSync}>
          Update Mandate Status
        </button>
        {onSkip && (
          <button type="button" className="btn setu-btn setu-btn-skip" disabled={!canSkip} onClick={onSkip}>
            Skip Mandate
          </button>
        )}
      </div>
      <div className="setu-status-block">
        <span className="setu-status-label">MANDATES STATUS</span>
        <output className="setu-status-out" aria-live="polite">{statusText}</output>
      </div>
    </div>
  );
}

export function MandateNotificationControls({ mandateView, onAction }) {
  const [amount, setAmount] = useState("");
  const [sequence, setSequence] = useState("");
  const [executionDate, setExecutionDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  const enabled = mandateView?.mandateStatus === "Active" && !mandateView.revokePending;
  async function run(action) {
    setBusy(true);
    setResult("");
    try {
      const response = await onAction({ action, amount, sequence, executionDate });
      if (response?.notification) setResult(`Notification status: ${response.notification.status}`);
    } finally {
      setBusy(false);
    }
  }
  return <form className="setu-ops" onSubmit={(event) => {
    event.preventDefault();
    if (enabled && !busy && window.confirm("Send the borrower a pre-debit notification?")) run("mandate-notify");
  }}>
    <div className="setu-ops-grid">
      <label className="setu-field"><span>EMI amount</span><input type="number" min=".01" step=".01" max={mandateView?.mandateMaxAmount} required disabled={!enabled || busy} value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
      <label className="setu-field"><span>Sequence no.</span><input type="number" min="1" max={mandateView?.installmentCount} required disabled={!mandateView?.mandateId || busy} value={sequence} onChange={(event) => { setSequence(event.target.value); setResult(""); }} /></label>
      <label className="setu-field"><span>Execute payment date</span><input type="date" required disabled={!enabled || busy} value={executionDate} onChange={(event) => setExecutionDate(event.target.value)} /></label>
      <div className="setu-ops-actions">
        <button className="btn setu-btn" disabled={!enabled || busy}>Pre Debit Notification</button>
        <button type="button" className="btn setu-btn" disabled={!mandateView?.mandateId || !sequence || busy} onClick={() => run("mandate-notify-status")}>Get Notification Status</button>
      </div>
    </div>
    {result && <output aria-live="polite">{result}</output>}
  </form>;
}

/** Setu checkout panel (QR + merchant card) — matches Setu / the legacy system approval screen. */
export default function MandateSetuCheckout({ mandateView }) {
  if (!mandateView) return null;
  const amount = mandateView.mandateMaxAmount ?? mandateView.emiAmount ?? 0;
  const freqHead = frequencyHeadline(mandateView.upiFrequency, mandateView.frequency);
  const freqCard = frequencyLabel(mandateView.upiFrequency, mandateView.frequency);
  const showQr = mandateView.mandateStatus === "Pending" && (mandateView.intentUrl || mandateView.qrDataUrl);

  if (!showQr) return null;

  return (
    <div className="setu-checkout">
      <div className="setu-info-card">
        <div className="setu-info-col">
          <p><span className="setu-k">Merchant name</span><span className="setu-v">{MERCHANT_NAME}</span></p>
          <p><span className="setu-k">Merchant ID</span><span className="setu-v">{mandateView.merchantId || "—"}</span></p>
          <p><span className="setu-k">From</span><span className="setu-v">{setuDate(mandateView.firstDueDate)}</span></p>
          <p><span className="setu-k">Revocable by customer</span><span className="setu-v">No</span></p>
        </div>
        <div className="setu-info-col">
          <p><span className="setu-k">Merchant&apos;s VPA</span><span className="setu-v">{mandateView.merchantVpa || "—"}</span></p>
          <p><span className="setu-k">To</span><span className="setu-v">{setuDate(mandateView.lastDueDate)}</span></p>
          <p><span className="setu-k">Frequency</span><span className="setu-v">{freqCard}</span></p>
        </div>
      </div>
      <div className="setu-main">
        <div className="setu-main-left">
          <h2 className="setu-title">
            Approve {freqHead} mandate of {moneyInr(amount)}
          </h2>
          <p className="setu-scan-hint">Scan QR code with any UPI app</p>
          <ul className="setu-app-icons" aria-label="Supported UPI apps">
            {UPI_APPS.map((app) => (
              <li key={app.id} style={{ "--app-color": app.color }}>
                <span className="setu-app-dot" />
                <span className="setu-app-name">{app.label}</span>
              </li>
            ))}
          </ul>
          {mandateView.intentUrl && (
            <p className="setu-open-link">
              <a href={mandateView.intentUrl} target="_blank" rel="noreferrer">Open payment link in UPI app</a>
            </p>
          )}
        </div>
        <div className="setu-main-right">
          <MandateQrLarge value={mandateView.intentUrl} qrDataUrl={mandateView.qrDataUrl} />
        </div>
      </div>
    </div>
  );
}