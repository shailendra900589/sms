import { localLoanReport, loanSnapshot } from "./loanReporting.js";
import { prdLoanId } from "./mandateService.js";
import { LOAN_ACCOUNT_SHEET } from "./loanAccountSheet.js";
import { CURRENT_MANDATE_SHEET } from "./currentMandateSheet.js";
import { DEFAULT_LOAN_SHEET } from "./defaultLoanSheet.js";
import { RECOVERY_COLLECTION_SHEET } from "./recoveryCollectionSheet.js";
import { RECOVERY_SUMMARY_SHEET } from "./recoverySummarySheet.js";
import { CUSTOMER_REPORT_SHEET } from "./customerReportSheet.js";
import { DEMAND_SHEET } from "./demandSheet.js";
import { EMPLOYEE_REPORT_SHEET } from "./employeeReportSheet.js";
import { DISBURSEMENT_SHEET } from "./disbursementSheet.js";
import { SETTLEMENT_SHEET } from "./settlementSheet.js";
import { CLOSED_LOAN_SHEET } from "./closedLoanSheet.js";
import { LOAN_EXPIRY_SHEET } from "./loanExpirySheet.js";
import { LOAN_GRANTOR_SHEET } from "./loanGrantorSheet.js";
import { copiedMandateScreen } from "./copiedMandateReports.js";
import { scrapeLegacyCustomerReport, scrapeLegacyDemandSheet, scrapeLegacyDisbursement, scrapeLegacyExpiry, scrapeLegacyMandateDetail, scrapeLegacyOnDateReport, scrapeLegacyRecoveryCollection, scrapeLegacySettlement } from "./legacyNirmaldharam.js";
import { loadCollectionSheet } from "./reportStore.js";
import { businessTodayISO, formatDate, round, todayISO } from "./format.js";
import { DISTRICTS, STATES } from "./places.js";
import { balance, dueBreakdown, buildSchedule, closeLastEmi, decorateLoan, emiAmount, feeBreakup, movement } from "./finance.js";
import { branchScope, inScope, sum } from "./guard.js";

const LOAN_COLS = [
  { key: "loanNo", label: "Loan No" },
  { key: "name", label: "Customer" },
  { key: "branch", label: "Branch" },
  { key: "plan", label: "Plan" },
  { key: "amount", label: "Amount", numeric: true },
  { key: "os", label: "Outstanding", numeric: true },
  { key: "dpd", label: "DPD", numeric: true },
  { key: "status", label: "Status" },
];

function asOf(query) {
  return query.to || query.date || todayISO();
}

function loanMatches(loan, query) {
  if (query.branchId && loan.branchId !== query.branchId) return false;
  if (query.loanId && loan.id !== query.loanId) return false;
  if (query.loanTypeId && loan.loanTypeId !== query.loanTypeId) return false;
  if (query.center && loan.center !== query.center) return false;
  if (query.employeeId && loan.employeeId !== query.employeeId) return false;
  if (query.userId && loan.employeeId !== query.userId) return false;
  if (query.planId && loan.planId !== query.planId) return false;
  if (query.purpose && String(loan.purpose || "").toLowerCase() !== String(query.purpose).toLowerCase()) return false;
  if (query.status === "Sanctioned") return Boolean(loan.disburseDate);
  if (query.status === "Active" && loan.status === "Closed") return false;
  if (query.status === "Close" && loan.status !== "Closed") return false;
  if (query.status && !["Active", "Close"].includes(query.status) && loan.status !== query.status) return false;
  if (query.npa === "NPA" && loan.status !== "NPA") return false;
  if (query.npa === "Regular" && loan.status === "NPA") return false;
  return true;
}

function customerKind(state, row) {
  const first = state.loans.filter((loan) => loan.customerId === row.loan.customerId).sort((a, b) => String(a.createdOn).localeCompare(String(b.createdOn)))[0];
  return first?.id === row.loan.id ? "NEW" : "OLD";
}

function views(state, query) {
  const q = String(query.q || query.customer || "").toLowerCase();
  return state.loans
    .filter((loan) => loanMatches(loan, query))
    .map((loan) => decorateLoan(state, loan, asOf(query)))
    .filter((row) => !query.customerType || customerKind(state, row) === query.customerType)
    .filter((row) => !q || `${row.name} ${row.customer.code || ""} ${row.loan.loanNo} ${row.loan.applicationNo} ${row.loan.guarantor}`.toLowerCase().includes(q));
}

function loanRow(row) {
  return {
    loanNo: row.loan.loanNo,
    name: row.name,
    branch: row.branchName,
    plan: row.loan.planName,
    amount: row.loan.amount,
    os: row.osP,
    dpd: row.dpd,
    status: row.loan.status,
  };
}

function inRange(date, query) {
  if (!date) return !query.from && !query.to;
  if (query.from && date < query.from) return false;
  if (query.to && date > query.to) return false;
  return true;
}

function screen(title, columns, rows, filters = ["branch", "from", "to", "q"], extra = {}) {
  return { title, columns, rows, filters, ...extra };
}

function branchName(state, id) {
  return state.branches.find((row) => row.id === id)?.name || "";
}

function headName(state, id) {
  return state.heads.find((row) => row.id === id)?.name || "";
}

function employeeName(state, id) {
  return state.employees.find((row) => row.id === id)?.name || "";
}

function voucherRows(state, query, type) {
  return state.vouchers
    .filter((row) => row.type === type && (!query.branchId || row.branchId === query.branchId) && inRange(row.date, query))
    .map((row) => ({
      no: row.no,
      date: formatDate(row.date),
      branch: branchName(state, row.branchId),
      narration: row.narration,
      amount: sum(row.lines, (line) => line.dr),
      status: row.status,
    }));
}

const VOUCHER_COLS = [
  { key: "no", label: "Voucher No" },
  { key: "date", label: "Date" },
  { key: "branch", label: "Branch" },
  { key: "narration", label: "Narration" },
  { key: "amount", label: "Amount", numeric: true },
  { key: "status", label: "Status" },
];

export const REPORTS = {
  "rpt-customer": (state, query, user) => CUSTOMER_REPORT_SHEET.rows?.length
    ? customerReport(state, query, user) : localLoanReport("customer", state, query, user),
  "employee-report": (state, query, user) => employeeReport(state, query, user),
  "employee-salary-report": (state, query) => screen("Employee Salary Details", [
    { key: "name", label: "Employee" },
    { key: "branch", label: "Branch" },
    { key: "month", label: "Month" },
    { key: "gross", label: "Gross", numeric: true },
    { key: "deduction", label: "Deduction", numeric: true },
    { key: "net", label: "Net", numeric: true },
  ], state.slips.filter((row) => (!query.employeeId || row.employeeId === query.employeeId) && (!query.from || row.month >= query.from.slice(0, 7)) && (!query.to || row.month <= query.to.slice(0, 7))).map((row) => ({
    name: employeeName(state, row.employeeId),
    branch: branchName(state, row.branchId),
    month: row.month,
    gross: row.gross,
    deduction: row.deduction,
    net: row.net,
  })), ["from", "to", "employee"]),
  "salary-report": (state, query) => screen("Salary Details", [
    { key: "month", label: "Month" },
    { key: "name", label: "Employee" },
    { key: "basic", label: "Basic", numeric: true },
    { key: "net", label: "Net Paid", numeric: true },
  ], state.slips.filter((row) => (!query.branchId || row.branchId === query.branchId) && (!query.employeeId || row.employeeId === query.employeeId) && (!query.from || row.month >= query.from.slice(0, 7)) && (!query.to || row.month <= query.to.slice(0, 7))).map((row) => ({
    month: row.month,
    name: employeeName(state, row.employeeId),
    basic: row.basic,
    net: row.net,
  })), ["branch", "from", "to", "employee"]),
  "leave-report": (state, query) => attendanceReport(state, query, ["L"], "Employee Leave Details", ["from", "to", "employee"]),
  "absent-report": (state, query) => attendanceReport(state, query, ["A", "H"], "Employee Absent Details", ["employee"]),
  "list-groups": (state) => screen("List of Account Groups", [
    { key: "code", label: "Code" },
    { key: "name", label: "Group" },
    { key: "under", label: "Closes To" },
    { key: "nature", label: "Nature" },
  ], state.groups.map((row) => ({ code: row.code, name: row.name, under: row.under, nature: row.nature })), []),
  "list-heads": (state) => screen("List of Account Heads", [
    { key: "code", label: "Code" },
    { key: "name", label: "Account" },
    { key: "group", label: "Group" },
    { key: "nature", label: "Nature" },
  ], state.heads.map((row) => ({
    code: row.code,
    name: row.name,
    group: state.groups.find((item) => item.id === row.groupId)?.name || "",
    nature: row.nature,
  })), []),
  "cash-receipt-report": (state, query) => screen("Cash Reciept Voucher Report", VOUCHER_COLS, voucherRows(state, query, "CR")),
  "cash-payment-report": (state, query) => screen("Cash Payment Voucher Report", VOUCHER_COLS, voucherRows(state, query, "CP")),
  "bank-receipt-report": (state, query) => screen("Bank Reciept Voucher Report", VOUCHER_COLS, voucherRows(state, query, "BR")),
  "bank-payment-report": (state, query) => screen("Bank Payment Voucher Report", VOUCHER_COLS, voucherRows(state, query, "BP")),
  "journal-report": (state, query) => screen("Journal Voucher Report", VOUCHER_COLS, voucherRows(state, query, "JV")),
  "contra-report": (state, query) => screen("Contra Voucher Report", VOUCHER_COLS, voucherRows(state, query, "CV")),
  "fund-transfer-report": (state, query) => screen("Branch To Branch Fund Transfer Report", VOUCHER_COLS, voucherRows(state, query, "BT")),
  "ledger-report": (state, query) => ledger(state, query),
  "profit-loss": (state, query) => profitAndLoss(state, query),
  "cash-bank-report": (state, query) => cashBank(state, query),
  "rpt-dealers": (state, query) => dealers(state, query),
  "rpt-demand": (state, query, user) => DEMAND_SHEET.groups?.length
    ? demand(state, query, user) : localLoanReport("demand", state, query, user),
  "rpt-consumer": (state, query) => consumerGuide(state, query),
  "rpt-cibil": (state, query) => mfiSheet(state, query, "MFI Report", ["txt", "xls", "doc"]),
  "rpt-target": (state, query) => target(state, query),
  "rpt-disbursement": (state, query, user) => DISBURSEMENT_SHEET.books?.length
    ? disbursementReport(state, query, user) : localLoanReport("disbursement", state, query, user),
  "rpt-recovery": (state, query, user) => RECOVERY_COLLECTION_SHEET.rows?.length
    ? recoveryCollection(state, query, user) : localLoanReport("recovery", state, query, user),
  "rpt-recovery-summary": (state, query, user) => RECOVERY_SUMMARY_SHEET.rows?.length
    ? recoverySummary(state, query, false) : localLoanReport("recovery-new", state, query, user),
  "rpt-recovery-new": (state, query, user) => RECOVERY_SUMMARY_SHEET.rows?.length
    ? recoverySummary(state, query, true, user) : localLoanReport("recovery-new", state, query, user),
  "rpt-settlement": (state, query, user) => settlementReport(state, query, user),
  "rpt-closed": (state, query, user) => closedLoans(state, query, user),
  "rpt-extra": (state, query) => extraPaid(state, query),
  "rpt-expiry": (state, query, user) => LOAN_EXPIRY_SHEET.rows?.length
    ? expiryReport(state, query, user) : localLoanReport("expiry", state, query, user),
  "rpt-guarantor": (state, query, user) => guarantorReport(state, query, user),
  "rpt-loan-card": (state, query, user) => loanCard(state, query, null, user),
  "rpt-fixed-card": (state, query) => loanCard(state, query, "Flat"),
  "rpt-branch": (state, query) => branchSummary(state, query, false),
  "rpt-branch-new": (state, query) => branchSummary(state, query, true),
  "rpt-fees": (state, query) => feeReport(state, query),
  "rpt-due-emi": (state, query) => dueEmi(state, query),
  "rpt-accounts": (state, query, user) => LOAN_ACCOUNT_SHEET?.length
    ? loanAccountReport(state, query, user) : localLoanReport("accounts", state, query, user),
  "rpt-default": (state, query, user) => DEFAULT_LOAN_SHEET?.length
    ? defaultLoanReport(state, query, user) : localLoanReport("default", state, query, user),
  "rpt-mandates": (state, query, user) => mandates(state, query, (_loan, entry) => ["Active", "Pending", "Paused"].includes(entry?.status || _loan.mandateStatus) || (!entry && !_loan.mandateStatus), "Mandates Report", user),
  "rpt-mandates-current": (state, query, user) => currentMandateScreen(state, user, query),
  "rpt-mandates-revoke": (state, query, user) => mandates(state, query, (_loan, entry) => ["Revoked", "Completed"].includes(entry?.status || _loan.mandateStatus), "Revoke Mandates Report", user),
  "rpt-documents": (state, query) => screen("Member Document Report", [
    { key: "sno", label: "SNo." },
    { key: "code", label: "Member ID" },
    { key: "name", label: "Name" },
    { key: "branch", label: "Branch" },
    { key: "loanNo", label: "Loan ID" },
    { key: "applicant", label: "Applicant" },
    { key: "coApplicant", label: "Co-applicant" },
    { key: "guarantor", label: "Guarantor" },
    { key: "security", label: "Security" },
  ], views(state, query).map((row, index) => ({
    sno: index + 1,
    code: row.customer.code || "",
    name: row.name,
    branch: row.branchName,
    loanNo: row.loan.loanNo,
    applicant: row.loan.docs?.applicant || "",
    coApplicant: row.loan.docs?.coApplicant || "",
    guarantor: row.loan.docs?.guarantor || "",
    security: row.loan.docs?.security || "",
  })), ["branch", "customer"]),
  "rpt-insurance": (state, query) => memberSheet(state, query),
  "rpt-mfi-sample": (state, query) => mfiSheet(state, query, "Sample MFI Data", ["xls"], 8),
  "rpt-mfi": (state, query) => mfiSheet(state, query, "MFI Data", ["xls", "doc"]),
  "rpt-kkmfa": (state, query) => purposeOutstanding(state, query),
};

function sheetDate(iso) {
  if (!iso) return "";
  const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  const [y, m, d] = String(iso).slice(0, 10).split("-");
  if (!d || !m || !y) return String(iso);
  return `${d}-${months[Number(m) - 1]}-${y}`;
}

function cardGridDate(iso) {
  if (!iso) return "";
  const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  const [y, m, d] = String(iso).slice(0, 10).split("-");
  if (!d || !m || !y) return String(iso);
  return `${d} ${months[Number(m) - 1]} ${y}`;
}

function attendanceReport(state, query, statuses, title, filters = ["from", "to", "branch"]) {
  return screen(title, [
    { key: "date", label: "Date" },
    { key: "name", label: "Employee" },
    { key: "branch", label: "Branch" },
    { key: "status", label: "Status" },
  ], state.attendance.filter((row) => statuses.includes(row.status) && (!query.branchId || row.branchId === query.branchId) && (!query.employeeId || row.employeeId === query.employeeId) && inRange(row.date, query)).map((row) => ({
    date: formatDate(row.date),
    name: employeeName(state, row.employeeId),
    branch: branchName(state, row.branchId),
    status: row.status,
  })), filters);
}

function parts(iso) {
  const [y, m, d] = String(iso || "").slice(0, 10).split("-");
  return d && m && y ? { y, m, d } : null;
}

function bureauDate(iso, withTime = false) {
  const date = parts(iso);
  if (!date) return "";
  const text = `${Number(date.d)}/${Number(date.m)}/${date.y}`;
  return withTime ? `${text} 12:00:00` : text;
}

