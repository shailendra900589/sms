import { httpError, isDate, nid, num, str } from "./guard.js";
import { disburseLoan, loanRepaymentPlan, recordCollection, recordImportedRecovery, replaceImportedLoanSchedule } from "./finance.js";
import { addDays, businessTodayISO, daysBetween, formatDate, formatMoney, formatSheetDate, istMinutes, todayISO } from "./format.js";
import {
  buildRecurringMandateBody,
  capMandateEndIso,
  createRecurringMandate,
  extractMandateIdentity,
  formatSetuDate,
  getMandate,
  getMandateOperation,
  mandateFailureDetail,
  mandateFailureReason,
  mandateIntentUrl,
  mandatePresentation,
  executeMandate,
  getMandateExecution,
  getMandatePaymentHistory,
  getPreDebitNotification,
  humanizeSetuError,
  normalizeMandateStatus,
  revokeMandate,
  rupeesToPaise,
  sendPreDebitNotify,
  setuConfigured,
  setuMock,
  setuReferenceFields,
} from "./setuMandate.js";
import { mandateCreationMode, setuMandateProfile } from "./setuMandateProfile.js";
import { queueLegacyPredebitStatus } from "./legacyNirmaldharam.js";

const MANDATE_TRACE_MAX = 6;
const TRACE_VIEW_MAX = 3;
const TRACE_KEEP_OPS = new Set([
  "mandate-execute",
  "mandate-execute-status",
  "mandate-notify",
  "mandate-notify-status",
]);

function compactReason(reason) {
  if (!reason || typeof reason !== "object") return undefined;
  const desc = reason.npciRespDesc || reason.desc || reason.setuDescription || reason.npciErrDesc || "";
  const code = reason.npciRespCode || reason.npciErrCode || reason.code || "";
  if (!desc && !code) return undefined;
  return { code, desc };
}

function paiseToRupees(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n === 0) return undefined;
  if (n >= 1000) return Math.round(n) / 100;
  return n;
}

function isAlreadyCollectedText(value) {
  return /already collected|already succeeded/i.test(String(value || ""));
}

function compactPayment(row) {
  if (!row || typeof row !== "object") return undefined;
  const out = {
    txnId: row.txnId || undefined,
    status: row.status || row.paymentStatus || undefined,
    amount: paiseToRupees(row.amount),
    rrn: row.rrn || undefined,
    at: row.txnTs || row.createdAt || undefined,
  };
  const reason = compactReason(row.reason);
  if (reason) out.reason = reason.desc;
  return out;
}

function compactMandate(remote) {
  if (!remote || typeof remote !== "object") return remote;
  return {
    mandateId: remote.id || remote.mandateId,
    status: remote.status,
    umn: remote.umn,
    merchantId: remote.merchantId,
    merchantVpa: remote.merchantVpa,
    amount: paiseToRupees(remote.amount || remote.maxAmountLimit),
    frequency: remote.frequency,
    txnId: remote.txnId || undefined,
  };
}

function pickFields(value, keys) {
  if (!value || typeof value !== "object") return value;
  const out = {};
  for (const key of keys) {
    if (value[key] != null && value[key] !== "") out[key] = value[key];
  }
  return out;
}

function compactTracePayload(op, value) {
  if (value == null || typeof value !== "object") return value;
  if (Array.isArray(value.payments)) {
    const last = compactPayment(value.payments[0]);
    return last ? { lastPayment: last, earlierCount: Math.max(0, value.payments.length - 1) } : { payments: 0 };
  }
  if (value.qrCode || value.intentLink || value.customerAccount || value.paymentDetails) {
    return compactMandate(value);
  }
  const picked = pickFields(value, [
    "amount",
    "sequenceNumber",
    "umn",
    "merchantReferenceId",
    "remark",
    "status",
    "txnId",
    "id",
    "mandateId",
    "createdAt",
    "executionDate",
  ]);
  if (picked.amount != null && value._compact !== true) {
    picked.amount = paiseToRupees(picked.amount) ?? picked.amount;
  }
  const reason = compactReason(value.reason);
  if (reason) picked.reason = reason.desc;
  if (op === "mandate-execute" || op === "mandate-notify") return picked;
  return Object.keys(picked).length ? picked : compactMandate(value);
}

function compactTrace(trace) {
  if (!trace || typeof trace !== "object") return trace;
  if (trace._compact) return trace;
  const collected = isAlreadyCollectedText(trace.error) || isAlreadyCollectedText(trace.note);
  return {
    at: trace.at,
    op: trace.op,
    method: trace.method,
    path: trace.path,
    ok: collected ? true : trace.ok,
    note: collected ? "Already collected on Setu" : (trace.note || undefined),
    error: collected ? undefined : (trace.error
      ? humanizeSetuError({ message: String(trace.error) }).message
      : undefined),
    httpStatus: collected ? undefined : (trace.httpStatus || undefined),
    body: trace.body ? compactTracePayload(trace.op, trace.body) : undefined,
    response: trace.response != null && typeof trace.response === "object"
      ? compactTracePayload(trace.op, trace.response)
      : trace.response,
    _compact: true,
  };
}

function pruneRedundantTraces(loan) {
  if (!Array.isArray(loan?.mandateApiTraces)) return;
  const settled = loan.mandateApiTraces.some((row) => (
    row?.op === "mandate-execute-status" && row.ok !== false
    && /success/i.test(String(row.response?.status || ""))
  ));
  loan.mandateApiTraces = loan.mandateApiTraces.filter((row) => {
    if (!row) return false;
    if (row.op === "mandate-execute" && (row.ok === false || isAlreadyCollectedText(row.error) || isAlreadyCollectedText(row.note))) {
      return !settled;
    }
    return true;
  }).slice(0, MANDATE_TRACE_MAX);
}

function pushMandateTrace(loan, trace) {
  if (!loan) return;
  if (trace.op === "mandate-payments" || trace.op === "mandate-notify-external") return;
  const entry = compactTrace({
    at: new Date().toISOString(),
    ...trace,
  });
  if (!Array.isArray(loan.mandateApiTraces)) loan.mandateApiTraces = [];
  loan.mandateApiTraces.unshift(entry);
  loan.mandateApiTraces = loan.mandateApiTraces.slice(0, MANDATE_TRACE_MAX);
  loan.mandateLastApiTrace = entry;
}

export function mandateApiTracesView(loan) {
  const traces = Array.isArray(loan?.mandateApiTraces) ? loan.mandateApiTraces.map(compactTrace) : [];
  const settled = traces.some((row) => (
    row.op === "mandate-execute-status" && row.ok !== false
    && /success/i.test(String(row.response?.status || ""))
  ));
  const useful = traces.filter((row) => {
    if (!TRACE_KEEP_OPS.has(row.op) && row.ok !== false) return false;
    if (settled && row.op === "mandate-execute" && row.ok === false) return false;
    if (isAlreadyCollectedText(row.error) || isAlreadyCollectedText(row.note)) {
      return false;
    }
    return true;
  });
  const list = useful.slice(0, TRACE_VIEW_MAX).map((row) => {
    const { _compact, ...rest } = row;
    return rest;
  });
  if (list.length) return list;
  if (loan?.setuMandateId) {
    return [{
      at: loan.mandateCreatedAt || "",
      op: "mandate",
      method: "—",
      path: "—",
      ok: true,
      response: {
        mandateId: loan.setuMandateId,
        umn: loan.mandateUmn,
        status: loan.mandateStatus,
      },
    }];
  }
  return [];
}

function applyUmnFromRemote(loan, umn) {
  const next = String(umn || "").trim();
  if (!next || !next.includes("@")) return;
  const merchantVpa = String(process.env.SETU_MERCHANT_VPA || "").trim().toLowerCase();
  if (merchantVpa && next.toLowerCase() === merchantVpa) return;
  const prev = String(loan.mandateUmn || "").trim();
  if (!prev) {
    loan.mandateUmn = next;
    loan.mandateNo = next;
    return;
  }
  if (prev === next) return;
  // Keep the first UMN — Setu/NPCI should not swap mid customer approval.
}

function applyMandateIdentity(loan, remote, fallbackId = "") {
  const { setuId, umn, txnId, referenceId, shortCode, shortLink } = extractMandateIdentity(
    remote,
    fallbackId || loan.setuMandateId,
  );
  if (setuId) loan.setuMandateId = setuId;
  if (txnId) loan.mandateTxnId = txnId;
  if (referenceId) loan.mandateReferenceId = referenceId;
  if (shortCode) loan.mandateShortCode = shortCode;
  if (shortLink && !loan.mandateIntentUrl) loan.mandateIntentUrl = shortLink;
  const merchantId = String(remote?.merchantId || "").trim();
  if (merchantId) loan.mandateMerchantId = merchantId;
  else if (!loan.mandateMerchantId && process.env.SETU_MERCHANT_ID) {
    loan.mandateMerchantId = String(process.env.SETU_MERCHANT_ID).trim();
  }
  const merchantVpa = String(remote?.merchantVpa || "").trim();
  if (merchantVpa) loan.mandateMerchantVpa = merchantVpa;
  else if (!loan.mandateMerchantVpa && process.env.SETU_MERCHANT_VPA) {
    loan.mandateMerchantVpa = String(process.env.SETU_MERCHANT_VPA).trim();
  }
  const productConfigId = String(remote?.productConfigId || process.env.SETU_PRODUCT_CONFIG_ID || "").trim();
  if (productConfigId) loan.mandateProductConfigId = productConfigId;
  const customerVpa = String(remote?.customerVpa || "").trim();
  if (customerVpa) loan.mandateCustomerVpa = customerVpa;
  if (remote?.firstExecutionAmount != null) {
    loan.mandateFirstExecutionPaise = Number(remote.firstExecutionAmount) || 0;
  }
  applyUmnFromRemote(loan, umn);
  if (!loan.mandateUmn) loan.mandateNo = loan.setuMandateId || loan.mandateNo;
  if (loan.roundEmi === true || loan.roundEmi === "true") loan.roundEmi = null;
}

function applyMandateStatus(loan, remote) {
  const status = normalizeMandateStatus(remote?.status || remote?.mandateStatus);
  loan.mandateStatus = status;
  const failure = status === "Rejected" ? mandateFailureDetail(remote) : null;
  loan.mandateError = failure?.text || "";
  loan.mandateFailureDetail = failure?.reason || null;
  if (status === "Active" && remote?.mandateLiveAt) loan.mandateLiveAt = remote.mandateLiveAt;
  if (status === "Revoked") {
    loan.mandateRevokePending = false;
    loan.mandateRevokeOperationId = "";
    loan.mandateRevokedAt = loan.mandateRevokedAt || remote?.revokedAt || remote?.mandateRevokedAt || new Date().toISOString();
  }
}

function revocationLabel(loan) {
  if (loan.mandateRevokePending) return "Awaiting Setu confirmation";
  if (normalizeMandateStatus(loan.mandateStatus) === "Revoked") {
    const at = String(loan.mandateRevokedAt || "").trim();
    return at ? `Completed · ${at}` : "Completed";
  }
  return "";
}

function mandateTerms(loan) {
  return loanRepaymentPlan(loan);
}

export function mandateTermsView(loan) {
  const plan = mandateTerms(loan);
  return {
    emiAmount: plan.emi,
    loanAmount: plan.loanAmount,
    totalRepayment: plan.totalRepayment,
    installmentCount: plan.installmentCount,
    frequency: plan.frequency,
    firstDueDate: plan.firstDueDate,
    lastDueDate: plan.lastDueDate,
  };
}

export function mandateSetupAllowed(loan) {
  if (!loan) return false;
  const status = String(loan.mandateStatus || "").trim();
  if (loan.setuMandateId && ["Active", "Paused", "Pending"].includes(status)) return false;
  return true;
}

export function skipLoanMandate(loan) {
  if (!loan) throw httpError(400, "Loan not found");
  const status = String(loan.mandateStatus || "").trim();
  if (loan.setuMandateId && ["Active", "Paused", "Pending"].includes(status)) {
    throw httpError(400, "A mandate is already in progress. Refresh status or complete approval first.");
  }
  loan.mandateStatus = "Skipped";
  loan.mandateSkippedAt = new Date().toISOString();
}

export function mandatePublicView(loan, state) {
  if (!loan) return null;
  const terms = mandateTermsView(loan);
  const borrower = state?.customers.find((row) => row.id === loan.customerId);
  const shared = {
    borrowerName: borrower?.name || "",
    borrowerCode: borrower?.code || "",
    branch: state?.branches?.find((row) => row.id === loan.branchId)?.name || "",
    planFrequency: terms.frequency || loan.frequency || "",
    mandateInstallMode: loan.mandateInstallMode || "",
  };
  const displayStatus = loan.mandateStatus === "Skipped"
    ? "Skipped"
    : (loan.mandateStatus || "Not started");
  const base = {
    loanId: loan.id,
    loanNo: loan.loanNo,
    applicationNo: loan.applicationNo,
    ...terms,
    ...shared,
    mandateMaxAmount: loan.mandateMaxAmount || terms.emiAmount,
    mandateTotalRepayment: loan.mandateTotalRepayment || terms.totalRepayment,
    mandateStatus: displayStatus,
    mandateSkippedAt: loan.mandateSkippedAt || "",
    verifyRefunded: Boolean(loan.mandateVerifyRefunded),
    error: loan.mandateError || "",
  };
  if (!loan.setuMandateId && !loan.mandateIntentUrl) return base;
  return {
    ...base,
    mandateId: loan.setuMandateId,
    /** Stable Setu id (for support); do not use for QR lifecycle. */
    mandateRef: loan.setuMandateId,
    mandateNo: loan.mandateUmn || loan.setuMandateId || loan.mandateNo,
    mandateTxnId: loan.mandateTxnId || "",
    merchantId: loan.mandateMerchantId || process.env.SETU_MERCHANT_ID || "",
    productConfigId: loan.mandateProductConfigId || process.env.SETU_PRODUCT_CONFIG_ID || "",
    merchantVpa: loan.mandateMerchantVpa || process.env.SETU_MERCHANT_VPA || "",
    customerVpa: loan.mandateCustomerVpa || "",
    firstExecutionAmount: (Number(loan.mandateFirstExecutionPaise) || 0) / 100,
    intentUrl: loan.mandateIntentUrl,
    qrDataUrl: loan.mandateQrDataUrl || "",
    umn: loan.mandateUmn || "",
    referenceId: loan.mandateReferenceId || loan.mandateMerchantRef || "",
    shortCode: loan.mandateShortCode || "",
    failureDetail: loan.mandateFailureDetail || null,
    creationMode: loan.mandateCreationMode || "intent",
    upiFrequency: loan.mandateUpiFrequency || "",
    liveAt: loan.mandateLiveAt || "",
    revokedAt: loan.mandateRevokedAt || "",
    revokePending: Boolean(loan.mandateRevokePending),
    revocation: revocationLabel(loan),
  };
}

const REPLACEABLE_MANDATE_STATUS = new Set(["Rejected", "Revoked"]);

function clearMandateSession(loan) {
  loan.setuMandateId = "";
  loan.mandateNo = "";
  loan.mandateUmn = "";
  loan.mandateIntentUrl = "";
  loan.mandateQrDataUrl = "";
  loan.mandateMerchantRef = "";
  loan.mandateReferenceId = "";
  loan.mandateShortCode = "";
  loan.mandateTxnId = "";
  loan.mandateVerifyPaymentId = "";
  loan.mandateVerifyRefunded = false;
  loan.mandateRevokePending = false;
  loan.mandateRevokeOperationId = "";
  loan.mandateLiveAt = "";
  loan.mandateFailureDetail = null;
}

