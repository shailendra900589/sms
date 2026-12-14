import { businessTodayISO, round } from "./format.js";

export function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? round(n) : 0;
}

export function str(value, max = 120) {
  return String(value ?? "").replace(/[<>]/g, "").trim().slice(0, max);
}

export function isDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

export function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

export function nid(prefix) {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function sum(list, pick) {
  return round((list || []).reduce((total, row) => total + Number(pick(row) || 0), 0));
}

export function can(user, slug, op = "view") {
  if (!user?.active) return false;
  if (slug === "change-password") return op !== "del";
  if (user.group === "Admin") return true;
  const keys = [slug];
  if (String(slug).startsWith("rpt-")) keys.push("reports");
  if (slug === "mandate-predebit-notify") keys.push("mandate-emi-debit", "subscription-notify");
  if (slug === "mandate-emi-debit") keys.push("subscription-execute");
  return keys.some((key) => {
    if (user.modules && Object.keys(user.modules).length) return Boolean(user.modules[key]?.[op]);
    const map = { view: "read", add: "add", edit: "update", del: "remove" };
    return Boolean(user.rights?.[map[op]]);
  });
}

export function branchScope(user) {
  if (!user || user.group === "Admin" || user.group === "Manager") return "";
  return user.branchId || "none";
}

export function inScope(user, branchId) {
  const scope = branchScope(user);
  return !scope || scope === branchId;
}

export function assertOpen(user, settings) {
  if (!user || user.group === "Admin") return;
  const timings = settings?.timings;
  if (!timings?.active) return;
  const toMin = (value) => {
    const [h, m] = String(value || "0:0").split(":").map(Number);
    return h * 60 + (m || 0);
  };
  const now = new Date();
  const minute = now.getHours() * 60 + now.getMinutes();
  if (minute < toMin(timings.timeIn) || minute > toMin(timings.timeOut)) {
    throw httpError(403, "Software is closed for entries at this time");
  }
}

export function assertEntryDate(user, state, date) {
  if (!isDate(date)) throw httpError(400, "Enter a valid date");
  const todayIso = businessTodayISO();
  if (date >= todayIso) return;
  if (user.group === "Admin") return;
  const rule = state.backDates.find((row) => row.userId === user.id);
  if (!rule?.enabled) throw httpError(403, "Back date entry is not enabled for this user");
  const [ay, am, ad] = date.split("-").map(Number);
  const [by, bm, bd] = todayIso.split("-").map(Number);
  const days = Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86400000);
  if (days > Number(rule.days || 0)) throw httpError(403, "Date is outside the allowed back-date days");
}

/** Loan wizard: registration and EMI start may be today or in the future; back-date rules only for past registration. */
export function assertLoanApplicationDates(user, state, registrationDate, startDate) {
  if (!isDate(registrationDate)) throw httpError(400, "Enter a valid date");
  if (startDate && !isDate(startDate)) throw httpError(400, "Enter a valid loan start date");
  assertEntryDate(user, state, registrationDate);
}

export function pct(value, label) {
  const n = num(value);
  if (n < 0 || n > 100) throw httpError(400, `${label} must be between 0 and 100`);
  return n;
}

export function lookup(list, id) {
  return (list || []).find((row) => row.id === id) || null;
}