function packDate(iso) {
  const date = parts(iso);
  return date ? `${date.d}${date.m}${date.y}` : "";
}

function weekDay(iso) {
  const date = parts(iso);
  if (!date) return "";
  return ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][new Date(Date.UTC(Number(date.y), Number(date.m) - 1, Number(date.d))).getUTCDay()] || "";
}

function charges(loan) {
  const stored = loan?.fee;
  const breakup = feeBreakup(loan, Number(loan?.amount) || 0);
  if (stored && typeof stored === "object") return { ...breakup, ...stored };
  if (typeof stored === "number" && stored > 0) return { ...breakup, processing: stored };
  return breakup;
}

function overdueAmount(row, asOfDate = todayISO()) {
  return Math.round(row.inst.filter((item) => item.status !== "Paid" && item.dueDate < asOfDate).reduce((total, item) => total + item.total - item.paidPrincipal - item.paidInterest - Number(item.paidCollection || 0), 0) * 100) / 100;
}

function paidExtra(state, loanId) {
  const fromCollections = sum(state.collections.filter((row) => row.loanId === loanId), (row) => Number(row.allocation?.extra) || 0);
  const fromExtras = sum((state.extras || []).filter((row) => row.loanId === loanId && (!row.paymentType || row.paymentType === "Extra Paid")), (row) => row.amount);
  return Math.round((fromCollections + fromExtras) * 100) / 100;
}

function paidLate(state, loanId) {
  return Math.round(sum(state.collections.filter((row) => row.loanId === loanId), (row) => Number(row.allocation?.late) || 0) * 100) / 100;
}

function lastPayment(state, loanId) {
  return state.collections.filter((row) => row.loanId === loanId).map((row) => row.date).sort().at(-1) || "";
}

function emiOf(row) {
  return row.inst[0]?.total || emiAmount(row.loan.amount, row.loan.rate, row.loan.tenure, row.loan.method, row.loan.frequency);
}

const ACCOUNT_COLS = [
  { key: "sno", label: "SNo." },
  { key: "branch", label: "Branch" },
  { key: "code", label: "Customer ID" },
  { key: "name", label: "Borrower Name" },
  { key: "loanNo", label: "Loan ID" },
  { key: "sanctioned", label: "Sanctioned Amt.", numeric: true },
  { key: "interest", label: "Total Interest", numeric: true },
  { key: "totalLoan", label: "Total Loan Amount", numeric: true },
  { key: "interestPaid", label: "Total Interest Paid", numeric: true },
  { key: "principalPaid", label: "Total Principal Paid", numeric: true },
  { key: "latePaid", label: "Late Fee Paid", numeric: true },
  { key: "extraPaid", label: "Extra Paid Amount", numeric: true },
  { key: "totalPaid", label: "Total Paid", numeric: true },
  { key: "interestDue", label: "Total Interest Due", numeric: true },
  { key: "principalDue", label: "Total Principal Due", numeric: true },
  { key: "totalDue", label: "Total Due", numeric: true },
];

function slashDate(iso) {
  const [year, month, day] = String(iso || "").slice(0, 10).split("-");
  return day && month && year ? `${day}/${month}/${year}` : "";
}

function bucketHas(dpd, bucket) {
  const days = Number(dpd) || 0;
  if (bucket === "3") return days <= 3;
  if (bucket === "7") return days >= 4 && days <= 7;
  if (bucket === "15") return days >= 8 && days <= 15;
  if (bucket === "30") return days >= 16 && days <= 30;
  if (bucket === "500") return days > 30;
  return true;
}

function defaultLoanReport(state, query, user) {
  const money = (key, label) => ({ key, label, numeric: true, plain: true });
  const columns = [
    { key: "sno", label: "SNo." },
    { key: "branch", label: "Branch" },
    { key: "code", label: "Customer ID" },
    { key: "name", label: "Name" },
    { key: "loanNo", label: "Loan ID" },
    { key: "phone", label: "Customer. Phone" },
    { key: "guarantor", label: "Guarantor Name" },
    { key: "guarantorPhone", label: "Guarantor Phone" },
    { key: "disburse", label: "Disb.Date" },
    { key: "closed", label: "Closed.Date" },
    { key: "instDate", label: "InstDate" },
    { key: "pending", label: "No Of Pending Inst" },
    money("emi", "Installment Amt"),
    money("due", "Due Amt"),
    money("paid", "Total Paid Amt"),
    money("totalDue", "Total Due Amt"),
  ];
  const byLoan = new Map();
  for (const loan of state.loans || []) {
    for (const key of [loan.loanNo, loan.legacyLoanNo]) {
      const digits = loanDigits(key);
      if (digits && !byLoan.has(digits)) byLoan.set(digits, loan);
    }
  }
  const customer = (state.customers || []).find((row) => row.id === query.customerId);
  const branch = (state.branches || []).find((row) => row.id === query.branchId);
  const scopeId = user ? branchScope(user) : "";
  const scopeName = scopeId ? branchName(state, scopeId).trim().toUpperCase() : "";
  const wantBranch = String(branch?.name || "").trim().toUpperCase();
  const wantCode = String(customer?.code || "").trim().toUpperCase();
  const wantNpa = String(query.npaStatus || "");
  const list = DEFAULT_LOAN_SHEET.filter((row) => {
    const branchText = String(row.branch || "").trim().toUpperCase();
    if (scopeName && branchText !== scopeName) return false;
    if (wantBranch && branchText !== wantBranch) return false;
    if (wantCode && String(row.code || "").trim().toUpperCase() !== wantCode) return false;
    const loan = byLoan.get(loanDigits(row.loanNo));
    if (query.employeeId && loan?.employeeId !== query.employeeId) return false;
    if (query.collectorId && loan?.employeeId !== query.collectorId) return false;
    if (query.planId && loan?.planId !== query.planId) return false;
    if (query.bucket && !bucketHas(row.pending, query.bucket)) return false;
    const npa = loan?.status === "NPA";
    if (wantNpa === "Yes" && npa) return false;
    if (wantNpa === "No" && !npa) return false;
    return true;
  });
  const rows = list.map((row, index) => ({ ...row, sno: index + 1 }));
  if (rows.length) {
    const totalOf = (key) => round(rows.reduce((total, row) => total + Number(row[key] || 0), 0));
    rows.push({
      _tone: "total",
      sno: "",
      branch: "",
      code: "",
      name: "",
      loanNo: "",
      phone: "",
      guarantor: "",
      guarantorPhone: "",
      disburse: "",
      closed: "",
      instDate: "",
      pending: "Total :",
      emi: totalOf("emi"),
      due: totalOf("due"),
      paid: totalOf("paid"),
      totalDue: totalOf("totalDue"),
    });
  }
  return screen("Default Loan Accounts (Due Installments)", columns, rows, ["to", "branch", "employee", "customerId", "product", "collector", "bucket", "npaStatus"], {
    filterStyle: "criteria",
    caps: true,
    stampStyle: "sheet",
    hideLetter: true,
    sheetHeading: "Default Loan Accounts Sheet",
    sheetNote: "Loan Accounts of Pending Installments ( )",
    customers: (state.customers || []).map((row) => ({ value: row.id, label: `${row.code}; ${row.name}` })),
  });
}

function isBookClosed(loan) {
  return String(loan?.status || "") === "Closed";
}

function loanDigits(value) {
  return String(value || "").replace(/\D/g, "").replace(/^0+/, "");
}

function loanAccountReport(state, query, user) {
  const money = (key, label) => ({ key, label, numeric: true, plain: true });
  const columns = [
    { key: "sno", label: "SNo." },
    { key: "branch", label: "Branch" },
    { key: "code", label: "Customer ID" },
    { key: "name", label: "Borrower Name" },
    { key: "loanNo", label: "Loan ID" },
    money("sanctioned", "Sanctioned Amt."),
    money("principle", "Total Principle"),
    money("interest", "Total Interest"),
    money("totalLoan", "Total Loan Amount"),
    money("interestPaid", "Total Interest Paid"),
    money("principalPaid", "Total Principal Paid"),
    money("latePaid", "Late Fee Paid"),
    money("extraPaid", "Extra Paid Amount"),
    money("totalPaid", "Total Paid"),
    money("interestDue", "Total Interest Due"),
    money("principalDue", "Total Principal Due"),
    money("totalDue", "Total Due"),
  ];
  const byLoan = new Map();
  for (const loan of state.loans || []) {
    for (const key of [loan.loanNo, loan.legacyLoanNo]) {
      const digits = loanDigits(key);
      if (digits && !byLoan.has(digits)) byLoan.set(digits, loan);
    }
  }
  const customer = (state.customers || []).find((row) => row.id === query.customerId);
  const branch = (state.branches || []).find((row) => row.id === query.branchId);
  const scopeId = user ? branchScope(user) : "";
  const scopeName = scopeId ? branchName(state, scopeId).trim().toUpperCase() : "";
  const wantBranch = String(branch?.name || "").trim().toUpperCase();
  const wantCode = String(customer?.code || "").trim().toUpperCase();
  const wantNpa = String(query.npaStatus || "");
  const list = LOAN_ACCOUNT_SHEET.filter((row) => {
    const branchName = String(row.branch || "").trim().toUpperCase();
    if (scopeName && branchName !== scopeName) return false;
    if (wantBranch && branchName !== wantBranch) return false;
    if (wantCode && String(row.code || "").trim().toUpperCase() !== wantCode) return false;
    const loan = byLoan.get(loanDigits(row.loanNo));
    if (query.employeeId && loan?.employeeId !== query.employeeId) return false;
    if (query.planId && loan?.planId !== query.planId) return false;
    const npa = loan?.status === "NPA";
    if (wantNpa === "Yes" && npa) return false;
    if (wantNpa === "No" && !npa) return false;
    return true;
  });
  const rows = list.map((row, index) => ({
    sno: index + 1,
    branch: row.branch,
    code: row.code,
    name: row.name,
    loanNo: row.loanNo,
    sanctioned: row.sanctioned,
    principle: row.principle,
    interest: row.interest,
    totalLoan: row.totalLoan,
    interestPaid: row.interestPaid,
    principalPaid: row.principalPaid,
    latePaid: row.latePaid,
    extraPaid: row.extraPaid,
    totalPaid: row.totalPaid,
    interestDue: row.interestDue,
    principalDue: row.principalDue,
    totalDue: row.totalDue,
  }));
  if (rows.length) {
    const totalOf = (key) => round(rows.reduce((total, row) => total + Number(row[key] || 0), 0));
    rows.push({
      _tone: "total",
      sno: "",
      branch: "",
      code: "",
      name: "",
      loanNo: "TOTAL :",
      sanctioned: totalOf("sanctioned"),
      principle: totalOf("principle"),
      interest: totalOf("interest"),
      totalLoan: totalOf("totalLoan"),
      interestPaid: totalOf("interestPaid"),
      principalPaid: totalOf("principalPaid"),
      latePaid: totalOf("latePaid"),
      extraPaid: totalOf("extraPaid"),
      totalPaid: totalOf("totalPaid"),
      interestDue: totalOf("interestDue"),
      principalDue: totalOf("principalDue"),
      totalDue: totalOf("totalDue"),
    });
  }
  return screen("Loan Account Report", columns, rows, ["to", "branch", "employee", "customerId", "product", "npaStatus"], {
    filterStyle: "account",
    caps: true,
    stampStyle: "sheet",
    hideLetter: true,
    sheetHeading: "Default Loan Accounts Sheet",
    sheetNote: "Loan Accounts of Pending Installments ( )",
    customers: (state.customers || []).map((row) => ({ value: row.id, label: `${row.code}; ${row.name}` })),
  });
}

function accountRow(state, row, index) {
  const interest = sum(row.inst, (item) => item.interest);
  const extra = paidExtra(state, row.loan.id);
  const late = paidLate(state, row.loan.id);
  const totalPaid = Math.round((row.paidP + row.paidI + late + extra) * 100) / 100;
  return {
    sno: index + 1,
    branch: row.branchName,
    code: row.customer.code || "",
    name: row.name,
    loanNo: row.loan.loanNo,
    sanctioned: row.loan.amount,
    interest,
    totalLoan: Math.round((row.loan.amount + interest) * 100) / 100,
    interestPaid: row.paidI,
    principalPaid: row.paidP,
    latePaid: late,
    extraPaid: extra,
    totalPaid,
    interestDue: row.osI,
    principalDue: row.osP,
    totalDue: Math.round((row.osP + row.osI) * 100) / 100,
  };
}

const CONSUMER_COLS = [
  { key: "sno", label: "SNo." },
  { key: "name", label: "Consumer Name" },
  { key: "dob", label: "Date Of Birth" },
  { key: "gender", label: "Gender" },
  { key: "pan", label: "PAN" },
  { key: "mobile", label: "Mobile No" },
  { key: "mobileType", label: "MobileNo Type" },
  { key: "mobile2", label: "MobileNo2" },
  { key: "mobileType2", label: "MobileNo Type" },
  { key: "email", label: "EmailId" },
  { key: "address", label: "Consumer Address" },
  { key: "state", label: "StateCode" },
  { key: "district", label: "Permanent District" },
  { key: "pin", label: "Permanant Pincode" },
  { key: "addressCategory", label: "AddressCategory" },
  { key: "address2", label: "ConsumerAddress2" },
  { key: "state2", label: "StateCode2" },
  { key: "district2", label: "Present District" },
  { key: "pin2", label: "PinCode2" },
  { key: "addressCategory2", label: "AddressCategory2" },
  { key: "member", label: "MemberCode" },
  { key: "memberShort", label: "Member Short Name" },
  { key: "aadhaar", label: "Aadhar No" },
  { key: "lastPay", label: "Last Payment Date" },
  { key: "account", label: "Account No" },
  { key: "accountType", label: "Account Type" },
  { key: "ownership", label: "Ownership Indicater" },
  { key: "disburse", label: "Disbursment Date" },
  { key: "reported", label: "Date Reported" },
  { key: "sanctioned", label: "Sanctioned Amount", numeric: true },
  { key: "balance", label: "CurrentBalance", numeric: true },
  { key: "overdue", label: "OverDueAmount", numeric: true },
  { key: "dpd", label: "OverDueDays" },
  { key: "asset", label: "Assets Classification" },
  { key: "tenure", label: "No Of Installment" },
  { key: "rate", label: "Rate Of Intrest" },
  { key: "emi", label: "Emi Amount", numeric: true },
  { key: "frequency", label: "Payment Frequency" },
  { key: "facility", label: "Credit Facility Status" },
  { key: "suit", label: "Suit Filed" },
];

function consumerGuide(state, query) {
  const rows = views(state, query).filter((row) => row.loan.disburseDate).map((row, index) => {
    const person = row.customer;
    const aadhaar = person.aadhaarLast4 ? `XXXXXXXX${person.aadhaarLast4}` : "";
    return {
      sno: index + 1,
      name: row.name,
      dob: bureauDate(person.dob),
      gender: person.gender === "Male" ? "1" : person.gender === "Female" ? "2" : "3",
      pan: person.pan || "",
      mobile: person.mobile || "",
      mobileType: person.mobile ? "01" : "",
      mobile2: person.mobile2 || "",
      mobileType2: "01",
      email: person.email || "",
      address: person.address || "",
      state: "33",
      district: person.city || "",
      pin: person.pin || "",
      addressCategory: "01",
      address2: person.address || "",
      state2: "33",
      district2: person.city || "",
      pin2: person.pin || "",
      addressCategory2: "02",
      member: person.code || "",
      memberShort: "NDMF",
      aadhaar,
      lastPay: bureauDate(lastPayment(state, row.loan.id), true),
      account: row.loan.loanNo,
      accountType: "",
      ownership: "1",
      disburse: packDate(row.loan.disburseDate),
      reported: packDate(asOf(query)),
      sanctioned: row.loan.amount,
      balance: row.osP,
      overdue: overdueAmount(row, asOf(query)),
      dpd: row.dpd,
      asset: row.dpd > 90 ? "03" : row.dpd > 0 ? "02" : "01",
      tenure: row.loan.tenure,
      rate: row.loan.rate,
      emi: emiOf(row),
      frequency: "03",
      facility: row.loan.status === "Closed" ? "03" : row.dpd > 0 ? "02" : "01",
      suit: "00",
    };
  });
  return screen("Consumer Guid 70 Report", CONSUMER_COLS, rows, ["from", "to", "branch", "loanType", "center", "user", "customer", "status", "purpose", "customerType"], {
    labels: { to: "Date To", customer: "Customer Name" },
    exports: ["txt", "xls", "doc"],
  });
}