export async function initiateLoanMandate(state, loan, {
  notify,
  force = false,
  mandateInstallMode = "select",
  mandateMaxEmiAmount,
} = {}) {
  if (!setuConfigured() && !setuMock()) {
    throw httpError(503, "Setu mandate is not configured on the server (SETU_* variables).");
  }
  if (loan.setuMandateId) {
    const existing = await syncLoanMandate(state, loan, { notify, recordTrace: true });
    if (!force || !REPLACEABLE_MANDATE_STATUS.has(existing.mandateStatus)) return existing;
    clearMandateSession(loan);
    loan.mandateStatus = "Not started";
  }
  const customer = state.customers.find((row) => row.id === loan.customerId);
  const plan = mandateTerms(loan);
  const installMode = String(mandateInstallMode || "select").toLowerCase() === "as presented"
    ? "as presented"
    : "select";
  let emi = plan.emi;
  if (!(emi > 0)) throw httpError(400, "EMI amount is invalid; complete loan details first.");
  if (installMode === "as presented") {
    const custom = num(mandateMaxEmiAmount);
    if (!(custom > 0)) throw httpError(400, "Enter max EMI amount before creating an as presented mandate.");
    if (custom > plan.totalRepayment) {
      throw httpError(400, `Max EMI cannot exceed total repayment (${formatMoney(plan.totalRepayment)}).`);
    }
    emi = custom;
  }
  const maxPaise = Math.max(rupeesToPaise(emi), 100);
  const start = loan.startDate || loan.createdOn || todayISO();
  const endIso = capMandateEndIso(start, plan.lastDueDate || start);
  const merchantReferenceId = `${loan.loanNo || loan.applicationNo}-${Date.now()}`;
  const liveSafe = setuMandateProfile() === "production";
  const createPayload = {
    maxAmountPaise: maxPaise,
    firstExecutionPaise: 100,
    frequency: plan.frequency || loan.frequency || "Monthly",
    mandateInstallMode: installMode,
    startDate: formatSetuDate(start),
    endDate: formatSetuDate(endIso),
    merchantReferenceId,
    creationMode: mandateCreationMode(),
    transactionNote: `EMI ${formatMoney(emi)} LN ${loan.loanNo || loan.applicationNo}`.slice(0, 50),
    expireAfter: Number(process.env.SETU_MANDATE_EXPIRE_MINUTES) || 1440,
    customerRevocable: false,
    autoExecute: liveSafe ? false : undefined,
    autoPreNotify: liveSafe ? false : undefined,
    autoRefundFirstExecutionAmount: true,
    showFirstExecutionAmountToPayer: true,
  };
  const requestBody = buildRecurringMandateBody(createPayload);
  const requestMeta = {
    op: "mandate-create",
    method: "POST",
    path: "/v1/merchants/mandates",
    body: requestBody,
  };
  let response;
  try {
    response = await createRecurringMandate(createPayload);
    pushMandateTrace(loan, { ...requestMeta, ok: true, response });
  } catch (error) {
    pushMandateTrace(loan, {
      ...requestMeta,
      ok: false,
      error: error?.message || "Setu mandate creation failed",
      response: error?.setuResponse ?? null,
      httpStatus: error?.setuStatus ?? null,
    });
    const msg = error?.message || "Setu mandate creation failed";
    throw httpError(400, msg);
  }
  const mandateId = response.id || response.mandateId;
  const presentation = mandatePresentation(response);
  if (!mandateId) throw httpError(502, "Setu did not return a mandate id. Check product config.");
  if (!presentation.openUrl && !presentation.qrDataUrl) {
    throw httpError(502, "Setu did not return mandate QR / payment link. Check product config.");
  }
  applyMandateIdentity(loan, response, mandateId);
  loan.mandateIntentUrl = presentation.openUrl || "";
  loan.mandateQrDataUrl = presentation.qrDataUrl || "";
  loan.mandateCreationMode = response.creationMode || createPayload.creationMode || "intent";
  loan.mandateUpiFrequency = response.frequency || requestBody.frequency || "";
  loan.mandateReferenceId = response.referenceId || response.merchantReferenceId || merchantReferenceId;
  loan.mandateShortCode = response.shortCode || "";
  applyMandateStatus(loan, response);
  loan.mandateBank = "UPI Auto Debit";
  loan.mandateMaxAmount = emi;
  loan.mandateInstallMode = installMode;
  loan.mandateSkippedAt = "";
  loan.mandateTotalRepayment = plan.totalRepayment;
  loan.mandateEmi = emi;
  loan.mandateInstallmentCount = plan.installmentCount;
  loan.mandateMerchantRef = merchantReferenceId;
  loan.mandateVerifyRefunded = false;
  loan.mandateVerifyPaymentId = "";
  loan.mandateError = "";
  loan.mandateCreatedAt = new Date().toISOString();
  if (customer?.mobile) {
    notify?.(
      state,
      "mandateSetup",
      `Dear ${customer.name}, scan the UPI AutoPay QR for loan ${loan.loanNo} (EMI Rs ${emi}) and approve the mandate in your UPI app.`,
    );
  }
  return mandatePublicView(loan, state);
}

export async function syncLoanMandate(state, loan, { notify, recordTrace = true } = {}) {
  if (!loan.setuMandateId) throw httpError(400, "This loan has no Setu mandate");
  const path = `/v1/merchants/mandates/${encodeURIComponent(loan.setuMandateId)}`;
  const prevStatus = normalizeMandateStatus(loan.mandateStatus || "");
  let remote;
  try {
    remote = await getMandate(loan.setuMandateId);
    if (recordTrace) {
      pushMandateTrace(loan, { op: "mandate-sync", method: "GET", path, ok: true, response: remote });
    }
  } catch (error) {
    if (recordTrace) {
      pushMandateTrace(loan, {
        op: "mandate-sync",
        method: "GET",
        path,
        ok: false,
        error: error?.message || "Could not refresh mandate status",
        response: error?.setuResponse ?? null,
        httpStatus: error?.setuStatus ?? null,
      });
    }
    throw httpError(400, error?.message || "Could not refresh mandate status");
  }
  const refreshed = mandatePresentation(remote);
  applyMandateIdentity(loan, remote);
  const status = normalizeMandateStatus(remote.status || remote.mandateStatus);
  const hasCustomerQr = Boolean(loan.mandateIntentUrl || loan.mandateQrDataUrl);
  const midApproval = status === "Pending" || prevStatus === "Pending";
  if (!hasCustomerQr || status === "Rejected" || status === "Revoked") {
    if (refreshed.openUrl) loan.mandateIntentUrl = refreshed.openUrl;
    if (refreshed.qrDataUrl) loan.mandateQrDataUrl = refreshed.qrDataUrl;
  } else if (!midApproval && status === "Active" && refreshed.openUrl) {
    loan.mandateIntentUrl = refreshed.openUrl;
  }
  applyMandateStatus(loan, remote);
  if (remote.frequency) loan.mandateUpiFrequency = remote.frequency;
  if (loan.mandateRevokePending && loan.mandateRevokeOperationId) {
    try {
      const operation = await getMandateOperation(loan.mandateRevokeOperationId);
      if (operation.status === "success") applyMandateStatus(loan, { status: "revoked" });
      if (["failed", "expired", "rejected"].includes(operation.status)) loan.mandateRevokePending = false;
    } catch {
      // The mandate status or a later webhook can still confirm revocation.
    }
  }
  return mandatePublicView(loan, state);
}

export async function fetchLoanMandatePaymentHistory(loan) {
  if (!loan?.setuMandateId) throw httpError(400, "This loan has no Setu mandate");
  try {
    return await getMandatePaymentHistory(loan.setuMandateId);
  } catch (error) {
    throw httpError(400, error?.message || "Could not load payment history");
  }
}

export async function revokeLoanMandate(state, loan) {
  if (!setuConfigured() && !setuMock()) {
    throw httpError(503, "Setu mandate is not configured on the server (SETU_* variables).");
  }
  if (!loan.setuMandateId) throw httpError(400, "This loan has no Setu mandate");
  const current = await syncLoanMandate(state, loan, { recordTrace: false });
  if (current.revokePending) return current;
  if (!["Active", "Paused"].includes(current.mandateStatus)) throw httpError(400, "Only an active or paused mandate can be revoked");
  const ref = `${loan.mandateMerchantRef || loan.loanNo || loan.id}-revoke-${Date.now()}`;
  const requestMeta = {
    op: "mandate-revoke",
    method: "PUT",
    path: `/v1/merchants/mandates/${loan.setuMandateId}/revoke`,
    body: { expireAfter: 120, ...setuReferenceFields(ref) },
  };
  let response;
  try {
    response = await revokeMandate(loan.setuMandateId, ref);
    pushMandateTrace(loan, { ...requestMeta, ok: true, response });
  } catch (error) {
    const msg = error?.message || "Setu mandate revoke failed";
    pushMandateTrace(loan, {
      ...requestMeta,
      ok: false,
      error: msg,
      response: error?.setuResponse ?? null,
      httpStatus: error?.setuStatus ?? null,
    });
    throw httpError(400, msg);
  }
  const status = normalizeMandateStatus(response?.status || "initiated");
  if (status === "Revoked") applyMandateStatus(loan, { status: "revoked" });
  else if (status === "Pending") {
    loan.mandateRevokePending = true;
    loan.mandateRevokeOperationId = response?.id || "";
  } else throw httpError(400, "Setu did not accept the revocation request");
  return mandatePublicView(loan, state);
}

export function processMandateDebitReminders(state, notify, now = new Date()) {
  const horizonMs = 24 * 60 * 60 * 1000;
  const customerName = (id) => state.customers.find((row) => row.id === id)?.name || "Member";
  const customerMobile = (id) => state.customers.find((row) => row.id === id)?.mobile || "";
  for (const loan of state.loans) {
    if (loan.mandateStatus !== "Active" || !loan.setuMandateId) continue;
    const dueInst = state.installments
      .filter((row) => row.loanId === loan.id && row.status !== "Paid")
      .sort((a, b) => a.n - b.n)[0];
    if (!dueInst?.dueDate) continue;
    const dueAt = new Date(`${dueInst.dueDate}T00:00:00`).getTime();
    const diff = dueAt - now.getTime();
    if (diff <= 0 || diff > horizonMs) continue;
    const key = `${loan.id}-${dueInst.dueDate}-${dueInst.n}`;
    loan.mandateReminders = Array.isArray(loan.mandateReminders) ? loan.mandateReminders : [];
    if (loan.mandateReminders.includes(key)) continue;
    const emi = loan.mandateEmi || mandateTerms(loan).emi;
    const mobile = customerMobile(loan.customerId);
    notify?.(
      state,
      "mandatePreDebit",
      `Dear ${customerName(loan.customerId)}, EMI Rs ${emi} for loan ${loan.loanNo} will be auto-debited within 24 hours on ${dueInst.dueDate}. Registered mobile ${mobile}.`,
    );
    loan.mandateReminders.push(key);
    loan.mandateReminders = loan.mandateReminders.slice(-24);
  }
}

function loanCustomer(state, loan) {
  return state.customers.find((row) => row.id === loan.customerId);
}

export function loanInstallments(state, loanId) {
  return state.installments
    .filter((row) => row.loanId === loanId)
    .sort((a, b) => a.n - b.n);
}

export function installmentBalance(inst) {
  if (!inst) return 0;
  return Math.round(
    (num(inst.principal) - num(inst.paidPrincipal)
      + num(inst.interest) - num(inst.paidInterest)
      + num(inst.collection) - num(inst.paidCollection)) * 100,
  ) / 100;
}

function notifyStorageKey(mandateId, sequence) {
  return `${mandateId}:${sequence}`;
}

function executionStorageKey(mandateId, sequence, executionDate) {
  return `${mandateId}:${sequence}:${executionDate}`;
}

function executionSucceeded(execution) {
  return /success|complete/i.test(String(execution?.status || ""));
}

/** Highest Setu sequence already collected. Loan installment numbers are not Setu sequences. */
export function lastCollectedSequence(state, loan) {
  let last = 0;
  for (const row of Object.values(loan.mandateExecutions || {})) {
    if (!executionSucceeded(row)) continue;
    last = Math.max(last, Number(row.sequence) || 0);
  }
  return last;
}

function sequenceInFlight(execution) {
  const st = String(execution?.status || "").toLowerCase();
  return /success|complete|pending|initiat/.test(st);
}

/**
 * Next unused Setu sequenceNumber for a debit date.
 * Sequence 32 collected today → tomorrow’s SMS uses 33, payment executes tomorrow.
 */
export function nextMandateSequence(state, loan, forDate = "") {
  let last = lastCollectedSequence(state, loan);
  for (const row of Object.values(loan.mandateExecutions || {})) {
    const seq = Number(row.sequence) || 0;
    if (!seq || !sequenceInFlight(row)) continue;
    if (!forDate || (row.date && row.date < forDate)) last = Math.max(last, seq);
  }
  for (const note of Object.values(loan.mandateNotifications || {})) {
    if (!note?.id || note.external || note.wrongSequence) continue;
    const seq = Number(note.sequence) || 0;
    if (!seq) continue;
    if (note.date && (!forDate || note.date < forDate)) last = Math.max(last, seq);
  }
  if (forDate) {
    const reserved = Object.values(loan.mandateNotifications || {}).find(
      (note) => note?.id && !note.external && !note.wrongSequence && note.date === forDate && Number(note.sequence) > last,
    );
    if (reserved) return Number(reserved.sequence);
  }
  return last + 1;
}

/**
 * Sequence whose pre-debit was sent for this collection.
 * Yesterday's unpaid notification executes today. A later sequence
 * created after that notice does not replace it.
 */
export function openNotifiedSequence(state, loan, today = businessTodayISO()) {
  const legacy = Number(loan?.mandateLegacySequence?.execute) || 0;
  if (legacy) {
    const matched = Object.values(loan.mandateNotifications || {}).filter(
      (note) => note?.id && !note.wrongSequence && Number(note.sequence) === legacy && (note.date === today || note.date === addDays(today, -1)),
    ).sort((a, b) => Number(Boolean(a.external)) - Number(Boolean(b.external)))[0];
    if (matched) return matched;
    return {
      id: `legacy-seq-${legacy}`,
      sequence: legacy,
      date: today,
      amountRupees: num(loan.mandateEmi),
      legacy: true,
    };
  }
  const collected = lastCollectedSequence(state, loan);
  const yesterday = addDays(today, -1);
  const notes = Object.values(loan.mandateNotifications || {})
    .filter((note) => note?.id && !note.wrongSequence && isDate(note.date) && Number(note.sequence) > collected);
  const fromYesterday = notes
    .filter((note) => note.date === yesterday)
    .sort((a, b) => Number(b.sequence) - Number(a.sequence))[0];
  if (fromYesterday) return fromYesterday;
  return notes
    .filter((note) => note.date === today)
    .sort((a, b) => Number(a.sequence) - Number(b.sequence))[0] || null;
}

function realMandateNotifies(loan) {
  return Object.values(loan.mandateNotifications || {}).filter(
    (note) => note?.id && !note.external && isDate(note.date),
  );
}

function notifyOnDate(loan, date) {
  return realMandateNotifies(loan)
    .filter((note) => note.date === date)
    .sort((a, b) => Number(a.sequence) - Number(b.sequence))[0] || null;
}

/** First calendar day from tomorrow that does not already have a pre-debit sequence. */
export function nextOpenDebitDate(loan, afterDate = "") {
  const today = businessTodayISO();
  let cursor = addDays(today, 1);
  if (afterDate && afterDate >= cursor) cursor = addDays(afterDate, 1);
  const taken = new Set(realMandateNotifies(loan).map((note) => note.date));
  while (taken.has(cursor)) cursor = addDays(cursor, 1);
  return cursor;
}

/** Later sequences cannot share or precede an earlier sequence’s debit date. */
export function repairStackedMandateNotifies(loan) {
  const today = businessTodayISO();
  const notes = realMandateNotifies(loan)
    .filter((note) => note.date >= today)
    .sort((a, b) => Number(a.sequence) - Number(b.sequence) || a.date.localeCompare(b.date));
  if (notes.length < 2) return false;
  let prevDate = "";
  let changed = false;
  for (const note of notes) {
    let date = note.date;
    if (prevDate && date <= prevDate) {
      date = addDays(prevDate, 1);
      note.date = date;
      changed = true;
    }
    prevDate = date;
  }
  return changed;
}

function resolveNotifyExecutionDate(loan, sequence, requestedDate) {
  const existing = loan.mandateNotifications?.[notifyStorageKey(loan.setuMandateId, sequence)];
  if (existing?.id && !existing.external && isDate(existing.date)) return existing.date;
  let date = isDate(requestedDate) ? requestedDate : addDays(businessTodayISO(), 1);
  const today = businessTodayISO();
  if (date <= today) date = addDays(today, 1);
  let guard = 0;
  while (guard < 14) {
    const occupant = notifyOnDate(loan, date);
    if (!occupant || Number(occupant.sequence) === Number(sequence)) break;
    date = addDays(date, 1);
    guard += 1;
  }
  for (const note of realMandateNotifies(loan)) {
    const seq = Number(note.sequence) || 0;
    if (seq && seq < Number(sequence) && note.date >= date) date = addDays(note.date, 1);
  }
  return date;
}

