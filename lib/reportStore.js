import { databaseEnabled, recordsDb } from "./state.js";

const ON_DATE = "onDate";
const ON_DATE_META = "onDateMeta";
const COLLECTION = "mandateSheet";

function chunks(list, size) {
  const parts = [];
  for (let index = 0; index < list.length; index += size) parts.push(list.slice(index, index + size));
  return parts;
}

async function writePairs(conn, entity, pairs) {
  for (const part of chunks(pairs, 4)) {
    const marks = part.map(() => "(?,?,?)").join(",");
    const params = [];
    for (const [id, data] of part) params.push(entity, String(id).slice(0, 48), JSON.stringify(data));
    await conn.query(
      `INSERT INTO records (entity, id, data) VALUES ${marks} ON DUPLICATE KEY UPDATE data=VALUES(data)`,
      params,
    );
  }
}

export function groupOnDateRows(rows) {
  const days = new Map();
  const blanks = new Map();
  for (const row of rows || []) {
    const day = row?.noticeDay || row?.executionDay || "";
    if (day) {
      const list = days.get(day) || [];
      list.push(row);
      days.set(day, list);
      continue;
    }
    const span = row?.sheetFrom || "";
    if (!span) continue;
    const key = `x-${span}`;
    const list = blanks.get(key) || [];
    list.push(row);
    blanks.set(key, list);
  }
  return { days, blanks };
}

export async function saveOnDateBook(book) {
  if (!databaseEnabled()) return { ok: false, reason: "no-database" };
  const pool = await recordsDb();
  const { days, blanks } = groupOnDateRows(book.rows);
  const pairs = [
    ...[...days.entries()],
    ...[...blanks.entries()],
  ];
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query("DELETE FROM records WHERE entity IN (?, ?)", [ON_DATE, ON_DATE_META]);
    await writePairs(conn, ON_DATE, pairs);
    await writePairs(conn, ON_DATE_META, [[
      "book",
      {
        from: book.from || "",
        to: book.to || "",
        copiedAt: book.copiedAt || new Date().toISOString(),
        customers: book.customers || [],
        branches: book.branches || [],
        notices: book.notices || [],
        executions: book.executions || [],
        days: days.size,
        rows: (book.rows || []).length,
      },
    ]]);
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
  return { ok: true, days: days.size, blanks: blanks.size, rows: (book.rows || []).length };
}

export async function upsertOnDateDays(rows, meta = {}) {
  if (!databaseEnabled()) return { ok: false };
  const pool = await recordsDb();
  const { days, blanks } = groupOnDateRows(rows);
  const pairs = [...days.entries(), ...blanks.entries()];
  if (!pairs.length) return { ok: true, days: 0 };
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await writePairs(conn, ON_DATE, pairs);
    if (meta.customers?.length || meta.branches?.length) {
      const [existing] = await conn.query("SELECT data FROM records WHERE entity=? AND id=?", [ON_DATE_META, "book"]);
      const current = existing[0] ? JSON.parse(existing[0].data) : {};
      await writePairs(conn, ON_DATE_META, [[
        "book",
        {
          ...current,
          customers: meta.customers?.length ? meta.customers : (current.customers || []),
          branches: meta.branches?.length ? meta.branches : (current.branches || []),
          notices: meta.notices?.length ? meta.notices : (current.notices || []),
          executions: meta.executions?.length ? meta.executions : (current.executions || []),
          to: meta.to || current.to || "",
        },
      ]]);
    }
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
  return { ok: true, days: days.size };
}

function parseList(rows) {
  return rows.map((row) => {
    const data = JSON.parse(row.data);
    return Array.isArray(data) ? data : [];
  }).flat();
}

export async function loadOnDateRange(from, to) {
  if (!databaseEnabled()) return null;
  const pool = await recordsDb();
  const [metaRows] = await pool.query("SELECT data FROM records WHERE entity=? AND id=?", [ON_DATE_META, "book"]);
  if (!metaRows.length) return null;
  const meta = JSON.parse(metaRows[0].data);
  const [dayRows] = await pool.query(
    "SELECT id, data FROM records WHERE entity=? AND id>=? AND id<=? AND id NOT LIKE 'x-%' ORDER BY id",
    [ON_DATE, from || "0000-00-00", to || "9999-99-99"],
  );
  const [blankRows] = await pool.query("SELECT id, data FROM records WHERE entity=? AND id LIKE 'x-%'", [ON_DATE]);
  const rows = parseList(dayRows);
  for (const blank of blankRows) {
    const list = JSON.parse(blank.data);
    if (!Array.isArray(list)) continue;
    for (const row of list) {
      if (!from || !to || !row.sheetFrom || !row.sheetTo) continue;
      if (from <= row.sheetFrom && to >= row.sheetTo) rows.push(row);
    }
  }
  return { ...meta, rows };
}

export async function saveCollectionSheet(pack) {
  if (!databaseEnabled()) return { ok: false, reason: "no-database" };
  const pool = await recordsDb();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await writePairs(conn, COLLECTION, [[
      "collection",
      {
        from: pack.from || "",
        to: pack.to || "",
        copiedAt: new Date().toISOString(),
        customers: pack.customers || [],
        branches: pack.branches || [],
        rows: pack.rows || [],
      },
    ]]);
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
  return { ok: true, rows: (pack.rows || []).length };
}

export async function recordsCount() {
  if (!databaseEnabled()) return null;
  const pool = await recordsDb();
  const [onDate] = await pool.query(
    "SELECT COUNT(*) AS days, COALESCE(SUM(JSON_LENGTH(data)), 0) AS sheetRows FROM records WHERE entity=? AND id NOT LIKE 'x-%'",
    [ON_DATE],
  );
  const [blanks] = await pool.query(
    "SELECT COUNT(*) AS blankKeys, COALESCE(SUM(JSON_LENGTH(data)), 0) AS sheetRows FROM records WHERE entity=? AND id LIKE 'x-%'",
    [ON_DATE],
  );
  const [collection] = await pool.query(
    "SELECT JSON_LENGTH(JSON_EXTRACT(data, '$.rows')) AS sheetRows FROM records WHERE entity=? AND id=?",
    [COLLECTION, "collection"],
  );
  return {
    onDateDays: Number(onDate[0]?.days || 0),
    onDateRows: Number(onDate[0]?.sheetRows || 0),
    blankKeys: Number(blanks[0]?.blankKeys || 0),
    blankRows: Number(blanks[0]?.sheetRows || 0),
    collectionRows: Number(collection[0]?.sheetRows || 0),
  };
}

export async function loadCollectionSheet() {
  if (!databaseEnabled()) return null;
  const pool = await recordsDb();
  const [rows] = await pool.query("SELECT data FROM records WHERE entity=? AND id=?", [COLLECTION, "collection"]);
  if (!rows.length) return null;
  const data = JSON.parse(rows[0].data);
  if (!Array.isArray(data.rows) || !data.rows.length) return null;
  return data;
}
