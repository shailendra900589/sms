export function round(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function todayISO(date = new Date()) {
  const z = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${z(date.getMonth() + 1)}-${z(date.getDate())}`;
}

/** Calendar today in India (IST), for server-side entry date checks vs browser dates. */
export function businessTodayISO() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

/** Clock in India as minutes from midnight (0–1439). */
export function istMinutes(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const hour = Number(parts.find((part) => part.type === "hour")?.value || 0);
  const minute = Number(parts.find((part) => part.type === "minute")?.value || 0);
  return hour * 60 + minute;
}

export function addMonths(iso, months) {
  const [y, m, d] = String(iso).split("-").map(Number);
  const base = new Date(y, m - 1 + months, 1);
  const last = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
  const day = Math.min(d, last);
  const z = (n) => String(n).padStart(2, "0");
  return `${base.getFullYear()}-${z(base.getMonth() + 1)}-${z(day)}`;
}

export function daysBetween(from, to) {
  const [ay, am, ad] = String(from).split("-").map(Number);
  const [by, bm, bd] = String(to).split("-").map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86400000);
}

export function prevDate(iso) {
  const [y, m, d] = String(iso).split("-").map(Number);
  const time = Date.UTC(y, m - 1, d) - 86400000;
  return new Date(time).toISOString().slice(0, 10);
}

export function addDays(iso, days) {
  const [y, m, d] = String(iso).split("-").map(Number);
  const time = Date.UTC(y, m - 1, d) + Number(days) * 86400000;
  return new Date(time).toISOString().slice(0, 10);
}

export function formatMoney(value) {
  return round(value).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function formatInt(value) {
  return Math.round(Number(value) || 0).toLocaleString("en-IN");
}

export function formatDate(iso) {
  if (!iso) return "";
  const [y, m, d] = String(iso).slice(0, 10).split("-");
  if (!d || !m || !y) return String(iso);
  return `${d}-${m}-${y}`;
}

export function formatSheetDate(iso) {
  const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  const [y, m, d] = String(iso).slice(0, 10).split("-");
  if (!d || !m || !y) return String(iso || "");
  return `${d}-${months[Number(m) - 1]}-${y}`;
}

export function formatStamp(date = new Date()) {
  const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  let h = date.getHours();
  const am = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  const min = String(date.getMinutes()).padStart(2, "0");
  return `${date.getDate()} ${months[date.getMonth()]} ${date.getFullYear()} ${h}:${min}${am}`;
}