const MFI_COLS = [
  { key: "sno", label: "Sr No." },
  { key: "segment", label: "Segment Identifier" },
  { key: "member", label: "Member Identifier" },
  { key: "branch", label: "Branch Identifier" },
  { key: "center", label: "Kendra/Centre Iden." },
  { key: "group", label: "Group Identifier" },
  { key: "name", label: "Member Name" },
  { key: "dob", label: "Member DOB" },
  { key: "gender", label: "Gender Type" },
  { key: "aadhaar", label: "Member AdharNo" },
  { key: "spouse", label: "Spouse Name" },
  { key: "nominee", label: "Nominee Name" },
  { key: "relation", label: "Nominee Relation" },
  { key: "nomineeAge", label: "Nominee Age" },
  { key: "nomineeDob", label: "Nominee DOB" },
  { key: "idType", label: "Identity Type" },
  { key: "idNo", label: "Identity No" },
  { key: "mobile", label: "Mobile No" },
  { key: "income", label: "Yearly Income", numeric: true },
  { key: "groupLead", label: "Group Lead. indicator" },
  { key: "centerLead", label: "Center Lead. indicator" },
  { key: "segment2", label: "Segment Identifier" },
  { key: "address", label: "Memb's Parm. Address" },
  { key: "address2", label: "Memb's Curr. Address" },
  { key: "groupLead2", label: "Group Lead. indicator" },
  { key: "branch2", label: "Branch Identifier" },
  { key: "center2", label: "Kendra/Centre Iden." },
  { key: "category", label: "Loan Category" },
  { key: "group2", label: "Group Identifier" },
  { key: "purpose", label: "Loan Purpose" },
  { key: "accountStatus", label: "Account Status" },
  { key: "appliedOn", label: "Application Date" },
  { key: "sanctionedOn", label: "Sanctioned Date" },
  { key: "disbursedOn", label: "Date Disbursed" },
  { key: "applied", label: "Applied Amount", numeric: true },
  { key: "sanctioned", label: "Loan Amt Sanctioned", numeric: true },
  { key: "disbursed", label: "Total Amt Disbursed", numeric: true },
  { key: "tenure", label: "Number of Inst." },
  { key: "emi", label: "Minimum Amt Due/Inst. Amt", numeric: true },
  { key: "balance", label: "CurrentBalance", numeric: true },
  { key: "overdue", label: "Amount Overdue (Rs)", numeric: true },
  { key: "cover", label: "Sum Assured /Coverage", numeric: true },
  { key: "meeting", label: "Agreed meeting day of the week" },
];

function mfiSheet(state, query, title, exports, limit = 0) {
  let list = views(state, query).filter((row) => row.loan.disburseDate);
  if (limit) list = list.slice(0, limit);
  const rows = list.map((row, index) => {
    const person = row.customer;
    const fee = charges(row.loan);
    return {
      sno: index + 1,
      segment: "CNS",
      member: person.code || "",
      branch: row.branch?.code || row.branchName,
      center: row.loan.center || "",
      group: row.loan.center || "",
      name: row.name,
      dob: bureauDate(person.dob),
      gender: person.gender || "",
      aadhaar: person.aadhaarLast4 ? `XXXXXXXX${person.aadhaarLast4}` : "",
      spouse: person.guardian || "",
      nominee: person.nominee || "",
      relation: person.nomineeRelation || "",
      nomineeAge: "",
      nomineeDob: "",
      idType: person.pan ? "PAN" : person.aadhaarLast4 ? "Aadhaar" : "",
      idNo: person.pan || (person.aadhaarLast4 ? `XXXXXXXX${person.aadhaarLast4}` : ""),
      mobile: person.mobile || "",
      income: person.income || 0,
      groupLead: "N",
      centerLead: "N",
      segment2: "ACCT",
      address: person.address || "",
      address2: person.address || "",
      groupLead2: "N",
      branch2: row.branch?.code || row.branchName,
      center2: row.loan.center || "",
      category: row.loan.planName || "MSME",
      group2: row.loan.center || "",
      purpose: row.loan.purpose || "",
      accountStatus: row.loan.status === "Closed" ? "C" : row.loan.status === "NPA" ? "N" : "A",
      appliedOn: bureauDate(row.loan.createdOn),
      sanctionedOn: bureauDate(row.loan.createdOn),
      disbursedOn: bureauDate(row.loan.disburseDate),
      applied: row.loan.amount,
      sanctioned: row.loan.amount,
      disbursed: row.loan.amount,
      tenure: row.loan.tenure,
      emi: emiOf(row),
      balance: row.osP,
      overdue: overdueAmount(row, asOf(query)),
      cover: fee.insurance || row.loan.insurance || 0,
      meeting: weekDay(row.loan.disburseDate),
    };
  });
  const filters = title.startsWith("Sample") ? ["branch", "center", "customer", "loan"] : ["branch", "center", "customer", "loan"];
  return screen(title, MFI_COLS, rows, filters, {
    labels: { customer: "Member ID" },
    exports,
    loans: state.loans.filter((loan) => loan.disburseDate).map((loan) => ({ value: loan.id, label: loan.loanNo })),
  });
}

function dealers(state, query) {
  const map = new Map();
  const named = String(query.customer || "").toLowerCase();
  for (const row of views(state, { ...query, customer: "" }).filter((item) => item.loan.disburseDate && inRange(item.loan.disburseDate, query))) {
    const key = row.employee?.id || row.loan.employeeId || row.branchName;
    const current = map.get(key) || {
      name: row.employee?.name || "Branch Desk",
      user: row.employee?.code || "",
      branch: row.branchName,
      status: row.employee?.status === "Active" ? "Approved" : "Pending",
      customers: new Set(),
      amount: 0,
      os: 0,
    };
    current.customers.add(row.loan.customerId);
    current.amount += row.loan.amount;
    current.os += row.osP;
    map.set(key, current);
  }
  let rows = [...map.values()].map((row, index) => ({
    sno: index + 1,
    name: row.name,
    user: row.user,
    branch: row.branch,
    status: row.status,
    customers: row.customers.size,
    amount: Math.round(row.amount * 100) / 100,
    os: Math.round(row.os * 100) / 100,
  }));
  if (named) rows = rows.filter((row) => row.name.toLowerCase().includes(named));
  if (query.dealerStatus) rows = rows.filter((row) => row.status === query.dealerStatus);
  return screen("Dealers Report", [
    { key: "sno", label: "SNo." },
    { key: "name", label: "Dealer Name" },
    { key: "user", label: "User ID" },
    { key: "branch", label: "Branch" },
    { key: "status", label: "Dealer Status" },
    { key: "customers", label: "Customers" },
    { key: "amount", label: "Loan Amount", numeric: true },
    { key: "os", label: "Outstanding", numeric: true },
  ], rows, ["from", "to", "user", "customer", "dealerStatus"], { labels: { to: "Date To", customer: "Dealer Name" }, exports: ["xls", "doc"] });
}

const EMPLOYEE_COLUMNS = [
  { key: "sno", label: "SNo." },
  { key: "code", label: "Employee ID" },
  { key: "name", label: "Employee Name" },
  { key: "position", label: "position" },
  { key: "mobile", label: "Mobile No." },
  { key: "date", label: "Date" },
  { key: "introducer", label: "Introducer Name" },
  { key: "introducerId", label: "Introducer ID" },
  { key: "branch", label: "Branch" },
];

function legacyDayToIso(value) {
  const match = String(value || "").match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/);
  if (!match) return "";
  const month = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(match[2].toLowerCase());
  return month < 0 ? "" : `${match[3]}-${String(month + 1).padStart(2, "0")}-${match[1].padStart(2, "0")}`;
}

function employeeReport(state, query, user) {
  const book = EMPLOYEE_REPORT_SHEET;
  const { scopeName, wantBranch } = sheetBranchWanted(state, query, user);
  const wantCode = String(query.employeeId || "");
  const wantPosition = String(query.positionId || "").trim().toUpperCase();
  const rows = book.rows.filter((row) => {
    if (!branchOk(row.branch, scopeName, wantBranch)) return false;
    if (wantCode && row.code !== wantCode) return false;
    if (wantPosition && row.position.trim().toUpperCase() !== wantPosition) return false;
    const iso = legacyDayToIso(row.date);
    if (query.to && iso && iso > query.to) return false;
    return true;
  }).map((row, index) => ({ ...row, sno: index + 1 }));
  return {
    title: "Employee Details",
    columns: EMPLOYEE_COLUMNS,
    rows,
    filters: ["to", "branch", "employee", "position"],
    filterStyle: "general",
    generalKind: "employee",
    hideLetter: true,
    sheetHeading: "Employee Details Sheet",
    sheetNote: "Employee Details Sheet ( )",
    employeeOptions: book.employees,
    positionOptions: book.positions,
  };
}

async function customerReport(state, query) {
  const book = CUSTOMER_REPORT_SHEET;
  const from = query.from || book.from;
  const to = query.to || book.to;
  const sameCopy = from === book.from && to === book.to;
  let copied = { columns: [], rows: book.rows };
  if (!sameCopy) {
    try {
      const live = await Promise.race([
        scrapeLegacyCustomerReport({ from, to }),
        new Promise((resolve) => setTimeout(() => resolve(null), 20000)),
      ]);
      if (live) copied = live;
    } catch {
      copied = { columns: [], rows: [] };
    }
  }
  return {
    title: "Customer Details",
    columns: copied.columns || [],
    rows: copied.rows || [],
    filters: ["from", "to", "branch", "center", "user", "customerName", "status", "purpose", "customerType"],
    filterStyle: "general",
    generalKind: "customer",
    hideLetter: true,
    excelLabel: "Excel",
    defaultFrom: book.from,
    defaultTo: book.to,
    sheetHeading: "Customer Details Sheet",
    sheetNote: `Customer Details Sheet (Date From:  ${sheetDate(from)} Date To:  ${sheetDate(to)} )`,
    centerOptions: book.centers,
    userOptions: book.users,
    customerStatuses: book.statuses,
    purposeOptions: book.purposes,
    customerKindOptions: book.types,
  };
}

const DEMAND_COLUMNS = [
  { key: "sno", label: "SNo." },
  { key: "loanNo", label: "Loan_Id" },
  { key: "code", label: "Customer ID" },
  { key: "name", label: "Name / F/H Name" },
  { key: "due", label: "Ins Date" },
  { key: "day", label: "Day" },
  { key: "disburse", label: "Disburse Date" },
  { key: "cycle", label: "Loan Cycle" },
  { key: "weeks", label: "Week count" },
  { key: "paidWeeks", label: "Paid Weeks" },
  { key: "principal", label: "Principal", numeric: true, plain: true },
  { key: "interest", label: "Interest", numeric: true, plain: true },
  { key: "total", label: "Total", numeric: true, plain: true },
  { key: "sign", label: "Client Signature" },
  { key: "instPaid", label: "InstPaid", numeric: true, plain: true },
  { key: "status", label: "Paid Status" },
  { key: "product", label: "Product Name" },
  { key: "branch", label: "Branch Name" },
];

function demandSheetNote(from, to) {
  if (from === DEMAND_SHEET.from && to === DEMAND_SHEET.to) return DEMAND_SHEET.note;
  const day = new Date(`${to}T12:00:00+05:30`);
  const name = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][day.getUTCDay()];
  return `(Collection & Demand Sheet Date:  ${name}, ${sheetDate(to)})`;
}

async function demand(state, query, user) {
  const book = DEMAND_SHEET;
  const from = query.from || book.from;
  const to = query.to || book.to;
  const sameCopy = from === book.from && to === book.to;
  let source = book.groups.flatMap((group) => group.rows);
  if (!sameCopy) {
    try {
      const live = await Promise.race([
        scrapeLegacyDemandSheet({ from, to }),
        new Promise((resolve) => setTimeout(() => resolve(null), 20000)),
      ]);
      source = live?.rows || [];
    } catch {
      source = [];
    }
  }
  const { scopeName, wantBranch } = sheetBranchWanted(state, query, user);
  const wantStatus = String(query.status || "").trim().toUpperCase();
  const rows = source.filter((row) => {
    if (!branchOk(row.branch, scopeName, wantBranch)) return false;
    if (wantStatus && String(row.status || "").trim().toUpperCase() !== wantStatus) return false;
    return true;
  }).map((row, index) => ({ ...row, sno: index + 1 }));
  const sum = (key) => round(rows.reduce((total, row) => total + Number(String(row[key] || "").replace(/,/g, "") || 0), 0));
  if (rows.length) rows.push({ sno: "", loanNo: "", principal: sum("principal"), interest: sum("interest"), total: sum("total"), instPaid: sum("instPaid"), _tone: "total" });
  return {
    title: "Collection & Demand Sheet",
    columns: DEMAND_COLUMNS,
    rows,
    filters: ["from", "to", "branch", "status"],
    filterStyle: "general",
    generalKind: "demand",
    hideLetter: true,
    excelLabel: "Excel",
    defaultFrom: book.from,
    defaultTo: book.to,
    sheetHeading: "Collection & Demand Sheet",
    sheetNote: demandSheetNote(from, to),
    demandStatuses: book.statuses,
  };
}

function target(state, query) {
  const rows = [];
  for (const branch of state.branches.filter((row) => !query.branchId || row.id === query.branchId)) {
    const loans = state.loans.filter((loan) => loan.branchId === branch.id && loan.disburseDate && inRange(loan.disburseDate, query) && loanMatches(loan, { ...query, branchId: branch.id }));
    const officers = new Map();
    for (const loan of loans) {
      const key = `${loan.employeeId || ""}|${loan.loanTypeId || ""}`;
      const current = officers.get(key) || { employeeId: loan.employeeId, loanTypeId: loan.loanTypeId, amount: 0, count: 0 };
      current.amount += loan.amount;
      current.count += 1;
      officers.set(key, current);
    }
    if (!officers.size) officers.set("|", { employeeId: "", loanTypeId: query.loanTypeId || "", amount: 0, count: 0 });
    for (const item of officers.values()) {
      const targetAmount = Number(branch.target) || 0;
      rows.push({
        sno: rows.length + 1,
        branch: branch.name,
        officer: employeeName(state, item.employeeId),
        product: state.loanTypes.find((row) => row.id === item.loanTypeId)?.name || "",
        customers: item.count,
        target: targetAmount,
        done: Math.round(item.amount * 100) / 100,
        ratio: targetAmount ? Math.round((item.amount / targetAmount) * 10000) / 100 : 0,
      });
    }
  }
  return screen("Target Report", [
    { key: "sno", label: "SNo." },
    { key: "branch", label: "Branch" },
    { key: "officer", label: "User ID" },
    { key: "product", label: "Loan Type" },
    { key: "customers", label: "No. Of Customers" },
    { key: "target", label: "Target", numeric: true },
    { key: "done", label: "Loan Amount", numeric: true },
    { key: "ratio", label: "Achievement %" },
  ], rows, ["from", "to", "branch", "user", "loanType"], { labels: { from: "Select From Date", to: "Select To Date" } });
}

