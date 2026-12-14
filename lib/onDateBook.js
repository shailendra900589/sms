import { readFile, stat } from "fs/promises";
import path from "path";

const FILE = path.join(process.cwd(), "data", "mandate-on-date-book.json");
let cache = { mtimeMs: 0, book: null };

function validDate(year, month, day) {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function isoDate(year, month, day) {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function resolveSheetDay(text, from, to) {
  const match = String(text || "").match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!match) return "";
  const first = Number(match[1]);
  const second = Number(match[2]);
  const year = Number(match[3]);
  const dayFirst = validDate(year, second, first) ? isoDate(year, second, first) : "";
  const monthFirst = validDate(year, first, second) ? isoDate(year, first, second) : "";
  const inDay = dayFirst && from && to && dayFirst >= from && dayFirst <= to;
  const inMonth = monthFirst && from && to && monthFirst >= from && monthFirst <= to;
  if (inDay && !inMonth) return dayFirst;
  if (inMonth && !inDay) return monthFirst;
  return dayFirst || monthFirst;
}

export function stampOnDateRow(row, from, to) {
  const noticeDay = resolveSheetDay(row.noticeDate, from, to);
  const executionDay = resolveSheetDay(row.executionDate, from, to);
  if (noticeDay) row.noticeDay = noticeDay;
  if (executionDay) row.executionDay = executionDay;
  if (!noticeDay && !executionDay && from && to) {
    row.sheetFrom = from;
    row.sheetTo = to;
  }
  return row;
}

export function onDateDay(row) {
  if (row?.noticeDay) return row.noticeDay;
  if (!row?.noticeDate && row?.executionDay) return row.executionDay;
  const text = String(row?.noticeDate || row?.executionDate || "");
  const match = text.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!match) return "";
  const day = match[1].padStart(2, "0");
  const month = match[2].padStart(2, "0");
  return `${match[3]}-${month}-${day}`;
}

export async function readOnDateBook() {
  try {
    const info = await stat(FILE);
    if (cache.book && cache.mtimeMs === info.mtimeMs) return cache.book;
    const book = JSON.parse(await readFile(FILE, "utf8"));
    cache = { mtimeMs: info.mtimeMs, book };
    return book;
  } catch {
    return cache.book || { rows: [], customers: [], branches: [], notices: [], executions: [] };
  }
}

export function copiedOnDateRows(book, from, to) {
  const rows = Array.isArray(book?.rows) ? book.rows : [];
  return rows.filter((row) => {
    const day = onDateDay(row);
    if (day) {
      if (from && day < from) return false;
      if (to && day > to) return false;
      return true;
    }
    if (!from || !to || !row.sheetFrom || !row.sheetTo) return false;
    return from <= row.sheetFrom && to >= row.sheetTo;
  });
}
