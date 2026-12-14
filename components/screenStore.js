import { api } from "./api";
import { todayISO } from "../lib/format";

const cache = new Map();
const inflight = new Map();
const tokens = new Map();
let session = 0;

export function screenUrl(slug, query = {}) {
  const params = new URLSearchParams({ slug });
  Object.entries(query).forEach(([key, value]) => { if (value) params.set(key, value); });
  return `/api/screen?${params.toString()}`;
}

export function dashboardUrl(date, branchId, part) {
  const params = new URLSearchParams({ date, part });
  if (branchId) params.set("branchId", branchId);
  return `/api/dashboard?${params.toString()}`;
}

export function clearScreenCache() {
  session += 1;
  cache.clear();
  inflight.clear();
  tokens.clear();
}

export function cachedJson(url) {
  return cache.get(url) || null;
}

export function forgetJson(url) {
  cache.delete(url);
  inflight.delete(url);
  tokens.set(url, (tokens.get(url) || 0) + 1);
}

export function loadJson(url) {
  const pending = inflight.get(url);
  if (pending) return pending;
  const mine = tokens.get(url) || 0;
  const seen = session;
  const job = api(url).then((data) => {
    if (seen === session && (tokens.get(url) || 0) === mine) cache.set(url, data);
    if (inflight.get(url) === job) inflight.delete(url);
    return data;
  }).catch((error) => {
    if (inflight.get(url) === job) inflight.delete(url);
    throw error;
  });
  inflight.set(url, job);
  return job;
}

function quietly(url) {
  loadJson(url).catch(() => {});
}

export function warmScreen(href) {
  if (href === "/") {
    const date = todayISO();
    for (const part of ["shell", "summary", "balances", "ops", "mandates"]) quietly(dashboardUrl(date, "", part));
    return;
  }
  const match = String(href || "").match(/^\/m\/([^/?#]+)/);
  if (!match) return;
  quietly(screenUrl(decodeURIComponent(match[1])));
}