function recoveryStatus(status) {
  if (status === "Closed") return "Close";
  if (status === "Running" || status === "NPA") return "Active";
  return status || "";
}

function sheetBranchWanted(state, query, user) {
  const scopeId = user ? branchScope(user) : "";
  return {
    scopeName: scopeId ? branchName(state, scopeId).trim().toUpperCase() : "",
    wantBranch: String((state.branches || []).find((row) => row.id === query.branchId)?.name || "").trim().toUpperCase(),
  };
}

function sheetLoanNo(state, query) {
  const raw = String(query.loanId || "").trim();
  if (!raw) return "";
  if (/^PRD/i.test(raw)) return raw.toUpperCase();
  const loan = (state.loans || []).find((row) => String(row.id) === raw);
  return String(loan?.loanNo || "").toUpperCase();
}

function loansByDigits(state) {
  const byLoan = new Map();
  for (const loan of state.loans || []) {
    for (const key of [loan.loanNo, loan.legacyLoanNo]) {
      const digits = loanDigits(key);
      if (digits && !byLoan.has(digits)) byLoan.set(digits, loan);
    }
  }
  return byLoan;
}

function recoverySummaryDetails(state, query, user) {
  const money = (key, label) => ({ key, label, numeric: true, plain: true });
  const columns = [
    { key: "sno", label: "SNo." },
    { key: "loanNo", label: "Loan ID" },
    { key: "loanDate", label: "Loan Date" },
    { key: "name", label: "Holder Name" },
    { key: "branch", label: "Branch Name" },
    money("amount", "Loan Amount"),
    money("totalLoan", "Total Loan Amount"),
    money("emi", "EMI Amount"),
    { key: "emiNo", label: "EMI No" },
    { key: "lastPay", label: "Last Payment Date" },
    money("principal", "Principal Amount"),
    money("interest", "Interest Amount"),
    money("collection", "Collection Charge"),
    money("late", "Late Fee"),
    money("extra", "Extra Paid Amount"),
    money("paid", "Final Total Amount Paid"),
    { key: "status", label: "Loan Status" },
  ];
  const { scopeName, wantBranch } = sheetBranchWanted(state, query, user);
  const wantLoan = sheetLoanNo(state, query);
  const wantStatus = String(query.loanStatus || "");
  const byLoan = query.employeeId ? loansByDigits(state) : null;
  const list = RECOVERY_SUMMARY_SHEET.rows.filter((row) => {
    const branchText = String(row.branch || "").trim().toUpperCase();
    if (scopeName && branchText !== scopeName) return false;
    if (wantBranch && branchText !== wantBranch) return false;
    if (wantLoan && String(row.loanNo || "").toUpperCase() !== wantLoan) return false;
    if (wantStatus && row.status !== wantStatus) return false;
    if (query.from && String(row.loanDate || "") < query.from) return false;
    if (query.to && String(row.loanDate || "") > query.to) return false;
    if (query.employeeId) {
      const loan = byLoan.get(loanDigits(row.loanNo));
      if (!loan || loan.employeeId !== query.employeeId) return false;
    }
    return true;
  });
  const rows = list.map((row, index) => ({ ...row, sno: index + 1 }));
  if (rows.length) {
    const totalOf = (key) => round(rows.reduce((total, row) => total + Number(row[key] || 0), 0));
    const countOf = (key) => String(Math.round(rows.reduce((total, row) => total + Number(row[key] || 0), 0)));
    rows.push({
      _tone: "total",
      sno: "",
      loanNo: "",
      loanDate: "",
      name: "",
      branch: "Total:-",
      amount: totalOf("amount"),
      totalLoan: totalOf("totalLoan"),
      emi: totalOf("emi"),
      emiNo: countOf("emiNo"),
      lastPay: "",
      principal: totalOf("principal"),
      interest: totalOf("interest"),
      collection: totalOf("collection"),
      late: totalOf("late"),
      extra: totalOf("extra"),
      paid: totalOf("paid"),
      status: "",
    });
  }
  return screen("Recovery Summary Details", columns, rows, ["from", "to", "branch", "loan", "employee", "loanStatus"], {
    filterStyle: "recovery",
    caps: true,
    stampStyle: "sheet",
    hideLetter: true,
    sheetHeading: "Recovery Summary Sheet",
    sheetNote: "Recovery Summary Sheet ( )",
    loanOptions: RECOVERY_SUMMARY_SHEET.customers,
  });
}

function recoverySummary(state, query, withRatio, user) {
  if (withRatio) return recoverySummaryDetails(state, query, user);
  const columns = [
    { key: "sno", label: "SNo." },
    { key: "loanNo", label: "Loan ID" },
    { key: "loanDate", label: "Loan Date" },
    { key: "name", label: "Holder Name" },
    { key: "branch", label: "Branch Name" },
    { key: "amount", label: "Loan Amount", numeric: true },
    { key: "totalLoan", label: "Total Loan Amount", numeric: true },
    { key: "emi", label: "EMI Amount", numeric: true },
    { key: "emiNo", label: "EMI No" },
    { key: "lastPay", label: "Last Payment Date" },
    { key: "principal", label: "Principal Amount", numeric: true },
    { key: "interest", label: "Interest Amount", numeric: true },
    { key: "collection", label: "Collection Charge", numeric: true },
    { key: "late", label: "Late Fee", numeric: true },
    { key: "extra", label: "Extra Paid Amount", numeric: true },
    { key: "paid", label: "Final Total Amount Paid", numeric: true },
    { key: "status", label: "Loan Status" },
  ];
  if (withRatio) columns.push({ key: "ratio", label: "Ratio %" });
  const rows = views(state, query).filter((row) => row.loan.disburseDate).map((row, index) => {
    const paid = state.collections.filter((item) => item.loanId === row.loan.id);
    const interest = sum(row.inst, (item) => item.interest);
    const extra = paidExtra(state, row.loan.id);
    const late = paidLate(state, row.loan.id);
    const fee = charges(row.loan);
    const finalPaid = Math.round((row.paidP + row.paidI + late + extra) * 100) / 100;
    const demand = sum(row.inst, (item) => item.total);
    return {
      sno: index + 1,
      loanNo: row.loan.loanNo,
      loanDate: formatDate(row.loan.disburseDate),
      name: row.name,
      branch: row.branchName,
      amount: row.loan.amount,
      totalLoan: Math.round((row.loan.amount + interest) * 100) / 100,
      emi: emiOf(row),
      emiNo: paid.length,
      lastPay: formatDate(lastPayment(state, row.loan.id)),
      principal: row.paidP,
      interest: row.paidI,
      collection: fee.collection || 0,
      late,
      extra,
      paid: finalPaid,
      status: row.loan.status,
      ratio: demand ? Math.round((finalPaid / demand) * 10000) / 100 : 0,
    };
  });
  return screen(withRatio ? "New Recovery Summary Report" : "Recovery Summary Report", columns, rows, ["from", "to", "branch", "loan", "employee", "status", "user", "loanType", "customer"], { labels: { from: "Select date range", to: "To Date", customer: "Customer Name", employee: "Collector" } });
}

function yearsOld(dob) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dob || ""))) return "";
  const [year, month, day] = dob.split("-").map(Number);
  const [nowYear, nowMonth, nowDay] = todayISO().split("-").map(Number);
  let age = nowYear - year;
  if (nowMonth < month || (nowMonth === month && nowDay < day)) age -= 1;
  return age > 0 && age < 120 ? String(age) : "";
}

function namedPlace(list, code) {
  return list.find((row) => row.value === code)?.label || "";
}

function fieldsToRows(fields, perRow = 3) {
  const rows = [];
  for (let i = 0; i < fields.length; i += perRow) {
    const row = [];
    for (let col = 0; col < perRow; col += 1) {
      const field = fields[i + col];
      row.push(field?.[0] || "", field?.[1] ?? "");
    }
    rows.push(row);
  }
  return rows;
}

function employeeLine(state, id) {
  if (!id) return "";
  const row = state.employees.find((item) => item.id === id);
  if (!row) return "";
  return [row.code, row.name].filter(Boolean).join(" / ");
}

function moneyText(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(2) : "";
}

function loanCardProfileBlocks(state, loan, schedule, paidOn, branch, today) {
  const customer = state.customers.find((row) => row.id === loan.customerId);
  if (!customer) return [];
  const stateName = namedPlace(STATES, customer.stateCode) || customer.stateCode || "";
  const statePin = [stateName, customer.pin].filter(Boolean).join(" & ");
  const guarantor = (Array.isArray(loan.guarantors) && loan.guarantors[0]) || {};
  const gName = guarantor.name || loan.guarantor || "";
  const gFather = guarantor.father || guarantor.guardian || "";
  const gRelation = guarantor.relation || "";
  const gMobile = guarantor.mobile || loan.guarantorMobile || "";
  const gAadhaar = guarantor.aadhaar || "";
  const gAddress = guarantor.address || "";
  const collector = employeeLine(state, loan.employeeId);
  const fees = feeBreakup(loan, Number(loan.amount || 0));
  const documentChargeInclGst = round(Number(fees.document || 0) + Number(fees.gst || 0));
  const totalLoan = round(schedule.reduce((total, row) => total + Number(row.total || 0), 0));
  const interestAmount =
    loan.interestAmount != null && loan.interestAmount !== ""
      ? round(loan.interestAmount)
      : round(schedule.reduce((total, row) => total + Number(row.interest || 0), 0));
  const totalPaid = round(schedule.reduce((total, row) => total + Number(row.paidPrincipal || 0) + Number(row.paidInterest || 0) + Number(row.paidCollection || 0), 0));
  const totalDue = round(schedule.reduce((total, row) => {
    if (row.status === "Paid") return total;
    const paid = Number(row.paidPrincipal || 0) + Number(row.paidInterest || 0) + Number(row.paidCollection || 0);
    return total + Math.max(0, Number(row.total || 0) - paid);
  }, 0));
  let latePaid = 0;
  paidOn.forEach((item) => { latePaid = round(latePaid + Number(item.late || 0)); });
  const due = dueBreakdown({ installments: schedule }, loan, today);
  const lateDue = due.late;
  const principalDue = round(sum(schedule, r => r.principal - (r.paidPrincipal || 0)));
  const collectionCharges = round(sum(schedule, r => r.collection || 0));
  const card = loan.legacyCard || {};
  let closedOn = "";
  if (loan.status === "Closed" || /close/i.test(card.loanStatus || "")) {
    closedOn = sheetDate(card.closedDate || card.lastDate || loan.closedDate);
    if (!closedOn) {
      const dates = [];
      paidOn.forEach((item) => { if (item.date) dates.push(item.date); });
      if (dates.length) closedOn = sheetDate(dates.sort().at(-1));
      else if (schedule.length) closedOn = sheetDate(schedule.at(-1)?.dueDate);
    }
  }
  const extraPaid = card.extraPaid != null
    ? round(card.extraPaid)
    : round(sum((state.extras || []).filter((row) => row.loanId === loan.id), (row) => row.amount));
  const planLabel = String(card.plan || loan.planName || loan.frequency || "").toUpperCase();
  const paidAmt = card.totalPaid != null ? round(card.totalPaid) : totalPaid;
  const dueAmt = card.totalDue != null ? round(card.totalDue) : totalDue;
  const latePaidAmt = card.latePaid != null ? round(card.latePaid) : latePaid;
  const lateDueAmt = card.lateDue != null ? round(card.lateDue) : lateDue;
  const emiAmt = card.emi != null ? round(card.emi) : round(schedule[0]?.total || 0);
  const instCount = card.installmentCount || schedule.length;
  const recoveryMode = String(card.recoveryMode || loan.frequency || planLabel).toUpperCase();
  return [
    {
      title: "CUSTOMER INFO",
      columns: 3,
      rows: fieldsToRows([
        ["Branch", branch],
        ["Application No", loan.applicationNo || ""],
        ["Center", loan.center || ""],
        ["Name", customer.name || ""],
        ["Customer Code", customer.code || ""],
        ["Mobile No.", customer.mobile || ""],
        ["Aadhar Card", customer.aadhaar || customer.aadhaarLast4 || ""],
        ["Pan Card", customer.pan || ""],
        ["Gender", String(customer.gender || "").toUpperCase()],
        ["Dob", sheetDate(customer.dob) || formatDate(customer.dob)],
        ["Father Name", customer.guardian || ""],
        ["State & Pin Code", statePin],
        ["Address", customer.address || ""],
        ["District", namedPlace(DISTRICTS, customer.districtCode) || customer.city || ""],
        ["Nominee Name", customer.nominee || ""],
        ["Age", customer.nomineeAge || ""],
        ["Relation", customer.nomineeRelation || ""],
      ]),
    },
    {
      title: "GUARANTOR INFO",
      columns: 3,
      rows: fieldsToRows([
        ["Guarantor Name", gName],
        ["Guarantor Relation", gRelation],
        ["Guarantor Mobile No", gMobile],
        ["Aadhar No", gAadhaar],
        ["Guarantor Addess", gAddress],
      ]),
    },
    {
      title: "EMPLOYEE INFO",
      columns: 3,
      rows: fieldsToRows([
        ["Employee Name & Code", loan.employeeName || ""],
        ["Collector Name & Code", loan.collectorName || collector],
      ]),
    },
    {
      title: "LOAN INFO",
      columns: 3,
      rows: fieldsToRows([
        ["Plan", planLabel],
        ["Loan Amount", moneyText(loan.amount)],
        ["Disbursed Amount", moneyText(loan.net != null && loan.net !== "" ? loan.net : fees.net)],
        ["Disbursement Date", sheetDate(loan.disburseDate)],
        ["Loan Start Date", sheetDate(loan.startDate)],
        ["EMI Amount", moneyText(emiAmt)],
        ["Loan ID", loan.legacyLoanNo || loan.loanNo || ""],
        ["Recovery Mode", recoveryMode],
        ["Total Paid Amount", moneyText(paidAmt)],
        ["Scheduled balance", moneyText(dueAmt)],
        ["Principal outstanding", moneyText(loan.status === "Closed" ? 0 : principalDue)],
        ["Scheduled charges", moneyText(collectionCharges)],
        ["Total Paid Late Fine", moneyText(latePaidAmt)],
        ["Total due Late Fine", moneyText(lateDueAmt)],
        ["Payable on "+formatDate(today), moneyText(due.payable)],
        ["No .Of Installments", String(instCount)],
        ["Extra Paid Amount", moneyText(extraPaid)],
        ["Loan Closed Date", closedOn],
        ["Interest paid", moneyText(sum(schedule, r => r.paidInterest || 0))],
        ["Loan Status", String(card.loanStatus || recoveryStatus(loan.status) || "").toUpperCase()],
        ["Mandate Id", loan.mandateNo || loan.setuMandateId || ""],
      ]),
    },
  ];
}

function cardPayments(state, loanId) {
  const map = new Map();
  for (const collection of state.collections.filter((row) => row.loanId === loanId)) {
    const parts = collection.allocation?.inst || [];
    parts.forEach((part, index) => {
      const slot = map.get(part.id) || { date: "", late: 0, remarks: [] };
      if (!slot.date || collection.date > slot.date) slot.date = collection.date;
      if (index === parts.length - 1) {
        slot.late = round(slot.late + Number(collection.allocation?.late || 0) + Number(collection.allocation?.bounce || 0));
        if (collection.remarks) slot.remarks.push(collection.remarks);
      }
      map.set(part.id, slot);
    });
  }
  return map;
}

