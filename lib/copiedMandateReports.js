import { prdLoanId } from "./mandateService.js";
import { branchScope } from "./guard.js";
import { MANDATE_REPORT_SHEET } from "./mandateReportSheet.js";
import { REVOKE_MANDATE_SHEET } from "./revokeMandateSheet.js";

function sheetDate(iso) {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const [year, month, day] = String(iso || "").slice(0, 10).split("-");
  if (!year || !month || !day) return "";
  return `${day}-${months[Number(month) - 1]}-${year}`;
}

function createdIso(value) {
  const text = String(value || "").trim();
  const dmy = text.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : "";
}

function branchLabel(state, id) {
  return state.branches?.find((row) => row.id === id)?.name || "";
}

export function copiedMandateScreen(kind, state, query = {}, user) {
  const revoke = kind === "revoke";
  const book = revoke ? REVOKE_MANDATE_SHEET : MANDATE_REPORT_SHEET;
  const from = query.from || book.from || "2025-10-01";
  const to = query.to || book.to || "";
  const scopeId = user ? branchScope(user) : "";
  const scopeName = scopeId ? branchLabel(state, scopeId).trim().toUpperCase() : "";
  const picked = (state.branches || []).find((row) => row.id === query.branchId);
  const wantBranch = String(query.branchName || picked?.name || "").trim().toUpperCase();
  const wantLoan = prdLoanId(query.mandateLoan);
  const wantStatus = String(query.mandateStatus || "").trim().toLowerCase();
  const search = String(query.customer || "").trim().toLowerCase();
  const loans = new Map();
  for (const loan of state.loans || []) {
    for (const key of [loan.loanNo, loan.legacyLoanNo]) {
      const id = prdLoanId(key);
      if (id && !loans.has(id)) loans.set(id, loan.id);
    }
  }
  const rows = [];
  for (const entry of book.rows) {
    const created = createdIso(entry.created);
    if (from && created && created < from) continue;
    if (to && created && created > to) continue;
    const branch = String(entry.branch || "").trim().toUpperCase();
    if (scopeName && branch !== scopeName) continue;
    if (wantBranch && branch !== wantBranch) continue;
    if (wantLoan && prdLoanId(entry.loanNo) !== wantLoan) continue;
    if (wantStatus && wantStatus !== "all" && String(entry.status || "").toLowerCase() !== wantStatus) continue;
    if (search) {
      const hay = `${entry.name || ""} ${entry.code || ""} ${entry.loanNo || ""}`.toLowerCase();
      if (!hay.includes(search)) continue;
    }
    rows.push({
      sno: rows.length + 1,
      mandate: entry.mandate,
      status: entry.status,
      frequency: entry.frequency,
      code: entry.code,
      loanNo: entry.loanNo,
      name: entry.name,
      created: entry.created,
      start: entry.start,
      end: entry.end,
      amount: entry.amount,
      branch: entry.branch,
      payLink: entry.payLink,
      _loanId: loans.get(prdLoanId(entry.loanNo)) || "",
    });
  }
  const columns = [
    { key: "sno", label: "SNo." },
    { key: "mandate", label: "Mandates Id" },
    { key: "status", label: "Mandates Status" },
    { key: "frequency", label: "Frequency" },
    { key: "code", label: "Customer ID" },
    { key: "loanNo", label: "Loan ID" },
    { key: "name", label: "Name" },
    { key: "created", label: "Create_Date" },
    { key: "start", label: "Start_Date" },
    { key: "end", label: "End_Date" },
  ];
  if (revoke) columns.push({ key: "amount", label: "Payment Amount", numeric: true, plain: true });
  columns.push({ key: "branch", label: "Branch Name" }, { key: "payLink", label: "Mandates Payment Link" });
  return {
    title: revoke ? "Revoke Mandates Report" : "Mandates Report",
    columns,
    rows,
    filters: [],
    rowView: "mandate",
    filterStyle: "mandate",
    caps: true,
    tableClass: "mandate-report-grid",
    defaultTo: to,
    stampStyle: "sheet",
    sheetFrom: from,
    sheetTitle: `Mandates Report Sheet ( Date From: ${sheetDate(from)} Date To: ${sheetDate(to)} )`,
    mandateCustomers: book.customers,
    mandateBranches: book.branches,
    mandateStatuses: book.statuses,
  };
}
