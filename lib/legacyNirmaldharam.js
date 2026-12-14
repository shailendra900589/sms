/** After ndfa Setu SUCCESS, book EMI Collection on nirmaldharam.com then Get Execution Status. */

const BASE = String(process.env.LEGACY_NIRMALDHARAM_URL || "https://nirmaldharam.com").replace(/\/$/, "");

export function legacySyncConfigured() {
  return Boolean(process.env.LEGACY_NIRMALDHARAM_USERNAME && process.env.LEGACY_NIRMALDHARAM_PASSWORD);
}

function attr(tag, name) {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, "i"))
    || tag.match(new RegExp(`\\b${name}\\s*=\\s*'([^']*)'`, "i"));
  return match ? match[1] : "";
}

function decode(value) {
  return String(value || "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

function collectFields(html) {
  const fields = {};
  const inputRe = /<input\b[^>]*>/gi;
  let match;
  while ((match = inputRe.exec(html))) {
    const tag = match[0];
    const name = attr(tag, "name");
    if (!name) continue;
    const type = (attr(tag, "type") || "text").toLowerCase();
    if (["checkbox", "radio", "submit", "button", "image", "file"].includes(type)) continue;
    fields[name] = decode(attr(tag, "value"));
  }
  return fields;
}

function cookieFrom(response) {
  const lines = response.headers.getSetCookie?.() || [];
  if (lines.length) return lines.map((line) => line.split(";")[0]).join("; ");
  const single = response.headers.get("set-cookie");
  return single ? single.split(",")[0].split(";")[0] : "";
}

function mergeCookie(previous, response) {
  const next = cookieFrom(response);
  if (!next) return previous;
  const map = new Map();
  for (const part of `${previous}; ${next}`.split(";").map((row) => row.trim()).filter(Boolean)) {
    const eq = part.indexOf("=");
    if (eq < 1) continue;
    map.set(part.slice(0, eq), part.slice(eq + 1));
  }
  return [...map.entries()].map(([key, value]) => `${key}=${value}`).join("; ");
}

function formBody(fields) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(fields)) params.append(key, value ?? "");
  return params;
}

function legacySheetDate(iso) {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const [y, m, d] = String(iso || "").slice(0, 10).split("-");
  if (!y || !m || !d) return "";
  return `${d}-${months[Number(m) - 1]}-${y}`;
}

function findMandateRow(html, mandateId) {
  const id = String(mandateId || "");
  if (!id) return null;
  const pos = html.indexOf(id);
  if (pos < 0) return null;
  const slice = html.slice(Math.max(0, pos - 5000), pos + 5000);
  const chk = slice.match(/name="(ctl00\$ContentPlaceHolder1\$gdvUser\$ctl\d+\$chkItem)"/i);
  const date = slice.match(/name="(ctl00\$ContentPlaceHolder1\$gdvUser\$ctl\d+\$TxtPaidDate)"/i);
  return { checkbox: chk?.[1] || "", paidDate: date?.[1] || "" };
}

function fetchTimed(url, opts = {}) {
  const timeoutMs = opts.timeoutMs || 45000;
  const rest = { ...opts };
  delete rest.timeoutMs;
  return fetch(url, { ...rest, signal: rest.signal || AbortSignal.timeout(timeoutMs) });
}