function loanCardPaymentLedger(state, loan, defaultBranch) {
  const legacyPayments = Array.isArray(loan.legacyCard?.payments) ? loan.legacyCard.payments : [];
  if (legacyPayments.length) {
    const rows = legacyPayments.map((row, index) => ({
      n: row.n || index + 1,
      branch: row.branch || defaultBranch,
      payDate: row.dateText || sheetDate(row.date),
      paid: round(Number(row.amount || 0)),
    }));
    const total = round(rows.reduce((sum, row) => sum + Number(row.paid || 0), 0));
    rows.push({ _tone: "total", n: "", branch: "", payDate: "", paid: total });
    return rows;
  }
  const items = state.collections
    .filter((row) => row.loanId === loan.id)
    .map((row) => ({
      date: row.date,
      branch: branchName(state, row.branchId) || defaultBranch,
      amount: round(Number(row.amount || 0)),
    }));
  for (const row of state.extras || []) {
    if (row.loanId !== loan.id) continue;
    items.push({
      date: row.date,
      branch: defaultBranch,
      amount: round(Number(row.amount || 0)),
    });
  }
  items.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const rows = items.map((row, index) => ({
    n: index + 1,
    branch: row.branch,
    payDate: sheetDate(row.date),
    paid: row.amount,
  }));
  if (!rows.length) return rows;
  const total = round(rows.reduce((sum, row) => sum + Number(row.paid || 0), 0));
  rows.push({ _tone: "total", n: "", branch: "", payDate: "", paid: total });
  return rows;
}

function loanCardEligible(state, loan, method) {
  if (method && loan.method !== method) return false;
  if (loan.disburseDate) return true;
  return state.installments.some((row) => row.loanId === loan.id);
}

const LOAN_CARD_STATUSES = [
  { value: "All", label: "All" },
  { value: "Active", label: "Active" },
  { value: "Close", label: "Close" },
];

function loanCardQuery(query) {
  if (!query.status || query.status === "All" || query.status === "") {
    const next = { ...query };
    delete next.status;
    return next;
  }
  if (query.status === "Close") return { ...query, status: "Close" };
  if (query.status === "Active") return { ...query, status: "Active" };
  return { ...query, status: query.status };
}

function loanCard(state, query, method, user) {
  const cutoff = query.to || query.date;
  const scoped = state.loans.filter(l => inScope(user, l.branchId) && (!cutoff || l.disburseDate <= cutoff))
    .map(l => cutoff && l.status === "Closed" && state.settlements.some(r => r.loanId === l.id && r.date > cutoff)
      ? { ...l, status: "Running" } : l);
  state = { ...state, loans: scoped };
  if (cutoff) {
    state.collections = state.collections.filter(p => p.date <= cutoff);
    state.extras = (state.extras || []).filter(p => p.date <= cutoff);
  }
  const cardQuery = loanCardQuery(query);
  const matched = scoped.filter(loan => loanCardEligible(state, loan, method) && loanMatches(loan, { ...cardQuery, loanId: "" }));
  const effectiveCustomerId = query.customerId || matched.find(l => l.id === query.loanId)?.customerId || matched[0]?.customerId || "";
  const customers = state.customers
    .filter((row) => matched.some((loan) => loan.customerId === row.id))
    .map((row) => ({ value: row.id, label: `${row.code}; ${row.name}` }));
  const options = matched
    .filter((loan) => loan.customerId === effectiveCustomerId)
    .map((loan) => ({ value: loan.id, label: loan.loanNo || loan.applicationNo || loan.id, customerId: loan.customerId }));
  const loanId = query.loanId ? (options.find(row => row.value === query.loanId)?.value || "") : (options[0]?.value || "");
  const loan = loanId ? state.loans.find((row) => row.id === loanId) || null : null;
  const branch = loan ? branchName(state, loan.branchId) : "";
  const paidOn = loan ? cardPayments(state, loan.id) : new Map();
  const today = cutoff || businessTodayISO();
  const stored = loan ? state.installments.filter((row) => row.loanId === loan.id).sort((a, b) => a.n - b.n) : [];
  const periods = loan?.frequency === "Weekly" ? 48 : loan?.frequency === "Daily" ? 360 : 12;
  const interestTotal = loan && loan.method !== "Reducing" && stored.length
    ? (loan.interestAmount == null
      ? round((Number(loan.amount) * Number(loan.rate || 0) * stored.length) / (100 * periods))
      : round(loan.interestAmount))
    : null;
  let schedule = loan ? closeLastEmi(stored, loan.amount, loan.method, interestTotal) : [];
  if (loan && !schedule.length) {
    const built = buildSchedule({
      amount: loan.amount,
      rate: loan.rate,
      tenure: loan.tenure,
      method: loan.method || "Flat",
      startDate: loan.startDate || loan.disburseDate || todayISO(),
      frequency: loan.frequency || "Monthly",
      interestTotal: loan.interestAmount,
    });
    schedule = closeLastEmi(built, loan.amount, loan.method, interestTotal ?? loan.interestAmount);
  }
  const legacySchedule = Array.isArray(loan?.legacyCard?.schedule) ? loan.legacyCard.schedule : [];
  if (loan && cutoff && !legacySchedule.length && !state.settlements.some(r => r.loanId === loan.id && r.date <= cutoff)) {
    schedule = loanSnapshot(schedule, state.collections.filter(p => p.loanId === loan.id)).rows;
  }
  let runningPaid = 0;
  const rows = (legacySchedule.length ? legacySchedule : schedule).map((row, index, list) => {
    if (legacySchedule.length) {
      const paid = round(Number(row.paid || 0));
      runningPaid = round(row.finalTotal != null && row.finalTotal !== "" ? Number(row.finalTotal) : runningPaid + paid);
      return {
        n: row.n || index + 1,
        due: row.dueText || cardGridDate(row.dueDate),
        next: row.nextText || cardGridDate(row.nextDate || list[index + 1]?.dueDate),
        principal: row.principal,
        interest: row.interest,
        total: row.total,
        paid,
        arrear: row.arrear != null ? row.arrear : 0,
        payDate: row.paidOnText || cardGridDate(row.paidOn),
        finalTotal: runningPaid,
        late: row.late != null ? row.late : 0,
        status: String(row.status || "").toUpperCase(),
        remark: row.remark || "",
        branch,
        center: loan.center || "",
      };
    }
    const paid = round(row.paidPrincipal + row.paidInterest + Number(row.paidCollection || 0));
    const payment = paidOn.get(row.id) || { date: "", late: 0, remarks: [] };
    const remaining = round(row.total - paid);
    runningPaid = round(runningPaid + paid);
    const lastClosed = index === list.length - 1 && loan.status === "Closed" && (row.status === "Paid" || paid >= Number(row.total || 0));
    return {
      n: index + 1,
      due: cardGridDate(row.dueDate),
      next: cardGridDate(list[index + 1]?.dueDate),
      principal: row.principal,
      interest: row.interest,
      collection: row.collection || 0,
      total: row.total,
      paid,
      arrear: row.status === "Paid" || row.dueDate > today ? 0 : Math.max(remaining, 0),
      payDate: cardGridDate(payment.date || (row.status === "Paid" ? row.dueDate : "")),
      finalTotal: runningPaid,
      late: payment.late,
      status: lastClosed ? "SETTELED" : String(row.status || "").toUpperCase(),
      remark: payment.remarks.join(", "),
      branch,
      center: loan.center || "",
    };
  });
  if (rows.length) {
    const totalOf = (key) => round(rows.reduce((total, row) => total + Number(row[key] || 0), 0));
    rows.push({
      _tone: "total",
      n: "",
      due: "Total",
      next: "",
      principal: totalOf("principal"),
      interest: totalOf("interest"),
      collection: totalOf("collection"),
      total: totalOf("total"),
      paid: totalOf("paid"),
      arrear: totalOf("arrear"),
      payDate: "",
      finalTotal: runningPaid,
      late: totalOf("late"),
      status: "",
      remark: "",
      branch: "",
      center: "",
    });
  }
  const customer = loan ? state.customers.find((row) => row.id === loan.customerId) : null;
  const profileBlocks = loan ? loanCardProfileBlocks(state, loan, schedule, paidOn, branch, today) : null;
  if (method === "Flat") {
    return screen("Fixed Loan Card", [
      { key: "n", label: "#" },
      { key: "branch", label: "Branch Name" },
      { key: "center", label: "Center Name" },
      { key: "payDate", label: "Payment Date" },
      { key: "paid", label: "Paid Amount", numeric: true },
    ], rows, ["branch", "user", "loanType", "loan"], { loans: options, note: loan ? "" : "Select a loan" });
  }
  const scheduleColumns = [
    { key: "n", label: "#" },
    { key: "due", label: "Date" },
    { key: "next", label: "Next Date" },
    { key: "principal", label: "Principal", numeric: true, plain: true },
    { key: "interest", label: "Interest", numeric: true, plain: true },
    { key: "collection", label: "Charges", numeric: true, plain: true },
    { key: "total", label: "Total", numeric: true, plain: true },
    { key: "paid", label: "Paid Amount", numeric: true, plain: true },
    { key: "arrear", label: "Arrear", numeric: true, plain: true },
    { key: "payDate", label: "Payment Date" },
    { key: "finalTotal", label: "Final Total", numeric: true, plain: true },
    { key: "late", label: "LateFees", numeric: true, plain: true },
    { key: "status", label: "Status" },
    { key: "remark", label: "Remark" },
  ];
  const paymentColumns = [
    { key: "n", label: "#" },
    { key: "branch", label: "Branch Name" },
    { key: "payDate", label: "Payment Date" },
    { key: "paid", label: "Paid Amount", numeric: true, plain: true },
  ];
  const paymentRows = loan ? loanCardPaymentLedger(state, loan, branch) : [];
  return screen("Loan Card", scheduleColumns, rows, ["branch", "status", "customerId", "loan", "to"], {
    loans: options,
    customers,
    selectedCustomerId: effectiveCustomerId,
    profileBlocks,
    blocks: loan ? [{ columns: scheduleColumns, rows }, { columns: paymentColumns, rows: paymentRows }] : undefined,
    reportLayout: "loan-card",
    caps: true,
    stampStyle: "sheet",
    sheetTitle: customer ? `LOAN CARD (${customer.code}; ${customer.name})` : "Loan Card Sheet",
    labels: { status: "Loan Status", loan: "Loan ID" },
    statuses: LOAN_CARD_STATUSES,
    customerFilterRequired: true,
    filterStyle: "inline",
    letterName: String(state.settings?.company?.name || "").replace(/\s*\([^)]*\)\s*$/, ""),
    note: loan ? (cutoff ? "As of " + formatDate(cutoff) : "All posted receipts included. Set Till Date for a historical balance.") : "Select a customer and loan",
    selectedLoanId: loan?.id || "",
  });
}

function branchSummary(state, query, extra) {
  const list = views(state, query).filter((row) => row.loan.disburseDate && inRange(row.loan.disburseDate, query));
  const detail = list.map((row, index) => accountRow(state, row, index));
  if (!extra) {
    return screen("Branch Summary", ACCOUNT_COLS, detail, ["from", "to", "branch", "loanType", "employee", "product"], { labels: { from: "From Date", to: "To Date" } });
  }
  const summary = state.branches.filter((row) => !query.branchId || row.id === query.branchId).map((branch, index) => {
    const rows = list.filter((row) => row.loan.branchId === branch.id);
    const interest = sum(rows, (row) => sum(row.inst, (item) => item.interest));
    return {
      sno: index + 1,
      branch: branch.name,
      clients: rows.length,
      sanctioned: sum(rows, (row) => row.loan.amount),
      interest,
      interestPaid: sum(rows, (row) => row.paidI),
      principalPaid: sum(rows, (row) => row.paidP),
      interestDue: sum(rows, (row) => row.osI),
      principalDue: sum(rows, (row) => row.osP),
      totalDue: sum(rows, (row) => row.osP + row.osI),
    };
  });
  return screen("New Branch Summary", [], [], ["from", "to", "branch", "loanType", "employee", "product"], {
    labels: { from: "From Date", to: "To Date" },
    blocks: [
      { columns: [
        { key: "sno", label: "SNo." },
        { key: "branch", label: "Branch" },
        { key: "clients", label: "Loan Clients" },
        { key: "sanctioned", label: "Total Sanctioned Amount", numeric: true },
        { key: "interest", label: "Total Interest", numeric: true },
        { key: "interestPaid", label: "Total Interest Paid", numeric: true },
        { key: "principalPaid", label: "Total Principal Paid", numeric: true },
        { key: "interestDue", label: "Total Interest Due", numeric: true },
        { key: "principalDue", label: "Total Principal Due", numeric: true },
        { key: "totalDue", label: "Total Due", numeric: true },
      ], rows: summary },
      { columns: ACCOUNT_COLS, rows: detail },
    ],
  });
}

function legacyMandateLabel(status) {
  const labels = { Active: "live", Revoked: "revoke", Pending: "pending", Completed: "completed", Paused: "paused", Rejected: "failed" };
  return labels[status] || status || "";
}

function mandateIdentity(loan, entry) {
  return {
    mandateId: entry?.mandateId || loan.setuMandateId || loan.mandateNo || "",
    status: entry?.status || loan.mandateStatus || "",
    frequency: entry?.frequency || loan.mandateUpiFrequency || loan.frequency || "Monthly",
    code: entry?.code || "",
    name: entry?.name || "",
    created: entry?.created || loan.mandateCreatedOn || loan.createdOn || "",
    start: entry?.start || loan.mandateStartDate || loan.startDate || "",
    end: entry?.end || loan.mandateEndDate || "",
    amount: Number(entry?.amount) || 0,
    branch: entry?.branch || "",
    payLink: entry?.payLink || loan.mandateIntentUrl || "",
  };
}

const MANDATE_DETAIL_COLUMNS = [
  { key: "sno", label: "SNo." },
  { key: "mandate", label: "Mandates Id" },
  { key: "sequence", label: "Sequence No" },
  { key: "status", label: "Mandates Status" },
  { key: "notice", label: "Notification Status" },
  { key: "execution", label: "Execution Status" },
  { key: "frequency", label: "Frequency" },
  { key: "code", label: "Customer ID" },
  { key: "loanNo", label: "Loan ID" },
  { key: "name", label: "Name" },
  { key: "noticeDate", label: "Notification Date" },
  { key: "executionDate", label: "Execution Date" },
  { key: "amount", label: "Payment Amount" },
  { key: "branch", label: "Branch Name" },
  { key: "note", label: "Mandates Execution Description" },
];

function sheetStatusWord(value) {
  const raw = String(value || "").toLowerCase();
  if (!raw) return "";
  if (raw.includes("success") || raw.includes("complete")) return "success";
  if (raw.includes("fail") || raw.includes("reject")) return "failed";
  if (raw.includes("pending") || raw.includes("initiat") || raw.includes("live") || raw.includes("active")) return raw.includes("live") || raw.includes("active") ? "live" : "pending";
  return raw;
}

function mandateClock(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  if (/\d{1,2}\/\d{1,2}\/\d{4}/.test(text)) return text;
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  return text;
}

function executionDescription(exec) {
  if (!exec) return "";
  const status = String(exec.status || "").toLowerCase();
  const reason = String(exec.reason || exec.remark || "").trim();
  if (status.includes("success") || status.includes("complete")) return "mandate execution has succeeded";
  if (/insufficient/i.test(reason)) return "INSUFFICIENT FUNDS IN CUSTOMER(REMITTER) ACCOUNT";
  return reason;
}

