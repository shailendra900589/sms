import { createHmac, timingSafeEqual } from "crypto";
import { syncLoanMandate } from "./mandateService.js";
import { mandateFailureDetail, normalizeMandateStatus } from "./setuMandate.js";
import { update } from "./state.js";

function mandateIdFrom(payload) {
  return (
    payload.mandateId
    || payload.id
    || payload.resourceId
    || ""
  );
}

function findLoanForMandate(state, payload) {
  const mandateId = mandateIdFrom(payload);
  if (mandateId) return state.loans.find((row) => row.setuMandateId === mandateId) || null;
  const ref = String(payload.merchantReferenceId || payload.referenceId || "").trim();
  if (!ref) return null;
  return state.loans.find((row) => row.mandateMerchantRef === ref) || null;
}

export function verifySetuWebhookSignature(rawBody, signatureHeader) {
  const secret = process.env.SETU_WEBHOOK_SECRET;
  if (!secret) return true;
  const sig = String(signatureHeader || "").trim();
  if (!sig) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  try {
    const a = Buffer.from(sig, "utf8");
    const b = Buffer.from(expected, "utf8");
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return sig === expected;
  }
}

/** Apply a Setu UMAP notification and persist loan mandate state (no-op if no matching loan). */
export async function applySetuWebhookPayload(payload) {
  const eventType = String(payload?.eventType || "").toLowerCase();
  const statusToken = String(payload?.status || "").toLowerCase();
  if (eventType && !eventType.startsWith("mandate.") && !eventType.startsWith("mandate_operation.create.") && !eventType.startsWith("mandate_operation.revoke.")) {
    return { matched: false };
  }
  const live = eventType === "mandate_operation.create.success" || eventType.includes("live") || statusToken === "live" || statusToken.includes("live");
  const rejected = eventType.includes("rejected") || statusToken === "rejected" || eventType.includes("failed") || statusToken.includes("fail");
  const revoked = eventType.includes("revoked") || statusToken === "revoked";

  return update(async (state) => {
    const loan = findLoanForMandate(state, payload);
    if (!loan) return { matched: false };

    if (eventType.startsWith("mandate_operation.revoke.")) {
      loan.mandateRevokePending = eventType.endsWith(".initiated");
      if (eventType.endsWith(".success")) await syncLoanMandate(state, loan);
      return { matched: true, loanId: loan.id, status: loan.mandateStatus };
    }

    if (payload.umn) {
      const next = String(payload.umn).trim();
      const prev = String(loan.mandateUmn || "").trim();
      if (!prev) {
        loan.mandateUmn = next;
        if (next.includes("@")) loan.mandateNo = next;
      } else if (prev === next && next.includes("@")) {
        loan.mandateNo = next;
      }
    }
    if (live) {
      await syncLoanMandate(state, loan);
    } else if (rejected) {
      loan.mandateStatus = "Rejected";
      const fail = mandateFailureDetail(payload);
      loan.mandateError = fail.text || "Mandate rejected at UPI";
      loan.mandateFailureDetail = fail.reason;
    } else if (revoked) {
      loan.mandateStatus = "Revoked";
      loan.mandateRevokePending = false;
      loan.mandateRevokedAt = new Date().toISOString();
    } else if (eventType.includes("initiated") || eventType.includes("pending")) {
      loan.mandateStatus = normalizeMandateStatus(payload.status || "pending");
    } else if (payload.status) {
      loan.mandateStatus = normalizeMandateStatus(payload.status);
    }

    loan.mandateWebhookAt = new Date().toISOString();
    loan.mandateLastEvent = payload.eventType || payload.status || "unknown";
    return { matched: true, loanId: loan.id, status: loan.mandateStatus };
  });
}