function professionalPreDebitSms(loan, customer, amountRupees, executionDate, sequence) {
  const mobile = customer?.mobile ? ` (${customer.mobile})` : "";
  return (
    `Super Bond: UPI AutoPay pre-debit intimation — Rs ${formatMoney(amountRupees)} for loan ${loan.loanNo}, `
    + `installment ${sequence}, scheduled on ${formatDate(executionDate)}. Customer${mobile} will receive Setu/NPCI alert on the registered UPI app.`
  );
}

function professionalExecuteSms(loan, customer, amountRupees, executionDate, sequence) {
  return (
    `Super Bond: UPI mandate debit of Rs ${formatMoney(amountRupees)} initiated for loan ${loan.loanNo}, `
    + `installment ${sequence}, date ${formatDate(executionDate)}. ${customer?.name || "Customer"} will see the debit on approval in their bank/UPI app.`
  );
}

export async function preDebitNotifyForLoan(
  state,
  loan,
  { amountRupees, sequence, executionDate },
  {
    notify: notifyFn,
    recordTrace = true,
    minLeadDays = 1,
    maxLeadDays = 14,
    resend = false,
    lockSequence = false,
    exactDate = false,
  } = {},
) {
  if (!loan.setuMandateId) throw httpError(400, "Create and activate a UPI mandate for this loan first");
  repairStackedMandateNotifies(loan);
  let seq = Math.round(Number(sequence));
  let date = String(executionDate || "");
  if (!isDate(date)) throw httpError(400, "Choose a valid execution payment date");
  if (!lockSequence) {
    const occupant = notifyOnDate(loan, date);
    if (occupant) {
      seq = nextMandateSequence(state, loan, nextOpenDebitDate(loan));
      date = nextOpenDebitDate(loan);
    } else {
      const nextSeq = nextMandateSequence(state, loan, date);
      if (!Number.isSafeInteger(seq) || seq < 1 || seq < nextSeq) seq = nextSeq;
    }
  } else {
    if (!Number.isSafeInteger(seq) || seq < 1) throw httpError(400, "Enter a valid sequence number");
    const collected = lastCollectedSequence(state, loan);
    const nextSeq = nextMandateSequence(state, loan, date);
    if (seq <= collected) throw httpError(400, `Sequence ${seq} is already collected. Use ${nextSeq}.`);
  }
  if (exactDate) {
    const occupant = notifyOnDate(loan, date);
    if (occupant?.id && !occupant.external) {
      return { notification: occupant, message: "Pre-debit notification already sent for this execution date." };
    }
  } else {
    date = resolveNotifyExecutionDate(loan, seq, date);
  }
  const nextSeq = nextMandateSequence(state, loan, date);
  const installmentCount = Math.max(
    Number(mandateTerms(loan).installmentCount) || 0,
    loanInstallments(state, loan.id).length,
    Number(loan.tenure) || 0,
    seq,
    nextSeq,
  );
  if (!Number.isSafeInteger(seq) || seq < 1 || seq > installmentCount) {
    throw httpError(400, "Enter a valid installment sequence number");
  }
  const key = notifyStorageKey(loan.setuMandateId, seq);
  const existing = loan.mandateNotifications?.[key];
  const realNotify = Boolean(existing?.id) && !existing.external;
  if (realNotify && existing.date === date && !resend) {
    return { notification: existing, message: "Pre-debit notification already sent for this installment sequence." };
  }
  const mandate = await syncLoanMandate(state, loan, { recordTrace, notify: notifyFn });
  if (mandate.mandateStatus !== "Active" || mandate.revokePending || !mandate.umn) {
    throw httpError(400, "An active UPI mandate with UMN is required before pre-debit notification");
  }
  const amountPaise = rupeesToPaise(amountRupees);
  const capPaise = rupeesToPaise(mandate.mandateMaxAmount);
  if (amountPaise <= 0 || amountPaise > capPaise) {
    throw httpError(400, `Amount must be within the mandate debit cap (${formatMoney(mandate.mandateMaxAmount)})`);
  }
  const lead = daysBetween(businessTodayISO(), date);
  if (lead < minLeadDays || lead > maxLeadDays) {
    throw httpError(400, `Execution date must be ${minLeadDays} to ${maxLeadDays} day(s) after today (NPCI pre-debit window)`);
  }
  if (!installmentOnDate(state, loan, date) && mandate.lastDueDate && (date > mandate.lastDueDate || date < mandate.firstDueDate)) {
    throw httpError(400, "Execution date must fall within the mandate validity period");
  }
  const ref = `${loan.setuMandateId}-notify-${seq}-${Date.now()}`;
  const requestMeta = {
    op: "mandate-notify",
    method: "POST",
    path: `/v1/merchants/mandates/${loan.setuMandateId}/notify`,
    body: {
      amount: amountPaise,
      executionDate: formatSetuDate(date),
      sequenceNumber: seq,
      umn: mandate.umn,
      merchantId: mandate.merchantId || process.env.SETU_MERCHANT_ID || "",
      merchantVpa: mandate.merchantVpa || process.env.SETU_MERCHANT_VPA || "",
    },
  };
  let remote;
  try {
    remote = await sendPreDebitNotify(loan.setuMandateId, {
      amount: amountPaise,
      executionDate: formatSetuDate(date),
      sequenceNumber: seq,
      umn: mandate.umn,
      merchantReferenceId: ref,
    });
    if (recordTrace) pushMandateTrace(loan, { ...requestMeta, ok: true, response: remote });
  } catch (error) {
    if (recordTrace) {
      pushMandateTrace(loan, {
        ...requestMeta,
        ok: false,
        error: error?.message || "Pre-debit notify failed",
        response: error?.setuResponse ?? null,
        httpStatus: error?.setuStatus ?? null,
      });
    }
    throw httpError(400, error?.message || "Setu pre-debit notification failed");
  }
  if (!remote.id) throw httpError(502, "Setu did not return a notification id");
  const notification = {
    id: remote.id,
    status: remote.status || "pending",
    sequence: seq,
    date,
    amount: amountPaise,
    amountRupees: num(amountRupees),
    merchantReferenceId: ref,
  };
  loan.mandateNotifications = { ...(loan.mandateNotifications || {}), [key]: notification };
  loan.mandateAutoDebit = true;
  const customer = loanCustomer(state, loan);
  notifyFn?.(state, "mandatePreDebit", professionalPreDebitSms(loan, customer, num(amountRupees), date, seq));
  const shifted = isDate(executionDate) && date !== executionDate;
  return {
    notification,
    mandate: mandatePublicView(loan, state),
    message: shifted
      ? `Seq ${seq} notified for ${formatSheetDate(date)} — that date was free. ${formatSheetDate(executionDate)} already has another sequence.`
      : `Seq ${seq} notified for ${formatSheetDate(date)}. Payment will execute on that date.`,
  };
}

export async function refreshPreDebitNotification(loan, sequence) {
  const key = notifyStorageKey(loan.setuMandateId, sequence);
  const existing = loan.mandateNotifications?.[key];
  if (!existing?.id) throw httpError(404, "No pre-debit notification found for this sequence");
  const remote = await getPreDebitNotification(existing.id, loan.setuMandateId);
  existing.status = remote.status || existing.status;
  existing.remote = remote;
  return { notification: existing, message: `Notification status: ${existing.status}` };
}