function mandateDetailFromLoan(state, loan) {
  const customer = state.customers.find((row) => row.id === loan.customerId) || {};
  const entry = (loan.legacyMandateRows || []).find((row) => row.mandateId === (loan.setuMandateId || loan.mandateNo)) || loan.legacyMandateRows?.[0] || null;
  const identity = mandateIdentity(loan, entry);
  const base = {
    mandate: identity.mandateId,
    status: legacyMandateLabel(identity.status) || "pending",
    frequency: /week/i.test(identity.frequency) ? "weekly" : /month/i.test(identity.frequency) && !/as presented/i.test(identity.frequency) ? "monthly" : "as presented",
    code: identity.code || customer.code || "",
    loanNo: prdLoanId(loan.legacyLoanNo || loan.loanNo) || loan.loanNo || "",
    name: identity.name || customer.name || "",
    branch: identity.branch || branchName(state, loan.branchId),
  };
  const notes = Object.values(loan.mandateNotifications || {});
  const execs = Object.values(loan.mandateExecutions || {});
  const sequences = [...new Set([...notes, ...execs].map((row) => Number(row?.sequence)).filter((n) => n > 0))].sort((a, b) => a - b);
  if (!sequences.length) {
    return [{ ...base, sno: "1", sequence: "", notice: "", execution: "", noticeDate: "", executionDate: "", amount: "0", note: "" }];
  }
  return sequences.map((sequence, index) => {
    const note = notes.find((row) => Number(row.sequence) === sequence);
    const exec = execs.filter((row) => Number(row.sequence) === sequence).sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")))[0];
    const amount = Number(exec?.amountRupees || note?.amountRupees || identity.amount || 0);
    return {
      ...base,
      sno: String(index + 1),
      sequence: String(sequence),
      notice: sheetStatusWord(note?.status),
      execution: sheetStatusWord(exec?.status),
      noticeDate: mandateClock(note?.date),
      executionDate: mandateClock(exec?.date || note?.date),
      amount: Number.isInteger(amount) ? String(amount) : String(amount),
      note: executionDescription(exec),
    };
  });
}

export async function mandateDetailScreen(state, user, query) {
  const prd = prdLoanId(query.loanNo || query.loanId) || String(query.loanNo || "").toUpperCase();
  const loan = state.loans.find((row) => row.id === query.loanId)
    || state.loans.find((row) => prd && (prdLoanId(row.loanNo) === prd || prdLoanId(row.legacyLoanNo) === prd))
    || null;
  if (loan && !inScope(user, loan.branchId)) {
    return screen("Mandates Collection Report Sheet", MANDATE_DETAIL_COLUMNS, [], [], { note: "This mandate is outside your branch" });
  }
  let rows = [];
  const loanNo = prdLoanId(loan?.legacyLoanNo || loan?.loanNo || prd);
  if (loanNo) {
    try {
      rows = await scrapeLegacyMandateDetail(loanNo);
    } catch {
      rows = [];
    }
  }
  if (!rows.length && loan) rows = mandateDetailFromLoan(state, loan);
  rows.forEach((row, index) => { row.sno = String(index + 1); });
  const company = state.settings?.company || {};
  return screen("Mandates Collection Report Sheet", MANDATE_DETAIL_COLUMNS, rows, [], {
    company,
    letterName: company.name || "Super Bond Micro Services Foundation",
    sheetTitle: "Mandates Report Sheet ( )",
    reportLayout: "mandate-detail",
    caps: true,
    tableClass: "mandate-detail-grid",
  });
}

function mandateSheetRow(view, entry) {
  const loan = view.loan;
  const id = mandateIdentity(loan, entry);
  return {
    mandate: id.mandateId,
    status: entry?.displayStatus || legacyMandateLabel(id.status),
    frequency: String(id.frequency || "").toLowerCase(),
    code: id.code || view.customer.code || "",
    loanNo: prdLoanId(loan.legacyLoanNo || loan.loanNo) || loan.loanNo,
    name: id.name || view.name,
    mobile: view.customer.mobile || "",
    created: formatDate(id.created),
    start: formatDate(id.start),
    end: formatDate(entry ? id.end : (id.end || view.maturity)),
    branch: id.branch || view.branchName,
    amount: Number(id.amount) || (view.inst ? emiOf(view) : 0),
    payLink: id.payLink,
    _loanId: loan.id,
  };
}

function mandateCustomerOptions(state, rows) {
  const saved = state.settings?.mandateReport?.customers;
  if (Array.isArray(saved) && saved.length) return saved;
  const seen = new Set();
  const options = [];
  for (const row of rows) {
    if (!row.loanNo || seen.has(row.loanNo)) continue;
    seen.add(row.loanNo);
    options.push({ value: row.loanNo, label: `${row.loanNo} / ${row.code} / ${row.name}`.replace(/\s+\/\s+\/\s+/g, " / ") });
  }
  return options;
}

function mandateBranchOptions(state, rows) {
  const saved = state.settings?.mandateReport?.branches;
  if (Array.isArray(saved) && saved.length) return saved;
  const seen = new Set();
  const options = [];
  for (const row of rows) {
    const name = String(row.branch || "").trim();
    const key = name.toUpperCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    options.push({ value: key, label: name });
  }
  if (options.length) return options;
  return state.branches.map((row) => ({ value: String(row.name || "").toUpperCase(), label: row.name }));
}

function sheetIso(value) {
  const text = String(value || "").trim();
  const dashed = text.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (dashed) return `${dashed[3]}-${dashed[2].padStart(2, "0")}-${dashed[1].padStart(2, "0")}`;
  return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : "";
}

function collectionFromStore(state, user, query, stored) {
  const from = stored.from || "2025-10-01";
  const till = query.to || todayISO();
  const wantLoan = prdLoanId(query.mandateLoan);
  const wantBranch = String(query.branchName || "").trim().toUpperCase();
  const wantStatus = String(query.mandateStatus || "").trim().toLowerCase();
  const scope = branchScope(user);
  const scopeName = scope ? branchName(state, scope).toUpperCase() : "";
  const rows = [];
  for (const entry of stored.rows) {
    const created = sheetIso(entry.created);
    if (created && created < from) continue;
    if (created && till && created > till) continue;
    const row = {
      sheetOrder: Number(entry.sheetOrder) || 0,
      mandate: entry.mandateId || entry.mandate || "",
      status: String(entry.displayStatus || entry.status || "").toLowerCase(),
      frequency: String(entry.frequency || "").toLowerCase(),
      code: entry.code || "",
      loanNo: prdLoanId(entry.loanNo) || entry.loanNo || "",
      name: entry.name || "",
      created: /^\d{4}-\d{2}-\d{2}/.test(entry.created || "") ? formatDate(entry.created) : (entry.created || ""),
      start: /^\d{4}-\d{2}-\d{2}/.test(entry.start || "") ? formatDate(entry.start) : (entry.start || ""),
      end: /^\d{4}-\d{2}-\d{2}/.test(entry.end || "") ? formatDate(entry.end) : (entry.end || ""),
      branch: entry.branch || "",
      payLink: entry.payLink || "",
    };
    if (scopeName && String(row.branch || "").toUpperCase() !== scopeName) continue;
    if (wantLoan && prdLoanId(row.loanNo) !== wantLoan) continue;
    if (wantBranch && String(row.branch || "").toUpperCase() !== wantBranch) continue;
    if (wantStatus && wantStatus !== "all" && row.status !== wantStatus) continue;
    rows.push(row);
  }
  rows.sort((a, b) => (a.sheetOrder || 999999) - (b.sheetOrder || 999999) || String(a.loanNo).localeCompare(String(b.loanNo)));
  rows.forEach((row, index) => { row.sno = index + 1; });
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
    { key: "branch", label: "Branch Name" },
    { key: "payLink", label: "Mandates Payment Link" },
  ];
  return screen("Mandates Collection Details", columns, rows, [], {
    rowView: "mandate",
    filterStyle: "mandate",
    caps: true,
    tableClass: "mandate-report-grid",
    defaultTo: till,
    stampStyle: "sheet",
    sheetFrom: from,
    sheetTitle: `Mandates Report Sheet ( Date From: ${sheetDate(from)} Date To: ${sheetDate(till)} )`,
    mandateCustomers: stored.customers?.length ? stored.customers : mandateCustomerOptions({ loans: [], customers: [] }, rows),
    mandateBranches: stored.branches?.length ? stored.branches : mandateBranchOptions({ branches: [] }, rows),
    mandateStatuses: [
      { value: "live", label: "Live" },
      { value: "pending", label: "Pending" },
    ],
  });
}

async function mandateCollection(state, user, query) {
  const stored = await loadCollectionSheet().catch(() => null);
  if (stored?.rows?.length) return collectionFromStore(state, user, query, stored);
  const from = state.settings?.mandateReport?.from || "2025-10-01";
  const till = query.to || todayISO();
  const wantLoan = prdLoanId(query.mandateLoan);
  const wantBranch = String(query.branchName || "").trim().toUpperCase();
  const wantStatus = String(query.mandateStatus || "").trim().toLowerCase();
  const copied = Boolean(state.settings?.mandateReport);
  const rows = [];
  for (const loan of state.loans) {
    if (!inScope(user, loan.branchId)) continue;
    const customer = state.customers.find((row) => row.id === loan.customerId) || {};
    const book = Array.isArray(loan.legacyMandateRows) ? loan.legacyMandateRows : [];
    const entries = copied ? book.filter((entry) => entry?.displayStatus || entry?.sheetOrder) : book;
    const list = entries.length ? entries : (copied || !(loan.mandateNo || loan.setuMandateId) ? [] : [null]);
    for (const entry of list) {
      const created = entry?.created || loan.mandateCreatedOn || "";
      if (created && created < from) continue;
      if (created && till && created > till) continue;
      const view = {
        loan,
        customer,
        name: customer.name || "",
        branchName: branchName(state, loan.branchId),
        maturity: loan.maturityDate || loan.endDate || "",
      };
      const row = mandateSheetRow(view, entry);
      if (wantLoan && prdLoanId(row.loanNo) !== wantLoan) continue;
      if (wantBranch && String(row.branch || "").toUpperCase() !== wantBranch) continue;
      if (wantStatus && wantStatus !== "all" && String(row.status || "").toLowerCase() !== wantStatus) continue;
      row.sheetOrder = Number(entry?.sheetOrder) || 0;
      rows.push(row);
    }
  }
  rows.sort((a, b) => (a.sheetOrder || 999999) - (b.sheetOrder || 999999) || String(a.loanNo).localeCompare(String(b.loanNo)));
  rows.forEach((row, index) => { row.sno = index + 1; });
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
    { key: "branch", label: "Branch Name" },
    { key: "payLink", label: "Mandates Payment Link" },
  ];
  return screen("Mandates Collection Details", columns, rows, [], {
    rowView: "mandate",
    filterStyle: "mandate",
    caps: true,
    tableClass: "mandate-report-grid",
    defaultTo: till,
    stampStyle: "sheet",
    sheetFrom: from,
    sheetTitle: `Mandates Report Sheet ( Date From: ${sheetDate(from)} Date To: ${sheetDate(till)} )`,
    mandateCustomers: mandateCustomerOptions(state, rows),
    mandateBranches: mandateBranchOptions(state, rows),
    mandateStatuses: [
      { value: "live", label: "Live" },
      { value: "pending", label: "Pending" },
    ],
  });
}

async function mandates(state, query, _test, title, user) {
  return copiedMandateScreen(String(title || "").includes("Revoke") ? "revoke" : "active", state, query, user);
}

