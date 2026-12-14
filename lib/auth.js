import { createHmac, randomBytes, scrypt, timingSafeEqual } from "crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import path from "path";
import { promisify } from "util";
import { httpError } from "./guard.js";

const scryptAsync = promisify(scrypt);
const failures = new Map();
let dummyHash;

function secretFile() {
  const dir = process.env.DATA_DIR || path.join(process.cwd(), "data");
  mkdirSync(dir, { recursive: true });
  return path.join(dir, "session.secret");
}

function secret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const file = secretFile();
  if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString("hex"));
  return readFileSync(file, "utf8").trim();
}

export async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const hash = (await scryptAsync(String(password), salt, 32)).toString("hex");
  return `${salt}:${hash}`;
}

export async function verifyPassword(password, stored) {
  const [salt, hash] = String(stored || "").split(":");
  if (!salt || !hash) return false;
  const next = (await scryptAsync(String(password), salt, 32)).toString("hex");
  const left = Buffer.from(hash, "hex");
  const right = Buffer.from(next, "hex");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

async function dummy() {
  if (!dummyHash) dummyHash = hashPassword("invalid-password");
  return dummyHash;
}

export async function checkPassword(password, stored) {
  return verifyPassword(password, stored || (await dummy()));
}

export function signSession(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const mac = createHmac("sha256", secret()).update(body).digest("base64url");
  return `${body}.${mac}`;
}

export function readSession(token) {
  if (!token || !token.includes(".")) return null;
  const [body, mac] = token.split(".");
  const expected = createHmac("sha256", secret()).update(body).digest("base64url");
  const left = Buffer.from(mac);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!payload?.uid || !payload?.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

export function cookieHeader(token) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `nd_session=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${60 * 60 * 8}${secure}`;
}

export function clearCookie() {
  return "nd_session=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0";
}

export function readCookie(req) {
  const raw = req.headers.get("cookie") || "";
  const part = raw.split(";").map((item) => item.trim()).find((item) => item.startsWith("nd_session="));
  return part ? decodeURIComponent(part.slice("nd_session=".length)) : "";
}

export function assertLoginAllowed(ip) {
  const row = failures.get(ip);
  if (row && row.n >= 8 && Date.now() - row.t < 10 * 60 * 1000) {
    throw httpError(429, "Too many sign-in attempts. Try again in a few minutes.");
  }
}

export function registerFailure(ip) {
  const row = failures.get(ip);
  if (!row || Date.now() - row.t > 10 * 60 * 1000) failures.set(ip, { n: 1, t: Date.now() });
  else failures.set(ip, { n: row.n + 1, t: row.t });
}

export function registerSuccess(ip) {
  failures.delete(ip);
}

export function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    group: user.group,
    branchId: user.branchId || "",
  };
}