function istCalendarDate(value) {
  if (!value) return "";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return String(value).slice(0, 10);
  return parsed.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

function persistMandateExecution(loan, execKey, fields) {
  const execution = { ...(loan.mandateExecutions?.[execKey] || {}), ...fields };
  loan.mandateExecutions = { ...(loan.mandateExecutions || {}), [execKey]: execution };
  return execution;
}

function matchingSetuPayments(history, date, amountPaise) {
  return (history?.payments || []).filter((row) => {
    if (istCalendarDate(row.txnTs || row.createdAt) !== date) return false;
    const amt = Number(row.amount);
    return amt === amountPaise || amt === amountPaise / 100;
  });
}

function pickPaymentOutcome(payments) {
  const success = payments.find((row) => /success|complete/i.test(String(row.status || "")));
  if (success) return { status: "success", payment: success };
  const failed = payments.find((row) => /fail|reject/i.test(String(row.status || "")));
  if (failed) return { status: "failed", payment: failed };
  return null;
}

function bookSetuCollection(state, loan, user, { executionDate, sequence, amountRupees, headId }, notifyFn) {
  if (!user || !(num(amountRupees) > 0)) return false;
  const already = (state.collections || []).some((row) => (
    row.loanId === loan.id
    && row.date === executionDate
    && Math.abs(num(row.amount) - num(amountRupees)) < 0.05
  ));
  if (already) return true;
  const inst = loanInstallments(state, loan.id).find((row) => row.dueDate === executionDate && row.status !== "Paid")
    || loanInstallments(state, loan.id).find((row) => row.status !== "Paid");
  try {
    recordCollection(state, {
      loanId: loan.id,
      date: executionDate,
      amount: amountRupees,
      mode: "Bank",
      headId: str(headId, 40),
      installmentId: inst?.id || "",
      remarks: `UPI mandate ${loan.loanNo} seq ${sequence}`,
      by: user.id,
    });
    notifyFn?.(
      state,
      "recovery",
      `Super Bond: UPI AutoPay Rs ${formatMoney(amountRupees)} received for loan ${loan.loanNo}, installment ${sequence}. Ledger updated.`,
    );
    return true;
  } catch {
    return false;
  }
}

async function adoptSetuHistory(state, loan, user, { sequence, executionDate, amountRupees, headId, execKey }, notifyFn) {
  const amountPaise = rupeesToPaise(amountRupees);
  let history = null;
  try {
    history = await getMandatePaymentHistory(loan.setuMandateId);
  } catch {
    return null;
  }
  const outcome = pickPaymentOutcome(matchingSetuPayments(history, executionDate, amountPaise));
  if (!outcome) return null;
  const payment = outcome.payment;
  const npci = compactReason(payment.reason)?.desc || "";
  const execution = persistMandateExecution(loan, execKey, {
    id: payment.id || payment.txnId || `hist-${sequence}-${executionDate}`,
    txnId: payment.txnId || "",
    status: outcome.status,
    sequence,
    date: executionDate,
    amount: amountPaise,
    amountRupees: num(amountRupees),
    reason: outcome.status === "success" ? "" : (/insufficient funds/i.test(npci) ? "INSUFFICIENT FUNDS" : npci.slice(0, 80)),
    retryable: outcome.status !== "success" && /insufficient funds/i.test(npci),
    remote: { status: payment.status, txnId: payment.txnId, rrn: payment.rrn },
  });
  if (outcome.status === "success") {
    execution.booked = bookSetuCollection(state, loan, user, { executionDate, sequence, amountRupees, headId }, notifyFn) || execution.booked;
    if (!execution.legacySynced) {
      queueLegacyPredebitStatus(loan, { sequence, executionDate, amountRupees });
    }
  }
  return execution;
}

export async function executeMandateForLoan(
  state,
  loan,
  user,
  { amountRupees, sequence, executionDate, remark, headId },
  { notify: notifyFn, recordTrace = true, forceRetry = false } = {},
) {
  if (!loan.setuMandateId) throw httpError(400, "No Setu mandate on this loan");
  const mandate = await syncLoanMandate(state, loan, { recordTrace: false });
  if (mandate.mandateStatus !== "Active" || !mandate.umn) throw httpError(400, "Active mandate with UMN is required to collect EMI");
  const amountPaise = rupeesToPaise(amountRupees);
  const capPaise = rupeesToPaise(mandate.mandateMaxAmount);
  if (amountPaise <= 0 || amountPaise > capPaise) throw httpError(400, "Amount exceeds mandate cap");
  const date = String(executionDate || "");
  if (!isDate(date)) throw httpError(400, "Invalid execution date");
  const today = businessTodayISO();
  if (date !== today) {
    throw httpError(400, "Send Execution is allowed only on today's notified debit date");
  }
  if (Number(sequence) <= lastCollectedSequence(state, loan)) {
    return { execution: { status: "success", sequence, date }, mandate, message: "Already collected" };
  }
  const notifyKey = notifyStorageKey(loan.setuMandateId, sequence);
  const notified = loan.mandateNotifications?.[notifyKey];
  if (!notified?.id) throw httpError(400, "No pre-debit notification found for this sequence");
  if (notified.date && notified.date !== date && notified.date !== addDays(date, -1)) {
    throw httpError(400, `Sequence ${sequence} is notified for ${formatSheetDate(notified.date)}. Execute on that date — do not retry today's collected sequence.`);
  }
  const execKey = executionStorageKey(loan.setuMandateId, sequence, date);
  const existing = loan.mandateExecutions?.[execKey];
  const existingStatus = String(existing?.status || "").toLowerCase();
  if (existingStatus.includes("success") || existingStatus.includes("complete")) {
    return { execution: existing, mandate, message: "Already collected" };
  }
  if (existing?.setuCode === "NOTIFY_WINDOW" && notified.date !== date) {
    throw httpError(400, `Sequence ${sequence} is scheduled for ${formatSheetDate(notified.date)}. Execute on that date.`);
  }
  if (existing && existing.retryable === false && /fail|reject/.test(existingStatus) && !forceRetry) {
    return { execution: existing, mandate, message: existing.reason || "This sequence cannot be retried" };
  }
  if (existing?.id && !/fail|reject/.test(existingStatus) && !forceRetry) {
    return { execution: existing, mandate, message: "Debit already requested for this sequence and date" };
  }

  const fromHistory = await adoptSetuHistory(state, loan, user, {
    sequence, executionDate: date, amountRupees, headId, execKey,
  }, notifyFn);
  if (fromHistory && /success|complete/i.test(fromHistory.status)) {
    if (recordTrace) {
      pushMandateTrace(loan, {
        op: "mandate-execute-status",
        method: "GET",
        path: `/v1/merchants/payments/product-instances/${loan.setuMandateId}/history`,
        ok: true,
        body: { sequence, executionDate: date },
        response: { status: "success", txnId: fromHistory.txnId, amount: num(amountRupees) },
      });
      pruneRedundantTraces(loan);
    }
    return {
      execution: fromHistory,
      mandate: mandatePublicView(loan, state),
      message: "Already collected on Setu. Ledger updated.",
    };
  }

  const ref = `${loan.setuMandateId}-exec-${sequence}-${Date.now()}`;
  const requestMeta = {
    op: "mandate-execute",
    method: "POST",
    path: `/v1/merchants/mandates/${loan.setuMandateId}/execute`,
    body: {
      amount: amountPaise,
      sequenceNumber: sequence,
      umn: mandate.umn,
      merchantReferenceId: ref,
      remark: remark || "Collect EMI",
    },
  };
  let remote;
  try {
    remote = await executeMandate(loan.setuMandateId, {
      amount: amountPaise,
      sequenceNumber: sequence,
      umn: mandate.umn,
      merchantReferenceId: ref,
      remark: remark || "Collect EMI",
    });
    if (recordTrace) pushMandateTrace(loan, { ...requestMeta, ok: true, response: remote });
  } catch (error) {
    const classified = humanizeSetuError(error);
    if (classified.code !== "ALREADY_SUCCEEDED" && recordTrace) {
      pushMandateTrace(loan, {
        ...requestMeta,
        ok: false,
        error: classified.message,
        response: error?.setuResponse ?? null,
        httpStatus: error?.setuStatus ?? null,
      });
    }
    if (classified.code === "ALREADY_SUCCEEDED") {
      const adopted = await adoptSetuHistory(state, loan, user, {
        sequence, executionDate: date, amountRupees, headId, execKey,
      }, notifyFn) || persistMandateExecution(loan, execKey, {
        id: `setu-seq-${sequence}`,
        status: "success",
        sequence,
        date,
        amount: amountPaise,
        amountRupees: num(amountRupees),
        reason: "",
        retryable: false,
        booked: bookSetuCollection(state, loan, user, { executionDate: date, sequence, amountRupees, headId }, notifyFn),
      });
      if (recordTrace) {
        pushMandateTrace(loan, {
          op: "mandate-execute-status",
          method: "GET",
          path: `/v1/merchants/payments/product-instances/${loan.setuMandateId}/history`,
          ok: true,
          body: { sequence, executionDate: date, txnId: adopted.txnId || undefined },
          response: { status: "success", txnId: adopted.txnId, amount: num(amountRupees) },
        });
        pruneRedundantTraces(loan);
      }
      return {
        execution: adopted,
        mandate: mandatePublicView(loan, state),
        message: "Already collected on Setu. Ledger updated.",
      };
    }
    const execution = persistMandateExecution(loan, execKey, {
      id: existing?.id || "",
      status: "failed",
      sequence,
      date,
      amount: amountPaise,
      amountRupees: num(amountRupees),
      reason: classified.uiReason,
      retryable: classified.retryable,
      setuCode: classified.code,
    });
    throw httpError(400, classified.message);
  }
  const execution = persistMandateExecution(loan, execKey, {
    id: remote.id || remote.operationId || remote.mandateOperationId || ref,
    txnId: remote.txnId || "",
    status: remote.status || "pending",
    sequence,
    date,
    amount: amountPaise,
    amountRupees: num(amountRupees),
    merchantReferenceId: ref,
    remark: remark || "",
    booked: false,
    retryable: true,
    reason: "",
  });
  return {
    execution,
    mandate: mandatePublicView(loan, state),
    message: "Payment deduct sent to Setu. Use Get Execution Status after settlement.",
  };
}

export function executionUiStatus(execution) {
  const raw = String(execution?.status || "").toLowerCase();
  const reasonRaw = String(execution?.reason || compactReason(execution?.remote?.reason)?.desc || "").trim();
  const classified = /setu |\/v1\/|duration elapsed|already succeeded/i.test(reasonRaw)
    ? humanizeSetuError({ message: reasonRaw })
    : null;
  const shortReason = classified?.uiReason
    || (/insufficient funds/i.test(reasonRaw) ? "INSUFFICIENT FUNDS" : reasonRaw.replace(/\s+/g, " ").slice(0, 80));
  if (raw.includes("success") || raw.includes("complete") || classified?.code === "ALREADY_SUCCEEDED") {
    return { tone: "success", label: "SUCCESS", reason: classified?.code === "ALREADY_SUCCEEDED" ? "Already collected" : "" };
  }
  if (raw.includes("fail") || raw.includes("reject")) {
    return { tone: "failed", label: "FAILED", reason: shortReason };
  }
  if (raw.includes("pending") || raw.includes("initiat")) {
    return { tone: "pending", label: "PENDING", reason: "" };
  }
  return { tone: "", label: "", reason: "" };
}

function installmentOnDate(state, loan, date) {
  return loanInstallments(state, loan.id).find((row) => row.dueDate === date) || null;
}

export function pendingMandateExecutionRow(state, loan, paymentDate, sequenceOverride = 0) {
  if (!loan?.setuMandateId) return null;
  if (normalizeMandateStatus(loan.mandateStatus) !== "Active") return null;
  const execs = loan.mandateExecutions || {};
  const notify = Number(sequenceOverride) > 0
    ? Object.values(loan.mandateNotifications || {}).find((row) => row?.id && Number(row.sequence) === Math.round(Number(sequenceOverride)))
    : openNotifiedSequence(state, loan, paymentDate);
  if (!notify?.id) return null;
  const execKey = executionStorageKey(loan.setuMandateId, notify.sequence, paymentDate);
  const execution = execs[execKey];
  const ui = executionUiStatus(execution);
  if (ui.label === "SUCCESS") return null;
  const today = businessTodayISO();
  const amount = num(notify.amountRupees) || mandateTerms(loan).emi;
  const customer = loanCustomer(state, loan);
  return {
    loanId: loan.id,
    branchId: loan.branchId,
    member: [customer?.code, customer?.name].filter(Boolean).join(" / "),
    loanNo: prdLoanId(loan.legacyLoanNo || loan.loanNo) || loan.loanNo,
    subscriptionId: loan.setuMandateId,
    amount,
    sequence: notify.sequence,
    umn: String(loan.mandateUmn || "").toUpperCase(),
    frequency: `${String(loan.mandateUpiFrequency || "as presented").toUpperCase()} / ${String(loan.frequency || "Monthly").toUpperCase()}`,
    dueDate: paymentDate,
    dueLabel: formatSheetDate(paymentDate),
    status: ui.label || (notify.legacy ? "MANUAL" : ""),
    statusTone: ui.tone || (notify.legacy ? "warn" : ""),
    statusReason: ui.reason || (notify.legacy ? `Seq ${notify.sequence} is the nirmaldharam sequence. Cut it only with Execute Payment.` : ""),
    executeDate: paymentDate,
    executeLabel: formatSheetDate(paymentDate),
    merchantId: loan.mandateMerchantId || process.env.SETU_MERCHANT_ID || "",
    merchantVpa: loan.mandateMerchantVpa || process.env.SETU_MERCHANT_VPA || "",
    canExecute: paymentDate === today && ui.label !== "SUCCESS",
    canManualCollect: paymentDate === today && ui.label !== "SUCCESS",
    canNotify: false,
    canNotifyStatus: Boolean(notify.id) && !notify.external,
    canStatus: true,
  };
}

function panelIdentity(state, loan, inst, date, sequence = inst?.n) {
  const customer = loanCustomer(state, loan);
  const amount = installmentBalance(inst) || num(loan.mandateEmi) || mandateTerms(loan).emi;
  return {
    loanId: loan.id,
    branchId: loan.branchId,
    member: [customer?.code, customer?.name].filter(Boolean).join(" / "),
    loanNo: prdLoanId(loan.legacyLoanNo || loan.loanNo) || loan.loanNo,
    subscriptionId: loan.setuMandateId,
    amount,
    sequence: Number(sequence) || inst?.n || 0,
    umn: String(loan.mandateUmn || "").toUpperCase(),
    frequency: `${String(loan.mandateUpiFrequency || "as presented").toUpperCase()} / ${String(loan.frequency || "Monthly").toUpperCase()}`,
    dueDate: date,
    dueLabel: formatSheetDate(date),
    executeDate: date,
    executeLabel: formatSheetDate(date),
    merchantId: loan.mandateMerchantId || process.env.SETU_MERCHANT_ID || "",
    merchantVpa: loan.mandateMerchantVpa || process.env.SETU_MERCHANT_VPA || "",
  };
}

export function mandateNotifyRow(state, loan, executionDate, sequenceOverride = 0) {
  if (!loan?.setuMandateId) return null;
  if (normalizeMandateStatus(loan.mandateStatus) !== "Active") return null;
  if (!isDate(executionDate)) return null;
  repairStackedMandateNotifies(loan);
  const today = businessTodayISO();
  const lead = daysBetween(today, executionDate);
  if (lead < 1 || lead > 14) return null;
  const unpaid = loanInstallments(state, loan.id).filter((row) => row.status !== "Paid");
  if (!unpaid.length) return null;
  const occupant = notifyOnDate(loan, executionDate);
  if (occupant) return null;
  const sequence = Number(sequenceOverride) > 0
    ? Math.round(Number(sequenceOverride))
    : nextMandateSequence(state, loan, executionDate);
  if (Number(sequenceOverride) > 0) {
    const owned = resolveNotifyExecutionDate(loan, sequence, executionDate);
    if (owned !== executionDate) return null;
  }
  const inst = unpaid.find((row) => row.n === sequence)
    || unpaid.find((row) => row.dueDate === executionDate)
    || unpaid[0];
  const note = loan.mandateNotifications?.[notifyStorageKey(loan.setuMandateId, sequence)];
  const realNotify = Boolean(note?.id) && !note.external && note.date === executionDate;
  if (realNotify) return null;
  return {
    ...panelIdentity(state, loan, inst, executionDate, sequence),
    status: "NOT SENT",
    statusTone: "warn",
    statusReason: `Seq ${sequence} message not sent. Click Send Notification. Payment will execute on ${formatSheetDate(executionDate)}.`,
    canExecute: false,
    canNotify: true,
    canNotifyStatus: false,
    canStatus: false,
    messageSent: false,
    suggestedSequence: sequence,
  };
}

export function mandateSmsNotifyRow(state, loan, executionDate) {
  if (!loan?.setuMandateId) return null;
  if (normalizeMandateStatus(loan.mandateStatus) !== "Active") return null;
  if (!isDate(executionDate)) return null;
  const legacyNotify = Number(loan?.mandateLegacySequence?.notify) || 0;
  const note = Object.values(loan.mandateNotifications || {})
    .filter((row) => row?.id && !row.wrongSequence && row.date === executionDate && (!legacyNotify || Number(row.sequence) === legacyNotify))
    .sort((a, b) => Number(Boolean(a.external)) - Number(Boolean(b.external)) || Number(a.sequence) - Number(b.sequence))[0];
  if (!note) {
    const lead = daysBetween(businessTodayISO(), executionDate);
    if (lead < 1 || lead > 14) return null;
    const unpaid = loanInstallments(state, loan.id).filter((row) => row.status !== "Paid");
    if (!unpaid.length) return null;
    const sequence = legacyNotify || nextMandateSequence(state, loan, executionDate);
    const inst = unpaid.find((row) => row.n === sequence)
      || unpaid.find((row) => row.dueDate === executionDate)
      || unpaid[0];
    return {
      ...panelIdentity(state, loan, inst, executionDate, sequence),
      status: "NOT SENT",
      statusTone: "warn",
      statusReason: `Seq ${sequence} is the nirmaldharam sequence. SMS goes only when you click Send Notification.`,
      canExecute: false,
      canNotify: true,
      canNotifyStatus: false,
      canStatus: false,
      messageSent: false,
      suggestedSequence: sequence,
    };
  }
  const inst = loanInstallments(state, loan.id).find((row) => row.dueDate === executionDate);
  const sent = !note.external;
  return {
    ...panelIdentity(state, loan, inst, executionDate, note.sequence),
    status: sent ? "SENT" : "NOT SENT",
    statusTone: sent ? "success" : "warn",
    statusReason: sent
      ? `Seq ${note.sequence} SMS sent. Payment executes on ${formatSheetDate(executionDate)}.`
      : `Seq ${note.sequence} SMS not sent.`,
    canExecute: false,
    canNotify: !sent,
    canNotifyStatus: sent,
    canStatus: false,
    messageSent: sent,
    suggestedSequence: note.sequence,
  };
}

export function alignLegacyMandateSequences(state, legacyRows) {
  const notify = new Map();
  const execute = new Map();
  for (const row of legacyRows || []) {
    const loanNo = String(row.loanNo || "").toUpperCase();
    if (!loanNo || !Number(row.sequence)) continue;
    if (/Notification/i.test(row.page || "")) notify.set(loanNo, row);
    if (/Execution/i.test(row.page || "")) execute.set(loanNo, row);
  }
  const rows = [];
  let fixed = 0;
  for (const loan of state.loans || []) {
    const loanNo = prdLoanId(loan.legacyLoanNo || loan.loanNo);
    const legacyNotify = notify.get(loanNo);
    const legacyExec = execute.get(loanNo);
    if (!legacyNotify && !legacyExec) continue;
    const correctNotify = Number(legacyNotify?.sequence) || 0;
    let correctExecute = Number(legacyExec?.sequence) || 0;
    if (!correctExecute && correctNotify > 1) correctExecute = correctNotify - 1;
    loan.mandateLegacySequence = {
      notify: correctNotify,
      execute: correctExecute,
      notifyDate: legacyNotify?.paymentDate || "",
      executeDate: legacyExec?.paymentDate || "",
      at: new Date().toISOString(),
    };
    fixed += 1;
    const customer = loanCustomer(state, loan);
    const member = [customer?.code, customer?.name].filter(Boolean).join(" / ");
    loan.mandateWrongSends = [];
    const seen = new Set();
    const pushWrong = (entry) => {
      const key = `${entry.op}|${entry.ourSequence}|${entry.executionDate}`;
      if (seen.has(key)) return;
      seen.add(key);
      const stored = {
        ...entry,
        loanNo,
        loanId: loan.id,
        member,
        mandateId: loan.setuMandateId || "",
      };
      loan.mandateWrongSends.push(stored);
      rows.push(stored);
    };
    for (const note of Object.values(loan.mandateNotifications || {})) {
      if (!note?.id || note.external) continue;
      const seq = Number(note.sequence) || 0;
      const forTomorrow = note.date >= "2026-12-08" && correctNotify && seq !== correctNotify;
      const forToday = note.date === "2026-12-07" && correctExecute && seq !== correctExecute;
      if (!forTomorrow && !forToday) continue;
      note.wrongSequence = true;
      pushWrong({
        at: note.date,
        op: "mandate-notify",
        smsId: note.id,
        ourSequence: seq,
        correctSequence: forTomorrow ? correctNotify : correctExecute,
        executionDate: note.date,
        ok: true,
        error: "",
        request: {
          amount: note.amountRupees,
          sequenceNumber: seq,
          executionDate: note.date,
          umn: loan.mandateUmn || "",
          merchantReferenceId: note.merchantReferenceId || "",
        },
      });
    }
    for (const trace of loan.mandateApiTraces || []) {
      if (!String(trace?.at || "").startsWith("2026-12-07")) continue;
      if (trace.op !== "mandate-notify" && trace.op !== "mandate-execute") continue;
      const seq = Number(trace.body?.sequenceNumber) || 0;
      const correct = trace.op === "mandate-notify" ? correctNotify : correctExecute;
      if (!correct || !seq || seq === correct) continue;
      const related = Object.values(loan.mandateNotifications || {}).find((note) => Number(note?.sequence) === seq && note?.id && !note.external);
      pushWrong({
        at: trace.at,
        op: trace.op,
        smsId: trace.response?.id || related?.id || "",
        ourSequence: seq,
        correctSequence: correct,
        executionDate: trace.body?.executionDate || istCalendarDate(trace.at),
        ok: trace.ok !== false,
        error: trace.error || "",
        request: trace.body || {},
      });
    }
  }
  return { fixed, rows };
}

export function mandateWrongSendRows(state) {
  const rows = [];
  for (const loan of state.loans || []) {
    for (const row of loan.mandateWrongSends || []) rows.push(row);
  }
  return rows;
}

export async function enrichWrongSendsWithSetu(state) {
  const pairs = new Map();
  for (const row of mandateWrongSendRows(state)) {
    const smsId = String(row.smsId || "").trim();
    const mandateId = String(row.mandateId || "").trim();
    if (row.op === "mandate-notify" && smsId && mandateId && !pairs.has(smsId)) pairs.set(smsId, mandateId);
  }
  const statuses = new Map();
  const entries = [...pairs.entries()];
  let cursor = 0;
  async function worker() {
    while (cursor < entries.length) {
      const index = cursor;
      cursor += 1;
      const [smsId, mandateId] = entries[index];
      try {
        const remote = await getPreDebitNotification(smsId, mandateId);
        statuses.set(smsId, {
          apiStatus: String(remote.status || "").toUpperCase(),
          apiSeq: remote.sequenceNumber ?? "",
          apiDate: remote.executionDate || "",
          apiReason: remote.reason?.desc || remote.reason?.npciErrDesc || "",
        });
      } catch (error) {
        statuses.set(smsId, {
          apiStatus: "API ERROR",
          apiReason: String(error.message || "lookup failed").slice(0, 120),
        });
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, Math.max(entries.length, 1)) }, worker));
  for (const loan of state.loans || []) {
    for (const row of loan.mandateWrongSends || []) {
      const extra = statuses.get(String(row.smsId || "").trim());
      if (extra) Object.assign(row, extra);
    }
  }
  return mandateWrongSendRows(state);
}

export function mandateExecuteRow(state, loan, paymentDate, sequenceOverride = 0) {
  return pendingMandateExecutionRow(state, loan, paymentDate, sequenceOverride);
}

export function mandatePanelRow(state, loan, paymentDate) {
  return mandateExecuteRow(state, loan, paymentDate) || mandateNotifyRow(state, loan, paymentDate);
}