function dayHits(iso, from, to) {
  const day = String(iso || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  if (from && day < from) return false;
  if (to && day > to) return false;
  return true;
}

const ON_DATE_COLUMNS = [
  { key: "sno", label: "SNo." },
  { key: "mandate", label: "Mandates Id" },
  { key: "sequence", label: "Sequence No" },
  { key: "status", label: "Mandates Status" },
  { key: "notice", label: "Notification Status" },
  { key: "execution", label: "Execution Status" },
  { key: "frequency", label: "Frequency" },
  { key: "code", label: "Customer ID" },
  { key: "loanNo", label: "Loan ID" },
  { key: "name", label: "Name" },
  { key: "mobile", label: "Mobile" },
  { key: "noticeDate", label: "Notification Date" },
  { key: "executionDate", label: "Execution Date" },
  { key: "amount", label: "Payment Amount" },
  { key: "branch", label: "Branch Name" },
  { key: "note", label: "Mandates Execution Description" },
];

export async function currentMandateScreen(state, user, query) {
  const copied = CURRENT_MANDATE_SHEET;
  const from = query.from || copied.from || businessTodayISO();
  const to = query.to || from;
  const sameCopy = from === copied.from && to === copied.to;
  let scraped = null;
  if (!sameCopy) {
    try {
      scraped = await Promise.race([
        scrapeLegacyOnDateReport({
          from,
          to,
          branch: query.branchCode || "",
          loanNo: query.mandateLoan || "",
          notice: query.notice || "",
          execution: query.execution || "",
        }),
        new Promise((resolve) => setTimeout(() => resolve(null), 20000)),
      ]);
    } catch {
      scraped = null;
    }
  }
  const book = scraped?.rows?.length ? scraped : (sameCopy ? copied : null);
  const customers = book?.customers?.length ? book.customers : copied.customers;
  const branches = book?.branches?.length ? book.branches : copied.branches;
  const notices = book?.notices?.length ? book.notices : copied.notices;
  const executions = book?.executions?.length ? book.executions : copied.executions;
  const scopeName = branchScope(user) ? branchName(state, branchScope(user)).trim().toUpperCase() : "";
  const branchLabel = String(branches.find((row) => row.value === query.branchCode)?.label || "").trim().toUpperCase();
  const wantLoan = prdLoanId(query.mandateLoan);
  const wantNotice = String(query.notice || "").trim().toLowerCase();
  const wantExecution = String(query.execution || "").trim().toLowerCase();
  const rows = (book?.rows || []).filter((row) => {
    if (scopeName && String(row.branch || "").trim().toUpperCase() !== scopeName) return false;
    if (branchLabel && String(row.branch || "").trim().toUpperCase() !== branchLabel) return false;
    if (wantLoan && prdLoanId(row.loanNo) !== wantLoan) return false;
    if (wantNotice && wantNotice !== "all" && String(row.notice || "").toLowerCase() !== wantNotice) return false;
    if (wantExecution && wantExecution !== "all" && String(row.execution || "").toLowerCase() !== wantExecution) return false;
    return true;
  }).map((row, index) => ({ ...row, sno: String(index + 1) }));
  return screen("Current Mandates Report", ON_DATE_COLUMNS, rows, [], {
    filterStyle: "on-date",
    caps: true,
    tableClass: "mandate-report-grid",
    stampStyle: "sheet",
    defaultFrom: from,
    defaultTo: to,
    sheetHeading: "Mandates Collection Report Sheet",
    sheetTitle: "Mandates Report Sheet ( )",
    mandateCustomers: customers,
    mandateBranches: branches,
    noticeStatuses: notices,
    executionStatuses: executions,
  });
}

function payMode(state, loan) {
  const head = state.heads.find((row) => row.id === loan.disburseHeadId);
  return head?.book === "Cash" || head?.book === "Bank" ? head.book : "";
}

function settlementTotalLoan(state, loanId) {
  const inst = state.installments.filter((row) => row.loanId === loanId);
  if (!inst.length) return 0;
  return round(inst.reduce((total, row) => total + Number(row.total || 0), 0));
}

function settlementCollected(state, loanId, onOrBefore) {
  return round(sum(
    state.collections.filter((row) => row.loanId === loanId && (!onOrBefore || row.date <= onOrBefore)),
    (row) => Number(row.amount || 0),
  ));
}

function settlementSheetRows(state, query) {
  const rows = [];
  for (const loan of state.loans) {
    const snap = loan.legacySettlement;
    if (!snap) continue;
    if (!inRange(snap.date, query)) continue;
    if (query.branchId && loan.branchId !== query.branchId) continue;
    if (query.status === "Closed" && loan.status !== "Closed") continue;
    const customer = state.customers.find((item) => item.id === loan.customerId) || {};
    if (query.customer) {
      const search = String(query.customer).trim().toLowerCase();
      const hay = `${customer.name || ""} ${customer.code || ""}`.toLowerCase();
      if (!hay.includes(search)) continue;
    }
    rows.push({
      branch: branchName(state, loan.branchId),
      code: customer.code || "",
      name: customer.name || "",
      loanNo: loan.loanNo || "",
      totalLoan: snap.totalLoan,
      paid: snap.paid,
      settled: snap.settled,
      totalPaid: snap.totalPaid,
      settledOn: sheetDate(snap.date),
      remark: snap.remark || "",
    });
  }
  return rows;
}

function sheetMoney(rows, key) {
  const cents = rows.reduce((total, row) => total + Math.round(Number(String(row[key] || "").replace(/,/g, "") || 0) * 100), 0);
  return (cents / 100).toFixed(2);
}

const SETTLEMENT_COLUMNS = [
  { key: "sno", label: "SNo." },
  { key: "branch", label: "Branch Name" },
  { key: "code", label: "Customer ID" },
  { key: "name", label: "Name" },
  { key: "loanNo", label: "Loan ID" },
  { key: "totalLoan", label: "Total Loan Amount", numeric: true, plain: true },
  { key: "paid", label: "Paid Amount", numeric: true, plain: true },
  { key: "settled", label: "Settled Amount", numeric: true, plain: true },
  { key: "totalPaid", label: "Total Paid Amount", numeric: true, plain: true },
  { key: "settledOn", label: "Settled Date" },
  { key: "remark", label: "Payment Remark" },
];

async function settlementReport(state, query, user) {
  const book = SETTLEMENT_SHEET;
  const from = query.from || book.openedFrom;
  const to = query.to || book.openedTo;
  const special = Boolean(query.mode || query.status);
  let source = book.rows;
  if (special) {
    try {
      const live = await Promise.race([
        scrapeLegacySettlement({ from, to, mode: query.mode || "", status: query.status || "", customer: query.customer || "" }),
        new Promise((resolve) => setTimeout(() => resolve(null), 20000)),
      ]);
      source = live?.rows || [];
    } catch {
      source = [];
    }
  }
  const { scopeName, wantBranch } = sheetBranchWanted(state, query, user);
  const customer = String(query.customer || "").trim().toUpperCase();
  const rows = source.filter((row) => {
    const iso = legacyDayToIso(row.settledOn);
    if (from && iso && iso < from) return false;
    if (to && iso && iso > to) return false;
    if (!branchOk(row.branch, scopeName, wantBranch)) return false;
    if (customer && !`${row.name} ${row.code}`.toUpperCase().includes(customer)) return false;
    return true;
  }).map((row, index) => ({ ...row, sno: index + 1 }));
  if (rows.length) {
    rows.push({
      _tone: "total",
      name: "TOTAL :",
      totalLoan: sheetMoney(rows, "totalLoan"),
      paid: sheetMoney(rows, "paid"),
      settled: sheetMoney(rows, "settled"),
      totalPaid: sheetMoney(rows, "totalPaid"),
    });
  }
  return {
    title: "Setteled Details",
    columns: SETTLEMENT_COLUMNS,
    rows,
    filters: ["from", "to", "branch", "mode", "customer", "status"],
    filterStyle: "settlement",
    hideLetter: true,
    defaultFrom: book.openedFrom,
    defaultTo: book.openedTo,
    sheetHeading: "Setteled Details Sheet",
    sheetNote: `Setteled Details Sheet (Date From:  ${sheetDate(from)} Date To:  ${sheetDate(to)})`,
    payModes: book.modes,
    settlementStatuses: book.statuses,
  };
}

function loanSheetStatus(loan) {
  if (loan.status === "Closed") return "CLOSED";
  if (loan.status === "NPA") return "NPA";
  if (loan.disburseDate) return "DISBURSED";
  return String(loan.status || "").toUpperCase();
}

const DISBURSE_SUMMARY_COLUMNS = [
  { key: "sno", label: "SNo." },
  { key: "branch", label: "Branch" },
  { key: "officer", label: "Field Officer" },
  { key: "centers", label: "No. Of Centers" },
  { key: "customers", label: "No. Of Customers" },
  { key: "amount", label: "Loan Amount", numeric: true, plain: true },
];

const DISBURSE_DETAIL_COLUMNS = [
  { key: "sno", label: "SNo." },
  { key: "branch", label: "Branch" },
  { key: "app", label: "App No" },
  { key: "code", label: "Customer ID" },
  { key: "name", label: "Name" },
  { key: "mobile", label: "Cust Mobile No" },
  { key: "product", label: "Product Name" },
  { key: "loanNo", label: "Loan ID" },
  { key: "roi", label: "ROI", numeric: true, plain: true },
  { key: "frequency", label: "Frequency" },
  { key: "tenure", label: "Tenure" },
  { key: "amount", label: "Amount", numeric: true, plain: true },
  { key: "processing", label: "Process. Fee", numeric: true, plain: true },
  { key: "document", label: "Doc. Fee", numeric: true, plain: true },
  { key: "insurance", label: "Insurance Fee", numeric: true, plain: true },
  { key: "gst", label: "GST Amount", numeric: true, plain: true },
  { key: "net", label: "Disbursment Amount", numeric: true, plain: true },
  { key: "disburse", label: "Disb Date" },
  { key: "effective", label: "Effective Date" },
  { key: "status", label: "Loan Status" },
];

function disburseMoney(rows, key) {
  return round(rows.reduce((total, row) => total + Number(String(row[key] || "").replace(/,/g, "") || 0), 0));
}

function disburseSummary(rows) {
  const list = rows.map((row, index) => ({ ...row, sno: index + 1 }));
  if (!list.length) return list;
  const centers = list.reduce((total, row) => total + Number(row.centers || 0), 0);
  const customers = list.reduce((total, row) => total + Number(row.customers || 0), 0);
  list.push({
    sno: "",
    branch: "",
    officer: "TOTAL :",
    centers: centers.toFixed(2),
    customers: customers.toFixed(2),
    amount: disburseMoney(rows, "amount"),
    _tone: "total",
  });
  return list;
}

function disburseDetail(rows) {
  const list = rows.map((row, index) => ({ ...row, sno: index + 1 }));
  if (!list.length) return list;
  list.push({
    sno: "",
    product: "TOTAL :",
    amount: disburseMoney(rows, "amount"),
    processing: disburseMoney(rows, "processing"),
    document: disburseMoney(rows, "document"),
    insurance: disburseMoney(rows, "insurance"),
    gst: disburseMoney(rows, "gst"),
    net: disburseMoney(rows, "net"),
    _tone: "total",
  });
  return list;
}

async function disbursementReport(state, query, user) {
  const book = DISBURSEMENT_SHEET;
  const from = query.from || book.openedFrom;
  const to = query.to || book.openedTo;
  const spans = book.books.map((item) => ({
    ...item,
    start: legacyDayToIso(item.from),
    end: legacyDayToIso(item.to),
  }));
  const spanStart = spans.map((item) => item.start).filter(Boolean).sort()[0] || book.openedFrom;
  const spanEnd = spans.map((item) => item.end).filter(Boolean).sort().at(-1) || book.openedTo;
  const special = Boolean(query.employeeId || query.mode || query.member);
  const older = from < spanStart;
  let live = null;
  if (special || older) {
    try {
      live = await Promise.race([
        scrapeLegacyDisbursement({
          from,
          to,
          product: query.product || "",
          employee: query.employeeId || "",
          mode: query.mode || "",
          status: query.status || "",
          member: query.member || "",
        }),
        new Promise((resolve) => setTimeout(() => resolve(null), 20000)),
      ]);
    } catch {
      live = null;
    }
  }
  const { scopeName, wantBranch } = sheetBranchWanted(state, query, user);
  const wantProduct = String(query.product || "").trim().toUpperCase();
  const wantStatus = String(query.status || "").trim().toUpperCase();
  const sameSpan = !special && !wantProduct && !wantStatus
    ? spans.find((item) => item.start === from && item.end === to)
    : null;
  let summarySource = [];
  let detailSource = [];
  if (live && (special || older)) {
    summarySource = (live.summary || []).filter((row) => branchOk(row.branch, scopeName, wantBranch));
    detailSource = (live.rows || []).filter((row) => {
      const iso = legacyDayToIso(row.disburse);
      if (iso && ((from && iso < from) || (to && iso > to))) return false;
      if (!branchOk(row.branch, scopeName, wantBranch)) return false;
      if (wantProduct && row.product.trim().toUpperCase() !== wantProduct) return false;
      if (wantStatus && row.status.trim().toUpperCase() !== wantStatus) return false;
      return true;
    });
  } else if (sameSpan) {
    summarySource = sameSpan.summary.filter((row) => branchOk(row.branch, scopeName, wantBranch));
    detailSource = sameSpan.rows.filter((row) => branchOk(row.branch, scopeName, wantBranch));
  } else if (!special) {
    detailSource = spans.flatMap((item) => item.rows).filter((row) => {
      const iso = legacyDayToIso(row.disburse);
      if (!iso || (from && iso < from) || (to && iso > to)) return false;
      if (!branchOk(row.branch, scopeName, wantBranch)) return false;
      if (wantProduct && row.product.trim().toUpperCase() !== wantProduct) return false;
      if (wantStatus && row.status.trim().toUpperCase() !== wantStatus) return false;
      return true;
    });
  }
  const summaryRows = disburseSummary(summarySource);
  const detailRows = disburseDetail(detailSource);
  return {
    title: "Disbursement Details",
    columns: DISBURSE_DETAIL_COLUMNS,
    rows: detailRows,
    blocks: [
      { title: "FO Summary", columns: DISBURSE_SUMMARY_COLUMNS, rows: summaryRows },
      { title: "Customer Details", columns: DISBURSE_DETAIL_COLUMNS, rows: detailRows },
    ],
    filters: ["from", "to", "branch", "product", "employee", "mode", "status", "member"],
    filterStyle: "disburse",
    hideLetter: true,
    defaultFrom: book.openedFrom,
    defaultTo: book.openedTo,
    sheetHeading: "Disbursement Details Sheet",
    sheetNote: `Disbursement Details Sheet (Date From:  ${sheetDate(from)} Date To:  ${sheetDate(to)} )`,
    productOptions: book.products,
    employeeOptions: book.employees,
    payModes: book.modes,
    loanStatuses: book.statuses,
    memberOptions: book.members,
  };
}

async function recoveryCollection(state, query, user) {
  const copied = RECOVERY_COLLECTION_SHEET;
  const from = query.from || copied.from;
  const to = query.to || copied.to;
  const sameCopy = from === copied.from && to === copied.to;
  let source = sameCopy ? copied.rows : [];
  if (!sameCopy) {
    try {
      const scraped = await Promise.race([
        scrapeLegacyRecoveryCollection({ from, to }),
        new Promise((resolve) => setTimeout(() => resolve(null), 20000)),
      ]);
      if (scraped?.rows) source = scraped.rows;
    } catch {
      source = [];
    }
  }
  const { scopeName, wantBranch } = sheetBranchWanted(state, query, user);
  const wantLoan = sheetLoanNo(state, query);
  const modeLabel = String((copied.modes || []).find((row) => row.value === query.payMode)?.label || "").trim().toLowerCase();
  const list = source.filter((row) => {
    if (!branchOk(row.branch, scopeName, wantBranch)) return false;
    if (wantLoan && String(row.loanNo || "").toUpperCase() !== wantLoan) return false;
    if (modeLabel && String(row.mode || "").trim().toLowerCase() !== modeLabel) return false;
    return true;
  });
  const rows = list.map((row, index) => ({ ...row, sno: index + 1 }));
  if (rows.length) {
    rows.push({
      _tone: "total",
      sno: "",
      code: "",
      app: "",
      loanNo: "",
      name: "",
      date: "TOTAL :",
      amount: round(rows.reduce((total, row) => total + Number(row.amount || 0), 0)),
      branch: "",
      mode: "",
      remark: "",
      extra: "",
    });
  }
  return screen("Recovery Collection Details", [
    { key: "sno", label: "SNo." },
    { key: "code", label: "Customer ID" },
    { key: "app", label: "App No" },
    { key: "loanNo", label: "Loan ID" },
    { key: "name", label: "Name" },
    { key: "date", label: "Date" },
    { key: "amount", label: "Payment Amount", numeric: true, plain: true },
    { key: "branch", label: "Branch Name" },
    { key: "mode", label: "Payment Mode" },
    { key: "remark", label: "Payment Remark" },
    { key: "extra", label: "Settlement Or Extra Payment Remark" },
  ], rows, [], {
    filterStyle: "recovery",
    recoveryKind: "collection",
    caps: true,
    stampStyle: "sheet",
    hideLetter: true,
    defaultFrom: from,
    defaultTo: to,
    sheetHeading: "Recovery Collection Details Sheet",
    sheetNote: `Recovery Collection Sheet ( Date From:  ${sheetDate(from)} Date To:  ${sheetDate(to)} )`,
    loanOptions: copied.customers,
    payModes: copied.modes,
  });
}

function branchOk(name, scopeName, wantBranch) {
  const text = String(name || "").trim().toUpperCase();
  if (scopeName && text !== scopeName) return false;
  if (wantBranch && text !== wantBranch) return false;
  return true;
}

function loanClosedOn(state, loan, maturity) {
  if (loan.legacyClosed?.closed) return loan.legacyClosed.closed;
  if (loan.legacySettlement?.date) return loan.legacySettlement.date;
  const settlement = state.settlements.find((row) => row.loanId === loan.id);
  if (settlement?.date) return settlement.date;
  const dates = state.collections.filter((row) => row.loanId === loan.id).map((row) => row.date).sort();
  if (dates.length && loan.status === "Closed") return dates.at(-1);
  return maturity && loan.status === "Closed" ? maturity : "";
}

function installmentPaidTotal(inst) {
  return round(sum(inst, (row) => Number(row.paidPrincipal) + Number(row.paidInterest) + Number(row.paidCollection || 0)));
}

const CLOSED_COLUMNS = [
  { key: "sno", label: "SNo." },
  { key: "loanNo", label: "Loan ID" },
  { key: "code", label: "Customer ID" },
  { key: "name", label: "Name" },
  { key: "branch", label: "Branch" },
  { key: "mode", label: "Plan Mode" },
  { key: "disburse", label: "Disb.Date" },
  { key: "closed", label: "LoanCloseDate" },
  { key: "emiPaid", label: "Total Emi Paid", numeric: true, plain: true },
  { key: "overdue", label: "Overdue Interest Payable", numeric: true, plain: true },
];

function closedLoans(state, query, user) {
  const { scopeName, wantBranch } = sheetBranchWanted(state, query, user);
  const loanSearch = String(query.loanNo || "").trim().toUpperCase();
  const rows = CLOSED_LOAN_SHEET.rows.filter((row) => {
    if (!branchOk(row.branch, scopeName, wantBranch)) return false;
    if (loanSearch && !String(row.loanNo || "").toUpperCase().includes(loanSearch)) return false;
    return true;
  }).map((row, index) => ({ ...row, sno: index + 1 }));
  if (rows.length) {
    rows.push({
      _tone: "total",
      closed: "Total :",
      emiPaid: sheetMoney(rows, "emiPaid"),
      overdue: sheetMoney(rows, "overdue"),
    });
  }
  return {
    title: "Closed Loan Report",
    columns: CLOSED_COLUMNS,
    rows,
    filters: ["branch", "loanNo"],
    filterStyle: "closed-loan",
    hideLetter: true,
    hideStamp: true,
    sheetHeading: "Closed Loan Report",
    sheetNote: "Closed Loan Report ()",
  };
}

function extraPaid(state, query) {
  const copied = [];
  for (const loan of state.loans) {
    if (query.branchId && loan.branchId !== query.branchId) continue;
    if (!loanMatches(loan, query)) continue;
    const customer = state.customers.find((item) => item.id === loan.customerId) || {};
    for (const extra of loan.legacyExtras || []) {
      if (!inRange(extra.date, query)) continue;
      copied.push({
        date: formatDate(extra.date),
        loanNo: loan.loanNo,
        code: customer.code || "",
        name: customer.name || "",
        branch: branchName(state, loan.branchId),
        emi: extra.emi,
        amount: extra.amount,
        remarks: extra.remark || "",
      });
    }
  }
  const posted = (state.extras || []).filter((row) => (!row.paymentType || row.paymentType === "Extra Paid") && inRange(row.date, query)).map((row) => {
    const loan = state.loans.find((item) => item.id === row.loanId);
    if (!loan || loan.legacyExtras?.length || !loanMatches(loan, query)) return null;
    const customer = state.customers.find((item) => item.id === loan.customerId) || {};
    return {
      date: formatDate(row.date),
      loanNo: loan.loanNo,
      code: customer.code || "",
      name: customer.name || "",
      branch: branchName(state, loan.branchId),
      emi: "",
      amount: row.amount,
      remarks: row.remarks || "",
    };
  }).filter(Boolean);
  const rows = [...copied, ...posted].map((row, index) => ({ sno: index + 1, ...row }));
  return screen("Extra Paid Amount Report", [
    { key: "sno", label: "SNo." },
    { key: "code", label: "Customer ID" },
    { key: "loanNo", label: "Loan ID" },
    { key: "name", label: "Name" },
    { key: "branch", label: "Branch" },
    { key: "emi", label: "Installment Amt", numeric: true, plain: true },
    { key: "amount", label: "Extra Amount", numeric: true, plain: true },
    { key: "date", label: "Payment Date" },
    { key: "remarks", label: "Payment Remark" },
  ], rows, ["from", "to", "branch", "user", "loanType"], { labels: { from: "Select From Date", to: "Select To Date" } });
}

const EXPIRY_COLUMNS = [
  { key: "sno", label: "SNo." },
  { key: "member", label: "Member Detail" },
  { key: "loanNo", label: "Loan ID" },
  { key: "product", label: "Product Name" },
  { key: "branch", label: "Branch Name" },
  { key: "mobile", label: "Mobile No." },
  { key: "frequency", label: "Loan Frequancy" },
  { key: "tenure", label: "Loan Tenure" },
  { key: "closed", label: "Loan Closed Date" },
  { key: "delay", label: "Loan Closer Delay Day" },
  { key: "totalLoan", label: "Total Loan Amount", numeric: true, plain: true },
  { key: "interest", label: "Total Interest Amount", numeric: true, plain: true },
  { key: "total", label: "Total Amount", numeric: true, plain: true },
  { key: "paid", label: "Paid Amount", numeric: true, plain: true },
  { key: "unpaid", label: "Unpaid Amount", numeric: true, plain: true },
  { key: "late", label: "Total Late Fees", numeric: true, plain: true },
  { key: "overdue", label: "Overdue Interest Payable", numeric: true, plain: true },
];

async function expiryReport(state, query, user) {
  const book = LOAN_EXPIRY_SHEET;
  const till = query.to || book.till;
  const special = Boolean(query.employeeId || query.collectorId || query.npa) || till !== book.till;
  let source = book.rows;
  if (special) {
    try {
      const live = await Promise.race([
        scrapeLegacyExpiry({
          to: till,
          member: query.member || "",
          employee: query.employeeId || "",
          product: query.product || "",
          collector: query.collectorId || "",
          npa: query.npa || "",
        }),
        new Promise((resolve) => setTimeout(() => resolve(null), 20000)),
      ]);
      source = live?.rows || [];
    } catch {
      source = [];
    }
  }
  const { scopeName, wantBranch } = sheetBranchWanted(state, query, user);
  const wantProduct = String(query.product || "").trim().toUpperCase();
  const wantMember = String(query.member || "").trim().toUpperCase();
  const rows = source.filter((row) => {
    if (!branchOk(row.branch, scopeName, wantBranch)) return false;
    if (wantProduct && String(row.product || "").trim().toUpperCase() !== wantProduct) return false;
    if (wantMember && !String(row.member || "").trim().toUpperCase().startsWith(wantMember)) return false;
    return true;
  }).map((row, index) => ({ ...row, sno: index + 1 }));
  if (rows.length) {
    rows.push({
      _tone: "total",
      closed: "Total :",
      totalLoan: sheetMoney(rows, "totalLoan"),
      interest: sheetMoney(rows, "interest"),
      total: sheetMoney(rows, "total"),
      paid: sheetMoney(rows, "paid"),
      unpaid: sheetMoney(rows, "unpaid"),
      late: sheetMoney(rows, "late"),
      overdue: sheetMoney(rows, "overdue"),
    });
  }
  return {
    title: "Loan Expiry Report",
    columns: EXPIRY_COLUMNS,
    rows,
    filters: ["to", "member", "branch", "employee", "product", "collector", "npa"],
    filterStyle: "expiry",
    hideLetter: true,
    defaultTo: book.till,
    sheetHeading: "Default Loan Expiry Sheet",
    sheetNote: "Loan Expiry of Pending Installments ()",
    memberOptions: book.members,
    employeeOptions: book.employees,
    productOptions: book.products,
    collectorOptions: book.collectors,
    npaOptions: book.npa,
  };
}

const GRANTOR_COLUMNS = [
  { key: "sno", label: "SNo." },
  { key: "code", label: "Member ID" },
  { key: "loanNo", label: "Loan ID" },
  { key: "name", label: "Name" },
  { key: "branch", label: "Branch Name" },
  { key: "guarantor", label: "Grantor Name" },
  { key: "relation", label: "Grantor Relation" },
  { key: "dob", label: "Grantor DOB" },
  { key: "mobile", label: "Grantor Mobile" },
  { key: "address", label: "Grantor Address" },
  { key: "total", label: "Total Amount", numeric: true, plain: true },
  { key: "paid", label: "Paid Amount", numeric: true, plain: true },
  { key: "unpaid", label: "Unpaid Amount", numeric: true, plain: true },
  { key: "registered", label: "Loan Register Date" },
];

function guarantorReport(state, query, user) {
  const { scopeName, wantBranch } = sheetBranchWanted(state, query, user);
  const rows = LOAN_GRANTOR_SHEET.rows.filter((row) => branchOk(row.branch, scopeName, wantBranch)).map((row, index) => ({ ...row, sno: index + 1 }));
  if (rows.length) {
    rows.push({
      _tone: "total",
      address: "Total :",
      total: sheetMoney(rows, "total"),
      paid: sheetMoney(rows, "paid"),
      unpaid: sheetMoney(rows, "unpaid"),
    });
  }
  return {
    title: "Loan Grantor Report",
    columns: GRANTOR_COLUMNS,
    rows,
    filters: ["branch"],
    filterStyle: "grantor",
    hideLetter: true,
    sheetHeading: "Default Loan Grantor Sheet",
    sheetNote: "",
  };
}

function feeReport(state, query) {
  const rows = views(state, query).filter((row) => row.loan.disburseDate && inRange(row.loan.disburseDate, query)).map((row, index) => {
    const fee = charges(row.loan);
    return {
      sno: index + 1,
      code: row.customer.code || "",
      app: row.loan.applicationNo,
      name: row.name,
      product: row.loan.planName || "",
      opened: formatDate(row.loan.disburseDate),
      officer: row.employee?.name || "",
      user: row.employee?.code || "",
      status: row.loan.status,
      branch: row.branchName,
      center: row.loan.center || "",
      processing: fee.processing,
      service: fee.collection,
      document: fee.document,
      gst: fee.gst,
    };
  });
  return screen("LPF & LSF Report", [
    { key: "sno", label: "SrNo." },
    { key: "code", label: "Customer ID" },
    { key: "app", label: "AppLication No" },
    { key: "name", label: "Name" },
    { key: "product", label: "Prod_Name" },
    { key: "opened", label: "Account Open Date" },
    { key: "officer", label: "FO Code/Name" },
    { key: "user", label: "User" },
    { key: "status", label: "Status" },
    { key: "branch", label: "Branch" },
    { key: "center", label: "Center" },
    { key: "processing", label: "Processing(LPF)", numeric: true },
    { key: "service", label: "Service(LSF)", numeric: true },
    { key: "document", label: "Document Chrg.", numeric: true },
    { key: "gst", label: "GST Chrg.", numeric: true },
  ], rows, ["from", "to", "branch", "employee", "user", "customer", "product", "status", "purpose"], { labels: { customer: "Customer Name" } });
}

function dueEmi(state, query) {
  const rows = views(state, query).filter((row) => row.loan.disburseDate && (!query.to || row.inst.some((item) => item.dueDate <= query.to && item.status !== "Paid"))).map((row, index) => ({
    sno: index + 1,
    code: row.customer.code || "",
    loanNo: row.loan.loanNo,
    name: row.name,
    disburse: formatDate(row.loan.disburseDate),
    amount: row.loan.amount,
    totalEmi: row.inst.length,
    paidEmi: row.inst.filter((item) => item.status === "Paid").length,
    dueEmi: row.inst.filter((item) => item.status !== "Paid").length,
    employeeCode: row.employee?.code || "",
    employee: row.employee?.name || "",
    product: row.loan.planName || "",
  }));
  return screen("Loan Accounts Report", [
    { key: "sno", label: "SNo." },
    { key: "code", label: "Member ID" },
    { key: "loanNo", label: "Loan ID" },
    { key: "name", label: "Name" },
    { key: "disburse", label: "Disbursment Date" },
    { key: "amount", label: "Disbursment Amt.", numeric: true },
    { key: "totalEmi", label: "Total EMI" },
    { key: "paidEmi", label: "Total Paid EMI" },
    { key: "dueEmi", label: "Total Due EMI" },
    { key: "employeeCode", label: "Employee Id" },
    { key: "employee", label: "Employee Name" },
    { key: "product", label: "Product" },
  ], rows, ["to", "branch", "employee", "customer", "product"], { labels: { to: "Till Date", customer: "Member" } });
}

function memberSheet(state, query) {
  const rows = views(state, query).map((row, index) => ({
    sno: index + 1,
    code: row.customer.code || "",
    name: row.name,
    gender: row.customer.gender || "",
    dob: formatDate(row.customer.dob),
    joined: formatDate(row.customer.createdOn),
    nominee: row.customer.nominee || "",
    relation: row.customer.nomineeRelation || "",
    nomineeAge: "",
    spouse: row.customer.guardian || "",
    address: row.customer.address || "",
    phone: row.customer.mobile || "",
  }));
  return screen("Customer Data For Insurance Policy", [
    { key: "sno", label: "SrNo" },
    { key: "code", label: "Member Id" },
    { key: "name", label: "Member Name" },
    { key: "gender", label: "Gender" },
    { key: "dob", label: "Date of Birth" },
    { key: "joined", label: "Date of Joining" },
    { key: "nominee", label: "Nominee Name" },
    { key: "relation", label: "Nominee Relation" },
    { key: "nomineeAge", label: "Nominee Age" },
    { key: "spouse", label: "Spouse Name" },
    { key: "address", label: "Address" },
    { key: "phone", label: "Phone No" },
  ], rows, ["from", "to", "customer"], { labels: { customer: "Member Id" }, exports: ["xls"] });
}

function purposeOutstanding(state, query) {
  const buckets = new Map();
  const list = views(state, query).filter((row) => row.loan.disburseDate && row.loan.status !== "Closed");
  const portfolio = sum(list, (row) => row.osP) || 1;
  for (const row of list) {
    const key = row.loan.purpose || "Other";
    const current = buckets.get(key) || { purpose: key, members: new Set(), os: 0 };
    current.members.add(row.loan.customerId);
    current.os += row.osP;
    buckets.set(key, current);
  }
  return screen("Report KKMFA", [
    { key: "sno", label: "Sr No." },
    { key: "purpose", label: "Purpose Name" },
    { key: "members", label: "ActiveMembers" },
    { key: "os", label: "Loan Outstanding", numeric: true },
    { key: "share", label: "% Of Portfolio" },
  ], [...buckets.values()].map((row, index) => ({
    sno: index + 1,
    purpose: row.purpose,
    members: row.members.size,
    os: Math.round(row.os * 100) / 100,
    share: Math.round((row.os / portfolio) * 10000) / 100,
  })), []);
}

function ledger(state, query) {
  const heads = state.heads.map((head) => ({ value: head.id, label: `${head.code} - ${head.name}` }));
  const head = state.heads.find((row) => row.id === query.headId);
  if (!head) {
    return screen("Ledger Report", [], [], ["branch", "from", "to", "head"], { heads, note: "Select an account head" });
  }
  const opening = query.from ? movement(state, head, "", prev(query.from), query.branchId) : Number(head.opening) || 0;
  let run = opening;
  const rows = [{ date: "", no: "", narration: "Opening", dr: "", cr: "", balance: opening }];
  const lines = [];
  for (const voucher of state.vouchers) {
    if (voucher.status !== "Approved") continue;
    if (query.from && voucher.date < query.from) continue;
    if (query.to && voucher.date > query.to) continue;
    for (const line of voucher.lines) {
      if (line.headId !== head.id) continue;
      if (query.branchId && line.branchId !== query.branchId) continue;
      lines.push({ date: voucher.date, no: voucher.no, narration: voucher.narration, dr: line.dr, cr: line.cr });
    }
  }
  lines.sort((a, b) => a.date.localeCompare(b.date));
  const debitNature = ["Asset", "Expense", "Cash", "Bank"].includes(head.nature);
  for (const line of lines) {
    run += debitNature ? Number(line.dr || 0) - Number(line.cr || 0) : Number(line.cr || 0) - Number(line.dr || 0);
    rows.push({ date: formatDate(line.date), no: line.no, narration: line.narration, dr: line.dr, cr: line.cr, balance: Math.round(run * 100) / 100 });
  }
  return screen(`Ledger - ${head.name}`, [
    { key: "date", label: "Date" },
    { key: "no", label: "Voucher" },
    { key: "narration", label: "Narration" },
    { key: "dr", label: "Debit", numeric: true },
    { key: "cr", label: "Credit", numeric: true },
    { key: "balance", label: "Balance", numeric: true },
  ], rows, ["branch", "from", "to", "head"], { heads });
}

function prev(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) - 86400000).toISOString().slice(0, 10);
}