async function postAsp(path, cookie, fields, timeoutMs) {
  const response = await fetchTimed(`${BASE}/${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: cookie,
      Referer: `${BASE}/${path}`,
    },
    body: formBody(fields),
    redirect: "manual",
    timeoutMs,
  });
  const html = await response.text();
  return { response, html, cookie: mergeCookie(cookie, response) };
}

async function loginLegacy() {
  const user = String(process.env.LEGACY_NIRMALDHARAM_USERNAME || "").trim();
  const pass = String(process.env.LEGACY_NIRMALDHARAM_PASSWORD || "");
  if (!user || !pass) throw new Error("Legacy nirmaldharam credentials are not configured");
  const loginGet = await fetchTimed(`${BASE}/Login.aspx`, { redirect: "manual" });
  let cookie = cookieFrom(loginGet);
  const loginHtml = await loginGet.text();
  const fields = collectFields(loginHtml);
  fields.txtuserid = user;
  fields.txtpass = pass;
  fields.Button1 = "Login";
  const posted = await postAsp("Login.aspx", cookie, fields);
  cookie = posted.cookie;
  const location = posted.response.headers.get("location") || "";
  const stillLogin = posted.html.includes('id="txtuserid"') && posted.html.includes('id="txtpass"');
  if (posted.response.status >= 300 && posted.response.status < 400 && !/login\.aspx/i.test(location)) {
    return cookie;
  }
  if (stillLogin) throw new Error("Legacy nirmaldharam login failed");
  return cookie;
}

/**
 * Ask the old Predebit Execution screen to refresh Setu status and book recovery.
 * Failures are swallowed by the caller so ndfa SUCCESS is never blocked.
 */
export async function syncLegacyPredebitStatus(loan, { sequence, executionDate } = {}) {
  if (!legacySyncConfigured() || !loan?.setuMandateId) {
    return { ok: false, skipped: true, message: "Legacy sync is not configured" };
  }
  const cookie = await loginLegacy();
  const page = await fetchTimed(`${BASE}/PredebitExecution.aspx`, { headers: { Cookie: cookie } });
  const html = await page.text();
  let jar = mergeCookie(cookie, page);
  const row = findMandateRow(html, loan.setuMandateId);
  if (!row?.checkbox) {
    return { ok: false, message: `Mandate ${loan.setuMandateId} is not on the legacy execution grid` };
  }
  const fields = collectFields(html);
  fields[row.checkbox] = "on";
  if (row.paidDate) fields[row.paidDate] = legacySheetDate(executionDate) || fields[row.paidDate];
  fields.__EVENTTARGET = "ctl00$ContentPlaceHolder1$Button2";
  fields.__EVENTARGUMENT = "";
  const result = await postAsp("PredebitExecution.aspx", jar, fields);
  const after = findMandateRow(result.html, loan.setuMandateId);
  const statusMatch = result.html.includes(loan.setuMandateId)
    && /SUCCESS|PAID|COMPLETE/i.test(result.html.slice(
      result.html.indexOf(loan.setuMandateId),
      result.html.indexOf(loan.setuMandateId) + 1800,
    ));
  return {
    ok: true,
    sequence,
    executionDate,
    checkbox: row.checkbox,
    legacyFound: Boolean(after || statusMatch),
    message: statusMatch
      ? "Legacy Get Execution Status posted"
      : "Legacy Get Execution Status sent",
  };
}

async function postEvent(path, cookie, html, eventTarget, extra = {}, timeoutMs) {
  const fields = collectFields(html);
  Object.assign(fields, extra);
  fields.__EVENTTARGET = eventTarget;
  fields.__EVENTARGUMENT = "";
  return postAsp(path, cookie, fields, timeoutMs);
}

function prdLoanNo(loan) {
  const digits = String(loan?.legacyLoanNo || loan?.loanNo || "").replace(/\D/g, "");
  if (!digits) return "";
  return `PRD${digits.padStart(6, "0")}`;
}

function isoFromLegacyDate(text) {
  const match = String(text || "").match(/(\d{1,2})[- ]([A-Za-z]{3})[- ](\d{4})/);
  if (!match) return "";
  const months = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };
  const mm = months[match[2].toLowerCase()];
  if (!mm) return "";
  return `${match[3]}-${mm}-${String(match[1]).padStart(2, "0")}`;
}

function firstUnpaidDueIso(html) {
  const rows = String(html || "").split(/<tr[\s>]/i);
  for (const row of rows) {
    if (!/UNPAID/i.test(row)) continue;
    const iso = isoFromLegacyDate(row.replace(/<[^>]+>/g, " "));
    if (iso) return iso;
  }
  return "";
}

function collectionDueIso(html) {
  const unpaid = firstUnpaidDueIso(html);
  if (unpaid) return unpaid;
  const labeled = html.match(/id="ContentPlaceHolder1_(?:lblDueDate|txtDueDate|lblInstDate|txtInstDate|lblDate)"[^>]*>([^<]+)/i)
    || html.match(/name="ctl00\$ContentPlaceHolder1\$(?:txtDueDate|txtInstDate)"[^>]*value="([^"]+)"/i);
  if (labeled) return isoFromLegacyDate(labeled[1]);
  const grid = html.match(/id="ContentPlaceHolder1_GridView1"[\s\S]*?<\/table>/i)?.[0] || "";
  return isoFromLegacyDate(grid.replace(/<[^>]+>/g, " "));
}

/** Book the EMI on nirmaldharam EMI Collection so Loan Card shows PAID. */
export async function syncLegacyEmiCollection(loan, { executionDate, amountRupees, sequence } = {}) {
  if (!legacySyncConfigured()) return { ok: false, skipped: true };
  const prd = prdLoanNo(loan);
  if (!prd) return { ok: false, message: "No legacy PRD loan id" };
  const branch = String(process.env.LEGACY_NIRMALDHARAM_BRANCH || "0011");
  const head = String(process.env.LEGACY_NIRMALDHARAM_BANK_HEAD || "140");
  const cookie0 = await loginLegacy();
  const first = await fetchTimed(`${BASE}/RecoveryIndiv.aspx?Id=1`, { headers: { Cookie: cookie0 } });
  let html = await first.text();
  let cookie = mergeCookie(cookie0, first);
  const path = "RecoveryIndiv.aspx?Id=1";
  let step = await postEvent(path, cookie, html, "ctl00$ContentPlaceHolder1$ddlBranch", {
    "ctl00$ContentPlaceHolder1$ddlBranch": branch,
  });
  html = step.html;
  cookie = step.cookie;
  step = await postEvent(path, cookie, html, "ctl00$ContentPlaceHolder1$DdlLoanid", {
    "ctl00$ContentPlaceHolder1$ddlBranch": branch,
    "ctl00$ContentPlaceHolder1$DdlLoanid": prd,
  });
  html = step.html;
  cookie = step.cookie;
  if (!html.includes(prd)) return { ok: false, message: `${prd} not in legacy EMI Collection` };
  const unpaidDue = collectionDueIso(html);
  if (executionDate && unpaidDue && unpaidDue !== executionDate) {
    return { ok: true, skipped: true, prd, message: `Legacy ${prd} first unpaid is ${unpaidDue}, not ${executionDate}` };
  }
  step = await postEvent(path, cookie, html, "ctl00$ContentPlaceHolder1$ddlPaymentMode", {
    "ctl00$ContentPlaceHolder1$ddlBranch": branch,
    "ctl00$ContentPlaceHolder1$DdlLoanid": prd,
    "ctl00$ContentPlaceHolder1$ddlPaymentMode": "2",
  });
  html = step.html;
  cookie = step.cookie;
  const fields = collectFields(html);
  fields["ctl00$ContentPlaceHolder1$ddlBranch"] = branch;
  fields["ctl00$ContentPlaceHolder1$DdlLoanid"] = prd;
  fields["ctl00$ContentPlaceHolder1$ddlPaymentMode"] = "2";
  fields["ctl00$ContentPlaceHolder1$ddlAccHead"] = head;
  fields["ctl00$ContentPlaceHolder1$txtRemarks"] = `UPI AutoPay ndfa seq ${sequence || ""} ${executionDate || ""}`.trim();
  if (fields["ctl00$ContentPlaceHolder1$GridView1$ctl02$ddlpaymode"] != null) {
    fields["ctl00$ContentPlaceHolder1$GridView1$ctl02$ddlpaymode"] = "2";
  }
  if (fields["ctl00$ContentPlaceHolder1$GridView1$ctl02$ddlacchead"] != null) {
    fields["ctl00$ContentPlaceHolder1$GridView1$ctl02$ddlacchead"] = head;
  }
  if (amountRupees && fields["ctl00$ContentPlaceHolder1$txtPaidAmt"] != null) {
    fields["ctl00$ContentPlaceHolder1$txtPaidAmt"] = String(amountRupees);
  }
  fields.__EVENTTARGET = "";
  fields.__EVENTARGUMENT = "";
  fields["ctl00$ContentPlaceHolder1$Button3"] = "SAVE";
  await postAsp(path, cookie, fields);
  return { ok: true, prd, message: `Legacy EMI Collection posted for ${prd}` };
}

function stripTags(html) {
  return String(html || "").replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/gi, " ").replace(/\s+/g, " ").trim();
}

function isoFromAnyDate(text) {
  const raw = String(text || "").trim();
  const iso = raw.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = raw.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmy) return `${dmy[3]}-${String(dmy[2]).padStart(2, "0")}-${String(dmy[1]).padStart(2, "0")}`;
  return isoFromLegacyDate(raw);
}

function parseMandateGrid(html, page) {
  const rows = [];
  const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let match;
  while ((match = trRe.exec(html))) {
    const block = match[1];
    const mandateId = (block.match(/01M[A-Z0-9]{20,}/i) || [])[0] || "";
    if (!mandateId) continue;
    const umn = (block.match(/[0-9a-f]{20,}@[a-z0-9.-]+/i) || [])[0] || "";
    const loanNo = (block.match(/PRD\d{4,}/i) || [])[0] || "";
    const cells = [...block.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((cell) => stripTags(cell[1]));
    const seqCell = String(cells[4] || "").trim();
    const seqHit = /^\d{1,4}$/.test(seqCell) ? [seqCell] : cells.map((cell) => cell.match(/^\d{1,4}$/)).find(Boolean);
    const amtHit = cells.map((cell) => cell.replace(/,/g, "").match(/^\d+(?:\.\d{1,2})?$/)).find((hit) => hit && Number(hit[0]) >= 50);
    const paidInput = block.match(/TxtPaidDate[^>]*value="([^"]*)"/i);
    const paymentDate = isoFromLegacyDate(paidInput?.[1] || "") || isoFromAnyDate(paidInput?.[1] || "");
    const dates = cells.map(isoFromAnyDate).filter(Boolean);
    rows.push({
      page,
      setuMandateId: mandateId.toUpperCase(),
      umn: umn.toLowerCase(),
      loanNo: loanNo.toUpperCase(),
      member: cells.find((cell) => /[A-Za-z]{3,}/.test(cell) && !/PRD|AS PRESENTED|DAILY|WEEKLY|MONTHLY|SUCCESS|PENDING|FAILED/i.test(cell)) || "",
      amount: amtHit ? Number(amtHit[0]) : 0,
      sequence: seqHit ? Number(seqHit[0]) : 0,
      dueDate: dates[0] || "",
      paymentDate,
      frequency: (cells.find((cell) => /as presented|daily|weekly|monthly/i.test(cell)) || "").slice(0, 40),
      cells,
    });
  }
  return rows;
}

async function fetchLegacyPage(cookie, path) {
  const page = await fetchTimed(`${BASE}/${path}`, { headers: { Cookie: cookie }, redirect: "manual" });
  return { html: await page.text(), cookie: mergeCookie(cookie, page), path };
}

export async function scrapeLegacyMandateCatalog() {
  const cookie = await loginLegacy();
  const pages = [
    "PredebitNotification.aspx",
    "PredebitExecution.aspx",
  ];
  const all = [];
  const seen = new Set();
  for (const path of pages) {
    let got;
    try {
      got = await fetchLegacyPage(cookie, path);
    } catch {
      continue;
    }
    if (/login\.aspx/i.test(got.html) && got.html.includes("txtuserid")) continue;
    if (/404|not found/i.test(got.html.slice(0, 400))) continue;
    for (const row of parseMandateGrid(got.html, path)) {
      const key = `${row.setuMandateId}:${row.loanNo}:${row.sequence}:${row.dueDate}:${path}`;
      if (seen.has(key)) continue;
      seen.add(key);
      all.push(row);
    }
  }
  return all;
}

function moneyNumber(text) {
  const n = Number(String(text || "").replace(/,/g, "").replace(/[^\d.-]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

function labelValueMap(html) {
  const map = {};
  const re = /id="ContentPlaceHolder1_([^"]+)"[^>]*>([^<]*)</gi;
  let match;
  while ((match = re.exec(html))) {
    const key = match[1];
    const value = stripTags(match[2]);
    if (!value && map[key]) continue;
    map[key] = value;
  }
  return map;
}

function parseNamedTableCells(html, tableId) {
  const table = html.match(new RegExp(`<table[^>]*id=["'][^"']*${tableId}["'][^>]*>([\\s\\S]*?)</table>`, "i"));
  if (!table) return [];
  const rows = [];
  const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let match;
  while ((match = trRe.exec(table[1]))) {
    const cells = [...match[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((cell) => stripTags(cell[1]));
    if (cells.length) rows.push(cells);
  }
  return rows;
}

function parseSelectOptions(html, id) {
  const sel = html.match(new RegExp(`<select[^>]*id=["']ContentPlaceHolder1_${id}["'][^>]*>([\\s\\S]*?)</select>`, "i"));
  if (!sel) return [];
  return [...sel[1].matchAll(/<option[^>]*value="([^"]*)"[^>]*>([\s\S]*?)<\/option>/gi)]
    .map((match) => ({ value: decode(match[1]).trim(), label: stripTags(match[2]) }))
    .filter((row) => row.value);
}

function parseLoanCardSchedule(html, labels) {
  const fromTable = [];
  for (const cells of parseNamedTableCells(html, "GridView1")) {
    if (cells.some((cell) => /^total/i.test(cell || ""))) continue;
    const n = Number(cells[0]);
    if (!Number.isFinite(n) || n < 1) continue;
    const dueRaw = cells[1] || "";
    const nextRaw = cells[2] || "";
    const total = moneyNumber(cells[5]);
    const paid = moneyNumber(cells[6]);
    fromTable.push({
      n,
      dueDate: isoFromAnyDate(dueRaw),
      dueText: dueRaw,
      nextDate: isoFromAnyDate(nextRaw),
      nextText: nextRaw,
      principal: moneyNumber(cells[3]),
      interest: moneyNumber(cells[4]),
      total,
      paid,
      arrear: moneyNumber(cells[7]),
      paidOn: isoFromAnyDate(cells[8] || ""),
      paidOnText: cells[8] || "",
      finalTotal: moneyNumber(cells[9]),
      late: moneyNumber(cells[10]),
      status: String(cells[11] || "").toUpperCase(),
      remark: cells[12] || "",
    });
  }
  if (fromTable.length) return fromTable;
  const rows = [];
  for (let index = 0; index < 400; index += 1) {
    const dueRaw = labels[`GridView1_lblrecieptDate_${index}`];
    if (!dueRaw) break;
    const total = moneyNumber(labels[`GridView1_lblAmount_${index}`]);
    const paid = moneyNumber(labels[`GridView1_lblpaidamt_${index}`]);
    const paidOn = isoFromAnyDate(labels[`GridView1_lblPaytDate_${index}`] || "");
    rows.push({
      n: index + 1,
      dueDate: isoFromAnyDate(dueRaw),
      dueText: dueRaw,
      nextDate: isoFromAnyDate(labels[`GridView1_lblNextDate_${index}`] || ""),
      nextText: labels[`GridView1_lblNextDate_${index}`] || "",
      principal: moneyNumber(labels[`GridView1_lblPrincepal_${index}`]),
      interest: moneyNumber(labels[`GridView1_lblInterest_${index}`]),
      total,
      paid,
      paidOn,
      paidOnText: labels[`GridView1_lblPaytDate_${index}`] || "",
      status: paid > 0 && paid + 0.009 >= total ? "PAID" : paid > 0 ? "PARTIAL" : "DUE",
    });
  }
  return rows;
}

function parseLoanCardPayments(html, labels) {
  const fromTable = [];
  for (const cells of parseNamedTableCells(html, "GridView2")) {
    if (cells.some((cell) => /^total/i.test(cell || ""))) continue;
    const dateRaw = cells[2] || "";
    const amount = moneyNumber(cells[3]);
    const n = Number(cells[0]);
    if (!Number.isFinite(n) || n < 1 || !dateRaw || !(amount > 0)) continue;
    fromTable.push({
      n,
      branch: cells[1] || "",
      date: isoFromAnyDate(dateRaw),
      dateText: dateRaw,
      amount,
    });
  }
  if (fromTable.length) return fromTable;
  const rows = [];
  for (let index = 0; index < 400; index += 1) {
    const dateRaw = labels[`GridView2_lblrecieptDate_${index}`] || "";
    const date = isoFromAnyDate(dateRaw);
    const amount = moneyNumber(labels[`GridView2_lblpaidamt_${index}`]);
    if (!date && !(amount > 0)) break;
    if (!date || !(amount > 0)) continue;
    rows.push({
      n: index + 1,
      branch: labels[`GridView2_lblbranchname_${index}`] || "",
      date,
      dateText: dateRaw,
      amount,
    });
  }
  return rows;
}

function memberCodeFromCatalog(row) {
  return String(row.member || row.customerCode || "").split("/")[0].trim();
}

export async function scrapeLegacyLoanCard(cookieOrRow, maybeRow) {
  const cookie = typeof cookieOrRow === "string" ? cookieOrRow : await loginLegacy();
  const row = maybeRow || cookieOrRow || {};
  const prd = String(row.loanNo || prdLoanNo(row) || "").toUpperCase();
  const member = memberCodeFromCatalog(row);
  if (!prd) throw new Error("Loan card needs PRD loan id");
  let htmlCookie = cookie;
  let first = await fetchLegacyPage(htmlCookie, "LoanCard.aspx");
  let html = first.html;
  htmlCookie = first.cookie;
  if (member) {
    const stepped = await postEvent("LoanCard.aspx", htmlCookie, html, "ctl00$ContentPlaceHolder1$ddlMemID", {
      "ctl00$ContentPlaceHolder1$ddlMemID": member,
    });
    html = stepped.html;
    htmlCookie = stepped.cookie;
  }
  if (prd && html.includes(prd)) {
    const stepped = await postEvent("LoanCard.aspx", htmlCookie, html, "ctl00$ContentPlaceHolder1$ddlLoanID", {
      "ctl00$ContentPlaceHolder1$ddlMemID": member,
      "ctl00$ContentPlaceHolder1$ddlLoanID": prd,
    });
    html = stepped.html;
    htmlCookie = stepped.cookie;
  }
  return cardFromLoanCardHtml(html, prd, member);
}

function cardFromLoanCardHtml(html, prd = "", member = "") {
  const labels = labelValueMap(html);
  const loanId = (labels.loanID || prd || "").toUpperCase();
  if (prd && loanId && loanId !== prd) {
    throw new Error(`Loan card opened ${loanId} instead of ${prd}`);
  }
  const schedule = parseLoanCardSchedule(html, labels);
  const payments = parseLoanCardPayments(html, labels);
  const pinMatch = String(labels.StateCode || "").match(/(\d{6})/);
  const genderRaw = String(labels.Gender || "").toLowerCase();
  return {
    loanNo: loanId || prd,
    memberCode: labels.MemId || member,
    name: labels.Name || "",
    guardian: labels.f_name || "",
    gender: genderRaw.startsWith("f") ? "Female" : genderRaw.startsWith("m") ? "Male" : "",
    dob: isoFromAnyDate(labels.age || labels.Dob || ""),
    mobile: String(labels.mobil || "").replace(/\D/g, "").slice(-10),
    aadhaar: String(labels.lblAadhar || "").replace(/\D/g, ""),
    pan: String(labels.lblPanCard || "").toUpperCase(),
    address: labels.adress || "",
    district: labels.DistrictCode || "",
    state: labels.StateCode || "",
    pin: pinMatch ? pinMatch[1] : "",
    nominee: labels.NewNomneeName || "",
    nomineeAge: labels.NewNomneeAge || "",
    nomineeRelation: labels.NewNomneeRelation || "",
    center: labels.lblCenter || "",
    applicationNo: labels.appNo || "",
    branchName: labels.lblBranch || "",
    employee: labels.lblCollector || "",
    collector: labels.lbldisCollector || labels.lblCollector || "",
    plan: labels.plannduration || "",
    amount: moneyNumber(labels.lblLoanAmount),
    disbursed: moneyNumber(labels.lbldisbursedamt),
    totalLoan: moneyNumber(labels.TotalLoanAmount),
    emi: moneyNumber(labels.InstalAmou),
    disburseDate: isoFromAnyDate(labels.DisbDate || ""),
    startDate: isoFromAnyDate(labels.installment || ""),
    lastDate: isoFromAnyDate(labels.lastdate || ""),
    recoveryMode: labels.recMode || "",
    totalPaid: moneyNumber(labels.lblTotalPaidTill),
    totalDue: moneyNumber(labels.lblDueAmount),
    latePaid: moneyNumber(labels.lblpaidLateFine),
    lateDue: moneyNumber(labels.lblTotalAddLateFine),
    extraPaid: moneyNumber(labels.lblExtraPaid),
    overdueInterestPaid: moneyNumber(labels.lblOverdueInterestPaid),
    closedDate: isoFromAnyDate(labels.lastdate || ""),
    loanStatus: labels.LoanStatus || "",
    mandateId: labels.lblMandate || labels.MandateId || labels.lblMandateId || "",
    installmentCount: Math.round(moneyNumber(labels.noOfInsta)) || schedule.length,
    guarantor: {
      name: labels.GuarantorName || "",
      relation: labels.relation || "",
      mobile: String(labels.LblGurMobNo || "").replace(/\D/g, "").slice(-10),
      aadhaar: String(labels.LblGurAadharNo || "").replace(/\D/g, ""),
      address: labels.GuarantorAddess || "",
      alternateMobile: String(labels.GuarAltMobile || "").replace(/\D/g, "").slice(-10),
    },
    schedule,
    payments,
  };
}

export async function loginLegacySession() {
  return loginLegacy();
}

export async function scrapeLegacyMandateReport() {
  if (!legacySyncConfigured()) return { rows: [], customers: [], branches: [], from: "", to: "" };
  const cookie = await loginLegacy();
  const page = await fetchLegacyPage(cookie, "MandatesReport.aspx");
  if (/id="txtuserid"/i.test(page.html)) return { rows: [], customers: [], branches: [], from: "", to: "" };
  const options = (id) => {
    const sel = page.html.match(new RegExp(`<select[^>]*id="${id}"[^>]*>([\\s\\S]*?)</select>`, "i"));
    if (!sel) return [];
    return [...sel[1].matchAll(/<option[^>]*value="([^"]*)"[^>]*>([\s\S]*?)<\/option>/gi)]
      .map((match) => ({ value: decode(match[1]).trim(), label: stripTags(match[2]) }))
      .filter((row) => row.value && !/^all$/i.test(row.value));
  };
  const sheet = stripTags((page.html.match(/Mandates Report Sheet[\s\S]{0,160}/i) || [])[0] || "");
  const fromText = (sheet.match(/Date From:\s*([0-9]{1,2}-[A-Za-z]{3}-[0-9]{4})/i) || [])[1] || "";
  const toText = (sheet.match(/Date To:\s*([0-9]{1,2}-[A-Za-z]{3}-[0-9]{4})/i) || [])[1] || "";
  const grid = page.html.match(/<table[^>]*id="[^"]*GridView2[^"]*"[^>]*>[\s\S]*?<\/table>/i)?.[0] || page.html;
  const rows = [];
  const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let match;
  while ((match = trRe.exec(grid))) {
    const cells = [...match[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((cell) => stripTags(cell[1]));
    if (cells.length < 12 || !/^\d+$/.test(cells[0] || "") || !/^01M/i.test(cells[1] || "")) continue;
    const href = (match[1].match(/href="(https?:[^"]+)"/i) || [])[1] || cells[11] || "";
    rows.push({
      sheetOrder: Number(cells[0]) || rows.length + 1,
      mandateId: cells[1],
      status: cells[2] || "",
      frequency: cells[3] || "",
      code: cells[4] || "",
      loanNo: (cells[5] || "").toUpperCase(),
      name: cells[6] || "",
      created: cells[7] || "",
      start: cells[8] || "",
      end: cells[9] || "",
      branch: cells[10] || "",
      payLink: href,
    });
  }
  return {
    rows,
    customers: options("ContentPlaceHolder1_DdlLoanid").map((row) => ({
      value: row.value.toUpperCase(),
      label: row.label,
    })),
    branches: options("ContentPlaceHolder1_ddlBranch").map((row) => ({ value: row.label.toUpperCase(), label: row.label })),
    from: isoFromLegacyDate(fromText),
    to: isoFromLegacyDate(toText),
  };
}

export async function scrapeLegacyRevokeReport() {
  const empty = { rows: [], customers: [], branches: [], statuses: [], from: "", to: "" };
  if (!legacySyncConfigured()) return empty;
  const cookie = await loginLegacy();
  const page = await fetchLegacyPage(cookie, "RevokeMandatesReport.aspx");
  if (/id="txtuserid"/i.test(page.html)) return empty;
  const options = (id) => listedOptions(page.html, id).map((row) => ({
    value: row.value,
    label: row.label,
  }));
  const sheet = stripTags((page.html.match(/Mandates Report Sheet[\s\S]{0,180}/i) || [])[0] || "");
  const fromText = (sheet.match(/Date From:\s*([0-9]{1,2}-[A-Za-z]{3}-[0-9]{4})/i) || [])[1] || "";
  const toText = (sheet.match(/Date To:\s*([0-9]{1,2}-[A-Za-z]{3}-[0-9]{4})/i) || [])[1] || "";
  const grid = page.html.match(/<table[^>]*id="[^"]*GridView[^"]*"[^>]*>[\s\S]*?<\/table>/i)?.[0] || "";
  const rows = [];
  const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let match;
  while ((match = trRe.exec(grid))) {
    const cells = [...match[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((cell) => stripTags(cell[1]));
    if (cells.length < 12 || !/^\d+$/.test(cells[0] || "") || !/^01[A-Z0-9]{8,}/i.test(cells[1] || "")) continue;
    const href = (match[1].match(/href="(https?:[^"]+)"/i) || [])[1] || "";
    const amountAt = cells.findIndex((cell, index) => index >= 10 && /^-?\d+(?:\.\d+)?$/.test(String(cell || "").replace(/,/g, "")));
    const amount = amountAt >= 0 ? cells[amountAt] : "0";
    const branch = cells[amountAt >= 0 ? amountAt + 1 : 10] || "";
    const payLink = href || cells.find((cell) => /^https?:\/\//i.test(cell || "")) || "";
    rows.push({
      sheetOrder: Number(cells[0]) || rows.length + 1,
      mandateId: cells[1].toUpperCase(),
      status: cells[2] || "",
      frequency: cells[3] || "",
      code: cells[4] || "",
      loanNo: (cells[5] || "").toUpperCase(),
      name: cells[6] || "",
      created: cells[7] || "",
      start: cells[8] || "",
      end: cells[9] || "",
      amount,
      branch,
      payLink,
    });
  }
  rows.sort((a, b) => a.sheetOrder - b.sheetOrder);
  return {
    rows,
    customers: options("DdlLoanid").map((row) => ({ value: row.value.toUpperCase(), label: row.label })),
    branches: options("ddlBranch").map((row) => ({ value: row.label.toUpperCase(), label: row.label })),
    statuses: options("ddlStatus").concat(options("DdlStatus")).filter((row) => !/^all$/i.test(row.value)),
    from: isoFromLegacyDate(fromText),
    to: isoFromLegacyDate(toText),
  };
}

function parseOnDateRows(html) {
  const grid = html.match(/<table[^>]*id="[^"]*GridView[^"]*"[^>]*>[\s\S]*?<\/table>/i)?.[0] || html;
  const rows = [];
  const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let match;
  while ((match = trRe.exec(grid))) {
    const cells = [...match[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((cell) => stripTags(cell[1]));
    if (cells.length < 15 || !/^\d+$/.test(cells[0] || "") || !/^01[A-Z0-9]{8,}/i.test(cells[1] || "")) continue;
    rows.push({
      sno: cells[0],
      mandate: cells[1].toUpperCase(),
      sequence: cells[2] || "",
      status: cells[3] || "",
      notice: cells[4] || "",
      execution: cells[5] || "",
      frequency: cells[6] || "",
      code: cells[7] || "",
      loanNo: (cells[8] || "").toUpperCase(),
      name: cells[9] || "",
      mobile: cells[10] || "",
      noticeDate: cells[11] || "",
      executionDate: cells[12] || "",
      amount: cells[13] || "0",
      branch: cells[14] || "",
      note: cells[15] || "",
    });
  }
  rows.sort((a, b) => Number(a.sno) - Number(b.sno));
  rows.forEach((row, index) => { row.sno = String(index + 1); });
  return rows;
}

function listedOptions(html, id) {
  return parseSelectOptions(html, id).filter((row) => row.value && !/^all$/i.test(row.value));
}

export async function scrapeLegacyOnDateReport(filters = {}) {
  const empty = { rows: [], customers: [], branches: [], notices: [], executions: [], from: "", to: "" };
  if (!legacySyncConfigured()) return empty;
  const cookie = await loginLegacy();
  let page = await fetchLegacyPage(cookie, "MandatesOnDateReport.aspx");
  if (/id="txtuserid"/i.test(page.html)) return empty;
  const fromText = legacySheetDate(filters.from);
  const toText = legacySheetDate(filters.to);
  const branch = String(filters.branch || "");
  const loanNo = String(filters.loanNo || "");
  const notice = String(filters.notice || "");
  const execution = String(filters.execution || "");
  const shownFrom = (page.html.match(/id="ContentPlaceHolder1_txtFromDate"[^>]*value="([^"]*)"/i) || [])[1] || "";
  const shownTo = (page.html.match(/id="ContentPlaceHolder1_txtToDate"[^>]*value="([^"]*)"/i) || [])[1] || "";
  const chosen = (value) => value && !/^all$/i.test(value);
  const dirty = (fromText && fromText !== shownFrom) || (toText && toText !== shownTo) || chosen(branch) || chosen(loanNo) || chosen(notice) || chosen(execution);
  let html = page.html;
  if (dirty) {
    const posted = await postEvent("MandatesOnDateReport.aspx", page.cookie, page.html, "", {
      "ctl00$ContentPlaceHolder1$txtFromDate": fromText || shownFrom,
      "ctl00$ContentPlaceHolder1$txtToDate": toText || shownTo,
      "ctl00$ContentPlaceHolder1$ddlBranch": chosen(branch) ? branch : "All",
      "ctl00$ContentPlaceHolder1$DdlLoanid": chosen(loanNo) ? loanNo : "All",
      "ctl00$ContentPlaceHolder1$NotificationStatus": chosen(notice) ? notice : "All",
      "ctl00$ContentPlaceHolder1$ExecutionStatus": chosen(execution) ? execution : "All",
      "ctl00$ContentPlaceHolder1$btnSearch": "Search",
    }, 180000);
    html = posted.html;
    if (/id="txtuserid"/i.test(html)) return empty;
  }
  return {
    rows: parseOnDateRows(html),
    customers: listedOptions(html, "DdlLoanid").map((row) => ({ value: row.value.toUpperCase(), label: row.label })),
    branches: listedOptions(html, "ddlBranch"),
    notices: listedOptions(html, "NotificationStatus"),
    executions: listedOptions(html, "ExecutionStatus"),
    from: filters.from || "",
    to: filters.to || "",
  };
}

function parseRecoveryCollectionRows(html) {
  const grid = html.match(/id="ContentPlaceHolder1_GridView1"[\s\S]*?<\/table>/i)?.[0] || "";
  const rows = [];
  const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let match;
  while ((match = trRe.exec(grid))) {
    const cells = [...match[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((cell) => stripTags(cell[1]));
    if (cells.length < 10 || !/^\d+$/.test(cells[0] || "") || cells.some((cell) => /^total\b/i.test(cell))) continue;
    rows.push({
      code: cells[1] || "",
      app: cells[2] || "",
      loanNo: (cells[3] || "").toUpperCase(),
      name: cells[4] || "",
      date: cells[5] || "",
      amount: cells[6] || "",
      branch: cells[7] || "",
      mode: cells[9] || "",
      remark: cells[10] || "",
      extra: cells[11] || "",
    });
  }
  return rows;
}

export async function scrapeLegacyRecoveryCollection(filters = {}) {
  const empty = { rows: [], from: filters.from || "", to: filters.to || "" };
  if (!legacySyncConfigured()) return empty;
  const cookie = await loginLegacy();
  const page = await fetchLegacyPage(cookie, "Recovery_Coll_Det_Report.aspx");
  if (/id="txtuserid"/i.test(page.html)) return empty;
  const posted = await postEvent("Recovery_Coll_Det_Report.aspx", page.cookie, page.html, "", {
    "ctl00$ContentPlaceHolder1$txtFromDate": legacySheetDate(filters.from),
    "ctl00$ContentPlaceHolder1$txtToDate": legacySheetDate(filters.to),
    "ctl00$ContentPlaceHolder1$ddlBranch": "All",
    "ctl00$ContentPlaceHolder1$DdlLoanid": "All",
    "ctl00$ContentPlaceHolder1$DdlPaymentMode": "",
    "ctl00$ContentPlaceHolder1$btnSearch": "Search",
  }, 18000);
  let html = posted.html;
  const location = posted.response.headers.get("location") || "";
  if (posted.response.status >= 300 && posted.response.status < 400 && location && !/login\.aspx/i.test(location)) {
    const next = await fetchTimed(new URL(location, BASE).toString(), {
      headers: { Cookie: posted.cookie, Referer: `${BASE}/Recovery_Coll_Det_Report.aspx` },
      redirect: "manual",
      timeoutMs: 18000,
    });
    html = await next.text();
  }
  if (/id="txtuserid"/i.test(html)) return empty;
  return { rows: parseRecoveryCollectionRows(html), from: filters.from || "", to: filters.to || "" };
}

const DEMAND_COLUMNS = ["sno", "loanNo", "code", "name", "due", "day", "disburse", "cycle", "weeks", "paidWeeks", "principal", "interest", "total", "sign", "instPaid", "status", "product", "branch"];

function parseDemandRows(html) {
  const rows = [];
  for (const table of String(html || "").match(/<table\b[^>]*>[\s\S]*?<\/table>/gi) || []) {
    if (!/<th\b/i.test(table) || !/Loan_Id/i.test(table)) continue;
    const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let match;
    while ((match = trRe.exec(table))) {
      const cells = [...match[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((cell) => stripTags(cell[1]));
      if (!/^\d+$/.test(cells[0] || "")) continue;
      const row = {};
      DEMAND_COLUMNS.forEach((key, index) => { row[key] = cells[index] || ""; });
      rows.push(row);
    }
  }
  return rows;
}

export async function scrapeLegacyDemandSheet(filters = {}) {
  const empty = { rows: [], from: filters.from || "", to: filters.to || "" };
  if (!legacySyncConfigured()) return empty;
  const cookie = await loginLegacy();
  const page = await fetchLegacyPage(cookie, "CollDemSheet.aspx");
  if (/id="txtuserid"/i.test(page.html)) return empty;
  const posted = await postEvent("CollDemSheet.aspx", page.cookie, page.html, "", {
    "ctl00$ContentPlaceHolder1$txtFromDate": legacySheetDate(filters.from),
    "ctl00$ContentPlaceHolder1$txtTodate": legacySheetDate(filters.to),
    "ctl00$ContentPlaceHolder1$ddlBranch": "All",
    "ctl00$ContentPlaceHolder1$ddlEMIStatus": "",
    "ctl00$ContentPlaceHolder1$btnSearch": "Search",
  }, 18000);
  let html = posted.html;
  const location = posted.response.headers.get("location") || "";
  if (posted.response.status >= 300 && posted.response.status < 400 && location && !/login\.aspx/i.test(location)) {
    const next = await fetchTimed(new URL(location, BASE).toString(), {
      headers: { Cookie: posted.cookie, Referer: `${BASE}/CollDemSheet.aspx` },
      redirect: "manual",
      timeoutMs: 18000,
    });
    html = await next.text();
  }
  if (/id="txtuserid"/i.test(html)) return empty;
  return { rows: parseDemandRows(html), from: filters.from || "", to: filters.to || "" };
}

export async function scrapeLegacyCustomerReport(filters = {}) {
  const empty = { columns: [], rows: [], from: filters.from || "", to: filters.to || "" };
  if (!legacySyncConfigured()) return empty;
  const cookie = await loginLegacy();
  const page = await fetchLegacyPage(cookie, "MemberReport.aspx");
  if (/id="txtuserid"/i.test(page.html)) return empty;
  const posted = await postEvent("MemberReport.aspx", page.cookie, page.html, "", {
    "ctl00$ContentPlaceHolder1$txtFromDate": legacySheetDate(filters.from),
    "ctl00$ContentPlaceHolder1$txtToDate": legacySheetDate(filters.to),
    "ctl00$ContentPlaceHolder1$ddlBranch": "All",
    "ctl00$ContentPlaceHolder1$ddlCenter": "All",
    "ctl00$ContentPlaceHolder1$ddlUserID": "All",
    "ctl00$ContentPlaceHolder1$txtCustomer": "",
    "ctl00$ContentPlaceHolder1$ddlStatus": "All",
    "ctl00$ContentPlaceHolder1$ddlpurpose": "All",
    "ctl00$ContentPlaceHolder1$ddlCustomerType": "All",
  }, 18000);
  let html = posted.html;
  if (/id="txtuserid"/i.test(html)) return empty;
  const table = html.match(/<table[^>]*id="[^"]*GridView[^"]*"[^>]*>[\s\S]*?<\/table>/i)?.[0] || "";
  const header = table.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/i)?.[0] || "";
  const labels = [...header.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi)].map((cell) => stripTags(cell[1]));
  const columns = labels.map((label, index) => ({ key: `c${index}`, label }));
  const rows = [];
  const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let match;
  let first = true;
  while ((match = trRe.exec(table))) {
    if (first) { first = false; continue; }
    const cells = [...match[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((cell) => stripTags(cell[1]));
    if (!cells.length) continue;
    const row = {};
    cells.forEach((cell, index) => { row[`c${index}`] = cell; });
    rows.push(row);
  }
  return { columns, rows, from: filters.from || "", to: filters.to || "" };
}

function disbursementCells(html) {
  return [...String(html || "").matchAll(/<table\b[^>]*>[\s\S]*?<\/table>/gi)]
    .map((row) => row[0])
    .filter((table) => /<th\b/i.test(table));
}

function disbursementBody(grid) {
  const rows = [];
  const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let match;
  while ((match = trRe.exec(grid || ""))) {
    const cells = [...match[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((cell) => stripTags(cell[1]));
    if (/^\d+$/.test(cells[0] || "")) rows.push(cells);
  }
  return rows;
}

export async function scrapeLegacyDisbursement(filters = {}) {
  const empty = { summary: [], rows: [], from: filters.from || "", to: filters.to || "" };
  if (!legacySyncConfigured()) return empty;
  const cookie = await loginLegacy();
  const page = await fetchLegacyPage(cookie, "Disbursement_Det_Report.aspx");
  if (/id="txtuserid"/i.test(page.html)) return empty;
  const status = filters.status === "Disbursed" ? "Sanctioned" : (filters.status || "All");
  const posted = await postEvent("Disbursement_Det_Report.aspx", page.cookie, page.html, "", {
    "ctl00$ContentPlaceHolder1$txtFromDate": legacySheetDate(filters.from),
    "ctl00$ContentPlaceHolder1$txtToDate": legacySheetDate(filters.to),
    "ctl00$ContentPlaceHolder1$ddlBranch": "All",
    "ctl00$ContentPlaceHolder1$ddlProduct": filters.product || "All",
    "ctl00$ContentPlaceHolder1$ddlEmpID": filters.employee || "All",
    "ctl00$ContentPlaceHolder1$PaymentMode": filters.mode || "",
    "ctl00$ContentPlaceHolder1$ddlStatus": status || "All",
    "ctl00$ContentPlaceHolder1$ddlnew": filters.member || "All",
  }, 18000);
  let html = posted.html;
  const location = posted.response.headers.get("location") || "";
  if (posted.response.status >= 300 && posted.response.status < 400 && location && !/login\.aspx/i.test(location)) {
    const next = await fetchTimed(new URL(location, BASE).toString(), {
      headers: { Cookie: posted.cookie, Referer: `${BASE}/Disbursement_Det_Report.aspx` },
      redirect: "manual",
      timeoutMs: 18000,
    });
    html = await next.text();
  }
  if (/id="txtuserid"/i.test(html)) return empty;
  const tables = disbursementCells(html);
  const summary = disbursementBody(tables.find((table) => /Field Officer/i.test(table))).map((cells) => ({
    branch: cells[1] || "",
    officer: cells[2] || "",
    centers: cells[3] || "",
    customers: cells[4] || "",
    amount: cells[5] || "",
  }));
  const rows = disbursementBody(tables.find((table) => /Loan ID/i.test(table))).map((cells) => ({
    branch: cells[1] || "",
    app: cells[2] || "",
    code: cells[3] || "",
    name: cells[4] || "",
    mobile: cells[5] || "",
    product: cells[6] || "",
    loanNo: cells[7] || "",
    roi: cells[8] || "",
    frequency: cells[9] || "",
    tenure: cells[10] || "",
    amount: cells[11] || "",
    processing: cells[12] || "",
    document: cells[13] || "",
    insurance: cells[14] || "",
    gst: cells[15] || "",
    net: cells[16] || "",
    disburse: cells[17] || "",
    effective: cells[18] || "",
    status: cells[19] || "",
  }));
  return { summary, rows, from: filters.from || "", to: filters.to || "" };
}

async function postLegacyReport(path, extra) {
  const cookie = await loginLegacy();
  const page = await fetchLegacyPage(cookie, path);
  if (/id="txtuserid"/i.test(page.html)) return "";
  const posted = await postEvent(path, page.cookie, page.html, "", extra, 18000);
  let html = posted.html;
  const location = posted.response.headers.get("location") || "";
  if (posted.response.status >= 300 && posted.response.status < 400 && location && !/login\.aspx/i.test(location)) {
    const next = await fetchTimed(new URL(location, BASE).toString(), {
      headers: { Cookie: posted.cookie, Referer: `${BASE}/${path}` },
      redirect: "manual",
      timeoutMs: 18000,
    });
    html = await next.text();
  }
  if (/id="txtuserid"/i.test(html)) return "";
  return html;
}

function legacySheetRows(html) {
  const table = String(html || "").match(/<table[^>]*id="ContentPlaceHolder1_(?:GrdReport|GridView1)"[^>]*>[\s\S]*?<\/table>/i)?.[0] || "";
  return disbursementBody(table);
}

export async function scrapeLegacySettlement(filters = {}) {
  if (!legacySyncConfigured()) return { rows: [] };
  const html = await postLegacyReport("SettledReportNews.aspx", {
    "ctl00$ContentPlaceHolder1$txtFromDate": legacySheetDate(filters.from),
    "ctl00$ContentPlaceHolder1$txtToDate": legacySheetDate(filters.to),
    "ctl00$ContentPlaceHolder1$ddlBranch": "All",
    "ctl00$ContentPlaceHolder1$ddlLoanType": "All",
    "ctl00$ContentPlaceHolder1$ddlpaymode": filters.mode || "All",
    "ctl00$ContentPlaceHolder1$ddlProduct": "All",
    "ctl00$ContentPlaceHolder1$ddlStatus": filters.status || "All",
    "ctl00$ContentPlaceHolder1$txtCustomer": filters.customer || "",
  });
  return {
    rows: legacySheetRows(html).map((cells) => ({
      branch: cells[1] || "",
      code: cells[2] || "",
      name: cells[3] || "",
      loanNo: cells[4] || "",
      totalLoan: cells[5] || "",
      paid: cells[6] || "",
      settled: cells[7] || "",
      totalPaid: cells[8] || "",
      settledOn: cells[9] || "",
      remark: cells[10] || "",
    })),
  };
}

export async function scrapeLegacyExpiry(filters = {}) {
  if (!legacySyncConfigured()) return { rows: [] };
  const html = await postLegacyReport("LoanExpiryReport.aspx", {
    "ctl00$ContentPlaceHolder1$txtFromDate": legacySheetDate(filters.to),
    "ctl00$ContentPlaceHolder1$ddlMemberId": filters.member || "All",
    "ctl00$ContentPlaceHolder1$ddlBranch": "All",
    "ctl00$ContentPlaceHolder1$ddlEmpID": filters.employee || "All",
    "ctl00$ContentPlaceHolder1$ddlProduct": filters.product || "All",
    "ctl00$ContentPlaceHolder1$ddlCollector": filters.collector || "All",
    "ctl00$ContentPlaceHolder1$ddlnpa": filters.npa || "All",
  });
  return {
    rows: legacySheetRows(html).map((cells) => ({
      member: cells[1] || "",
      loanNo: cells[2] || "",
      product: cells[3] || "",
      branch: cells[4] || "",
      mobile: cells[5] || "",
      frequency: cells[6] || "",
      tenure: cells[7] || "",
      closed: cells[8] || "",
      delay: cells[9] || "",
      totalLoan: cells[10] || "",
      interest: cells[11] || "",
      total: cells[12] || "",
      paid: cells[13] || "",
      unpaid: cells[14] || "",
      late: cells[15] || "",
      overdue: cells[16] || "",
    })),
  };
}

function gridRows(html) {
  const grid = html.match(/<table[^>]*id="[^"]*GridView[^"]*"[^>]*>[\s\S]*?<\/table>/i)?.[0] || "";
  const rows = [];
  const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let match;
  while ((match = trRe.exec(grid))) {
    const cells = [...match[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((cell) => stripTags(cell[1]));
    if (cells.length) rows.push(cells);
  }
  return rows;
}

export async function openLegacyRevokeView(sheetOrder = 1) {
  const cookie = await loginLegacy();
  const page = await fetchLegacyPage(cookie, "RevokeMandatesReport.aspx");
  const index = String(Number(sheetOrder) + 1).padStart(2, "0");
  const target = `ctl00$ContentPlaceHolder1$GridView2$ctl${index}$lnkview`;
  const posted = await postEvent("RevokeMandatesReport.aspx", page.cookie, page.html, target, {}, 120000);
  const location = posted.response.headers.get("location") || "";
  const path = location.replace(/^\//, "");
  const response = await fetchTimed(`${BASE}/${path}`, {
    headers: { Cookie: posted.cookie, Referer: `${BASE}/RevokeMandatesReport.aspx` },
    redirect: "manual",
  });
  const html = await response.text();
  const grid = html.match(/<table[^>]*id="[^"]*GridView[^"]*"[\s\S]*?<\/table>/i)?.[0] || "";
  const rows = grid ? gridRows(grid) : [];
  const noRecord = /no record found/i.test(html);
  return {
    location,
    status: response.status,
    bytes: html.length,
    grid: grid.length,
    noRecord,
    head: (rows[0] || []).slice(0, 20),
    count: Math.max(0, rows.length - 1),
    first: (rows[1] || []).slice(0, 20),
    second: (rows[2] || []).slice(0, 20),
  };
}

export async function scrapeLegacyMandateDetail(loanNo) {
  if (!legacySyncConfigured()) return [];
  const prd = String(loanNo || "").toUpperCase();
  if (!/^PRD\d+$/.test(prd)) return [];
  const cookie = await loginLegacy();
  const page = await fetchLegacyPage(cookie, `MandatesDetailsReport.aspx?LoanId=${encodeURIComponent(prd)}`);
  if (/id="txtuserid"/i.test(page.html)) return [];
  const rows = [];
  const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let match;
  while ((match = trRe.exec(page.html))) {
    const cells = [...match[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((cell) => stripTags(cell[1]).replace(/\u00a0/g, " ").trim());
    if (cells.length < 14 || !/^\d+$/.test(cells[0]) || !/^01M/i.test(cells[1] || "")) continue;
    if (prd && cells[8] && cells[8].toUpperCase() !== prd) continue;
    rows.push({
      sno: cells[0],
      mandate: cells[1],
      sequence: cells[2] || "",
      status: cells[3] || "",
      notice: cells[4] || "",
      execution: cells[5] || "",
      frequency: cells[6] || "",
      code: cells[7] || "",
      loanNo: cells[8] || prd,
      name: cells[9] || "",
      noticeDate: cells[10] || "",
      executionDate: cells[11] || "",
      amount: cells[12] || "0",
      branch: cells[13] || "",
      note: cells[14] || "",
    });
  }
  return rows;
}

export async function legacyLoanCardMembers(cookieOrNone) {
  const cookie = typeof cookieOrNone === "string" && cookieOrNone ? cookieOrNone : await loginLegacy();
  const page = await fetchLegacyPage(cookie, "LoanCard.aspx");
  return { cookie: page.cookie, members: parseSelectOptions(page.html, "ddlMemID") };
}

export async function listLegacyLoanCards(cookieOrNone) {
  const walked = [];
  const result = await walkLegacyLoanCards(cookieOrNone, async (card, meta) => {
    walked.push({ member: meta.member, memberLabel: meta.memberLabel, loanNo: card.loanNo });
  }, { parseOnly: true });
  return { cookie: result.cookie, members: result.members, loans: walked };
}

export async function walkLegacyLoanCards(cookieOrNone, onCard, opts = {}) {
  const cookie = typeof cookieOrNone === "string" && cookieOrNone ? cookieOrNone : await loginLegacy();
  let page = await fetchLegacyPage(cookie, "LoanCard.aspx");
  const members = parseSelectOptions(page.html, "ddlMemID");
  const allow = opts.memberValues ? new Set(opts.memberValues.map((value) => String(value))) : null;
  const only = String(opts.only || "").toUpperCase();
  let done = 0;
  for (const member of members) {
    if (allow && !allow.has(String(member.value))) continue;
    const stepped = await postEvent("LoanCard.aspx", page.cookie, page.html, "ctl00$ContentPlaceHolder1$ddlMemID", {
      "ctl00$ContentPlaceHolder1$ddlMemID": member.value,
    });
    page = stepped;
    let loans = parseSelectOptions(stepped.html, "ddlLoanID");
    if (!loans.length) {
      const current = (labelValueMap(stepped.html).loanID || "").toUpperCase();
      if (current) loans = [{ value: current, label: current }];
    }
    for (const loan of loans) {
      const prd = String(loan.value || loan.label || "").toUpperCase();
      if (only && prd !== only) continue;
      let html = page.html;
      const current = (labelValueMap(html).loanID || "").toUpperCase();
      if (prd && current !== prd) {
        const picked = await postEvent("LoanCard.aspx", page.cookie, page.html, "ctl00$ContentPlaceHolder1$ddlLoanID", {
          "ctl00$ContentPlaceHolder1$ddlMemID": member.value,
          "ctl00$ContentPlaceHolder1$ddlLoanID": prd,
        });
        page = picked;
        html = picked.html;
      }
      if (opts.parseOnly) {
        await onCard({ loanNo: prd }, { member: member.value, memberLabel: member.label });
      } else {
        const card = cardFromLoanCardHtml(html, prd, member.value);
        await onCard(card, { member: member.value, memberLabel: member.label });
      }
      done += 1;
      if (only) return { cookie: page.cookie, members: members.length, done };
      if (opts.limit && done >= opts.limit) return { cookie: page.cookie, members: members.length, done };
    }
  }
  return { cookie: page.cookie, members: members.length, done };
}

export function uniqueLegacyMandateCatalog(rows) {
  const map = new Map();
  for (const row of rows || []) {
    const id = String(row.setuMandateId || "").toUpperCase();
    if (!id) continue;
    const current = map.get(id) || {
      setuMandateId: id,
      umn: "",
      loanNo: "",
      member: "",
      amount: 0,
      sequence: 0,
      dueDate: "",
      frequency: "",
      alreadyNotified: false,
      notify: null,
      execution: null,
    };
    if (/Notification/i.test(row.page || "")) current.notify = row;
    if (/Execution/i.test(row.page || "")) {
      current.execution = row;
      current.alreadyNotified = true;
    }
    current.umn = row.umn || current.umn;
    current.loanNo = row.loanNo || current.loanNo;
    current.member = row.member || current.member;
    current.amount = row.amount || current.amount;
    current.frequency = row.frequency || current.frequency;
    const live = current.execution || current.notify || row;
    current.sequence = live.sequence || current.sequence;
    current.dueDate = live.dueDate || current.dueDate;
    map.set(id, current);
  }
  return [...map.values()];
}

const inflightLegacy = new Set();

export function queueLegacyPredebitStatus(loan, payload) {
  if (!legacySyncConfigured()) return;
  const loanId = loan.id;
  const sequence = payload?.sequence;
  const executionDate = payload?.executionDate;
  const key = `${loanId}:${sequence}:${executionDate}`;
  if (inflightLegacy.has(key)) return;
  inflightLegacy.add(key);
  Promise.resolve()
    .then(() => syncLegacyEmiCollection(loan, payload))
    .then(async (collection) => {
      await syncLegacyPredebitStatus(loan, payload).catch(() => null);
      if (!collection?.ok) return;
      const { update } = await import("./state.js");
      await update((state) => {
        const row = state.loans.find((item) => item.id === loanId);
        if (!row?.mandateExecutions) return;
        for (const execution of Object.values(row.mandateExecutions)) {
          if (Number(execution.sequence) === Number(sequence) && String(execution.date) === String(executionDate)) {
            execution.legacySynced = true;
          }
        }
      });
    })
    .catch(() => {})
    .finally(() => inflightLegacy.delete(key));
}
