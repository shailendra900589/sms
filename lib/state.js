import { mkdir, readFile, rename, rm, writeFile } from "fs/promises";
import path from "path";
import mysql from "mysql2/promise";
import { hashPassword } from "./auth.js";
import { buildSeed } from "./seed.js";
import { ARRAY_KEYS, normalizeState } from "./shape.js";

let memory = null;
let ready = null;
let chain = Promise.resolve();
let pool;

function directory() {
  return process.env.DATA_DIR || path.join(process.cwd(), "data");
}

function envValue(...keys) {
  for (const key of keys) {
    const value = process.env[key];
    if (value) return value;
  }
  return "";
}

function mysqlSettings() {
  let host = envValue("MYSQL_HOST", "DB_HOST");
  if (host === "localhost") host = "127.0.0.1";
  return {
    host,
    port: Number(envValue("MYSQL_PORT", "DB_PORT") || 3306),
    user: envValue("MYSQL_USER", "DB_USER"),
    password: envValue("MYSQL_PASSWORD", "DB_PASSWORD"),
    database: envValue("MYSQL_DATABASE", "DB_NAME"),
  };
}

function useMysql() {
  if (process.env.NDFA_MOCK_MODE === "1") return false;
  const settings = mysqlSettings();
  return Boolean(settings.host && settings.database);
}

function db() {
  if (!useMysql()) return null;
  if (!pool) {
    const settings = mysqlSettings();
    pool = mysql.createPool({
      host: settings.host,
      port: settings.port,
      user: settings.user,
      password: settings.password,
      database: settings.database,
      waitForConnections: true,
      connectionLimit: 8,
    });
  }
  return pool;
}

async function ensureTable() {
  await db().query(`CREATE TABLE IF NOT EXISTS records (
    entity VARCHAR(40) NOT NULL,
    id VARCHAR(48) NOT NULL,
    data LONGTEXT NOT NULL,
    PRIMARY KEY (entity, id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
}

async function loadFile() {
  try {
    const raw = await readFile(path.join(directory(), "store.json"), "utf8");
    return normalizeState(JSON.parse(raw));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

async function loadMysql() {
  await ensureTable();
  const [rows] = await db().query("SELECT entity, id, data FROM records");
  if (!rows.length) return null;
  const state = normalizeState({});
  for (const row of rows) {
    const data = JSON.parse(row.data);
    if (row.entity === "settings") state.settings[row.id] = data;
    else if (Array.isArray(state[row.entity])) state[row.entity].push(data);
  }
  return normalizeState(state);
}

async function persistFile(state) {
  const dir = directory();
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, "store.json");
  const tmp = `${file}.tmp`;
  await writeFile(tmp, JSON.stringify(state));
  await rm(file, { force: true });
  await rename(tmp, file);
}

async function persistMysql(state, touched, previous) {
  const conn = await db().getConnection();
  try {
    await conn.beginTransaction();
    for (const key of touched) {
      if (key === "settings") {
        await conn.query("DELETE FROM records WHERE entity=?", ["settings"]);
        const settingIds = Object.keys(state.settings || {}).filter((id) => id && String(id).length <= 48);
        for (const id of settingIds) {
          await conn.query("INSERT INTO records (entity, id, data) VALUES (?,?,?)", ["settings", id, JSON.stringify(state.settings[id] ?? {})]);
        }
      } else if (Array.isArray(state[key])) {
        const prev = Array.isArray(previous?.[key]) ? previous[key] : null;
        if (!prev) {
          await conn.query("DELETE FROM records WHERE entity=?", [key]);
          const list = state[key];
          for (let index = 0; index < list.length; index += 80) {
            const part = list.slice(index, index + 80);
            if (!part.length) continue;
            const marks = part.map(() => "(?,?,?)").join(",");
            const params = [];
            for (const row of part) params.push(key, String(row.id), JSON.stringify(row));
            await conn.query(`INSERT INTO records (entity, id, data) VALUES ${marks}`, params);
          }
          continue;
        }
        const prevJson = new Map(prev.map((row) => [String(row.id), JSON.stringify(row)]));
        const nextIds = new Set();
        const changed = [];
        for (const row of state[key]) {
          const id = String(row.id);
          nextIds.add(id);
          const json = JSON.stringify(row);
          if (prevJson.get(id) !== json) changed.push({ id, json });
        }
        const removed = [...prevJson.keys()].filter((id) => !nextIds.has(id));
        for (let index = 0; index < removed.length; index += 200) {
          const part = removed.slice(index, index + 200);
          if (!part.length) continue;
          await conn.query(`DELETE FROM records WHERE entity=? AND id IN (${part.map(() => "?").join(",")})`, [key, ...part]);
        }
        for (let index = 0; index < changed.length; index += 40) {
          const part = changed.slice(index, index + 40);
          if (!part.length) continue;
          const marks = part.map(() => "(?,?,?)").join(",");
          const params = [];
          for (const row of part) params.push(key, row.id, row.json);
          await conn.query(`INSERT INTO records (entity, id, data) VALUES ${marks} ON DUPLICATE KEY UPDATE data=VALUES(data)`, params);
        }
      }
    }
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

async function persist(state, touched, previous) {
  if (useMysql()) await persistMysql(state, touched, previous);
  else await persistFile(state);
}

async function doInit() {
  const existing = useMysql() ? await loadMysql() : await loadFile();
  if (existing?.users?.length) {
    memory = normalizeState(existing);
    const touched = [];
    if (memory.settings?.company?.address === "Head Office, Gorakhpur, Uttar Pradesh") {
      memory.settings.company.address = "Demo Office";
      memory.settings.company.phone = "";
      touched.push("settings");
    }
    if (touched.length) await persist(memory, touched);
    return;
  }
  const seeded = buildSeed({
    adminHash: await hashPassword(process.env.ADMIN_PASSWORD || "Admin@123"),
    staffHash: await hashPassword(process.env.COLLECTOR_PASSWORD || "Collector@123"),
  });
  await persist(seeded, Object.keys(seeded));
  memory = seeded;
}

function init() {
  if (!ready) ready = doInit().catch((error) => { ready = null; throw error; });
  return ready;
}

export function storageMode() {
  return useMysql() ? "mysql" : "file";
}

export function databaseEnabled() {
  return useMysql();
}

export async function recordsDb() {
  if (!useMysql()) return null;
  await ensureTable();
  return db();
}

export async function readState() {
  await init();
  return structuredClone(memory);
}

/** Live books without cloning. Callers must not mutate the returned object. */
export async function peekState() {
  await init();
  return memory;
}

export function update(mutator) {
  const job = chain.then(async () => {
    await init();
    const previous = memory;
    const draft = structuredClone(memory);
    const result = await mutator(draft);
    const touched = ["settings", ...ARRAY_KEYS].filter((key) => JSON.stringify(draft[key]) !== JSON.stringify(previous[key]));
    if (touched.length) await persist(draft, touched, previous);
    memory = draft;
    return result;
  });
  chain = job.then(() => {}, () => {});
  return job;
}