function profitAndLoss(state, query) {
  const rows = [];
  let income = 0;
  let expense = 0;
  for (const head of state.heads) {
    if (head.nature !== "Income" && head.nature !== "Expense") continue;
    const amount = movement(state, head, query.from, query.to, query.branchId);
    if (!amount) continue;
    rows.push({ section: head.nature, account: head.name, amount });
    if (head.nature === "Income") income += amount;
    else expense += amount;
  }
  rows.push({ section: "Result", account: "Net Profit", amount: Math.round((income - expense) * 100) / 100 });
  return screen("Trading & Profit And Loass", [
    { key: "section", label: "Section" },
    { key: "account", label: "Account" },
    { key: "amount", label: "Amount", numeric: true },
  ], rows);
}

function cashBank(state, query) {
  const until = query.to || "";
  const total = (book, branchId) => state.heads.filter((head) => head.book === book).reduce((sumBalance, head) => sumBalance + balance(state, head.id, branchId, until), 0);
  return screen("Cash/Bank Balance Report", [
    { key: "branch", label: "Branch" },
    { key: "cash", label: "Cash", numeric: true },
    { key: "bank", label: "Bank", numeric: true },
  ], state.branches.filter((row) => !query.branchId || row.id === query.branchId).map((branch) => ({
    branch: branch.name,
    cash: Math.round(total("Cash", branch.id) * 100) / 100,
    bank: Math.round(total("Bank", branch.id) * 100) / 100,
  })), ["branch", "to"]);
}

function shift(iso, days) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) + days * 86400000).toISOString().slice(0, 10);
}
