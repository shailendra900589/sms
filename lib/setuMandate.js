/** Server-only Setu UMAP mandate API client (v1 merchants paths). */

import {
  mandateAutoExecute,
  mandateAutoPreNotify,
  mandateCreationMode,
  mandateExpireAfterMinutes,
  mandateInitiationMode,
  setuMandateProfile,
  setuMandateUseMockHeader,
} from "./setuMandateProfile.js";

const AUTH_URL = process.env.SETU_AUTH_URL || "https://accountservice.setu.co/v1/users/login";
const UMAP_BASE = process.env.SETU_UMAP_BASE || "https://umap.setu.co/api";

let tokenCache = null;

export function setuConfigured() {
  return Boolean(
    process.env.SETU_CLIENT_ID
    && process.env.SETU_CLIENT_SECRET
    && process.env.SETU_MERCHANT_ID
    && process.env.SETU_PRODUCT_CONFIG_ID
    && process.env.SETU_MERCHANT_VPA,
  );
}

export function setuMock() {
  return process.env.SETU_MANDATE_MOCK === "1" || (!setuConfigured() && process.env.NODE_ENV !== "production");
}

async function getToken() {
  if (tokenCache && tokenCache.expires > Date.now() + 45_000) return tokenCache.token;
  const response = await fetch(AUTH_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", client: "bridge" },
    body: JSON.stringify({
      clientID: process.env.SETU_CLIENT_ID,
      secret: process.env.SETU_CLIENT_SECRET,
      grant_type: "client_credentials",
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.message || data?.error || `Setu login failed (${response.status})`);
  }
  const token = data.access_token || data.token;
  if (!token) throw new Error("Setu login returned no access token");
  const ttl = Number(data.expires_in || 300) * 1000;
  tokenCache = { token, expires: Date.now() + ttl };
  return token;
}

async function umapFetch(path, { method = "GET", body, idempotencyKey } = {}) {
  if (setuMock()) {
    return mockResponse(path, method, body);
  }
  const token = await getToken();
  const headers = {
    Authorization: `Bearer ${token}`,
    merchantId: process.env.SETU_MERCHANT_ID,
    "Content-Type": "application/json",
  };
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  if (setuMandateUseMockHeader()) headers.mock = "true";
  const response = await fetch(`${UMAP_BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = data?.detail || data?.message || data?.error || JSON.stringify(data).slice(0, 400);
    const classified = humanizeSetuError({ setuResponse: data, message: String(detail || response.status) });
    const err = new Error(classified.message);
    err.setuResponse = data;
    err.setuStatus = response.status;
    err.setuCode = classified.code;
    err.setuPath = `${method} ${path}`;
    throw err;
  }
  return data;
}

/** Map Setu/NPCI execute errors to short UI copy. Never surface raw paths. */
export function humanizeSetuError(error) {
  const detail = String(
    error?.setuResponse?.detail
    || error?.setuResponse?.message
    || error?.setuResponse?.error
    || error?.message
    || "",
  );
  const lower = detail.toLowerCase();
  if (/already succeeded/.test(lower)) {
    return {
      code: "ALREADY_SUCCEEDED",
      retryable: false,
      uiLabel: "SUCCESS",
      uiReason: "Already collected",
      message: "This installment was already collected on Setu.",
    };
  }
  if (/duration elapsed|pre debit notification/.test(lower)) {
    return {
      code: "NOTIFY_WINDOW",
      retryable: false,
      uiLabel: "FAILED",
      uiReason: "Notify window (24 hrs)",
      message: "NPCI allows debit only 24–48 hours after pre-debit notify, on the notified date. Do not retry this sequence today.",
    };
  }
  if (/insufficient funds/.test(lower)) {
    return {
      code: "INSUFFICIENT_FUNDS",
      retryable: true,
      uiLabel: "FAILED",
      uiReason: "INSUFFICIENT FUNDS",
      message: "Debit failed: insufficient funds.",
    };
  }
  const short = detail
    .replace(/^Setu\s+\w+\s+\/v1\/[^\s:]+:\s*/i, "")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  return {
    code: "EXECUTE_FAILED",
    retryable: /timeout|temporar|try again|pending/i.test(lower),
    uiLabel: "FAILED",
    uiReason: short || "Debit failed",
    message: short || "Setu mandate execute failed",
  };
}

function mockResponse(path, method, body) {
  if (path === "/v1/merchants/mandates" && method === "POST") {
    return {
      id: `mock-mandate-${body?.merchantReferenceId || Date.now()}`,
      mandateId: `mock-mandate-${body?.merchantReferenceId || Date.now()}`,
      status: "mandate.initiated",
      intentLink: "upi://mock-mandate",
      shortLink: "https://upipay.setu.co/mock-mandate",
      qrCode: "",
      umn: "mockumn@ybl",
    };
  }
  if (path.endsWith("/notify") && method === "POST") return { id: "mock-notify", status: "pending" };
  if (path.includes("/notify/") && method === "GET") return { id: path.split("/").pop(), status: "success", sequenceNumber: 1 };
  if (path.startsWith("/v1/merchants/mandate-pre-debit-notifications/")) return { id: "mock-notify", status: "success" };
  if (path.includes("/revoke")) return { status: "initiated", id: "mock-revoke" };
  if (path.includes("/mandates/") && method === "GET") {
    return { id: path.split("/").pop(), status: "mandate.live", umn: "mockumn@ybl" };
  }
  if (path === "/v1/merchants/refunds" && method === "POST") {
    return { id: "mock-refund", status: "success" };
  }
  return {};
}

/** Amount in paise (₹1 → 100). */
export function rupeesToPaise(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100);
}

export function formatSetuDate(iso) {
  const [y, m, d] = String(iso || "").slice(0, 10).split("-");
  if (!y || !m || !d) return "";
  return `${d.padStart(2, "0")}${m.padStart(2, "0")}${y}`;
}

/** NPCI mandates: end date must be after start and within maxYears (default 30). */
export function capMandateEndIso(startIso, endIso, maxYears = 30) {
  const start = String(startIso || "").slice(0, 10);
  const end = String(endIso || "").slice(0, 10);
  if (!start || !end) return end;
  const [y, m, d] = start.split("-").map(Number);
  if (!y || !m || !d) return end;
  const cap = new Date(y + maxYears, m - 1, d);
  const endAt = new Date(end);
  if (Number.isNaN(endAt.getTime()) || endAt <= cap) return end;
  return cap.toISOString().slice(0, 10);
}

/** Setu `reason` object (NPCI + suggestedAction) per OpenAPI — failures only. */
export function mandateFailureDetail(remote) {
  if (!remote) return { text: "", reason: null };
  const status = String(remote.status || remote.mandateStatus || "").toLowerCase();
  if (status.includes("live") || status.includes("success") || status.includes("pending") || status.includes("initiated")) {
    return { text: "", reason: null };
  }
  const r = remote.reason || remote.failureReason || remote.statusReason || remote.error;
  if (typeof r === "string") {
    if (/^(success|mandate[- ]?live|ok|00)$/i.test(r.trim())) return { text: "", reason: null };
    return { text: r, reason: { desc: r } };
  }
  if (r && typeof r === "object") {
    const code = String(r.code || "").toLowerCase();
    const npci = String(r.npciErrCode || r.npciRespCode || "");
    if (code.includes("live") || code === "success" || npci === "00") return { text: "", reason: null };
    const text =
      r.npciErrDesc
      || r.npciRespDesc
      || r.setuDescription
      || r.suggestedAction
      || r.desc
      || r.code
      || "";
    if (/^(success|mandate[- ]?live|ok)$/i.test(String(text).trim())) return { text: "", reason: null };
    return { text: String(text), reason: r };
  }
  if (/fail|reject/i.test(status)) return { text: status, reason: null };
  return { text: "", reason: null };
}

export function mandateFailureReason(remote) {
  return mandateFailureDetail(remote).text;
}

/** Recur docs: `merchantReferenceId`. UAT OpenAPI also accepts `referenceId`. */
export function setuReferenceFields(referenceId) {
  const ref = String(referenceId || "").trim();
  if (setuMandateProfile() === "uat") return { referenceId: ref, merchantReferenceId: ref };
  return { merchantReferenceId: ref };
}

export function extractMandateIdentity(remote, responseId = "") {
  const setuId = String(responseId || remote?.id || remote?.mandateId || "").trim();
  const umn = String(remote?.umn || "").trim();
  const txnId = String(
    remote?.txnId
    || remote?.transactionId
    || remote?.npciTxnId
    || remote?.paymentDetails?.txnId
    || "",
  ).trim();
  const referenceId = String(remote?.referenceId || remote?.merchantReferenceId || "").trim();
  const shortCode = String(remote?.shortCode || "").trim();
  const shortLink = String(remote?.shortLink || remote?.shortUrl || "").trim();
  return { setuId, umn, txnId, referenceId, shortCode, shortLink };
}

export function mapFrequency(freq) {
  const key = String(freq || "Monthly").trim().toLowerCase();
  if (key === "weekly") return "weekly";
  if (key === "daily") return "daily";
  if (key === "one time" || key === "onetime") return "one time";
  if (key === "as presented" || key === "aspresented") return "as presented";
  return "monthly";
}

/** Present Daily loan installments through an as-presented UPI mandate. */
export function mapUpiFrequency(freq) {
  const frequency = mapFrequency(freq);
  return frequency === "daily" ? "as presented" : frequency;
}

/** Setu Recur: daily / one time / as presented → 0; weekly 1–7; monthly 1–31. */
export function mandateRecurrenceValue(freq) {
  const mapped = mapUpiFrequency(freq);
  if (mapped === "one time" || mapped === "as presented") return 0;
  return 1;
}

/** Loan Step 6: "select" uses plan Daily/Weekly/Monthly; "as presented" is NPCI as-presented. */
export function mandateFrequencyForInstallMode(installMode, planFrequency) {
  if (String(installMode || "").toLowerCase() === "as presented") {
    return { frequency: "as presented", recurrenceValue: 0 };
  }
  const frequency = mapFrequency(planFrequency);
  const recurrenceValue = frequency === "weekly" || frequency === "monthly" ? 1 : 0;
  return { frequency, recurrenceValue };
}

/** Build POST /v1/merchants/mandates JSON body (for create + debugging). */
export function buildRecurringMandateBody(payload) {
  const rawMode = payload.creationMode || mandateCreationMode();
  const creationMode = rawMode === "collect" ? "collect" : rawMode === "qr" ? "qr" : "intent";
  const initiationMode = mandateInitiationMode(creationMode);
  const { frequency, recurrenceValue } = payload.mandateInstallMode
    ? mandateFrequencyForInstallMode(payload.mandateInstallMode, payload.frequency)
    : {
        frequency: mapUpiFrequency(payload.frequency),
        recurrenceValue: mandateRecurrenceValue(payload.frequency),
      };
  const ref = setuReferenceFields(payload.merchantReferenceId || payload.referenceId);
  const firstExecution = payload.firstExecutionPaise ?? 100;
  const body = {
    allowMultipleDebit: false,
    amount: payload.maxAmountPaise,
    maxAmountLimit: payload.maxAmountPaise,
    amountRule: "max",
    autoExecute: payload.autoExecute ?? mandateAutoExecute(),
    autoPreNotify: payload.autoPreNotify ?? mandateAutoPreNotify(),
    blockFunds: false,
    creationMode,
    currency: "INR",
    customerRevocable: payload.customerRevocable === true,
    endDate: payload.endDate,
    expireAfter: payload.expireAfter ?? mandateExpireAfterMinutes(),
    firstExecutionAmount: firstExecution,
    frequency,
    initiationMode,
    ...ref,
    merchantVpa: process.env.SETU_MERCHANT_VPA,
    productConfigId: process.env.SETU_PRODUCT_CONFIG_ID,
    purpose: "14",
    recurrenceRule: "on",
    recurrenceValue,
    shareToPayee: true,
    startDate: payload.startDate,
    transactionNote: payload.transactionNote?.slice(0, 50) || "Super Bond loan EMI",
  };
  if (firstExecution > 0) {
    body.autoRefundFirstExecutionAmount = payload.autoRefundFirstExecutionAmount !== false;
    body.showFirstExecutionAmountToPayer = payload.showFirstExecutionAmountToPayer !== false;
  }
  const vpa = String(payload.customerVpa || "").trim();
  if (creationMode === "collect") {
    if (!vpa) throw new Error("Customer UPI ID is required for collect mandate");
    body.customerVpa = vpa;
  }
  return body;
}

export async function createRecurringMandate(payload) {
  const body = buildRecurringMandateBody(payload);
  return umapFetch("/v1/merchants/mandates", {
    method: "POST",
    body,
    idempotencyKey: payload.merchantReferenceId,
  });
}

export async function getMandate(mandateId) {
  return umapFetch(`/v1/merchants/mandates/${encodeURIComponent(mandateId)}`, { method: "GET" });
}

export async function revokeMandate(mandateId, referenceId) {
  return umapFetch(`/v1/merchants/mandates/${encodeURIComponent(mandateId)}/revoke`, {
    method: "PUT",
    body: { expireAfter: 120, ...setuReferenceFields(referenceId) },
  });
}

export async function sendPreDebitNotify(mandateId, payload) {
  const ref = setuReferenceFields(payload.referenceId || payload.merchantReferenceId);
  return umapFetch(`/v1/merchants/mandates/${encodeURIComponent(mandateId)}/notify`, {
    method: "POST",
    body: { ...payload, ...ref },
    idempotencyKey: ref.referenceId,
  });
}

export async function getPreDebitNotification(id, mandateId = "") {
  if (mandateId) {
    return umapFetch(
      `/v1/merchants/mandates/${encodeURIComponent(mandateId)}/notify/${encodeURIComponent(id)}`,
    );
  }
  return umapFetch(`/v1/merchants/mandate-pre-debit-notifications/${encodeURIComponent(id)}`);
}

export async function executeMandate(mandateId, payload) {
  const ref = setuReferenceFields(payload.referenceId || payload.merchantReferenceId);
  const body = {
    amount: payload.amount,
    sequenceNumber: payload.sequenceNumber,
    umn: payload.umn,
    remark: payload.remark || payload.remarks || "Collect EMI",
    ...ref,
  };
  return umapFetch(`/v1/merchants/mandates/${encodeURIComponent(mandateId)}/execute`, {
    method: "POST",
    body,
    idempotencyKey: ref.referenceId || ref.merchantReferenceId,
  });
}

export async function getMandatePaymentHistory(productInstanceId) {
  return umapFetch(
    `/v1/merchants/payments/product-instances/${encodeURIComponent(productInstanceId)}/history`,
    { method: "GET" },
  );
}

export async function getMandateExecution(executionId) {
  return umapFetch(
    `/v1/merchants/mandate-executions/${encodeURIComponent(executionId)}`,
    { method: "GET" },
  );
}

export async function getMandateOperation(operationId) {
  return umapFetch(
    `/v1/merchants/mandate-operations/${encodeURIComponent(operationId)}`,
    { method: "GET" },
  );
}

export async function createRefund(payload) {
  const ref = setuReferenceFields(payload.referenceId || payload.merchantReferenceId);
  return umapFetch("/v1/merchants/refunds", {
    method: "POST",
    body: { ...payload, ...ref },
    idempotencyKey: ref.referenceId,
  });
}

export function mandatePresentation(data) {
  const qrRaw = String(data?.qrCode || "").trim();
  const shortLink = String(data?.shortLink || data?.shortUrl || "").trim();
  const intentLink = String(data?.intentLink || data?.upiUri || "").trim();
  return {
    shortLink,
    intentLink,
    /** Intent deeplink (mode=04) is the Autopay path; QR PNG is Setu-hosted. */
    openUrl: intentLink || shortLink,
    qrDataUrl: qrRaw ? `data:image/png;base64,${qrRaw}` : "",
  };
}

export function mandateIntentUrl(data) {
  return mandatePresentation(data).openUrl;
}

export function normalizeMandateStatus(status) {
  const raw = String(status || "").toLowerCase();
  if (raw.includes("live")) return "Active";
  if (raw.includes("revok")) return "Revoked";
  if (raw.includes("rejected") || raw.includes("fail")) return "Rejected";
  if (raw.includes("initiated") || raw.includes("pending")) return "Pending";
  if (raw.includes("completed")) return "Completed";
  if (raw.includes("paused")) return "Paused";
  return status ? String(status) : "Pending";
}