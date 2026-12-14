/** Setu UMAP mandate create defaults — production live vs UAT/OpenAPI samples. */

function envFlag(name, fallback = "") {
  const v = String(process.env[name] ?? fallback).trim().toLowerCase();
  return v;
}

/** production | uat */
export function setuMandateProfile() {
  const raw = envFlag("SETU_MANDATE_PROFILE", "production");
  return raw === "uat" ? "uat" : "production";
}

export function setuMandateUseMockHeader() {
  return process.env.SETU_UMAP_MOCK_HEADER === "1";
}

export function mandateCreationMode() {
  const mode = envFlag("SETU_MANDATE_CREATION_MODE", setuMandateProfile() === "uat" ? "qr" : "intent");
  return mode === "collect" ? "collect" : mode === "qr" ? "qr" : "intent";
}

export function mandateInitiationMode(creationMode) {
  const mode = creationMode || mandateCreationMode();
  if (mode === "collect") return "00";
  if (mode === "qr") return "01";
  return "04";
}

export function mandateAutoExecute() {
  if (process.env.SETU_MANDATE_AUTO_EXECUTE === "1") return true;
  if (process.env.SETU_MANDATE_AUTO_EXECUTE === "0") return false;
  return setuMandateProfile() !== "production";
}

export function mandateAutoPreNotify() {
  if (process.env.SETU_MANDATE_AUTO_PRE_NOTIFY === "1") return true;
  if (process.env.SETU_MANDATE_AUTO_PRE_NOTIFY === "0") return false;
  return setuMandateProfile() !== "production";
}

export function mandateExpireAfterMinutes() {
  return Number(process.env.SETU_MANDATE_EXPIRE_MINUTES) || 1440;
}