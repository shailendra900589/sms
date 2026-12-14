import { assertLoginAllowed, checkPassword, clearCookie, cookieHeader, readCookie, readSession, registerFailure, registerSuccess, signSession } from "../../../lib/auth.js";
import { bootstrap, getDashboard, getScreen, postScreen } from "../../../lib/actions.js";
import { update } from "../../../lib/state.js";
import { can, httpError, inScope } from "../../../lib/guard.js";
import { revokeLoanMandate, syncLoanMandate } from "../../../lib/mandateService.js";
import { listDistricts, listPostOffices } from "../../../lib/places.js";
import { peekState, storageMode } from "../../../lib/state.js";
import { reportExport } from "../../../lib/reportExports.js";
import { bumpResponseCache, readResponseCache, responseCacheGeneration, writeResponseCache } from "../../../lib/responseCache.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(data, status = 200, headers = {}) {
  return Response.json(data, { status, headers });
}

function fail(error) {
  const status = error.status || 500;
  if (status >= 500) console.error(error);
  const message = status >= 500 && process.env.NODE_ENV === "production" ? "Something went wrong" : error.message || "Something went wrong";
  return json({ ok: false, message }, status);
}

function sameOrigin(req) {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.get("host");
  } catch {
    return false;
  }
}

async function currentUser(req) {
  const session = readSession(readCookie(req));
  if (!session) return null;
  const state = await peekState();
  return state.users.find((row) => row.id === session.uid && row.active) || null;
}

async function readBody(req) {
  const length = Number(req.headers.get("content-length") || 0);
  const maxBody = 2_500_000;
  if (length > maxBody) throw httpError(413, "Request is too large");
  const text = await req.text();
  if (text.length > maxBody) throw httpError(413, "Request is too large");
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw httpError(400, "Invalid JSON");
  }
}

async function pathOf(ctx) {
  const params = await ctx.params;
  return (params.path || []).join("/");
}

export async function GET(req, ctx) {
  try {
    const path = await pathOf(ctx);
    if (path === "health") return json({ ok: true, mode: storageMode() });
    const user = await currentUser(req);
    if (!user) return json({ ok: false, message: "Please sign in" }, 401);
    const query = Object.fromEntries(new URL(req.url).searchParams.entries());
    if (path === "report-export") {
      if (user.group !== "Admin") throw httpError(403, "Access denied");
      const file = await reportExport(query.file);
      if (!file) throw httpError(404, "Report export unavailable");
      return new Response(file.bytes, {
        headers: {
          "Content-Type": file.file.endsWith(".xls") ? "application/vnd.ms-excel" : "application/msword",
          "Content-Disposition": file.disposition,
          "Cache-Control": "private, no-store",
        },
      });
    }
    if (path === "bootstrap") return json({ ok: true, ...(await bootstrap(user)) });
    if (path === "dashboard" || path === "screen") {
      if (path === "screen" && !query.slug) throw httpError(400, "Missing screen");
      const key = `${user.id}|${path}|${new URL(req.url).search}`;
      const hit = readResponseCache(key);
      if (hit) return json(hit);
      const seen = responseCacheGeneration();
      const body = path === "dashboard"
        ? { ok: true, ...(await getDashboard(user, query)) }
        : { ok: true, screen: await getScreen(user, query.slug, query) };
      writeResponseCache(key, body, seen);
      return json(body);
    }
    if (path === "places/districts") {
      const state = String(query.state || "").trim();
      if (!state) throw httpError(400, "Select a state");
      return json({ ok: true, rows: listDistricts(state) });
    }
    if (path === "places/post-offices") {
      const state = String(query.state || "").trim();
      const district = String(query.district || "").trim();
      if (!state || !district) throw httpError(400, "Select a state and district");
      const rows = await listPostOffices(district, state);
      return json({ ok: true, rows });
    }
    return json({ ok: false, message: "Not found" }, 404);
  } catch (error) {
    return fail(error);
  }
}

export async function POST(req, ctx) {
  try {
    if (!sameOrigin(req)) return json({ ok: false, message: "Blocked request" }, 403);
    const path = await pathOf(ctx);
    const body = await readBody(req);
    if (path === "auth/login") return login(req, body);
    if (path === "auth/logout") return json({ ok: true }, 200, { "Set-Cookie": clearCookie() });
    const user = await currentUser(req);
    if (!user) return json({ ok: false, message: "Please sign in" }, 401);
    if (path === "screen" || path === "dashboard") bumpResponseCache();
    if (path === "screen") {
      if (!body.slug) throw httpError(400, "Missing screen");
      return json({ ok: true, ...(await postScreen(user, body.slug, body)) });
    }
    if (path === "dashboard") {
      const revoke = body.action === "revoke-mandate";
      if (!revoke && body.action !== "sync-mandate") throw httpError(400, "Unknown action");
      if (!can(user, "dashboard", revoke ? "edit" : "view")) throw httpError(403, "You do not have permission for this action");
      const message = await update(async (state) => {
        const loan = state.loans.find((row) => row.id === body.loanId);
        if (!loan || !inScope(user, loan.branchId)) throw httpError(400, "Loan not found");
        const result = revoke
          ? await revokeLoanMandate(state, loan)
          : await syncLoanMandate(state, loan, { recordTrace: false });
        return result.revokePending ? "Revocation awaiting Setu confirmation" : `Mandate status: ${result.mandateStatus}`;
      });
      return json({ ok: true, message });
    }
    return json({ ok: false, message: "Not found" }, 404);
  } catch (error) {
    return fail(error);
  }
}

async function login(req, body) {
  const ip = (req.headers.get("x-forwarded-for") || "local").split(",")[0].trim();
  assertLoginAllowed(ip);
  const state = await peekState();
  const username = String(body.username || "").trim().toLowerCase();
  const account = state.users.find((row) => row.username.toLowerCase() === username && row.active);
  const ok = await checkPassword(String(body.password || ""), account?.passwordHash);
  if (!account || !ok) {
    registerFailure(ip);
    return json({ ok: false, message: "Invalid username or password" }, 401);
  }
  registerSuccess(ip);
  const token = signSession({ uid: account.id, exp: Date.now() + 8 * 60 * 60 * 1000 });
  return json({ ok: true, username: account.username }, 200, { "Set-Cookie": cookieHeader(token) });
}