export async function refreshMandateExecution(state, loan, user, { sequence, executionDate, headId }, notifyFn) {
  const execKey = executionStorageKey(loan.setuMandateId, sequence, executionDate);
  const amountRupees = num(loan.mandateExecutions?.[execKey]?.amountRupees)
    || num(loan.mandateNotifications?.[notifyStorageKey(loan.setuMandateId, sequence)]?.amountRupees)
    || mandateTerms(loan).emi
    || num(loan.mandateEmi);
  const adopted = await adoptSetuHistory(state, loan, user, {
    sequence, executionDate, amountRupees, headId, execKey,
  }, notifyFn);
  if (adopted && /success|complete/i.test(adopted.status)) {
    pushMandateTrace(loan, {
      op: "mandate-execute-status",
      method: "GET",
      path: `/v1/merchants/payments/product-instances/${loan.setuMandateId}/history`,
      ok: true,
      body: { sequence, txnId: adopted.txnId || undefined },
      response: { status: "success", txnId: adopted.txnId, amount: amountRupees },
    });
    pruneRedundantTraces(loan);
    return { execution: adopted, message: "SUCCESS" };
  }
  let execution = loan.mandateExecutions?.[execKey] || adopted;
  if (!execution?.id) {
    execution = persistMandateExecution(loan, execKey, {
      id: "",
      status: execution?.status || "pending",
      sequence,
      date: executionDate,
      amountRupees,
      amount: rupeesToPaise(amountRupees),
      reason: execution?.reason || "",
      retryable: execution?.retryable,
    });
    return { execution, message: execution.status === "failed" ? (execution.reason || "FAILED") : "No settlement on Setu for this date yet" };
  }
  let remote = null;
  try {
    remote = await getMandateExecution(execution.id);
  } catch {
    try {
      remote = await getMandateOperation(execution.id);
    } catch {
      /* fall through to payment history */
    }
  }
  if (!remote?.status) {
    try {
      const history = await getMandatePaymentHistory(loan.setuMandateId);
      const pay = (history.payments || []).find((row) => (
        (execution.txnId && row.txnId === execution.txnId)
        || row.id === execution.id
        || (row.txnTs && String(row.txnTs).slice(0, 10) === executionDate && Number(row.amount) === Number(execution.amount))
      ));
      if (pay) {
        remote = { status: pay.status, txnId: pay.txnId, ...pay };
        if (pay.txnId) execution.txnId = pay.txnId;
      }
    } catch {
      /* keep pending */
    }
  }
  if (remote?.status) execution.status = remote.status;
  execution.remote = remote;
  const status = String(execution.status || "").toLowerCase();
  const success = status.includes("success") || status.includes("complete") || status === "live";
  if (success && !execution.booked && user) {
    execution.booked = bookSetuCollection(state, loan, user, {
      executionDate,
      sequence,
      amountRupees: execution.amountRupees || execution.amount / 100,
      headId,
    }, notifyFn) || execution.booked;
  }
  if (success && !execution.legacySynced) {
    queueLegacyPredebitStatus(loan, {
      sequence,
      executionDate,
      amountRupees: execution.amountRupees || execution.amount / 100,
    });
  }
  const reason = compactReason(remote?.reason)?.desc || execution.reason || "";
  if (reason) execution.reason = reason;
  pushMandateTrace(loan, {
    op: "mandate-execute-status",
    method: "GET",
    path: `/v1/merchants/mandate-executions/${execution.id}`,
    ok: success,
    body: { id: execution.id, sequence, txnId: execution.txnId || undefined },
    response: {
      status: execution.status,
      txnId: execution.txnId || remote?.txnId,
      amount: paiseToRupees(execution.amount),
      sequenceNumber: sequence,
      reason: success ? undefined : (reason || undefined),
    },
  });
  if (success) pruneRedundantTraces(loan);
  return {
    execution,
    mandate: mandatePublicView(loan, state),
    message: success
      ? "Debit successful — recovery booked."
      : (reason ? `Debit ${execution.status}: ${reason}` : `Debit status: ${execution.status}`),
  };
}

export function registerExternalPreDebitNotification(
  loan,
  { sequence, executionDate, amountRupees, notifyId, status = "sent", source = "legacy" },
) {
  if (!loan.setuMandateId) throw httpError(400, "Link a Setu mandate on this loan first");
  const installmentCount = mandateTerms(loan).installmentCount;
  if (!Number.isSafeInteger(sequence) || sequence < 1 || sequence > installmentCount) {
    throw httpError(400, "Enter a valid installment sequence number");
  }
  const date = String(executionDate || "");
  if (!isDate(date)) throw httpError(400, "Choose a valid execution payment date");
  const amount = num(amountRupees);
  if (!(amount > 0)) throw httpError(400, "Enter the EMI amount for this notification");
  const key = notifyStorageKey(loan.setuMandateId, sequence);
  const id = String(notifyId || "").trim() || `external-${source}-${sequence}-${date}`;
  const notification = {
    id,
    external: true,
    externalSource: source,
    status: status || "sent",
    sequence,
    date,
    amount: rupeesToPaise(amount),
    amountRupees: amount,
    merchantReferenceId: `${loan.setuMandateId}-external-${sequence}`,
    registeredAt: new Date().toISOString(),
  };
  loan.mandateNotifications = { ...(loan.mandateNotifications || {}), [key]: notification };
  pushMandateTrace(loan, {
    op: "mandate-notify-external",
    method: "—",
    path: "—",
    ok: true,
    note: `Pre-debit marked as sent on ${source} system (NPCI notify assumed). Collect EMI allowed from this app.`,
    body: { sequence, executionDate: date, amountRupees: amount, notifyId: id },
    response: notification,
  });
  return { notification, message: "External pre-debit notification registered for Collect EMI." };
}

function mandateAmountRupees(remote) {
  const paise = Number(
    remote?.maxAmountLimit
    ?? remote?.maxAmount
    ?? remote?.amount
    ?? remote?.mandateAmount
    ?? 0,
  );
  if (paise > 100) return Math.round(paise) / 100;
  return num(remote?.mandateMaxAmount) || 0;
}

function parseSetuIsoDate(remote, ...keys) {
  for (const key of keys) {
    const raw = remote?.[key];
    if (!raw) continue;
    const text = String(raw).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
    if (/^\d{8}$/.test(text)) {
      return `${text.slice(4, 8)}-${text.slice(2, 4)}-${text.slice(0, 2)}`;
    }
  }
  return "";
}

export function catalogRowToImportInput(row) {
  const digits = String(row.loanNo || row.legacyLoanNo || "").replace(/\D/g, "");
  const loanNo = prdLoanId(row.loanNo || row.legacyLoanNo) || "";
  const seq = Math.max(1, Math.round(Number(row.sequence) || 1));
  const due = String(row.dueDate || "");
  const daily = /daily/i.test(String(row.frequency || ""));
  const weekly = /week/i.test(String(row.frequency || ""));
  const paidDates = [];
  if (daily && isDate(due) && seq > 1) {
    for (let i = 1; i < seq; i += 1) paidDates.push(addDays(due, -(seq - i)));
  }
  const firstDue = daily && isDate(due) ? addDays(due, -(seq - 1)) : due;
  const startDate = firstDue && isDate(firstDue) ? addDays(firstDue, -1) : due;
  const parts = String(row.member || "").split("/");
  const customerCode = String(parts[0] || "").trim();
  const customerName = parts.slice(1).join("/").trim() || String(row.member || "").trim();
  const emi = num(row.amount);
  const tenure = Math.max(seq + 40, daily ? 120 : weekly ? 52 : 24);
  return {
    loanNo,
    legacyLoanNo: loanNo || digits,
    setuMandateId: row.setuMandateId,
    mandateUmn: row.umn,
    customerName,
    customerCode,
    frequency: daily ? "Daily" : weekly ? "Weekly" : "Monthly",
    emiAmount: emi,
    tenure,
    amount: Math.round((emi || 500) * tenure),
    startDate,
    disburseDate: startDate,
    createdOn: startDate,
    paidDates,
    notificationAlreadySent: Boolean(row.alreadyNotified),
    sequence: seq,
    executionDate: due,
    mandateInstallMode: "as presented",
    branchId: row.branchId || "b5",
  };
}

export async function importLegacyMandateCatalog(state, user, rows) {
  const list = Array.isArray(rows) ? rows : [];
  const results = [];
  for (const row of list) {
    if (!row?.setuMandateId) continue;
    try {
      const out = await importLegacyMandateLoan(state, user, catalogRowToImportInput(row));
      results.push({
        ok: true,
        loanNo: out.loanNo,
        loanId: out.loanId,
        setuMandateId: row.setuMandateId,
        message: out.message,
      });
    } catch (error) {
      results.push({
        ok: false,
        loanNo: row.loanNo,
        setuMandateId: row.setuMandateId,
        error: error.message || "Import failed",
      });
    }
  }
  const ok = results.filter((row) => row.ok).length;
  return { results, message: `Copied ${ok}/${results.length} mandates after Setu verify` };
}

function parseLegacyMoney(value) {
  const n = Number(String(value ?? "").replace(/,/g, "").replace(/[^\d.-]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

function parseLegacySheetDate(value) {
  const text = String(value || "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const numeric = text.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (numeric) return `${numeric[3]}-${numeric[2].padStart(2, "0")}-${numeric[1].padStart(2, "0")}`;
  const match = text.match(/^(\d{1,2})[-\s/]([A-Za-z]{3,9})[-\s/](\d{4})$/);
  if (!match) return "";
  const months = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };
  const month = months[match[2].slice(0, 3).toLowerCase()];
  if (!month) return "";
  return `${match[3]}-${month}-${String(match[1]).padStart(2, "0")}`;
}

function bookLoanStatus(value) {
  const text = String(value || "").toLowerCase();
  if (/settled|closed/.test(text)) return "Closed";
  if (/npa/.test(text)) return "NPA";
  return "Running";
}

function findLoanByPrd(state, loanNo) {
  const key = String(loanNo || "").replace(/\D/g, "").replace(/^0+/, "");
  if (!key) return null;
  return (state.loans || []).find((row) => {
    const a = String(row.loanNo || "").replace(/\D/g, "").replace(/^0+/, "");
    const b = String(row.legacyLoanNo || "").replace(/\D/g, "").replace(/^0+/, "");
    return a === key || b === key;
  }) || null;
}

/**
 * Upsert nirmaldharam disbursement/closed book rows without touching Setu mandates.
 */
export function importLegacyLoanBook(state, user, rows) {
  const list = Array.isArray(rows) ? rows : [];
  const results = { created: 0, updated: 0, closed: 0, skipped: 0, errors: [] };
  const plan = state.plans[0];
  if (!plan) throw httpError(500, "No loan plan configured");
  for (const row of list) {
    try {
      const loanNo = prdLoanId(row.loanNo);
      if (!loanNo) {
        results.skipped += 1;
        continue;
      }
      const status = bookLoanStatus(row.status);
      const amount = parseLegacyMoney(row.amount);
      const tenure = Math.max(1, Math.round(parseLegacyMoney(row.tenure) || 12));
      const disburseDate = parseLegacySheetDate(row.disburseDate);
      const startDate = parseLegacySheetDate(row.startDate) || disburseDate;
      const branchId = branchIdByName(state, row.branch) || "b5";
      const frequency = /daily/i.test(String(row.frequency || row.plan || ""))
        ? "Daily"
        : /week/i.test(String(row.frequency || ""))
          ? "Weekly"
          : "Monthly";
      let loan = findLoanByPrd(state, loanNo);
      const customerName = str(row.name, 80);
      const code = str(row.memberCode || row.code, 20) || `ND${loanNo.replace(/\D/g, "")}`;
      let customer = loan ? state.customers.find((item) => item.id === loan.customerId) : null;
      if (!customer) {
        customer = state.customers.find((item) => String(item.code || "").toUpperCase() === code.toUpperCase());
      }
      if (!customer) {
        customer = {
          id: nid("c"),
          code,
          name: customerName || loanNo,
          mobile: String(row.mobile || "").replace(/\D/g, "").slice(-10),
          aadhaar: "",
          pan: "",
          gender: "Male",
          branchId,
          createdOn: startDate || disburseDate || businessTodayISO(),
          stateCode: "",
          districtCode: "",
          address: "",
          pin: "",
        };
        state.customers.push(customer);
      } else {
        if (customerName) customer.name = customerName;
        if (row.mobile) customer.mobile = String(row.mobile).replace(/\D/g, "").slice(-10);
        if (branchId) customer.branchId = branchId;
      }
      if (!loan) {
        loan = {
          id: nid("l"),
          customerId: customer.id,
          branchId,
          employeeId: "",
          center: "",
          purpose: "Business",
          amount: amount || 0,
          tenure,
          createdOn: startDate || disburseDate || businessTodayISO(),
          clientType: "Individual",
          applicationNo: str(row.applicationNo, 20) || `APP${loanNo.replace(/\D/g, "")}`,
          loanNo,
          legacyLoanNo: loanNo,
          status,
          rate: parseLegacyMoney(row.roi) || plan.annualRate,
          interestAmount: null,
          method: plan.interestMethod,
          frequency,
          planId: plan.id,
          planName: str(row.plan, 80) || plan.name,
          loanTypeId: plan.loanTypeId,
          loanProduct: "BUSINESS",
          processingPct: num(plan.processingPct),
          gstPct: num(plan.gstPct),
          documentPct: num(plan.documentPct),
          legal: num(plan.legal),
          insurance: parseLegacyMoney(row.insurance) || num(plan.insurance),
          collectionPct: num(plan.collectionPct),
          charges: {},
          graceDays: num(plan.graceDays),
          latePct: num(plan.latePct),
          lateUnder: plan.lateUnder,
          lateOver: plan.lateOver,
          foreclosePct: num(plan.foreclosePct),
          docs: { photo: "Uploaded", aadhaarFront: "Uploaded", aadhaarBack: "Uploaded" },
          documentNames: {},
          documentAttachments: {},
          docsReady: true,
          advance: 0,
          fee: parseLegacyMoney(row.processing) || null,
          net: amount || 0,
          voucherId: "",
          disburseDate: disburseDate || "",
          disburseHeadId: "",
          startDate: startDate || disburseDate || businessTodayISO(),
          mandateNo: "",
          mandateBank: "",
          mandateStatus: "",
          setuMandateId: "",
          mandateUmn: "",
          mandateIntentUrl: "",
          mandateMaxAmount: 0,
          mandateMerchantRef: "",
          mandateVerifyRefunded: false,
          mandateVerifyPaymentId: "",
          mandateRefundId: "",
          mandateError: "",
          mandateReminders: [],
          mandateApiTraces: [],
          mandateAutoDebit: false,
          coName: "",
          coMobile: "",
          guarantor: "",
          guarantorMobile: "",
          guarantors: [],
          business: {},
          roundEmi: null,
          bounceType: "",
          bounceAmount: 0,
          remarks: `Imported nirmaldharam ${status} loan ${loanNo}`,
        };
        state.loans.push(loan);
        results.created += 1;
      } else {
        restoreLegacyLoanNo(loan, loanNo);
        if (branchId) loan.branchId = branchId;
        if (amount > 0 && !(num(loan.amount) > 0)) loan.amount = amount;
        if (tenure > 0 && !(num(loan.tenure) > 0)) loan.tenure = tenure;
        if (disburseDate && !loan.disburseDate) loan.disburseDate = disburseDate;
        if (startDate && !loan.startDate) loan.startDate = startDate;
        if (row.plan) loan.planName = str(row.plan, 80);
        loan.frequency = frequency;
        if (status === "Closed") loan.status = "Closed";
        else if (status === "NPA") loan.status = "NPA";
        else if (status === "Running") loan.status = loan.status === "Approved" ? "Approved" : "Running";
        results.updated += 1;
      }
      if (loan.status === "Closed") results.closed += 1;
    } catch (error) {
      results.errors.push({ loanNo: row.loanNo, error: error.message || "Import failed" });
    }
  }
  return {
    ...results,
    message: `Book copied: ${results.created} new, ${results.updated} updated, ${results.closed} closed (mandates left untouched)`,
  };
}

/**
 * Import / link a loan from the legacy system (e.g. nirmaldharam) with an existing Setu mandate.
 */
function mandateRank(status) {
  const raw = String(status || "").toLowerCase();
  if (raw.includes("live") || raw === "active") return 5;
  if (raw.includes("pending") || raw.includes("initiated")) return 4;
  if (raw.includes("paused")) return 3;
  if (raw.includes("revoke")) return 2;
  if (raw.includes("completed")) return 1;
  return 0;
}

function parseReportDay(value) {
  const text = String(value || "").trim();
  const numeric = text.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (numeric) return `${numeric[3]}-${numeric[2].padStart(2, "0")}-${numeric[1].padStart(2, "0")}`;
  return parseLegacySheetDate(text);
}

/**
 * Copy every nirmaldharam Mandates / Revoke report row. No Setu call.
 * The live/pending mandate stays the debit mandate; older revoke rows stay on the report.
 */
export function importLegacyMandateReport(state, rows, extra = {}) {
  const list = Array.isArray(rows) ? rows : [];
  const results = { linked: 0, kept: 0, missing: 0, skipped: 0 };
  for (const row of list) {
    const loanNo = prdLoanId(row.loanNo);
    const mandateId = str(row.mandateId || row.setuMandateId, 120);
    if (!loanNo || !mandateId) {
      results.skipped += 1;
      continue;
    }
    const loan = findLoanByPrd(state, loanNo);
    if (!loan) {
      results.missing += 1;
      continue;
    }
    const status = normalizeMandateStatus(row.status);
    const entry = {
      mandateId,
      status,
      frequency: str(row.frequency, 40),
      code: str(row.code, 20),
      name: str(row.name, 80),
      created: parseReportDay(row.created),
      start: parseReportDay(row.start),
      end: parseReportDay(row.end),
      amount: parseLegacyMoney(row.amount),
      branch: str(row.branch, 80),
      payLink: str(row.payLink, 240),
      displayStatus: str(row.status, 20).toLowerCase(),
      sheetOrder: Number(row.sheetOrder) || 0,
    };
    if (!Array.isArray(loan.legacyMandateRows)) loan.legacyMandateRows = [];
    const slot = loan.legacyMandateRows.find((item) => item.mandateId === mandateId);
    if (slot) {
      const status = mandateRank(entry.status) >= mandateRank(slot.status) ? entry.status : slot.status;
      Object.assign(slot, entry, { status });
    } else loan.legacyMandateRows.push(entry);
    const incoming = mandateRank(status);
    const existing = mandateRank(loan.mandateStatus);
    const canPromote = !loan.setuMandateId || incoming > existing;
    if (canPromote) {
      loan.setuMandateId = mandateId;
      loan.mandateNo = mandateId;
      loan.mandateStatus = status;
      if (entry.frequency) loan.mandateInstallMode = /as presented/i.test(entry.frequency) ? "as presented" : entry.frequency;
      if (entry.payLink) loan.mandateIntentUrl = entry.payLink;
      if (entry.created) loan.mandateCreatedOn = entry.created;
      if (entry.start) loan.mandateStartDate = entry.start;
      if (entry.end) loan.mandateEndDate = entry.end;
      if (entry.amount > 0 && !(num(loan.mandateEmi) > 0)) loan.mandateEmi = entry.amount;
      results.linked += 1;
    } else {
      if (!loan.mandateNo) loan.mandateNo = loan.setuMandateId || mandateId;
      results.kept += 1;
    }
    const branchId = branchIdByName(state, entry.branch);
    if (branchId && !loan.branchId) loan.branchId = branchId;
  }
  if (extra.from || extra.customers || extra.branches) {
    state.settings = state.settings || {};
    state.settings.mandateReport = {
      from: extra.from || state.settings.mandateReport?.from || "2025-10-01",
      to: extra.to || state.settings.mandateReport?.to || "",
      customers: Array.isArray(extra.customers) ? extra.customers : (state.settings.mandateReport?.customers || []),
      branches: Array.isArray(extra.branches) ? extra.branches : (state.settings.mandateReport?.branches || []),
    };
  }
  return {
    ...results,
    message: `Mandates copied: ${results.linked} set as current, ${results.kept} history rows, ${results.missing} loan missing`,
  };
}

function factMoney(value) {
  return parseLegacyMoney(value);
}

function attachFact(state, loanNo, write) {
  const loan = findLoanByPrd(state, loanNo);
  if (!loan) return null;
  write(loan);
  return loan;
}

/**
 * Copy nirmaldharam settlement, closed-account, extra-paid and grantor sheets
 * onto the matching loans. Display only — no voucher, schedule or status change.
 */
export function importLegacyReportFacts(state, pack = {}) {
  const results = { settlement: 0, closed: 0, extra: 0, grantor: 0, missing: 0 };
  const settlements = Array.isArray(pack.settlements) ? pack.settlements : [];
  const closed = Array.isArray(pack.closed) ? pack.closed : [];
  const extras = Array.isArray(pack.extras) ? pack.extras : [];
  const grantors = Array.isArray(pack.grantors) ? pack.grantors : [];
  const fees = Array.isArray(pack.fees) ? pack.fees : [];
  if (settlements.length) {
    for (const loan of state.loans) delete loan.legacySettlement;
  }
  for (const row of settlements) {
    const loan = attachFact(state, row.loanNo, (item) => {
      item.legacySettlement = {
        totalLoan: factMoney(row.totalLoan),
        paid: factMoney(row.paid),
        settled: factMoney(row.settled),
        totalPaid: factMoney(row.totalPaid),
        date: parseLegacySheetDate(row.date),
        remark: str(row.remark, 180),
      };
    });
    if (loan) results.settlement += 1;
    else results.missing += 1;
  }
  if (closed.length) {
    for (const loan of state.loans) delete loan.legacyClosed;
  }
  for (const row of closed) {
    const loan = attachFact(state, row.loanNo, (item) => {
      if (item.status !== "Closed") {
        delete item.legacyClosed;
        return;
      }
      item.legacyClosed = {
        mode: str(row.mode, 20),
        disburse: parseLegacySheetDate(row.disburse),
        closed: parseLegacySheetDate(row.closed),
        emiPaid: factMoney(row.emiPaid),
        overdueInterest: factMoney(row.overdueInterest),
      };
    });
    if (loan?.legacyClosed) results.closed += 1;
    else if (!loan) results.missing += 1;
  }
  for (const row of fees) {
    const loan = attachFact(state, row.loanNo, (item) => {
      item.fee = {
        processing: factMoney(row.processing),
        document: factMoney(row.document),
        insurance: factMoney(row.insurance),
        gst: factMoney(row.gst),
        net: factMoney(row.net),
        legal: 0,
        collection: 0,
        fees: factMoney(row.processing) + factMoney(row.document) + factMoney(row.insurance) + factMoney(row.gst),
      };
    });
    if (loan) results.fees = (results.fees || 0) + 1;
    else results.missing += 1;
  }
  if (extras.length) {
    for (const loan of state.loans) loan.legacyExtras = [];
    for (const row of extras) {
      const loan = attachFact(state, row.loanNo, (item) => {
        item.legacyExtras.push({
          emi: factMoney(row.emi),
          amount: factMoney(row.amount),
          date: parseLegacySheetDate(row.date),
          remark: str(row.remark, 180),
        });
      });
      if (loan) results.extra += 1;
      else results.missing += 1;
    }
  }
  if (grantors.length) {
    for (const loan of state.loans) loan.legacyGrantors = [];
    for (const row of grantors) {
      const loan = attachFact(state, row.loanNo, (item) => {
        item.legacyGrantors.push({
          name: str(row.name, 80),
          relation: str(row.relation, 40),
          dob: parseLegacySheetDate(row.dob),
          mobile: str(row.mobile, 20),
          address: str(row.address, 180),
          total: factMoney(row.total),
          paid: factMoney(row.paid),
          unpaid: factMoney(row.unpaid),
          registered: parseLegacySheetDate(row.registered),
        });
        if (!item.guarantor && row.name) item.guarantor = str(row.name, 80);
        if (!item.guarantorMobile && row.mobile) item.guarantorMobile = str(row.mobile, 20);
      });
      if (loan) results.grantor += 1;
      else results.missing += 1;
    }
  }
  return {
    ...results,
    message: `Sheets copied: ${results.settlement} settlements, ${results.closed} closed, ${results.extra} extra payments, ${results.grantor} grantors, ${results.fees || 0} fee rows, ${results.missing} missing loans`,
  };
}

export async function importLegacyMandateLoan(state, user, input) {
  const setuMandateId = str(input.setuMandateId, 120);
  if (!setuMandateId) throw httpError(400, "Setu mandate ID is required");

  const legacyDigits = String(input.legacyLoanNo || input.loanIdDisplay || input.loanNo || "").replace(/\D/g, "");
  const loanNo = prdLoanId(input.loanNo || input.legacyLoanNo || input.loanIdDisplay) || str(input.loanNo, 20);
  if (!loanNo) throw httpError(400, "Legacy loan number (e.g. 2642) or loanNo is required");

  const branchId = str(input.branchId, 12) || "b5";
  if (!state.branches.some((row) => row.id === branchId)) throw httpError(400, "Invalid branch");

  const digitKey = (value) => String(value || "").replace(/\D/g, "").replace(/^0+/, "");
  let loan = state.loans.find((row) => row.loanNo === loanNo);
  if (!loan && legacyDigits) {
    const key = digitKey(legacyDigits);
    loan = state.loans.find((row) => digitKey(row.loanNo) === key || digitKey(row.legacyLoanNo) === key);
  }

  const plan = state.plans[0];
  if (!plan) throw httpError(500, "No loan plan configured");

  let customer;
  if (loan) {
    customer = state.customers.find((row) => row.id === loan.customerId);
  }
  const customerName = str(input.customerName || input.name, 80) || customer?.name || "";
  const code = str(input.customerCode, 20) || `ND${legacyDigits || loanNo.replace(/\D/g, "")}`;
  if (!customer && code) {
    customer = state.customers.find((row) => String(row.code || "").toUpperCase() === code.toUpperCase());
  }
  if (!customer) {
    if (!customerName) throw httpError(400, "Customer name is required for a new import");
    customer = {
      id: nid("c"),
      code: code || `ND${legacyDigits || loanNo.replace(/\D/g, "")}`,
      name: customerName,
      mobile: str(input.mobile, 10),
      aadhaar: str(input.aadhaar, 12),
      pan: str(input.pan, 10).toUpperCase(),
      gender: str(input.gender, 10) || "Male",
      branchId,
      createdOn: str(input.createdOn, 12) || str(input.disburseDate, 12) || str(input.startDate, 12) || businessTodayISO(),
      stateCode: "",
      districtCode: "",
      address: str(input.address, 200),
      pin: str(input.pin, 6),
    };
    state.customers.push(customer);
  } else if (customerName) {
    customer.name = customerName;
    if (input.mobile) customer.mobile = str(input.mobile, 10);
  }

  const amount = num(input.amount) || num(loan?.amount) || 50000;
  const tenure = Math.round(num(input.tenure) || num(loan?.tenure) || 12);
  const rate = num(input.rate) || num(loan?.rate) || plan.annualRate;

  if (!loan) {
    loan = {
      id: nid("l"),
      customerId: customer.id,
      branchId,
      employeeId: str(input.employeeId, 40),
      center: "",
      purpose: "Business",
      amount,
      tenure,
      createdOn: str(input.createdOn, 12) || str(input.disburseDate, 12) || str(input.startDate, 12) || businessTodayISO(),
      clientType: "Individual",
      applicationNo: str(input.applicationNo, 20) || `APP${legacyDigits || loanNo.replace(/\D/g, "")}`,
      loanNo,
      legacyLoanNo: prdLoanId(loanNo) || legacyDigits,
      status: "Approved",
      rate,
      interestAmount: input.interestAmount != null ? num(input.interestAmount) : null,
      method: plan.interestMethod,
      frequency: /daily/i.test(String(input.frequency || "")) ? "Daily"
        : /weekly/i.test(String(input.frequency || "")) ? "Weekly"
        : "Monthly",
      planId: plan.id,
      planName: plan.name,
      loanTypeId: plan.loanTypeId,
      loanProduct: "BUSINESS",
      processingPct: num(plan.processingPct),
      gstPct: num(plan.gstPct),
      documentPct: num(plan.documentPct),
      legal: num(plan.legal),
      insurance: num(plan.insurance),
      collectionPct: num(plan.collectionPct),
      charges: {},
      graceDays: num(plan.graceDays),
      latePct: num(plan.latePct),
      lateUnder: plan.lateUnder,
      lateOver: plan.lateOver,
      foreclosePct: num(plan.foreclosePct),
      docs: { photo: "Uploaded", aadhaarFront: "Uploaded", aadhaarBack: "Uploaded" },
      documentNames: {},
      documentAttachments: {},
      docsReady: true,
      advance: 0,
      fee: null,
      net: 0,
      voucherId: "",
      disburseDate: "",
      disburseHeadId: "",
      startDate: str(input.startDate, 12) || str(input.disburseDate, 12) || str(input.createdOn, 12) || businessTodayISO(),
      mandateNo: "",
      mandateBank: "",
      mandateStatus: "",
      setuMandateId: "",
      mandateUmn: "",
      mandateIntentUrl: "",
      mandateMaxAmount: 0,
      mandateMerchantRef: "",
      mandateVerifyRefunded: false,
      mandateVerifyPaymentId: "",
      mandateRefundId: "",
      mandateError: "",
      mandateReminders: [],
      mandateApiTraces: [],
      mandateAutoDebit: false,
      coName: "",
      coMobile: "",
      guarantor: "",
      guarantorMobile: "",
      guarantors: [],
      business: {},
      roundEmi: null,
      bounceType: "",
      bounceAmount: 0,
      remarks: str(input.remarks, 200) || `Imported legacy loan ${legacyDigits || loanNo}`,
    };
    state.loans.push(loan);
  } else {
    loan.branchId = branchId;
    restoreLegacyLoanNo(loan, loanNo || legacyDigits);
    loan.mandateAutoDebit = false;
    if (input.amount) loan.amount = amount;
    if (input.tenure) loan.tenure = tenure;
  }

  loan.setuMandateId = setuMandateId;
  if (input.mandateUmn) loan.mandateUmn = str(input.mandateUmn, 120);

  const requestMeta = {
    op: "mandate-import",
    method: "GET",
    path: `/v1/merchants/mandates/${setuMandateId}`,
    body: { loanNo, legacyLoanNo: legacyDigits, branchId, customerName: customer.name },
  };
  let remote;
  try {
    remote = await getMandate(setuMandateId);
    pushMandateTrace(loan, { ...requestMeta, ok: true, response: remote });
  } catch (error) {
    pushMandateTrace(loan, {
      ...requestMeta,
      ok: false,
      error: error?.message || "Setu mandate lookup failed",
      response: error?.setuResponse ?? null,
      httpStatus: error?.setuStatus ?? null,
    });
    throw httpError(400, error?.message || "Could not load mandate from Setu — check mandate ID");
  }

  applyMandateIdentity(loan, remote, setuMandateId);
  applyMandateStatus(loan, remote);
  const scheduleEmi = mandateTerms(loan).emi;
  if (!(num(loan.mandateEmi) > 1) && scheduleEmi > 1) loan.mandateEmi = scheduleEmi;
  loan.mandateBank = "UPI Auto Debit";
  loan.mandateInstallMode = /as presented/i.test(String(input.mandateInstallMode || remote.frequency || ""))
    ? "as presented"
    : (input.mandateInstallMode || "select");
  const maxEmi = mandateAmountRupees(remote) || num(input.mandateMaxAmount) || mandateTerms(loan).emi;
  if (maxEmi > 0) loan.mandateMaxAmount = maxEmi;
  const emiAmount = num(input.emiAmount) || mandateTerms(loan).emi;
  if (emiAmount > 0) loan.mandateEmi = emiAmount;
  const remoteStart = parseSetuIsoDate(remote, "startDate", "mandateStartDate");
  const remoteEnd = parseSetuIsoDate(remote, "endDate", "mandateEndDate");

  if (!loan.disburseDate && input.disburse !== false) {
    const disbDate = str(input.disburseDate, 12) || str(input.startDate, 12) || str(input.createdOn, 12) || remoteStart || businessTodayISO();
    const startDate = str(input.startDate, 12) || str(input.disburseDate, 12) || str(input.createdOn, 12) || remoteStart || disbDate;
    loan.amount = amount;
    loan.tenure = tenure;
    loan.rate = rate;
    if (input.interestAmount != null) loan.interestAmount = num(input.interestAmount);
    loan.docsReady = true;
    if (loan.status !== "Running") {
      disburseLoan(state, loan.id, {
        date: disbDate,
        startDate,
        mode: "Bank",
        by: user?.id || "import",
      });
    }
  }

  const paidDates = Array.isArray(input.paidDates) ? input.paidDates : [];
  const paidAmount = emiAmount || 500;
  for (const date of paidDates) {
    if (!isDate(date)) continue;
    const already = (state.collections || []).some((row) => row.loanId === loan.id && row.date === date);
    if (already) continue;
    const inst = loanInstallments(state, loan.id).find((row) => row.dueDate === date && row.status !== "Paid");
    try {
      recordCollection(state, {
        loanId: loan.id,
        date,
        amount: paidAmount,
        mode: "Bank",
        installmentId: inst?.id || "",
        remarks: `Imported recovery ${loan.loanNo} ${date}`,
        by: user?.id || "import",
      });
    } catch {
      /* skip dates that are not due on this schedule */
    }
  }

  const notifyList = Array.isArray(input.externalNotifies) ? input.externalNotifies : [];
  if (!notifyList.length && input.notificationAlreadySent) {
    notifyList.push({
      sequence: Math.round(num(input.sequence)) || 1,
      executionDate: input.executionDate || input.paymentDate,
      amountRupees: emiAmount,
      notifyId: input.notifyId,
    });
  }
  for (const ext of notifyList) {
    if (!ext?.executionDate) continue;
    try {
      registerExternalPreDebitNotification(loan, {
        sequence: Math.round(num(ext.sequence)),
        executionDate: ext.executionDate,
        amountRupees: num(ext.amountRupees) || emiAmount,
        notifyId: ext.notifyId,
        source: ext.source || "legacy",
      });
    } catch {
      /* keep mandate even if sequence is outside inferred schedule */
    }
  }

  await syncLoanMandate(state, loan, { recordTrace: true });

  return {
    loanId: loan.id,
    loanNo: loan.loanNo,
    mandate: mandatePublicView(loan, state),
    message: `Loan ${loan.loanNo} linked to Setu mandate. Use Entry → Subscription Predebit Execution on the debit date.`,
    traces: mandateApiTracesView(loan),
  };
}

export function deleteMandateNotificationDraft(loan, sequence) {
  if (!loan.setuMandateId) throw httpError(400, "No mandate");
  const key = notifyStorageKey(loan.setuMandateId, sequence);
  const existing = loan.mandateNotifications?.[key];
  if (!existing) throw httpError(404, "No local notification record to delete");
  const next = { ...(loan.mandateNotifications || {}) };
  delete next[key];
  loan.mandateNotifications = next;
  return "Local pre-debit notification record removed";
}

/** Keep one Setu sequence on a debit date; drop guessed +1 sequences from the grid. */
export function correctPendingExecutionSequence(loan, { sequence, executionDate, amountRupees }) {
  if (!loan.setuMandateId) throw httpError(400, "No mandate");
  const seq = Math.round(num(sequence));
  const date = String(executionDate || "");
  const amount = num(amountRupees) || num(loan.mandateEmi) || mandateTerms(loan).emi;
  if (!Number.isSafeInteger(seq) || seq < 1) throw httpError(400, "Enter the Setu execution sequence");
  if (!isDate(date)) throw httpError(400, "Choose a valid execution date");
  if (!(amount > 0)) throw httpError(400, "Enter the EMI amount");
  const notifies = { ...(loan.mandateNotifications || {}) };
  for (const [key, row] of Object.entries(notifies)) {
    if (!row) continue;
    if (Number(row.sequence) === seq) continue;
    if (row.date === date) delete notifies[key];
  }
  loan.mandateNotifications = notifies;
  registerExternalPreDebitNotification(loan, {
    sequence: seq,
    executionDate: date,
    amountRupees: amount,
    source: "legacy",
  });
  const execs = { ...(loan.mandateExecutions || {}) };
  for (const [key, row] of Object.entries(execs)) {
    if (!row) continue;
    if (row.date === date && Number(row.sequence) !== seq) delete execs[key];
  }
  loan.mandateExecutions = execs;
  return {
    sequence: seq,
    executionDate: date,
    message: `Execution sequence set to ${seq} for ${formatSheetDate(date)}.`,
  };
}

const AUTO_DEBIT_WINDOWS = [
  { id: "predebit-0705", start: "07:05", end: "08:05", once: true, targets: [], notifyOnly: true },
  { id: "morning", start: "08:10", end: "10:10", once: true, targets: ["blank"], notifyNext: true },
  { id: "midday", start: "13:15", end: "14:00", once: true, targets: ["failed"], notifyNext: true },
  { id: "evening", start: "16:00", end: "16:30", once: true, targets: ["failed"], notifyNext: true },
  { id: "night", start: "22:30", end: "23:30", once: false, gapMs: 8 * 60 * 1000, targets: ["failed", "blank"], notifyNext: true },
];

function hmToMinutes(hm) {
  const [hour, minute] = String(hm).split(":").map(Number);
  return hour * 60 + minute;
}

export function activeAutoDebitWindow(now = new Date()) {
  const minutes = istMinutes(now);
  return AUTO_DEBIT_WINDOWS.find((row) => minutes >= hmToMinutes(row.start) && minutes <= hmToMinutes(row.end)) || null;
}

function autoSlot(loan, date) {
  loan.mandateAuto = loan.mandateAuto && typeof loan.mandateAuto === "object" ? loan.mandateAuto : {};
  if (!loan.mandateAuto[date] || typeof loan.mandateAuto[date] !== "object") {
    loan.mandateAuto[date] = { waves: {}, lastNightHit: "" };
  }
  return loan.mandateAuto[date];
}

function executionKind(execution) {
  const status = String(execution?.status || "").toLowerCase();
  if (/success|complete/.test(status)) return "success";
  if (/fail|reject/.test(status)) return "failed";
  if (execution?.id || /pending|initiat/.test(status)) return "pending";
  return "blank";
}

export async function ensureNextDebitNotification(state, loan, notifyFn) {
  return notifyNextDebit(state, loan, notifyFn);
}

async function notifyTomorrowDebit(state, loan, notifyFn) {
  const debitDate = addDays(businessTodayISO(), 1);
  const due = loanInstallments(state, loan.id)
    .filter((row) => row.status !== "Paid" && row.dueDate === debitDate)
    .sort((a, b) => a.n - b.n)[0];
  if (!due) return { notified: false, skip: true, date: debitDate };
  const already = notifyOnDate(loan, debitDate);
  if (already?.id && !already.external) {
    return { notified: false, already: true, sequence: already.sequence, date: debitDate };
  }
  const sequence = nextMandateSequence(state, loan, debitDate);
  const amount = installmentBalance(due) || num(loan.mandateEmi) || mandateTerms(loan).emi;
  if (!(amount > 0)) return { notified: false, skip: true, date: debitDate };
  const sent = await preDebitNotifyForLoan(state, loan, {
    amountRupees: amount,
    sequence,
    executionDate: debitDate,
  }, {
    notify: notifyFn,
    recordTrace: true,
    minLeadDays: 1,
    maxLeadDays: 1,
    lockSequence: true,
    exactDate: true,
  });
  const sentDate = sent.notification?.date || "";
  if (sentDate !== debitDate) return { notified: false, skip: true, date: debitDate };
  const duplicate = /already sent/i.test(sent.message || "");
  return {
    notified: !duplicate,
    already: duplicate,
    sequence: sent.notification?.sequence || sequence,
    date: debitDate,
  };
}

async function notifyNextDebit(state, loan, notifyFn) {
  return notifyTomorrowDebit(state, loan, notifyFn);
}

export function mandateAutoSubmitEnabled() {
  return false;
}

export async function processMandateScheduledDebits(state, notifyFn, now = new Date()) {
  if (!mandateAutoSubmitEnabled()) return { executed: 0, notified: 0, window: "" };
  if (!setuConfigured() && !setuMock()) return { executed: 0, notified: 0, window: "" };
  const window = activeAutoDebitWindow(now);
  if (!window) return { executed: 0, notified: 0, window: "" };
  const today = businessTodayISO();
  const bankId = (state.heads || []).find((head) => head.code === "BANK" || head.book === "Bank")?.id || "";
  let executed = 0;
  let notified = 0;
  if (window.notifyOnly) {
    for (const loan of state.loans || []) {
      if (normalizeMandateStatus(loan.mandateStatus) !== "Active" || !loan.setuMandateId) continue;
      const slot = autoSlot(loan, today);
      if (slot.waves[window.id]) continue;
      try {
        const next = await notifyTomorrowDebit(state, loan, notifyFn);
        if (next.notified) notified += 1;
        if (next.notified || next.already || next.skip) slot.waves[window.id] = true;
      } catch {
        /* retry this loan on the next minute inside the 7:05 window */
      }
    }
    return { executed: 0, notified, window: window.id };
  }
  for (const loan of state.loans || []) {
    if (normalizeMandateStatus(loan.mandateStatus) !== "Active" || !loan.setuMandateId) continue;
    const slot = autoSlot(loan, today);
    if (window.once && slot.waves[window.id]) continue;
    if (!window.once && slot.lastNightHit && Date.now() - Date.parse(slot.lastNightHit) < (window.gapMs || 8 * 60 * 1000)) continue;

    const note = openNotifiedSequence(state, loan, today);
    if (note) {
      const execKey = executionStorageKey(loan.setuMandateId, note.sequence, today);
      let existing = loan.mandateExecutions?.[execKey];
      let kind = executionKind(existing);
      if (kind === "pending") {
        try {
          await refreshMandateExecution(state, loan, { id: "system" }, {
            sequence: note.sequence,
            executionDate: today,
            headId: bankId,
          }, notifyFn);
          existing = loan.mandateExecutions?.[execKey];
          kind = executionKind(existing);
        } catch {
          kind = executionKind(existing);
        }
      }
      if (kind !== "success" && window.targets.includes(kind)) {
        let debitOk = false;
        try {
          await executeMandateForLoan(state, loan, { id: "system" }, {
            amountRupees: note.amountRupees || mandateTerms(loan).emi,
            sequence: note.sequence,
            executionDate: today,
            remark: `AutoPay ${window.id} ${loan.loanNo} seq ${note.sequence}`,
            headId: bankId,
          }, { notify: notifyFn, recordTrace: true, forceRetry: kind === "failed" });
          debitOk = true;
          executed += 1;
        } catch {
          /* continue other loans */
        }
        if (debitOk && window.notifyNext) {
          try {
            const next = await notifyNextDebit(state, loan, notifyFn);
            if (next.notified) notified += 1;
          } catch { /* next-day notify retried on the next tick */ }
        }
      }
    }

    if (window.notifyNext) {
      const collectedToday = Object.values(loan.mandateExecutions || {}).some(
        (row) => row.date === today && executionSucceeded(row),
      );
      if (collectedToday) {
        try {
          const next = await notifyNextDebit(state, loan, notifyFn);
          if (next.notified) notified += 1;
        } catch { /* next tick */ }
      }
    }

    if (window.once) slot.waves[window.id] = true;
    else slot.lastNightHit = new Date().toISOString();
  }
  return { executed, notified, window: window.id };
}

function branchIdByName(state, name) {
  const needle = String(name || "").replace(/_/g, " ").trim().toUpperCase();
  if (!needle) return "";
  const hit = (state.branches || []).find((row) => String(row.name || "").trim().toUpperCase() === needle);
  return hit?.id || "";
}

function fillText(target, key, value, max) {
  const next = str(value, max);
  if (next) target[key] = next;
}

export function prdLoanId(value) {
  const text = String(value || "").trim().toUpperCase();
  const digits = text.replace(/\D/g, "");
  if (!digits) return "";
  if (/^PRD\d+$/.test(text)) return `PRD${digits.padStart(Math.max(6, digits.length), "0")}`;
  return `PRD${digits.padStart(6, "0")}`;
}

export function restoreLegacyLoanNo(loan, source) {
  if (!loan) return loan;
  const prd = prdLoanId(source || loan.legacyLoanNo || loan.loanNo);
  if (!prd) return loan;
  loan.legacyLoanNo = prd;
  const current = String(loan.loanNo || "").toUpperCase();
  if (!current || current === prd) {
    loan.loanNo = prd;
    return loan;
  }
  const sameDigits = current.replace(/\D/g, "").replace(/^0+/, "") === prd.replace(/\D/g, "").replace(/^0+/, "");
  if (/^LN/i.test(current) && sameDigits) loan.loanNo = prd;
  return loan;
}

export function restoreImportedLoanIds(state) {
  let restored = 0;
  for (const loan of state.loans || []) {
    if (!loan.legacyLoanNo && !loan.setuMandateId) continue;
    const before = loan.loanNo;
    restoreLegacyLoanNo(loan, loan.legacyLoanNo || loan.loanNo);
    if (loan.loanNo !== before) restored += 1;
  }
  return { restored, message: restored ? `Restored ${restored} legacy loan IDs to PRD` : "Legacy loan IDs already match old software" };
}

function oldestDate(...values) {
  return values.filter((value) => isDate(value)).sort()[0] || "";
}

function firstDueDate(state, loanId) {
  return (state.installments || [])
    .filter((row) => row.loanId === loanId && isDate(row.dueDate))
    .map((row) => row.dueDate)
    .sort()[0] || "";
}

function afterScheduleStart(iso, firstDue) {
  return !isDate(iso) || (Boolean(firstDue) && iso > firstDue);
}

function isImportedLoan(loan) {
  return Boolean(loan?.legacyLoanNo || loan?.legacyCardAt || loan?.setuMandateId)
    || /imported legacy/i.test(String(loan?.remarks || ""));
}

export function alignImportedLoanDates(state, loan, card = {}) {
  if (!loan) return loan;
  const firstDue = firstDueDate(state, loan.id);
  let disburse = isDate(card.disburseDate) ? card.disburseDate : "";
  let start = isDate(card.startDate) ? card.startDate : "";
  if (!disburse && isDate(loan.disburseDate) && !afterScheduleStart(loan.disburseDate, firstDue)) disburse = loan.disburseDate;
  if (!start && isDate(loan.startDate) && !afterScheduleStart(loan.startDate, firstDue)) start = loan.startDate;
  if (firstDue && disburse && disburse > firstDue) disburse = "";
  if (firstDue && start && start > firstDue) start = "";
  if (!start && firstDue) start = firstDue;
  if (!disburse && start) disburse = start;
  if (isDate(disburse)) loan.disburseDate = disburse;
  if (isDate(start)) loan.startDate = start;
  const registered = oldestDate(disburse, start, firstDue);
  if (isDate(registered)) loan.createdOn = registered;
  const voucher = loan.voucherId ? (state.vouchers || []).find((row) => row.id === loan.voucherId) : null;
  if (voucher && isDate(loan.disburseDate)) voucher.date = loan.disburseDate;
  const customer = (state.customers || []).find((row) => row.id === loan.customerId);
  if (customer && isDate(registered) && (!isDate(customer.createdOn) || customer.createdOn > registered)) {
    customer.createdOn = registered;
  }
  return loan;
}

function rewriteStampedImportedRecoveries(state) {
  const imported = (state.collections || []).filter((row) => /Imported loan card/i.test(String(row.remarks || "")));
  const counts = {};
  for (const row of imported) counts[row.date] = (counts[row.date] || 0) + 1;
  const stamps = new Set(Object.entries(counts).filter(([, count]) => count >= 15).map(([date]) => date));
  let recoveries = 0;
  for (const row of imported) {
    if (!stamps.has(row.date)) continue;
    const instId = row.allocation?.inst?.[0]?.id;
    const inst = (state.installments || []).find((item) => item.id === instId);
    if (!inst || !isDate(inst.dueDate) || inst.dueDate === row.date) continue;
    row.date = inst.dueDate;
    const voucher = (state.vouchers || []).find((item) => item.id === row.voucherId);
    if (voucher) voucher.date = inst.dueDate;
    recoveries += 1;
  }
  return recoveries;
}

export function restoreImportedLoanDates(state) {
  let loans = 0;
  for (const loan of state.loans || []) {
    if (!isImportedLoan(loan)) continue;
    const before = `${loan.createdOn}|${loan.disburseDate}|${loan.startDate}`;
    alignImportedLoanDates(state, loan);
    if (`${loan.createdOn}|${loan.disburseDate}|${loan.startDate}` !== before) loans += 1;
  }
  const recoveries = rewriteStampedImportedRecoveries(state);
  return {
    loans,
    recoveries,
    message: `Restored original dates on ${loans} imported loans${recoveries ? ` and ${recoveries} recoveries` : ""}`,
  };
}

function parseStaffLabel(raw) {
  const text = str(raw, 80);
  if (!text) return null;
  const parts = text.split("/").map((part) => part.trim()).filter(Boolean);
  if (parts.length >= 2) {
    return { code: str(parts[0], 20).toUpperCase(), name: str(parts.slice(1).join(" / "), 80) };
  }
  return { code: "", name: text };
}

function upsertImportedEmployee(state, raw, branchId) {
  const parsed = parseStaffLabel(raw);
  if (!parsed?.name) return "";
  const code = parsed.code;
  let employee = code
    ? state.employees.find((row) => String(row.code || "").toUpperCase() === code)
    : null;
  if (!employee) {
    employee = state.employees.find((row) => String(row.name || "").toLowerCase() === parsed.name.toLowerCase());
  }
  if (!employee) {
    const designationId = state.designations.find((row) => /collect/i.test(row.name))?.id
      || state.designations[0]?.id
      || "";
    employee = {
      id: nid("e"),
      code: code || `ST${String((state.employees || []).length + 1).padStart(4, "0")}`,
      name: parsed.name,
      branchId: branchId || state.branches[0]?.id || "",
      designationId,
      mobile: "",
      basic: 0,
      hra: 0,
      collector: true,
      collectorApproved: true,
      father: "",
      gender: "",
      dob: "",
      address: "",
      doj: "",
      bankAccount: "",
      status: "Active",
      introducerName: "",
      introducerCode: "",
    };
    state.employees.push(employee);
  }
  return employee.id;
}

export function remainingCardSummary(state) {
  const loans = (state.loans || []).filter((row) => row.setuMandateId);
  const missingCards = loans.filter((row) => !row.legacyCardAt).map((row) => row.loanNo);
  const mismatchedCards = loans
    .filter((row) => row.legacyCardAt && row.legacyCardMatched === false)
    .map((row) => ({
      loanNo: row.loanNo,
      paid: row.legacyPaidAmount,
      expected: row.legacyExpectedPaid,
    }));
  return {
    mandateLoans: loans.length,
    withCards: loans.length - missingCards.length,
    missingCards,
    mismatchedCards,
  };
}

function matchLoansForCard(state, card) {
  const digits = String(card.loanNo || "").replace(/\D/g, "").replace(/^0+/, "") || String(card.loanNo || "").replace(/\D/g, "");
  if (!digits) return [];
  return state.loans.filter((row) => {
    const legacy = String(row.legacyLoanNo || "").replace(/\D/g, "").replace(/^0+/, "");
    const no = String(row.loanNo || "").replace(/\D/g, "").replace(/^0+/, "");
    return legacy === digits || no === digits;
  });
}

function ensureLoanFromLegacyCard(state, card) {
  const loanNo = prdLoanId(card.loanNo) || String(card.loanNo || "").toUpperCase();
  const code = str(card.memberCode, 20);
  const branchId = branchIdByName(state, card.branchName) || state.branches[0]?.id || "";
  if (!branchId) throw httpError(500, "No branch configured for loan card import");
  const plan = state.plans[0];
  if (!plan) throw httpError(500, "No loan plan configured");
  let customer = code
    ? state.customers.find((row) => String(row.code || "").toUpperCase() === code.toUpperCase())
    : null;
  if (!customer) {
    customer = {
      id: nid("c"),
      code: code || `M${String(card.loanNo || "").replace(/\D/g, "")}`,
      name: str(card.name, 80) || loanNo,
      mobile: str(card.mobile, 10),
      aadhaar: String(card.aadhaar || "").replace(/\D/g, "").slice(0, 12),
      pan: str(card.pan, 10).toUpperCase(),
      gender: str(card.gender, 10) || "Male",
      branchId,
      createdOn: card.disburseDate || card.startDate || todayISO(),
      stateCode: /uttar pradesh/i.test(card.state || "") ? "UP" : "",
      districtCode: str(card.district, 40),
      city: str(card.district, 60),
      address: str(card.address, 200),
      pin: str(card.pin, 6),
      guardian: str(card.guardian, 80),
      nominee: str(card.nominee, 80),
      nomineeRelation: str(card.nomineeRelation, 40),
      nomineeAge: str(card.nomineeAge, 10),
      dob: isDate(card.dob) ? card.dob : "",
    };
    if (customer.aadhaar) customer.aadhaarLast4 = customer.aadhaar.slice(-4);
    state.customers.push(customer);
  }
  const tenure = Math.round(num(card.installmentCount) || (card.schedule || []).length || 12);
  const amount = num(card.amount) || 0;
  const loan = {
    id: nid("l"),
    customerId: customer.id,
    branchId,
    employeeId: "",
    center: str(card.center, 80),
    purpose: "Business",
    amount,
    tenure,
    createdOn: card.disburseDate || card.startDate || todayISO(),
    clientType: "Individual",
    applicationNo: str(card.applicationNo, 20) || `APP${String(loanNo).replace(/\D/g, "")}`,
    loanNo,
    legacyLoanNo: loanNo,
    status: "Approved",
    rate: plan.annualRate,
    interestAmount: card.totalLoan > 0 && amount > 0 ? num(card.totalLoan) - amount : null,
    method: plan.interestMethod,
    frequency: /daily/i.test(card.recoveryMode || card.plan || "") ? "Daily"
      : /week/i.test(card.recoveryMode || card.plan || "") ? "Weekly"
      : "Monthly",
    planId: plan.id,
    planName: str(card.plan, 80) || plan.name,
    loanTypeId: plan.loanTypeId,
    loanProduct: "BUSINESS",
    processingPct: num(plan.processingPct),
    gstPct: num(plan.gstPct),
    documentPct: num(plan.documentPct),
    legal: num(plan.legal),
    insurance: num(plan.insurance),
    collectionPct: num(plan.collectionPct),
    charges: {},
    graceDays: num(plan.graceDays),
    latePct: num(plan.latePct),
    lateUnder: plan.lateUnder,
    lateOver: plan.lateOver,
    foreclosePct: num(plan.foreclosePct),
    docs: { photo: "Uploaded", aadhaarFront: "Uploaded", aadhaarBack: "Uploaded" },
    documentNames: {},
    documentAttachments: {},
    docsReady: true,
    advance: 0,
    fee: null,
    net: num(card.disbursed) || 0,
    voucherId: "",
    disburseDate: isDate(card.disburseDate) ? card.disburseDate : "",
    disburseHeadId: "",
    startDate: isDate(card.startDate) ? card.startDate : (isDate(card.disburseDate) ? card.disburseDate : todayISO()),
    mandateNo: str(card.mandateId, 120),
    mandateBank: "",
    mandateStatus: "",
    setuMandateId: "",
    mandateUmn: "",
    mandateIntentUrl: "",
    mandateMaxAmount: 0,
    mandateMerchantRef: "",
    mandateVerifyRefunded: false,
    mandateVerifyPaymentId: "",
    mandateRefundId: "",
    mandateError: "",
    mandateReminders: [],
    mandateApiTraces: [],
    mandateAutoDebit: false,
    coName: "",
    coMobile: "",
    guarantor: card.guarantor?.name || "",
    guarantorMobile: card.guarantor?.mobile || "",
    guarantors: [],
    business: {},
    roundEmi: num(card.emi) || null,
    bounceType: "",
    bounceAmount: 0,
    remarks: `Imported loan card ${loanNo}`,
  };
  loan._createdFromCard = true;
  state.loans.push(loan);
  return loan;
}

function compactLegacyCard(card) {
  const schedule = Array.isArray(card.schedule) ? card.schedule.map((row) => ({
    n: row.n,
    dueDate: row.dueDate,
    dueText: row.dueText || "",
    nextDate: row.nextDate || "",
    nextText: row.nextText || "",
    principal: num(row.principal),
    interest: num(row.interest),
    total: num(row.total),
    paid: num(row.paid),
    arrear: num(row.arrear),
    paidOn: row.paidOn || "",
    paidOnText: row.paidOnText || "",
    finalTotal: num(row.finalTotal),
    late: num(row.late),
    status: String(row.status || ""),
    remark: row.remark || "",
  })) : [];
  const payments = Array.isArray(card.payments) ? card.payments.map((row) => ({
    n: row.n,
    branch: row.branch || "",
    date: row.date || "",
    dateText: row.dateText || "",
    amount: num(row.amount),
  })) : [];
  const { schedule: _s, payments: _p, ...profile } = card;
  return { ...profile, schedule, payments };
}

export function applyLegacyLoanCard(state, user, card) {
  if (!card?.loanNo) throw httpError(400, "Loan card payload is empty");
  let matches = matchLoansForCard(state, card);
  if (!matches.length) matches = [ensureLoanFromLegacyCard(state, card)];
  const loan = matches.find((row) => String(row.loanNo || "").includes(String(card.loanNo).replace(/\D/g, "")))
    || matches.at(-1)
    || matches[0];
  if (!loan) throw httpError(404, `Loan ${card.loanNo} is not imported on ndfa`);
  const customer = state.customers.find((row) => row.id === loan.customerId);
  if (!customer) throw httpError(404, "Customer missing for this loan");

  fillText(customer, "code", card.memberCode, 20);
  fillText(customer, "name", card.name, 80);
  fillText(customer, "guardian", card.guardian, 80);
  if (card.gender) customer.gender = card.gender;
  if (isDate(card.dob)) customer.dob = card.dob;
  fillText(customer, "mobile", card.mobile, 10);
  if (card.aadhaar) {
    customer.aadhaar = String(card.aadhaar).replace(/\D/g, "").slice(0, 12);
    customer.aadhaarLast4 = customer.aadhaar.slice(-4);
  }
  fillText(customer, "pan", card.pan, 10);
  fillText(customer, "address", card.address, 200);
  fillText(customer, "city", card.district, 60);
  fillText(customer, "districtCode", card.district, 40);
  if (card.pin) customer.pin = String(card.pin).slice(0, 6);
  if (/uttar pradesh/i.test(card.state || "")) customer.stateCode = "UP";
  fillText(customer, "nominee", card.nominee, 80);
  fillText(customer, "nomineeRelation", card.nomineeRelation, 40);
  fillText(customer, "nomineeAge", card.nomineeAge, 10);

  const branchId = branchIdByName(state, card.branchName);
  if (branchId) customer.branchId = branchId;
  let last = null;
  for (const loan of matches) {
  if (branchId) loan.branchId = branchId;
  fillText(loan, "center", card.center, 80);
  fillText(loan, "applicationNo", card.applicationNo, 20);
  fillText(loan, "planName", card.plan, 80);
  restoreLegacyLoanNo(loan, card.loanNo || loan.legacyLoanNo);
  fillText(loan, "collectorName", card.collector, 80);
  fillText(loan, "employeeName", card.employee, 80);
  const collectorId = upsertImportedEmployee(state, card.collector, branchId || loan.branchId);
  const employeeId = upsertImportedEmployee(state, card.employee, branchId || loan.branchId);
  if (employeeId) loan.employeeId = employeeId;
  if (collectorId) loan.collectorId = collectorId;
  if (/daily/i.test(card.recoveryMode || "")) loan.frequency = "Daily";
  else if (/week/i.test(card.recoveryMode || "")) loan.frequency = "Weekly";
  else if (/month/i.test(card.recoveryMode || "")) loan.frequency = "Monthly";
  if (card.amount > 0) loan.amount = num(card.amount);
  if (card.disbursed > 0) loan.net = num(card.disbursed);
  if (card.emi > 0) {
    loan.mandateEmi = num(card.emi);
    loan.roundEmi = num(card.emi);
  }
  if (card.totalLoan > 0 && card.amount > 0) loan.interestAmount = num(card.totalLoan) - num(card.amount);
  if (isDate(card.disburseDate)) loan.disburseDate = card.disburseDate;
  if (isDate(card.startDate)) loan.startDate = card.startDate;
  if (card.mandateId && !loan.setuMandateId) loan.setuMandateId = card.mandateId;
  if (card.mandateId) loan.mandateNo = card.mandateId;
  loan.guarantors = [{
    name: card.guarantor?.name || "",
    relation: card.guarantor?.relation || "",
    mobile: card.guarantor?.mobile || "",
    aadhaar: card.guarantor?.aadhaar || "",
    address: card.guarantor?.address || "",
  }];
  loan.guarantor = card.guarantor?.name || "";
  loan.guarantorMobile = card.guarantor?.mobile || "";

  const schedule = Array.isArray(card.schedule) ? card.schedule.filter((row) => isDate(row.dueDate)) : [];
  const skipped = [];
  const snapshotOnly = Boolean(card.snapshotOnly) || (Boolean(loan.legacyCardAt) && card.force !== true);
  if (!snapshotOnly && schedule.length && card.bookRecoveries === true) {
    replaceImportedLoanSchedule(state, loan, schedule);
    const paidRows = schedule.filter((row) => num(row.paid) > 0).sort((a, b) => a.n - b.n);
    for (const row of paidRows) {
      const inst = state.installments.find((item) => item.loanId === loan.id && item.n === row.n);
      if (!inst) {
        skipped.push({ n: row.n, amount: num(row.paid), error: "Installment missing after schedule copy" });
        continue;
      }
      try {
        recordImportedRecovery(state, {
          loanId: loan.id,
          date: isDate(row.paidOn) ? row.paidOn : row.dueDate,
          amount: num(row.paid),
          mode: "Bank",
          installmentId: inst.id,
          remarks: `Imported loan card ${card.loanNo} #${row.n}`,
          by: user?.id || "import",
        });
      } catch (error) {
        skipped.push({ n: row.n, amount: num(row.paid), error: error.message || "Recovery failed" });
      }
    }
  } else if (!snapshotOnly && schedule.length) {
    replaceImportedLoanSchedule(state, loan, schedule);
    for (const row of schedule) {
      const inst = state.installments.find((item) => item.loanId === loan.id && item.n === row.n);
      if (!inst) continue;
      const paid = num(row.paid);
      const total = num(row.total) || num(inst.total);
      if (paid <= 0) continue;
      if (paid + 0.009 >= total) {
        inst.paidPrincipal = inst.principal;
        inst.paidInterest = inst.interest;
        inst.paidCollection = num(inst.collection);
        inst.status = "Paid";
      } else {
        const interest = Math.min(inst.interest, paid);
        inst.paidInterest = interest;
        inst.paidPrincipal = Math.min(inst.principal, Math.round((paid - interest) * 100) / 100);
        inst.status = "Partial";
      }
    }
    const all = state.installments.filter((row) => row.loanId === loan.id);
    if (all.length && all.every((row) => row.status === "Paid")) loan.status = "Closed";
  }
  alignImportedLoanDates(state, loan, card);
  last = {
    loanId: loan.id,
    loanNo: loan.loanNo,
    legacyLoanNo: card.loanNo,
    paidCount: state.installments.filter((row) => row.loanId === loan.id && row.status === "Paid").length,
    partialCount: state.installments.filter((row) => row.loanId === loan.id && row.status === "Partial").length,
    dueCount: state.installments.filter((row) => row.loanId === loan.id && row.status === "Due").length,
    paidAmount: (state.collections || []).filter((row) => row.loanId === loan.id).reduce((sum, row) => sum + num(row.amount), 0),
    expectedPaid: num(card.totalPaid),
    expectedDue: num(card.totalDue),
    skipped,
  };
  last.matched = Math.abs(last.paidAmount - last.expectedPaid) < 1 && skipped.length === 0;
  last.created = Boolean(loan._createdFromCard);
  loan.legacyCard = compactLegacyCard(card);
  loan.legacyCardAt = todayISO();
  loan.legacyCardMatched = last.matched;
  loan.legacyPaidAmount = last.paidAmount;
  loan.legacyExpectedPaid = last.expectedPaid;
  if (/close/i.test(card.loanStatus || "")) loan.status = "Closed";
  if (isDate(card.closedDate)) loan.closedDate = card.closedDate;
  else if (isDate(card.lastDate)) loan.closedDate = card.lastDate;
  last.message = `Loan card copied for ${card.loanNo}: ${last.paidCount} paid, ${last.partialCount} partial, ${last.dueCount} due`;
  }
  return last;
}