import { voucherChecklist } from "./loanReporting.js";
import { hashPassword, publicUser, verifyPassword } from "./auth.js";
import { purgeDemoData, remainingDemoSummary } from "./purgeDemo.js";
import { humanizeSetuError } from "./setuMandate.js";
import { scrapeLegacyMandateCatalog, syncLegacyEmiCollection, syncLegacyPredebitStatus } from "./legacyNirmaldharam.js";
import {
  correctPendingExecutionSequence,
  deleteMandateNotificationDraft,
  executeMandateForLoan,
  fetchLoanMandatePaymentHistory,
  applyLegacyLoanCard,
  remainingCardSummary,
  restoreImportedLoanIds,
  restoreImportedLoanDates,
  importLegacyLoanBook,
  importLegacyMandateReport,
  importLegacyReportFacts,
  importLegacyMandateCatalog,
  importLegacyMandateLoan,
  prdLoanId,
  executionUiStatus,
  mandateNotifyRow,
  mandateSmsNotifyRow,
  mandateExecuteRow,
  alignLegacyMandateSequences,
  enrichWrongSendsWithSetu,
  mandateWrongSendRows,
  repairStackedMandateNotifies,
  initiateLoanMandate,
  installmentBalance,
  loanInstallments,
  mandateApiTracesView,
  mandatePublicView,
  mandateSetupAllowed,
  mandateTermsView,
  preDebitNotifyForLoan,
  processMandateDebitReminders,
  processMandateScheduledDebits,
  ensureNextDebitNotification,
  refreshMandateExecution,
  refreshPreDebitNotification,
  registerExternalPreDebitNotification,
  revokeLoanMandate,
  skipLoanMandate,
  syncLoanMandate,
} from "./mandateService.js";
import { buildDoc, printOptions, printTitle } from "./docs.js";
import { buildWrongSequencePdf } from "./wrongSequencePdf.js";
import { addDays, businessTodayISO, daysBetween, formatDate, formatMoney, formatSheetDate, todayISO } from "./format.js";
import { UPLOAD_MAX_BYTES, UPLOAD_MAX_DATA_URL_LEN } from "./uploadLimits.js";
import {
  addExtra,
  balance,
  buildDashboard,
  buildDashboardBalances,
  buildDashboardOps,
  buildDashboardSummary,
  disburseLoan,
  dueBreakdown,
  feeBreakup,
  bounceCharge,
  planBounceSlab,
  registrationBounce,
  registrationQuote,
  extraPaymentBalances,
  markNpa,
  postVoucher,
  recordCollection,
  removeVoucher,
  reverseCollection,
  reverseDisbursement,
  reverseSettlement,
  runSalary,
  settleLoan,
  transferLedger,
  transferLoanBranch,
} from "./finance.js";
import {
  assertEntryDate,
  assertLoanApplicationDates,
  assertOpen,
  branchScope,
  can,
  httpError,
  inScope,
  isDate,
  nid,
  num,
  pct,
  str,
  sum,
} from "./guard.js";
import { allSlugs, filterMenu, permissionRows, REPORT_HUB } from "./menu.js";
import { withinPlanAmount } from "./planTerms.js";
import { DISTRICTS } from "./places.js";
import { sortOptionsByLabel } from "./selectOptions.js";
import { allNodeIds, defaultChecks, knownOperator } from "./permissions.js";
import { currentMandateScreen, mandateDetailScreen, REPORTS } from "./reports.js";
import { reportExportLinks } from "./reportExports.js";
import { peekState, update } from "./state.js";
import { accountScreen } from "./accountLegacy.js";

const text = (name, label, extra = {}) => ({ name, label, type: "text", ...extra });
const number = (name, label, extra = {}) => ({ name, label, type: "number", ...extra });
const date = (name, label, extra = {}) => ({ name, label, type: "date", ...extra });
const area = (name, label) => ({ name, label, type: "textarea", wide: true });
const check = (name, label) => ({ name, label, type: "checkbox" });
const select = (name, label, options, extra = {}) => ({ name, label, type: "select", options: sortOptionsByLabel(options || []), ...extra });
const multi = (name, label, options) => ({ name, label, type: "multiselect", options: sortOptionsByLabel(options || []) });

const LOAN_DOCUMENTS = [
  ["applicant", "Applicant Document", "docApplicant"],
  ["guarantor", "Guarantor Document", "docGuarantor"],
  ["coApplicant", "Co-applicant Document", "docCo"],
  ["security", "Security Document", "docSecurity"],
];

function dummyAttachment(input) {
  if (!input || typeof input.data !== "string" || input.data.length > UPLOAD_MAX_DATA_URL_LEN) {
    throw httpError(400, "Upload a JPG, PNG, WebP or PDF document up to 100 KB");
  }
  const match = /^data:(image\/(?:png|jpeg|webp)|application\/pdf);base64,([A-Za-z0-9+/]+={0,2})$/.exec(input.data);
  if (!match || Buffer.from(match[2], "base64").length > UPLOAD_MAX_BYTES) {
    throw httpError(400, "Upload a JPG, PNG, WebP or PDF document up to 100 KB");
  }
  const name = required(input.name, "document name", 80);
  return { name, data: input.data };
}

const EMPLOYEE_PROFILE_TEXT = [
  ["email", "Email ID", 120],
  ["city", "City", 60],
  ["nationality", "Nationality", 60],
  ["pin", "Pin Code", 10],
  ["previousExperience", "Previous Experience", 80],
  ["accountHolder", "Account Holder Name", 100],
  ["bankName", "Bank Name", 100],
  ["bankBranch", "Bank Branch", 100],
  ["ifsc", "IFSC Code", 11],
  ["pan", "PAN No.", 10],
];

const EMPLOYEE_PROFILE_NUMBERS = [
  ["annualBasic", "Basic Salary (Annual)"],
  ["fixedAllowance", "Fixed Allowance"],
  ["fixedDeduction", "Fixed Deduction (Monthly)"],
  ["incomeTax", "Income Tax (Monthly)"],
  ["fixedDeductionMonths", "Months of Fixed Deduction"],
  ["incomeTaxMonths", "Months of Income Tax"],
  ["sickLeave", "Sick Leave (Annual)"],
  ["privilegeLeave", "Privilege Leave"],
  ["maternityLeave", "Maternity Leave"],
  ["paternityLeave", "Paternity Leave"],
  ["mandatoryLeave", "Mandatory Leave"],
  ["extraordinaryLeave", "Extraordinary Leave"],
  ["casualLeave", "Casual Leaves (Annual)"],
];

const SMS_EVENTS = [
  ["newMember", "NEW MEMBER"],
  ["newEmployee", "NEW EMPLOYEE"],
  ["approve", "APPROVE FORM"],
  ["disapprove", "DISAPPROVE FORM"],
  ["disbursement", "DISBURSEMENT"],
  ["recovery", "RECOVERY"],
  ["settlement", "SETTLEMENT"],
  ["mandateSetup", "MANDATE SETUP"],
  ["mandatePreDebit", "MANDATE PRE-DEBIT (24H)"],
];

function branchOptions(state, user) {
  return state.branches
    .filter((row) => inScope(user, row.id))
    .map((row) => ({ value: row.id, label: row.name }))
    .sort((a, b) => String(a.label).localeCompare(String(b.label), "en", { sensitivity: "base", numeric: true }));
}

function bookOptions(state) {
  return state.heads.filter((row) => row.book === "Cash" || row.book === "Bank").map((row) => ({ value: row.id, label: row.name }));
}

function headOptions(state) {
  return state.heads.map((row) => ({ value: row.id, label: `${row.code} - ${row.name}` }));
}

function branchName(state, id) {
  return state.branches.find((row) => row.id === id)?.name || "";
}

function customerName(state, id) {
  return state.customers.find((row) => row.id === id)?.name || "";
}

function chosenBranch(state, user, requested) {
  const scope = branchScope(user);
  if (scope) return scope;
  const id = str(requested, 40);
  if (id && !state.branches.some((row) => row.id === id)) throw httpError(400, "Unknown branch");
  return id;
}

function loanInScope(state, user, id) {
  const loan = state.loans.find((row) => row.id === id);
  if (!loan || !inScope(user, loan.branchId)) throw httpError(400, "Loan not found");
  return loan;
}

function notify(state, event, message) {
  if (!state.settings.sms?.events?.[event]) return;
  state.notices.unshift({ id: nid("n"), at: new Date().toISOString(), event, text: `${message} (SMS/Email queued)` });
  state.notices = state.notices.slice(0, 40);
}

function nextCode(list, prefix, field) {
  let max = 1000;
  for (const row of list) {
    const value = parseInt(String(row[field] || "").replace(/\D/g, ""), 10);
    if (Number.isFinite(value)) max = Math.max(max, value);
  }
  return `${prefix}${max + 1}`;
}

function cellsOf(row, columns, state) {
  const cells = {};
  for (const column of columns) {
    const value = column.pick ? column.pick(row, state) : row[column.key];
    cells[column.key] = typeof value === "boolean" ? (value ? "Yes" : "No") : value ?? "";
  }
  return cells;
}

function renderCrud(config, state, user) {
  const fields = config.fields(state, user);
  let rows = state[config.entity];
  if (config.filter) rows = rows.filter((row) => config.filter(row));
  if (config.scoped) rows = rows.filter((row) => inScope(user, row.branchId));
  return {
    kind: "crud",
    title: config.title,
    layout: config.layout || "",
    fields,
    columns: config.columns,
    rows: rows.map((row, index) => {
      const values = Object.fromEntries(fields.map((field) => [field.name, row[field.name] ?? (field.type === "checkbox" ? false : field.type === "multiselect" ? [] : "")]));
      if (config.layout === "plan") {
        values.rateRows = row.rateRows || [];
        values.feeRows = row.feeRows || [];
      }
      return {
        id: row.id,
        branchId: row.branchId || "",
        cells: { ...cellsOf(row, config.columns, state), sno: index + 1 },
        values,
      };
    }),
    canAdd: can(user, config.slug, "add"),
    canEdit: can(user, config.slug, "edit"),
    canDelete: can(user, config.slug, "del"),
  };
}

async function saveCrud(config, state, user, body) {
  const data = config.toRow(body, state, user);
  const rows = state[config.entity];
  if (config.unique) {
    const clash = rows.some((row) => row.id !== body.id && String(row[config.unique] || "").toLowerCase() === String(data[config.unique] || "").toLowerCase());
    if (clash) throw httpError(400, `${config.uniqueLabel || "This value"} already exists`);
  }
  if (body.id) {
    const row = rows.find((item) => item.id === body.id);
    if (!row) throw httpError(400, "Record not found");
    if (config.scoped && !inScope(user, row.branchId)) throw httpError(403, "This record is outside your branch");
    Object.assign(row, data);
    return `${config.title} updated`;
  }
  rows.push({ id: nid(config.prefix), ...data });
  if (config.afterCreate) config.afterCreate(state, rows.at(-1));
  return `${config.title} saved`;
}

async function deleteCrud(config, state, user, id) {
  const row = state[config.entity].find((item) => item.id === id);
  if (!row) throw httpError(400, "Record not found");
  if (config.scoped && !inScope(user, row.branchId)) throw httpError(403, "This record is outside your branch");
  if (row.system) throw httpError(400, "This record is required by the software");
  if (config.inUse?.(state, row)) throw httpError(400, "This record is used elsewhere and cannot be deleted");
  state[config.entity] = state[config.entity].filter((item) => item.id !== id);
  return `${config.title} deleted`;
}

const CRUD = [
  crud("branches", "Branch Master", "branches", "b", [
    col("code", "Branch Code"),
    col("name", "Branch"),
  ], () => [text("code", "Branch Code", { required: true }), text("name", "Branch Name", { required: true }), text("address", "Address"), text("centers", "Centers (comma separated)"), number("target", "Monthly Target")], (body) => ({
    code: required(body.code, "Branch code", 20),
    name: required(body.name, "Branch name", 80),
    address: str(body.address, 200),
    centers: str(body.centers, 200),
    target: num(body.target),
  }), { unique: "code", uniqueLabel: "Branch code", inUse: (state, row) => state.loans.some((loan) => loan.branchId === row.id) || state.employees.some((row2) => row2.branchId === row.id) }),
  crud("designations", "Designation Master", "designations", "d", [col("rank", "Rank"), col("name", "Position")], () => [number("rank", "Rank", { required: true }), text("name", "Designation", { required: true })], (body) => ({
    rank: Math.round(num(body.rank)) || 1,
    name: required(body.name, "Designation", 80),
  }), { unique: "name", uniqueLabel: "Designation", inUse: (state, row) => state.employees.some((item) => item.designationId === row.id) }),
  crud("loan-types", "Add Loan Type", "loanTypes", "lt", [col("sno", "SR No."), col("name", "Loan Type")], () => [text("name", "Loan Type", { required: true })], (body) => ({ name: required(body.name, "Loan type", 80) }), {
    unique: "name",
    uniqueLabel: "Loan type",
    inUse: (state, row) => state.plans.some((plan) => plan.loanTypeId === row.id) || state.loans.some((loan) => loan.loanTypeId === row.id),
  }),
  crud("loan-plans", "Loan Plan Master", "plans", "p", [
    col("sno", "SR NO."),
    col("loanTypeId", "LOAN TYPE", false, (row, state) => state.loanTypes.find((item) => item.id === row.loanTypeId)?.name || ""),
    col("maxAmount", "MAX LOAN AMOUNT"),
    col("legal", "LEGAL CHARGE (FLAT)"),
    col("annualRate", "INTREST RATE & LOAN FEES"),
    col("latePct", "LATE FEES (%)"),
    col("lateUnder", "LATE FEES FOR EMI LESS THAN 500/-"),
    col("lateOver", "LATE FEES FOR EMI MORE THAN 500/-"),
    col("graceDays", "GRACE DAYS"),
    col("foreclosePct", "FORECLOSER CHARGE (%)"),
    col("interestMethod", "INTREST METHOD"),
  ], (state) => [
    select("loanTypeId", "Loan Plan Type", state.loanTypes.map((row) => ({ value: row.id, label: row.name })), { required: true }),
    text("name", "Plan Name"),
    number("minAmount", "Min Loan Amount"),
    number("maxAmount", "Max Loan Amount", { required: true }),
    number("legal", "Legal Charge (Flat)", { required: true }),
    number("annualRate", "Annual Intrest Rate(%)", { required: true }),
    number("collectionPct", "Collection Charge %", { required: true }),
    number("processingPct", "Loan Processing Fee (%)", { required: true }),
    number("documentPct", "Document Charge (%)", { required: true }),
    number("gstPct", "GST on Document Charge (%)", { required: true }),
    number("latePct", "Late Fee (%)", { required: true }),
    number("lateUnder", "For EMI less than 500/-"),
    number("lateOver", "For EMI more than 500/-"),
    number("graceDays", "Grace Days", { required: true }),
    number("insurance", "Insurance Fees (Flat)"),
    number("foreclosePct", "ForeCloser Charge (%)", { required: true }),
    select("interestMethod", "Intrest Methods", [{ value: "Flat", label: "Flat" }, { value: "Reducing", label: "Reducing" }, { value: "Interest", label: "Interest" }], { required: true }),
  ], (body, state) => {
    const type = state.loanTypes.find((row) => row.id === body.loanTypeId);
    if (!type) throw httpError(400, "Select a loan type");
    const interestMethod = ["Flat", "Reducing", "Interest"].includes(body.interestMethod) ? body.interestMethod : "";
    if (!interestMethod) throw httpError(400, "Select an interest method");
    const minAmount = body.minAmount === "" || body.minAmount == null ? 0 : num(body.minAmount);
    const maxAmount = num(body.maxAmount);
    if (maxAmount < minAmount) throw httpError(400, "Max amount cannot be below min amount");
    const existing = body.id ? state.plans.find((row) => row.id === body.id) : null;
    let name = str(body.name, 80) || existing?.name || type.name;
    const base = name;
    let copy = 2;
    while (state.plans.some((row) => row.id !== body.id && String(row.name || "").toLowerCase() === name.toLowerCase())) {
      name = `${base} ${copy}`;
      copy += 1;
    }
    const slabs = (list, keys) => (Array.isArray(list) ? list : []).slice(0, 12).map((row) => Object.fromEntries(keys.map((key) => [key, pct(row?.[key], "Rate")])));
    return {
      loanTypeId: body.loanTypeId,
      name,
      minAmount,
      maxAmount,
      legal: num(body.legal),
      annualRate: pct(body.annualRate, "Interest rate"),
      collectionPct: pct(body.collectionPct, "Collection charge"),
      processingPct: pct(body.processingPct, "Processing fee"),
      documentPct: pct(body.documentPct, "Document charge"),
      gstPct: pct(body.gstPct, "GST"),
      latePct: pct(body.latePct, "Late fee"),
      lateUnder: num(body.lateUnder),
      lateOver: num(body.lateOver),
      graceDays: Math.round(num(body.graceDays)),
      insurance: body.insurance === "" || body.insurance == null ? 0 : num(body.insurance),
      foreclosePct: pct(body.foreclosePct, "Foreclosure charge"),
      interestMethod,
      rateRows: slabs(body.rateRows, ["annualRate", "collectionPct"]),
      feeRows: slabs(body.feeRows, ["processingPct", "documentPct", "gstPct"]),
    };
  }, { layout: "plan", unique: "name", uniqueLabel: "Plan name", inUse: (state, row) => state.loans.some((loan) => loan.planId === row.id) }),
  crud("employees", "Employee Registration", "employees", "e", [
    col("code", "Employee Code"),
    col("name", "Employee Name"),
    col("branchId", "Branch", false, (row, state) => branchName(state, row.branchId)),
    col("designationId", "Designation", false, (row, state) => state.designations.find((item) => item.id === row.designationId)?.name || ""),
    col("mobile", "Mobile No."),
    col("doj", "Date of Joining", false, (row) => formatDate(row.doj)),
    col("status", "Status"),
  ], (state, user) => [
    text("code", "Employee Code"),
    text("name", "Employee Name", { required: true }),
    text("father", "Father / Spouse"),
    select("gender", "Gender", genders()),
    date("dob", "Date of Birth"),
    text("mobile", "Mobile", { required: true }),
    area("address", "Address"),
    select("designationId", "Designation", state.designations.map((row) => ({ value: row.id, label: row.name })), { required: true }),
    select("branchId", "Branch", branchOptions(state, user), { required: true }),
    date("doj", "Date of Joining"),
    number("basic", "Basic Salary", { required: true }),
    number("hra", "HRA"),
    text("bankAccount", "Bank Account No."),
    { name: "photo", label: "Upload Photo", type: "photo" },
    ...EMPLOYEE_PROFILE_TEXT.map(([key, label]) => text(key, label, key === "email" ? { type: "email" } : {})),
    text("aadhaarLast4", "Aadhaar Last 4"),
    ...EMPLOYEE_PROFILE_NUMBERS.map(([key, label]) => number(key, label)),
    select("status", "Status", [{ value: "Active", label: "Active" }, { value: "Left", label: "Left" }]),
    check("collector", "Collector"),
    check("collectorApproved", "Collector Approved"),
  ], (body, state, user) => {
    if (!/^[6-9]\d{9}$/.test(str(body.mobile, 10))) throw httpError(400, "Enter a valid 10 digit mobile number");
    if (!body.branchId || !chosenBranch(state, user, body.branchId)) throw httpError(400, "Select a branch");
    if (!state.designations.some((row) => row.id === body.designationId)) throw httpError(400, "Select a designation");
    const photo = body.photo ?? state.employees.find((row) => row.id === body.id)?.photo ?? "";
    if (typeof photo !== "string" || (photo && (photo.length > 140000 || !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(photo)))) {
      throw httpError(400, "Upload a JPG, PNG or WebP photo up to 100 KB");
    }
    return {
      code: str(body.code, 20) || state.employees.find((row) => row.id === body.id)?.code || nextCode(state.employees, "E", "code"),
      name: required(body.name, "Employee name", 80),
      father: str(body.father, 80),
      gender: ["Female", "Male", "Other"].includes(body.gender) ? body.gender : "Female",
      dob: isDate(body.dob) ? body.dob : "",
      mobile: str(body.mobile, 10),
      address: str(body.address, 200),
      designationId: body.designationId,
      branchId: body.branchId,
      doj: isDate(body.doj) ? body.doj : todayISO(),
      basic: num(body.basic),
      hra: num(body.hra),
      bankAccount: str(body.bankAccount, 30),
      photo,
      ...Object.fromEntries(EMPLOYEE_PROFILE_TEXT.map(([key, , limit]) => [key, str(body[key], limit)])),
      aadhaarLast4: String(body.aadhaarLast4 || "").replace(/\D/g, "").slice(-4),
      ...Object.fromEntries(EMPLOYEE_PROFILE_NUMBERS.map(([key]) => [key, Math.max(0, num(body[key]))])),
      status: body.status === "Left" ? "Left" : "Active",
      collector: Boolean(body.collector),
      collectorApproved: Boolean(body.collector) && Boolean(body.collectorApproved),
    };
  }, {
    scoped: true,
    unique: "code",
    uniqueLabel: "Employee code",
    inUse: (state, row) => state.loans.some((loan) => loan.employeeId === row.id),
    afterCreate: (state, row) => {
      notify(state, "newEmployee", `New employee ${row.name}`);
    },
  }),
  crud("account-groups", "Account Group", "groups", "g", [
    col("code", "Code"),
    col("name", "Group"),
    col("under", "Closes To"),
    col("nature", "Nature"),
  ], () => [
    text("code", "Group Code", { required: true }),
    text("name", "Group Name", { required: true }),
    select("under", "Closes To", ["Balance Sheet", "Profit & Loss", "Trading", "Manufacturing"].map((value) => ({ value, label: value })), { required: true }),
    select("nature", "Nature", ["Asset", "Liability", "Income", "Expense"].map((value) => ({ value, label: value })), { required: true }),
  ], (body) => ({
    code: required(body.code, "Group code", 20),
    name: required(body.name, "Group name", 80),
    under: str(body.under, 40),
    nature: ["Asset", "Liability", "Income", "Expense"].includes(body.nature) ? body.nature : "Asset",
  }), { unique: "code", uniqueLabel: "Group code", inUse: (state, row) => state.heads.some((head) => head.groupId === row.id) }),
  crud("account-heads", "Account Head", "heads", "h", [
    col("code", "Account Code"),
    col("name", "Account Name"),
    col("address", "Address"),
    col("mobile", "Phone"),
    col("city", "Others"),
    col("pan", "More"),
    col("creditLimit", "Hide", true),
  ], (state) => [
    text("code", "Account Code", { required: true }),
    text("name", "Account Name", { required: true }),
    select("groupId", "Group", state.groups.map((row) => ({ value: row.id, label: row.name })), { required: true }),
    select("branchId", "Branch", [{ value: "", label: "All branches" }, ...state.branches.map((row) => ({ value: row.id, label: row.name }))]),
    select("book", "Cash / Bank Book", [{ value: "", label: "None" }, { value: "Cash", label: "Cash" }, { value: "Bank", label: "Bank" }]),
    number("opening", "Opening Amount"),
    text("person", "Contact Person"),
    text("mobile", "Mobile"),
    text("address", "Address"),
    text("city", "City"),
    text("pin", "PIN"),
    text("pan", "PAN"),
    text("tin", "TIN"),
    number("creditDays", "Credit Days"),
    number("creditLimit", "Credit Limit"),
  ], (body, state) => {
    const group = state.groups.find((row) => row.id === body.groupId);
    if (!group) throw httpError(400, "Select a group");
    const book = ["Cash", "Bank"].includes(body.book) ? body.book : "";
    return {
      code: required(body.code, "Account code", 20),
      name: required(body.name, "Account name", 80),
      groupId: group.id,
      branchId: str(body.branchId, 40),
      book,
      nature: book || group.nature,
      opening: num(body.opening),
      person: str(body.person, 80),
      mobile: str(body.mobile, 15),
      address: str(body.address, 200),
      city: str(body.city, 60),
      pin: str(body.pin, 6),
      pan: str(body.pan, 10).toUpperCase(),
      tin: str(body.tin, 20),
    creditDays: Math.round(num(body.creditDays)),
    creditLimit: num(body.creditLimit),
  };
  }, { unique: "code", uniqueLabel: "Account code", inUse: (state, row) => state.vouchers.some((voucher) => voucher.lines.some((line) => line.headId === row.id)) }),
  crud("salary-master", "Salary Master", "salaryHeads", "sh", [col("name", "Earning"), col("amount", "Amount", true)], () => [text("name", "Earning Head", { required: true }), number("amount", "Default Amount", { required: true })], (body) => ({
    name: required(body.name, "Head name", 80),
    type: "Earning",
    amount: num(body.amount),
  }), { filter: (row) => row.type === "Earning" }),
  crud("salary-deduction", "Salary Deduction", "salaryHeads", "sh", [col("name", "Deduction"), col("amount", "Amount", true)], () => [text("name", "Deduction Head", { required: true }), number("amount", "Default Amount", { required: true })], (body) => ({
    name: required(body.name, "Head name", 80),
    type: "Deduction",
    amount: num(body.amount),
  }), { filter: (row) => row.type === "Deduction" }),
  crud("update-customer", "Member Details Edit", "customers", "c", [
    col("code", "Customer Code"),
    col("name", "Name"),
    col("branchId", "Branch", false, (row, state) => branchName(state, row.branchId)),
    col("mobile", "Mobile"),
  ], (state, user) => customerFields(state, user), (body, state, user) => customerRow(body, state, user), {
    scoped: true,
    inUse: (state, row) => state.loans.some((loan) => loan.customerId === row.id),
    afterCreate: (state, row) => {
      row.code = nextCode(state.customers, "ND", "code");
      row.createdOn = todayISO();
    },
  }),
];

function crud(slug, title, entity, prefix, columns, fields, toRow, extra = {}) {
  return { slug, title, entity, prefix, columns, fields, toRow, ...extra };
}

function col(key, label, numeric = false, pick = null) {
  return { key, label, numeric, pick };
}

function required(value, label, max) {
  const clean = str(value, max);
  if (!clean) throw httpError(400, `Enter ${label}`);
  return clean;
}

function isoDay(value) {
  const text = String(value || "").trim();
  if (isDate(text)) return text;
  const numeric = text.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (!numeric) return "";
  const iso = `${numeric[3]}-${numeric[2]}-${numeric[1]}`;
  return isDate(iso) ? iso : "";
}

function genders() {
  return ["Female", "Male", "Other"].map((value) => ({ value, label: value }));
}

function customerFields(state, user) {
  return [
    select("branchId", "Branch", branchOptions(state, user), { required: true }),
    text("center", "Center"),
    text("name", "Customer Name", { required: true }),
    text("guardian", "Father / Spouse"),
    select("gender", "Gender", genders()),
    date("dob", "Date of Birth"),
    text("mobile", "Mobile", { required: true }),
    area("address", "Address"),
    text("city", "City"),
    text("pin", "PIN"),
    text("aadhaarLast4", "Aadhaar last 4"),
    text("pan", "PAN"),
    ...customerProfileFields(),
    text("occupation", "Occupation"),
    number("income", "Monthly Income"),
    text("nominee", "Nominee"),
    text("nomineeRelation", "Nominee Relation"),
  ];
}

const choices = (values) => values.map((value) => ({ value, label: value }));

function customerProfileFields() {
  return [
    text("alternateMobile", "Alternate Mobile No"),
    text("email", "Email ID", { type: "email" }),
    text("stateCode", "Present State Code"),
    text("districtCode", "Present District Code"),
    select("residenceType", "Residence Type", choices(["Owned", "Rented"])),
    select("education", "Education", choices(["Undergraduate", "Post Graduate", "College", "Other"])),
    select("maritalStatus", "Marital Status", choices(["Married", "Unmarried", "Separated", "Divorced", "Widowed", "Untagged"])),
    number("expenses", "Monthly Family Expenses"),
    check("sameAddress", "Permanent Address Same as Present"),
    area("permanentAddress", "Permanent Residence Address"),
    text("permanentStateCode", "Permanent State Code"),
    text("permanentDistrictCode", "Permanent District Code"),
    text("permanentPin", "Permanent Pincode"),
  ];
}

function memberProfile(row) {
  return {
    name: row.name || "",
    guardian: row.guardian || "",
    gender: row.gender || "",
    dob: row.dob || "",
    mobile: row.mobile || "",
    alternateMobile: row.alternateMobile || "",
    email: row.email || "",
    aadhaar: row.aadhaar || row.aadhaarLast4 || "",
    pan: row.pan || "",
    address: row.address || "",
    stateCode: row.stateCode || (DISTRICTS.some((item) => item.value === (row.districtCode || row.city)) ? "UP" : ""),
    districtCode: row.districtCode || row.city || "",
    pin: row.pin || "",
    residenceType: row.residenceType || "",
    education: row.education || "",
    maritalStatus: row.maritalStatus || "",
    occupation: row.occupation || "",
    income: row.income ?? "",
    expenses: row.expenses ?? "",
    postOffice: row.postOffice || "",
    permanentPostOffice: row.permanentPostOffice || "",
    bankName: row.bankName || "",
    bankHolder: row.bankHolder || "",
    accountNo: row.accountNo || "",
    ifsc: row.ifsc || "",
    branchAddress: row.bankBranch || "",
    knownName1: row.knownName1 || "",
    knownContact1: row.knownContact1 || "",
    knownName2: row.knownName2 || "",
    knownContact2: row.knownContact2 || "",
    sameAddress: Boolean(row.sameAddress),
    permanentAddress: row.permanentAddress || "",
    permanentStateCode: row.permanentStateCode || "",
    permanentDistrictCode: row.permanentDistrictCode || "",
    permanentPin: row.permanentPin || "",
  };
}

function customerRow(body, state, user) {
  const branchId = chosenBranch(state, user, body.branchId);
  if (!branchId) throw httpError(400, "Select a branch");
  if (!/^[6-9]\d{9}$/.test(str(body.mobile, 10))) throw httpError(400, "Enter a valid 10 digit mobile number");
  return {
    branchId,
    center: str(body.center, 60),
    name: required(body.name, "customer name", 80),
    guardian: str(body.guardian, 80),
    gender: ["Female", "Male", "Other"].includes(body.gender) ? body.gender : "Female",
    dob: isoDay(body.dob),
    mobile: str(body.mobile, 10),
    address: str(body.address, 200),
    city: str(body.city, 60),
    pin: str(body.pin, 6),
    aadhaar: String(body.aadhaar || body.aadhaarLast4 || "").replace(/\D/g, "").slice(0, 12),
    aadhaarLast4: String(body.aadhaar || body.aadhaarLast4 || "").replace(/\D/g, "").slice(-4),
    pan: str(body.pan, 10).toUpperCase(),
    alternateMobile: str(body.alternateMobile, 10),
    email: str(body.email, 120),
    stateCode: str(body.stateCode, 12),
    districtCode: str(body.districtCode, 12),
    residenceType: str(body.residenceType, 30),
    education: str(body.education, 30),
    maritalStatus: str(body.maritalStatus, 30),
    expenses: Math.max(0, num(body.expenses)),
    sameAddress: Boolean(body.sameAddress),
    permanentAddress: str(body.sameAddress ? body.address : body.permanentAddress, 200),
    permanentStateCode: str(body.sameAddress ? body.stateCode : body.permanentStateCode, 12),
    permanentDistrictCode: str(body.sameAddress ? body.districtCode : body.permanentDistrictCode, 12),
    permanentPin: str(body.sameAddress ? body.pin : body.permanentPin, 6),
    occupation: str(body.occupation, 60),
    income: num(body.income),
    nominee: str(body.nominee, 80),
    nomineeRelation: str(body.nomineeRelation, 40),
  };
}

const GETS = {};
const POSTS = {};

for (const config of CRUD) {
  GETS[config.slug] = (state, user) => renderCrud(config, state, user);
  POSTS[config.slug] = async (state, user, body) => (body.action === "delete" ? deleteCrud(config, state, user, body.id) : saveCrud(config, state, user, body));
}

const customerDetailsScreen = GETS["update-customer"];
GETS["update-customer"] = (state, user, query) => {
  const screen = customerDetailsScreen(state, user);
  const branchId = chosenBranch(state, user, query.branchId);
  const applications = state.loans.filter((loan) =>
    inScope(user, loan.branchId) && (!branchId || loan.branchId === branchId));
  const selected = applications.find((loan) => loan.applicationNo === query.applicationNo);
  screen.rows = screen.rows.filter((row) =>
    (!branchId || row.branchId === branchId) && (!query.applicationNo || row.id === selected?.customerId));
  return {
    ...screen,
    title: "Update Customer Details",
    customerSearch: {
      branchId, branches: branchOptions(state, user), applicationNo: selected?.applicationNo || "",
      applications: applications.map((loan) => ({
        value: loan.applicationNo, label: `${loan.applicationNo} - ${customerName(state, loan.customerId)}`,
      })),
    },
  };
};

const employeeScreen = GETS.employees;
GETS.employees = (state, user, query) => {
  const screen = employeeScreen(state, user);
  const code = str(query.employeeCode, 20).toLowerCase();
  if (code) screen.rows = screen.rows.filter((row) => String(row.cells.code).toLowerCase() === code);
  return { ...screen, searchByEmployeeCode: true };
};

const designation = CRUD.find((item) => item.slug === "designations");
GETS["employee-designation"] = (state, user) => renderCrud({ ...designation, slug: "employee-designation", title: "Employee Designation" }, state, user);
POSTS["employee-designation"] = POSTS.designations;

GETS.permissions = (state, user, query) => {
  const users = state.users.filter((row) => row.group !== "Admin");
  const selected = users.find((row) => row.id === query.userId) || users[0];
  const modules = permissionRows().map((row) => {
    const saved = selected?.modules?.[row.slug] || {};
    const fallback = !selected?.modules || !Object.keys(selected.modules).length;
    return {
      ...row,
      view: fallback ? Boolean(selected?.rights?.read) : Boolean(saved.view),
      add: fallback ? Boolean(selected?.rights?.add) : Boolean(saved.add),
      edit: fallback ? Boolean(selected?.rights?.update) : Boolean(saved.edit),
      del: fallback ? Boolean(selected?.rights?.remove) : Boolean(saved.del),
    };
  });
  const saved = state.settings.permissionProfiles || {};
  const profiles = Object.fromEntries(["superadmin", "admin", "customer", "ndmfdeo", "ndmfcc", "ndmfson", "headoffice", "ndptwl"].map((id) => [id, saved[id] || defaultChecks(id)]));
  return { kind: "assign", title: "Assign Permission", users: users.map((row) => ({ value: row.id, label: `${row.username} (${row.group})` })), userId: selected?.id || "", modules, profiles };
};

POSTS.permissions = (state, user, body) => {
  if (body.operator) {
    if (!knownOperator(body.operator)) throw httpError(400, "Select an operator");
    const allowed = new Set(allNodeIds());
    const checks = (Array.isArray(body.checks) ? body.checks : []).map((id) => str(id, 80)).filter((id) => allowed.has(id));
    state.settings.permissionProfiles = { ...(state.settings.permissionProfiles || {}), [body.operator]: checks };
    return "Permissions saved";
  }
  if (!body.userId) throw httpError(400, "Select a role");
  const target = state.users.find((row) => row.id === body.userId);
  if (!target) throw httpError(400, "Select a user");
  if (target.id === user.id) throw httpError(400, "You cannot change your own permissions here");
  if (target.group === "Admin") throw httpError(400, "Admin already has full access");
  const modules = {};
  for (const row of permissionRows()) {
    const item = body.modules?.[row.slug] || {};
    modules[row.slug] = { view: Boolean(item.view), add: Boolean(item.add), edit: Boolean(item.edit), del: Boolean(item.del) };
  }
  target.modules = modules;
  return "Permissions saved";
};

GETS["sms-email"] = (state) => ({
  kind: "sms",
  title: "SMS/EMAIL SETTING",
  events: SMS_EVENTS.map(([key, label]) => ({ key, label, on: Boolean(state.settings.sms.events?.[key]) })),
  emails: state.settings.sms.emails || [],
  notices: state.notices.slice(0, 15),
});

POSTS["sms-email"] = (state, user, body) => {
  const events = {};
  for (const [key] of SMS_EVENTS) events[key] = Boolean(body.events?.[key]);
  const emails = [];
  for (const email of Array.isArray(body.emails) ? body.emails : []) {
    const clean = str(email, 80).toLowerCase();
    if (clean && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean) && !emails.includes(clean)) emails.push(clean);
  }
  state.settings.sms = { events, emails: emails.slice(0, 20) };
  return "SMS and email settings saved";
};

GETS.company = (state, user) => ({
  kind: "company",
  title: "Company Profile",
  demo: user?.group === "Admin" ? { ...remainingDemoSummary(state), cards: remainingCardSummary(state) } : null,
  fields: [text("name", "Name", { required: true }), area("address", "Address"), text("web", "Web Contact"), text("phone", "Phone")],
  values: state.settings.company,
  columns: [col("name", "Name"), col("address", "Address"), col("web", "Web Contact")],
  rows: [{
    id: "company",
    cells: { name: state.settings.company?.name || "", address: state.settings.company?.address || "", web: state.settings.company?.web || "" },
    values: state.settings.company,
  }],
  canEdit: can(user, "company", "edit"),
});

POSTS.company = (state, user, body) => {
  if (body.action === "purge-demo") {
    if (user?.group !== "Admin") throw httpError(403, "Only admin can remove dummy data");
    return purgeDemoData(state);
  }
  if (body.action === "restore-legacy-loan-ids") {
    if (user?.group !== "Admin") throw httpError(403, "Only admin can restore legacy loan IDs");
    return restoreImportedLoanIds(state);
  }
  if (body.action === "restore-imported-dates") {
    if (user?.group !== "Admin") throw httpError(403, "Only admin can restore imported dates");
    return restoreImportedLoanDates(state);
  }
  state.settings.company = {
    name: required(body.name, "company name", 120),
    address: str(body.address, 240),
    web: str(body.web, 120),
    phone: str(body.phone, 20),
  };
  return "Company profile saved";
};

GETS.timings = (state) => ({
  kind: "form",
  title: "Software Timings",
  fields: [text("timeIn", "Time In", { required: true }), text("timeOut", "Time Out", { required: true }), check("active", "Active")],
  values: state.settings.timings,
  action: "save",
});

POSTS.timings = (state, user, body) => {
  const timeIn = str(body.timeIn, 5);
  const timeOut = str(body.timeOut, 5);
  if (!/^\d{2}:\d{2}$/.test(timeIn) || !/^\d{2}:\d{2}$/.test(timeOut)) throw httpError(400, "Enter time as HH:MM");
  state.settings.timings = { timeIn, timeOut, active: Boolean(body.active) };
  return "Software timings saved";
};

GETS["back-dates"] = (state, user) => ({
  kind: "backdate",
  title: "Back Date Entries",
  canSave: can(user, "back-dates", "add"),
  canRemove: can(user, "back-dates", "del"),
  rows: state.users.filter((account) => inScope(user, account.branchId)).map((account) => {
    const rule = state.backDates.find((row) => row.userId === account.id) || { enabled: false, days: 0 };
    const branch = state.branches.find((row) => row.id === account.branchId);
    return {
      userId: account.id, username: account.username, branch: branch?.name || "",
      branchCode: branch?.code || "", enabled: Boolean(rule.enabled), days: Number(rule.days) || 0,
    };
  }),
});

POSTS["back-dates"] = (state, user, body) => {
  if (body.action === "delete") {
    const account = state.users.find((row) => row.id === body.id && inScope(user, row.branchId));
    if (!account) throw httpError(404, "User is outside your branch or could not be found");
    state.backDates = state.backDates.filter((rule) => rule.userId !== account.id);
    return "Back date access removed";
  }
  for (const item of Array.isArray(body.rows) ? body.rows : []) {
    const account = state.users.find((row) => row.id === item.userId);
    if (!account || !inScope(user, account.branchId)) continue;
    let rule = state.backDates.find((row) => row.userId === account.id);
    if (!rule) {
      rule = { id: nid("bd"), userId: account.id, enabled: false, days: 0 };
      state.backDates.push(rule);
    }
    rule.enabled = Boolean(item.enabled);
    rule.days = Math.max(0, Math.min(60, Math.round(num(item.days))));
  }
  return "Back date rules saved";
};

GETS.users = (state, user) => ({
  kind: "crud",
  title: "User Administration",
  fields: [
    text("username", "Username", { required: true }),
    text("password", "Password", { type: "password" }),
    select("group", "Group", ["Admin", "Manager", "Staff"].map((value) => ({ value, label: value })), { required: true }),
    select("branchId", "Branch", [{ value: "", label: "All / none" }, ...state.branches.map((row) => ({ value: row.id, label: row.name }))]),
    check("active", "Active"),
    check("read", "Read Record"),
    check("add", "Add Record"),
    check("update", "Modify Record"),
    check("remove", "Delete Record"),
    multi("loanTypeIds", "Loan Type", state.loanTypes.map((row) => ({ value: row.id, label: row.name }))),
  ],
  columns: [col("username", "User Code"), col("display", "User Name", false, (row) => row.username), col("password", "Password", false, () => "••••••"), col("group", "Group"), col("branch", "Branch", false, (row, state) => branchName(state, row.branchId) || "")],
  rows: state.users.map((row) => ({
    id: row.id,
    cells: { username: row.username, display: row.username, password: "••••••", group: row.group, branch: branchName(state, row.branchId) },
    values: {
      username: row.username,
      password: "",
      group: row.group,
      branchId: row.branchId || "",
      active: row.active,
      read: Boolean(row.rights?.read),
      add: Boolean(row.rights?.add),
      update: Boolean(row.rights?.update),
      remove: Boolean(row.rights?.remove),
      loanTypeIds: row.loanTypeIds || [],
    },
  })),
  canAdd: can(user, "users", "add"),
  canEdit: can(user, "users", "edit"),
  canDelete: can(user, "users", "del"),
});

POSTS.users = async (state, user, body) => {
  if (body.action === "delete") {
    const row = state.users.find((item) => item.id === body.id);
    if (!row) throw httpError(400, "User not found");
    if (row.id === user.id) throw httpError(400, "You cannot delete your own user");
    if (row.group === "Admin" && state.users.filter((item) => item.group === "Admin").length < 2) throw httpError(400, "Keep at least one admin");
    state.users = state.users.filter((item) => item.id !== row.id);
    state.backDates = state.backDates.filter((item) => item.userId !== row.id);
    return "User deleted";
  }
  const username = str(body.username, 32);
  if (!/^[A-Za-z0-9._-]{3,32}$/.test(username)) throw httpError(400, "Username must be 3 to 32 letters or digits");
  const group = ["Admin", "Manager", "Staff"].includes(body.group) ? body.group : "Staff";
  if (user.group !== "Admin" && group === "Admin") throw httpError(403, "Only an admin can assign the admin group");
  const branchId = str(body.branchId, 40);
  if (branchId && !state.branches.some((row) => row.id === branchId)) throw httpError(400, "Unknown branch");
  const rights = { read: Boolean(body.read), add: Boolean(body.add), update: Boolean(body.update), remove: Boolean(body.remove) };
  const loanTypeIds = Array.isArray(body.loanTypeIds) ? body.loanTypeIds.filter((id) => state.loanTypes.some((row) => row.id === id)) : [];
  if (body.id) {
    const row = state.users.find((item) => item.id === body.id);
    if (!row) throw httpError(400, "User not found");
    if (state.users.some((item) => item.id !== row.id && item.username.toLowerCase() === username.toLowerCase())) throw httpError(400, "Username already exists");
    row.username = username;
    row.group = group;
    row.branchId = branchId;
    row.active = Boolean(body.active);
    row.rights = rights;
    row.loanTypeIds = loanTypeIds;
    if (str(body.password, 72)) {
      if (String(body.password).length < 6) throw httpError(400, "Password must be at least 6 characters");
      row.passwordHash = await hashPassword(body.password);
    }
    return "User updated";
  }
  if (String(body.password || "").length < 6) throw httpError(400, "Password must be at least 6 characters");
  if (state.users.some((item) => item.username.toLowerCase() === username.toLowerCase())) throw httpError(400, "Username already exists");
  const id = nid("u");
  state.users.push({ id, username, passwordHash: await hashPassword(body.password), group, branchId, active: Boolean(body.active), rights, modules: {}, loanTypeIds });
  state.backDates.push({ id: nid("bd"), userId: id, enabled: false, days: 0 });
  return "User created";
};

function loanApplicationDetail(state, user, id) {
  const loan = loanInScope(state, user, id);
  const customer = state.customers.find((row) => row.id === loan.customerId) || {};
  const employee = state.employees.find((row) => row.id === loan.employeeId);
  const terms = mandateTermsView(loan);
  const business = loan.business || {};
  const mask = (value) => value ? `•••• ${String(value).slice(-4)}` : "";
  const money = (value) => value == null || value === "" ? "" : formatMoney(value);
  return {
    applicationNo: loan.applicationNo,
    mandate: mandatePublicView(loan, state),
    canRevoke: can(user, "loan-registration", "edit"),
    canCreateMandate: can(user, "loan-registration", "add") && mandateSetupAllowed(loan),
    sections: [
      { title: "Application and loan", fields: [
        ["Form No.", loan.applicationNo], ["Loan No.", loan.loanNo], ["Status", loan.status],
        ["Client type", loan.clientType], ["Registration date", formatDate(loan.createdOn)],
        ["Branch", branchName(state, loan.branchId)], ["Center", loan.center], ["Employee", employee?.name],
        ["Plan", loan.planName], ["Purpose", loan.purpose], ["Loan amount", money(terms.loanAmount)],
        ["EMI", money(terms.emiAmount)], ["Total repayment", money(terms.totalRepayment)],
        ["Installments", terms.installmentCount], ["Repayment frequency", terms.frequency],
        ["First EMI", formatDate(terms.firstDueDate)], ["Last EMI", formatDate(terms.lastDueDate)],
        ["Interest rate", loan.rate == null ? "" : `${loan.rate}%`], ["Disbursement date", formatDate(loan.disburseDate)],
      ] },
      { title: "Borrower and bank", fields: [
        ["Customer code", customer.code], ["Name", customer.name], ["Father / spouse", customer.guardian],
        ["Date of birth", formatDate(customer.dob)], ["Gender", customer.gender], ["Marital status", customer.maritalStatus],
        ["Mobile", customer.mobile], ["Alternate mobile", customer.alternateMobile], ["Email", customer.email],
        ["Present address", customer.address], ["Present PIN", customer.pin], ["Permanent address", customer.permanentAddress],
        ["Permanent PIN", customer.permanentPin], ["Occupation", customer.occupation], ["Monthly income", money(customer.income)],
        ["Monthly expenses", money(customer.expenses)], ["Nominee", customer.nominee], ["Nominee relation", customer.nomineeRelation],
        ["Bank", customer.bankName], ["Account holder", customer.bankHolder], ["Account", mask(customer.accountNo)],
        ["IFSC", customer.ifsc], ["Bank branch address", customer.branchAddress],
      ] },
      { title: "Business", fields: [
        ["Business name", business.name], ["Legal status", business.legalStatus], ["Years operating", business.years],
        ["Staff count", business.staffCount], ["Address", business.address], ["PIN", business.pin],
      ] },
      { title: "Co-applicant and guarantors", fields: [
        ["Co-applicant", loan.coName], ["Co-applicant mobile", loan.coMobile],
        ...(loan.guarantors?.length ? loan.guarantors.flatMap((row, index) => [
          [`Guarantor ${index + 1}`, row.name], [`Guarantor ${index + 1} mobile`, row.mobile],
          [`Guarantor ${index + 1} address`, row.address],
        ]) : [["Guarantor", loan.guarantor], ["Guarantor mobile", loan.guarantorMobile]]),
      ] },
      { title: "Document review", fields: LOAN_DOCUMENTS.map(([key, label]) => {
        const status = loan.docs?.[key] || "Pending";
        const name = loan.documentNames?.[key];
        return [label, name ? `${status} · ${name}` : status];
      }) },
    ],
  };
}

GETS["loan-registration"] = (state, user, query) => query.id ? { application: loanApplicationDetail(state, user, query.id) } : ({
  kind: "loan",
  title: "Loan Apply For New Customer",
  nextFormNo: nextCode(state.loans, "APP", "applicationNo"),
  customerFields: customerFields(state, user).filter((field) => !["branchId", "center", "nominee", "nomineeRelation"].includes(field.name)).map((field) => field.name === "occupation" ? select("occupation", "Occupation", choices(["Student", "Profession Retired", "Self-Employed", "Housewife", "Other"])) : field),
  clientTypes: choices(["Individual", "Group"]),
  branches: sortOptionsByLabel(state.branches.filter((row) => inScope(user, row.id)).map((row) => ({ value: row.id, label: row.name, centers: String(row.centers || "").split(",").map((item) => item.trim()).filter(Boolean) }))),
  plans: sortOptionsByLabel(state.plans.filter((plan) => !user.loanTypeIds?.length || user.group === "Admin" || user.loanTypeIds.includes(plan.loanTypeId)).map((plan) => ({ ...plan, label: plan.name }))),
  types: sortOptionsByLabel(state.loanTypes.map((row) => ({ value: row.id, label: row.name }))),
  employees: sortOptionsByLabel(state.employees.filter((row) => row.status === "Active" && inScope(user, row.branchId)).map((row) => ({ value: row.id, label: `${row.code}; ${row.name}`, code: row.code, name: row.name, branchId: row.branchId }))),
  members: sortOptionsByLabel(state.customers.filter((row) => inScope(user, row.branchId)).map((row) => ({
    id: row.id,
    branchId: row.branchId,
    label: `${row.code}-${row.name}`,
    profile: memberProfile(row),
  }))),
  columns: [col("code", "Customer Code"), col("loanNo", "Loan ID"), col("applicationNo", "Application No"), col("branch", "Branch"), col("name", "Name"), col("employee", "Employee Name"), col("amount", "Product Amount", true), col("status", "Status"), col("date", "Date")],
  listDate: (() => {
    const code = str(query.customerCode, 40).toLowerCase();
    if (code) return "";
    return isDate(query.date) ? query.date : "";
  })(),
  rows: state.loans.filter((loan) => {
    if (!inScope(user, loan.branchId)) return false;
    const code = str(query.customerCode, 40).toLowerCase();
    if (code) return state.customers.some((row) => row.id === loan.customerId && row.code.toLowerCase() === code);
    const searchDate = isDate(query.date) ? query.date : "";
    if (searchDate) return loan.createdOn === searchDate;
    return true;
  }).map((loan) => ({
    id: loan.id,
    cells: {
      code: state.customers.find((row) => row.id === loan.customerId)?.code || "",
      loanNo: prdLoanId(loan.legacyLoanNo || loan.loanNo) || loan.loanNo || "",
      applicationNo: loan.applicationNo,
      branch: branchName(state, loan.branchId),
      center: loan.center,
      name: customerName(state, loan.customerId),
      employee: state.employees.find((row) => row.id === loan.employeeId)?.name || "",
      amount: loan.amount,
      status: loan.status === "Approved" || loan.status === "Running" ? "SANCTIONED" : String(loan.status || "").toUpperCase(),
      date: formatDate(loan.createdOn),
    },
  })),
  canRevokeMandate: can(user, "loan-registration", "edit"),
  canAdd: can(user, "loan-registration", "add"),
  canDelete: can(user, "loan-registration", "del"),
});

const WIZARD_MODES = ["Monthly", "Weekly", "Daily"];
const WIZARD_DOCS = [
  ["photo", "Photo", true],
  ["pan", "Upload PAN", false],
  ["aadhaarFront", "Upload Aadhar (Front)", true],
  ["aadhaarBack", "Upload Aadhar (Back)", true],
  ["shop", "Shop", false],
  ["udyam", "Udyam Certificate/GST", false],
  ["cheque", "Cheque", false],
  ["other", "Upload Other Doc", false],
];

function saveWizardApplication(state, user, body) {
  if (body.installmentMode && !WIZARD_MODES.includes(body.installmentMode)) throw httpError(400, "Select the mode of installments");
  const branchId = chosenBranch(state, user, body.branchId);
  if (!branchId) throw httpError(400, "Select a branch");
  const registrationDate = body.date || businessTodayISO();
  const startDate = isDate(body.startDate) ? body.startDate : "";
  assertLoanApplicationDates(user, state, registrationDate, startDate);
  const amount = num(body.amount);
  const tenure = Math.round(num(body.tenure));
  if (amount <= 0) throw httpError(400, "Enter the loan amount");
  if (tenure < 1 || tenure > 365) throw httpError(400, "Enter the time period");
  const roundEmi = body.roundEmiOn ? num(body.roundEmi) : null;
  if (body.roundEmiOn && roundEmi < 0) throw httpError(400, "Enter the round-off EMI");
  const allowedPlans = state.plans.filter((plan) => !user.loanTypeIds?.length || user.group === "Admin" || user.loanTypeIds.includes(plan.loanTypeId));
  const quote = registrationQuote(body, allowedPlans);
  const plan = quote.plan;
  if (!plan || !quote.rateSlab) throw httpError(400, "Add this interest rate on a loan plan before applying it.");
  if (body.interestEdit && !quote.interestEdited) throw httpError(400, "Enter the interest amount");
  if (!withinPlanAmount(plan, amount)) throw httpError(400, `Loan amount must be between ${plan.minAmount} and ${plan.maxAmount}`);
  if (!quote.feeSlab) throw httpError(400, "Select total deduction incl. GST from this loan plan.");
  const collector = body.employeeId ? state.employees.find((row) => row.id === body.employeeId) : null;
  if (body.employeeId && (!collector || collector.status !== "Active" || collector.branchId !== branchId)) throw httpError(400, "Select a collector from this branch.");
  const charges = {
    processing: quote.processing || 0,
    gst: quote.gst,
    document: quote.document,
    insurance: quote.insurance,
    collection: quote.collection,
  };
  if (feeBreakup({ charges, legal: plan.legal }, amount).net < 0) throw httpError(400, "Charges are higher than the loan amount");
  let customer;
  if (body.mode === "existing") {
    customer = state.customers.find((row) => row.id === body.customerId);
    if (!customer || !inScope(user, customer.branchId)) throw httpError(400, "Select a valid customer");
    if (body.name) {
      const homeBranch = customer.branchId;
      Object.assign(customer, customerRow(body, state, user));
      customer.branchId = homeBranch;
    }
  } else {
    const row = customerRow(body, state, user);
    customer = { id: nid("c"), code: nextCode(state.customers, "ND", "code"), createdOn: registrationDate, ...row };
    state.customers.push(customer);
    notify(state, "newMember", `New customer ${customer.name}`);
  }
  Object.assign(customer, {
    postOffice: str(body.postOffice, 80),
    permanentPostOffice: str(body.permanentPostOffice, 80),
    knownName1: str(body.knownName1, 80),
    knownContact1: str(body.knownContact1, 15),
    knownName2: str(body.knownName2, 80),
    knownContact2: str(body.knownContact2, 15),
    bankName: str(body.bankName, 80),
    bankHolder: str(body.bankHolder, 80),
    accountNo: str(body.accountNo, 30),
    ifsc: str(body.ifsc, 15).toUpperCase(),
    bankBranch: str(body.branchAddress, 120),
  });
  const documentNames = {};
  const documentAttachments = {};
  const docs = {};
  for (const [key, , needed] of WIZARD_DOCS) {
    const attachment = body.attachments?.[key];
    if (needed && !attachment) throw httpError(400, "Upload photo and both Aadhaar sides");
    if (attachment) documentAttachments[key] = dummyAttachment(attachment);
    documentNames[key] = documentAttachments[key]?.name || "";
    docs[key] = documentNames[key] ? "Uploaded" : "Pending";
  }
  const guarantors = (Array.isArray(body.guarantors) ? body.guarantors : []).slice(0, 5).map((row, index) => {
    const item = {
      id: str(row?.id, 40) || String(index + 1),
      name: str(row?.name, 80),
      relation: str(row?.relation, 40),
      dob: str(row?.dob, 20),
      father: str(row?.father, 80),
      gender: str(row?.gender, 20),
      mobile: str(row?.mobile, 10),
      aadhaar: str(row?.aadhaar, 12),
      pan: str(row?.pan, 10),
      address: str(row?.address, 200),
      stateCode: str(row?.stateCode, 12),
      districtCode: str(row?.districtCode, 40),
      pin: str(row?.pin, 6),
    };
    for (const fileKey of ["photo", "panFile", "aadhaarFront", "aadhaarBack"]) {
      if (row?.[fileKey]) documentAttachments[`guarantor${index}${fileKey}`] = dummyAttachment(row[fileKey]);
    }
    return item;
  }).filter((row) => row.name);
  const loan = {
    id: nid("l"),
    customerId: customer.id,
    branchId,
    employeeId: collector?.id || "",
    center: "",
    purpose: str(body.occupation, 40) || "Business",
    amount,
    tenure,
    createdOn: registrationDate,
    clientType: body.clientType === "Group" ? "Group" : "Individual",
    applicationNo: nextCode(state.loans, "APP", "applicationNo"),
    loanNo: nextCode(state.loans, "LN", "loanNo"),
    status: "Pending",
    rate: num(quote.annualRate),
    interestAmount: quote.interestEdited ? quote.interest : null,
    method: plan.interestMethod,
    frequency: WIZARD_MODES.includes(body.installmentMode) ? body.installmentMode : "Monthly",
    planId: plan.id,
    planName: plan.name,
    loanTypeId: plan.loanTypeId,
    loanProduct: state.loanTypes.find((row) => row.id === plan.loanTypeId)?.name || str(body.loanProduct, 80),
    processingPct: num(quote.feeSlab.processingPct),
    gstPct: num(quote.feeSlab.gstPct),
    documentPct: num(quote.feeSlab.documentPct),
    legal: num(plan.legal),
    insurance: quote.insurance,
    collectionPct: num(quote.rateSlab.collectionPct),
    charges,
    graceDays: num(plan.graceDays),
    latePct: num(plan.latePct),
    lateUnder: planBounceSlab(plan).under,
    lateOver: planBounceSlab(plan).over,
    foreclosePct: num(plan.foreclosePct),
    docs,
    documentNames,
    documentAttachments,
    docsReady: true,
    advance: 0,
    fee: null,
    net: quote.disbursed,
    voucherId: "",
    disburseDate: "",
    disburseHeadId: "",
    startDate: startDate || todayISO(),
    mandateNo: "",
    mandateBank: "",
    mandateStatus: "",
    setuMandateId: "",
    mandateUmn: "",
    mandateIntentUrl: "",
    mandateMaxAmount: 0,
    mandateMerchantRef: "",
    mandateVerifyRefunded: false,
    mandateVerifyPaymentId: "",
    mandateRefundId: "",
    mandateError: "",
    mandateReminders: [],
    coName: "",
    coMobile: "",
    guarantor: str(body.guarantor, 80) || guarantors[0]?.name || "",
    guarantorMobile: str(body.guarantorMobile, 10) || guarantors[0]?.mobile || "",
    guarantors,
    business: {
      name: str(body.businessName, 120),
      legalStatus: str(body.legalStatus, 40),
      pan: str(body.businessPan, 10),
      udyam: str(body.udyam, 80),
      staffCount: str(body.staffCount, 10),
      address: str(body.businessAddress, 200),
      pin: str(body.businessPin, 6),
      years: str(body.businessYears, 10),
    },
    roundEmi,
    bounceType: body.bounceType === "Flat" || body.bounceType === "Percent" ? body.bounceType : "",
    bounceAmount: registrationBounce(body.bounceType, quote.inst, plan),
    remarks: "",
  };
  state.loans.push(loan);
  return loan;
}

POSTS["loan-registration"] = async (state, user, body) => {
  if (body.action === "mandate-skip") {
    const loan = loanInScope(state, user, body.loanId);
    skipLoanMandate(loan);
    return {
      message: "UPI mandate skipped. The loan is saved — set up AutoPay later from application View.",
      mandate: mandatePublicView(loan, state),
    };
  }
  if (body.action === "mandate-create") {
    const loan = loanInScope(state, user, body.loanId);
    const mandateInstallMode = body.mandateInstallMode === "as presented" ? "as presented" : "select";
    const mandate = await initiateLoanMandate(state, loan, {
      notify,
      force: Boolean(body.force),
      mandateInstallMode,
      mandateMaxEmiAmount: body.mandateMaxEmiAmount,
    });
    return {
      message: "Mandate started. Customer must scan the Setu QR and approve AutoPay in their UPI app.",
      mandate,
      traces: mandateApiTracesView(loan),
    };
  }
  if (body.action === "mandate-sync") {
    const loan = loanInScope(state, user, body.loanId);
    const mandate = await syncLoanMandate(state, loan, { notify, recordTrace: !body.quietSync });
    return { message: `Mandate status: ${loan.mandateStatus}`, mandate, traces: mandateApiTracesView(loan) };
  }
  if (body.action === "mandate-trace") {
    const loan = loanInScope(state, user, body.loanId);
    return { traces: mandateApiTracesView(loan), mandate: mandatePublicView(loan) };
  }
  if (body.action === "mandate-payments") {
    const loan = loanInScope(state, user, body.loanId);
    const payments = await fetchLoanMandatePaymentHistory(loan);
    return { payments, mandate: mandatePublicView(loan), traces: mandateApiTracesView(loan) };
  }
  if (body.action === "mandate-notify" || body.action === "mandate-notify-status") {
    const loan = loanInScope(state, user, body.loanId);
    const sequence = Math.round(num(body.sequence));
    if (body.action === "mandate-notify-status") {
      return refreshPreDebitNotification(loan, sequence);
    }
    return preDebitNotifyForLoan(state, loan, {
      amountRupees: num(body.amount),
      sequence,
      executionDate: body.executionDate,
    }, { notify, recordTrace: true, minLeadDays: 1, maxLeadDays: 14 });
  }
  if (body.action === "mandate-revoke") {
    if (!can(user, "dashboard", "edit") && !can(user, "loan-registration", "edit")) throw httpError(403, "You cannot revoke mandates");
    const loan = loanInScope(state, user, body.loanId);
    const mandate = await revokeLoanMandate(state, loan);
    return { message: "Mandate revoke initiated.", mandate, traces: mandateApiTracesView(loan) };
  }
  if (body.action === "delete") {
    const loan = loanInScope(state, user, body.id);
    if (loan.status !== "Pending" && loan.status !== "Rejected") throw httpError(400, "Only a pending application can be deleted");
    state.loans = state.loans.filter((row) => row.id !== loan.id);
    return "Application deleted";
  }
  if (body.wizard) {
    const loan = saveWizardApplication(state, user, body);
    processMandateDebitReminders(state, notify);
    return {
      message: `Application ${loan.applicationNo} saved. Awaiting Admin approval.`,
      loanId: loan.id,
      applicationNo: loan.applicationNo,
      mandateTerms: mandateTermsView(loan),
      mandate: mandatePublicView(loan, state),
    };
  }
  const branchId = chosenBranch(state, user, body.branchId);
  if (!branchId) throw httpError(400, "Select a branch");
  const registrationDate = body.date || todayISO();
  assertEntryDate(user, state, registrationDate);
  const plan = state.plans.find((row) => row.id === body.planId);
  if (!plan) throw httpError(400, "Select a loan plan");
  if (user.loanTypeIds?.length && user.group !== "Admin" && !user.loanTypeIds.includes(plan.loanTypeId)) throw httpError(403, "You cannot use this loan type");
  const amount = num(body.amount);
  const tenure = Math.round(num(body.tenure));
  if (amount < plan.minAmount || amount > plan.maxAmount) throw httpError(400, `Amount must be between ${plan.minAmount} and ${plan.maxAmount}`);
  if (tenure < 1 || tenure > 60) throw httpError(400, "Tenure must be between 1 and 60 months");
  let customer;
  if (body.mode === "existing") {
    customer = state.customers.find((row) => row.id === body.customerId);
    if (!customer || !inScope(user, customer.branchId)) throw httpError(400, "Select a valid customer");
    if (body.name) {
      const homeBranch = customer.branchId;
      Object.assign(customer, customerRow(body, state, user));
      customer.branchId = homeBranch;
    }
  } else {
    const row = customerRow(body, state, user);
    customer = { id: nid("c"), code: nextCode(state.customers, "ND", "code"), createdOn: registrationDate, ...row };
    state.customers.push(customer);
    notify(state, "newMember", `New customer ${customer.name}`);
  }
  const documentNames = {};
  const documentAttachments = {};
  const docs = {};
  for (const [key, , legacyField] of LOAN_DOCUMENTS) {
    const attachment = body.attachments?.[key];
    if (attachment) documentAttachments[key] = dummyAttachment(attachment);
    documentNames[key] = documentAttachments[key]?.name || str(body[legacyField], 80);
    docs[key] = documentNames[key] ? "Uploaded" : "Pending";
  }
  const loan = {
    id: nid("l"),
    customerId: customer.id,
    branchId,
    employeeId: state.employees.some((row) => row.id === body.employeeId) ? body.employeeId : "",
    center: str(body.center, 60),
    purpose: str(body.purpose, 40) || "Business",
    amount,
    tenure,
    createdOn: registrationDate,
    clientType: body.clientType === "Group" ? "Group" : "Individual",
    applicationNo: nextCode(state.loans, "APP", "applicationNo"),
    loanNo: nextCode(state.loans, "LN", "loanNo"),
    status: "Pending",
    rate: plan.annualRate,
    method: plan.interestMethod,
    planId: plan.id,
    planName: plan.name,
    loanTypeId: plan.loanTypeId,
    processingPct: plan.processingPct,
    gstPct: plan.gstPct,
    documentPct: plan.documentPct,
    legal: plan.legal,
    insurance: plan.insurance,
    collectionPct: plan.collectionPct,
    graceDays: plan.graceDays,
    latePct: plan.latePct,
    lateUnder: plan.lateUnder,
    lateOver: plan.lateOver,
    foreclosePct: plan.foreclosePct,
    docs,
    documentNames,
    documentAttachments,
    docsReady: true,
    advance: 0,
    fee: null,
    net: 0,
    voucherId: "",
    disburseDate: "",
    disburseHeadId: "",
    startDate: todayISO(),
    mandateNo: str(body.mandateNo, 40),
    mandateBank: str(body.mandateBank, 80),
    mandateStatus: str(body.mandateNo, 40) ? "Active" : "",
    coName: str(body.coName, 80),
    coMobile: str(body.coMobile, 10),
    guarantor: str(body.guarantor, 80),
    guarantorMobile: str(body.guarantorMobile, 10),
    remarks: str(body.remarks, 200),
  };
  state.loans.push(loan);
  return `Application ${loan.applicationNo} saved`;
};

function mandateEmiDebitScreen(state, user, query, panel = "execute") {
  const branchId = query.branchId === "All" ? "" : chosenBranch(state, user, query.branchId);
  const paymentDate = businessTodayISO();
  const notifyDate = addDays(paymentDate, 1);
  const sequenceFilter = Math.round(Number(query.sequence)) > 0 ? Math.round(Number(query.sequence)) : 0;
  const frequency = str(query.frequency, 40);
  const requestedLoan = str(query.loanId, 40);
  const mandateLoans = state.loans.filter((loan) => (
    ["Running", "NPA"].includes(loan.status)
    && loan.setuMandateId
    && inScope(user, loan.branchId)
  ));
  const loans = [
    { value: "All", label: "ALL" },
    ...mandateLoans.map((loan) => {
      const customer = state.customers.find((row) => row.id === loan.customerId);
      return {
        value: loan.id,
        label: `${loan.loanNo} / ${customer?.code || ""} / ${customer?.name || ""}`,
        branchId: loan.branchId,
      };
    }),
  ];
  const scoped = mandateLoans
    .filter((loan) => !branchId || loan.branchId === branchId)
    .filter((loan) => !requestedLoan || requestedLoan === "All" || loan.id === requestedLoan);
  const matchFreq = (row) => {
    if (!frequency || frequency === "All") return true;
    return String(row.frequency || "").toLowerCase().includes(frequency.toLowerCase());
  };
  const notifyRows = scoped
    .map((loan) => mandateSmsNotifyRow(state, loan, notifyDate))
    .filter(Boolean)
    .filter(matchFreq);
  const executeRows = scoped
    .map((loan) => mandateExecuteRow(state, loan, paymentDate))
    .filter(Boolean)
    .filter((row) => row.status !== "SUCCESS")
    .filter(matchFreq);
  const banks = (state.heads || [])
    .filter((head) => head.book === "Bank")
    .map((head) => ({ value: head.id, label: head.name || head.code }));
  const headId = banks.some((row) => row.value === query.headId) ? query.headId : (banks[0]?.value || "");
  const tracesLoan = (notifyRows[0] || executeRows[0])
    ? state.loans.find((loan) => loan.id === (notifyRows[0] || executeRows[0]).loanId)
    : null;
  return {
    kind: "mandate-emi-debit",
    panel,
    title: panel === "notify" ? "SUBSCRIPTION PREDEBIT NOTIFICATION" : "EXECUTE PAYMENT",
    branchId: branchId || "All",
    branches: [{ value: "All", label: "ALL" }, ...branchOptions(state, user)],
    loans,
    loanId: requestedLoan || "All",
    frequency: frequency || "All",
    frequencies: [
      { value: "All", label: "ALL" },
      { value: "as presented", label: "AS PRESENTED" },
      { value: "Daily", label: "DAILY" },
      { value: "Weekly", label: "WEEKLY" },
      { value: "Monthly", label: "MONTHLY" },
    ],
    paymentDate,
    paymentLabel: formatSheetDate(paymentDate),
    notifyLabel: formatSheetDate(notifyDate),
    notifiedOn: formatSheetDate(addDays(paymentDate, -1)),
    notifyDate,
    sequence: sequenceFilter || "",
    notifyMin: addDays(businessTodayISO(), 1),
    notifyRows: panel === "notify" ? notifyRows : [],
    executeRows: panel === "notify" ? [] : executeRows,
    rows: panel === "notify" ? notifyRows : executeRows,
    banks,
    headId,
    traces: tracesLoan ? mandateApiTracesView(tracesLoan) : [],
    canOperate: can(user, "mandate-emi-debit", "add") || can(user, "mandate-predebit-notify", "add"),
    canRevoke: can(user, "mandate-emi-debit", "edit") || can(user, "loan-registration", "edit"),
    canImport: can(user, "dashboard", "edit") || user?.group === "Admin",
    wrongSends: mandateWrongSendRows(state).length,
  };
}

GETS["mandate-emi-debit"] = (state, user, query) => {
  return mandateEmiDebitScreen(state, user, query, "execute");
};

GETS["mandate-predebit-notify"] = (state, user, query) => {
  return mandateEmiDebitScreen(state, user, query, "notify");
};

function withMandateTraces(result, loan) {
  return { ...result, traces: mandateApiTracesView(loan) };
}

async function mandateEmiDebitPost(state, user, body) {
  processMandateDebitReminders(state, notify);
  if (body.action === "mandate-align-legacy-sequences") {
    if (user?.group !== "Admin" && !can(user, "dashboard", "edit")) throw httpError(403, "Only admin can match nirmaldharam sequences");
    let aligned = { fixed: 0 };
    let matched = false;
    try {
      const legacyRows = Array.isArray(body.rows) && body.rows.length ? body.rows : await scrapeLegacyMandateCatalog();
      aligned = alignLegacyMandateSequences(state, legacyRows);
      matched = true;
    } catch {
      matched = false;
    }
    const rows = mandateWrongSendRows(state);
    if (!rows.length && !matched) throw httpError(400, "Could not read nirmaldharam sequences, and there is no export yet.");
    return {
      message: matched
        ? `Matched ${aligned.fixed} loans with nirmaldharam. ${rows.length} wrong sequence rows exported.`
        : `Exported ${rows.length} wrong sequence rows from the last nirmaldharam match.`,
      fixed: aligned.fixed,
      wrongCount: rows.length,
      rows,
    };
  }
  if (body.action === "mandate-wrong-sends-pdf") {
    if (user?.group !== "Admin" && !can(user, "dashboard", "edit")) throw httpError(403, "Only admin can export the wrong-sequence PDF");
    const enriched = await enrichWrongSendsWithSetu(state);
    const today = businessTodayISO();
    const notifyDate = addDays(today, 1);
    const notifyStatus = {};
    const execStatus = {};
    const byLoan = new Map();
    for (const loan of state.loans || []) {
      const loanNo = prdLoanId(loan.legacyLoanNo || loan.loanNo);
      const notifyRow = mandateSmsNotifyRow(state, loan, notifyDate);
      const execRow = mandateExecuteRow(state, loan, today);
      if (notifyRow) notifyStatus[notifyRow.status || "BLANK"] = (notifyStatus[notifyRow.status || "BLANK"] || 0) + 1;
      if (execRow) execStatus[execRow.status || "BLANK"] = (execStatus[execRow.status || "BLANK"] || 0) + 1;
      byLoan.set(loanNo, { notifyRow, execRow });
    }
    const seen = new Set();
    const pdfRows = [];
    for (const row of enriched) {
      const key = `${row.loanNo}|${row.op}|${row.ourSequence}|${row.smsId || row.at}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const ui = byLoan.get(row.loanNo) || {};
      pdfRows.push({
        loanNo: row.loanNo,
        member: row.member,
        smsId: row.smsId,
        op: row.op === "mandate-notify" ? "SMS" : "Execute",
        sentSeq: row.ourSequence,
        correctSeq: row.correctSequence,
        apiStatus: row.apiStatus || (row.ok === false ? "FAILED" : ""),
        uiNotify: ui.notifyRow ? `${ui.notifyRow.status || "BLANK"} seq ${ui.notifyRow.sequence}` : "—",
        uiExec: ui.execRow ? `${ui.execRow.status || "BLANK"} seq ${ui.execRow.sequence}` : "—",
      });
    }
    const bytes = await buildWrongSequencePdf({
      generatedAt: `${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST`,
      notifyLabel: formatSheetDate(notifyDate),
      paymentLabel: formatSheetDate(today),
      notifyStatus,
      execStatus,
      rows: pdfRows,
    });
    return {
      message: `PDF ready: ${pdfRows.length} wrong-sequence rows with Setu status.`,
      filename: "wrong-sequence-sms-status.pdf",
      pdf: Buffer.from(bytes).toString("base64"),
      rows: pdfRows,
    };
  }
  if (body.action === "mandate-import-setu") {
    if (!can(user, "dashboard", "edit") && user?.group !== "Admin") throw httpError(403, "Only admin can import legacy mandates");
    return importLegacyMandateLoan(state, user, body);
  }
  if (body.action === "mandate-import-legacy-catalog") {
    if (!can(user, "dashboard", "edit") && user?.group !== "Admin") throw httpError(403, "Only admin can import legacy mandates");
    return importLegacyMandateCatalog(state, user, body.rows);
  }
  if (body.action === "import-legacy-loan-book") {
    if (!can(user, "dashboard", "edit") && user?.group !== "Admin") throw httpError(403, "Only admin can import the loan book");
    return importLegacyLoanBook(state, user, body.rows);
  }
  if (body.action === "import-legacy-mandate-report") {
    if (!can(user, "dashboard", "edit") && user?.group !== "Admin") throw httpError(403, "Only admin can import mandates");
    return importLegacyMandateReport(state, body.rows, body);
  }
  if (body.action === "import-legacy-report-facts") {
    if (!can(user, "dashboard", "edit") && user?.group !== "Admin") throw httpError(403, "Only admin can import report sheets");
    return importLegacyReportFacts(state, body);
  }
  if (body.action === "apply-legacy-loan-card") {
    if (!can(user, "dashboard", "edit") && user?.group !== "Admin") throw httpError(403, "Only admin can copy loan cards");
    return applyLegacyLoanCard(state, user, body.card || body);
  }
  if (body.action === "apply-legacy-loan-cards") {
    if (!can(user, "dashboard", "edit") && user?.group !== "Admin") throw httpError(403, "Only admin can copy loan cards");
    const cards = Array.isArray(body.cards) ? body.cards : [];
    if (!cards.length) throw httpError(400, "Loan card batch is empty");
    const results = [];
    for (const card of cards) {
      try {
        results.push({ ok: true, ...applyLegacyLoanCard(state, user, card) });
      } catch (error) {
        results.push({ ok: false, loanNo: card?.loanNo || "", error: error.message || "Loan card failed" });
      }
    }
    const ok = results.filter((row) => row.ok).length;
    return { count: results.length, ok, failed: results.length - ok, results };
  }
  if (body.action === "mandate-execute-batch" || body.action === "mandate-execute-status-batch" || body.action === "mandate-notify-batch" || body.action === "mandate-notify-status-batch") {
    const ids = Array.isArray(body.loanIds) ? body.loanIds.map((id) => str(id, 40)).filter(Boolean) : [];
    if (!ids.length) throw httpError(400, "Select at least one mandate");
    const today = businessTodayISO();
    const notifyDate = isDate(body.notifyDate) ? body.notifyDate : addDays(today, 1);
    const batchSeq = Math.round(Number(body.sequence)) > 0 ? Math.round(Number(body.sequence)) : 0;
    const overrides = body.overrides && typeof body.overrides === "object" ? body.overrides : {};
    const isNotify = body.action === "mandate-notify-batch" || body.action === "mandate-notify-status-batch";
    const results = [];
    let traces = [];
    for (const id of ids) {
      const loan = loanInScope(state, user, id);
      const rowOverride = overrides[id] && typeof overrides[id] === "object" ? overrides[id] : {};
      const seq = isNotify
        ? (Math.round(Number(rowOverride.sequence)) > 0 ? Math.round(Number(rowOverride.sequence)) : batchSeq)
        : 0;
      const rowDate = isNotify
        ? (isDate(rowOverride.date) ? rowOverride.date : notifyDate)
        : today;
      const lockSequence = isNotify && seq > 0;
      repairStackedMandateNotifies(loan);
      const row = isNotify
        ? mandateNotifyRow(state, loan, rowDate, seq)
        : mandateExecuteRow(state, loan, today);
      if (!row && !(isNotify && body.action === "mandate-notify-batch")) {
        results.push({
          loanId: id,
          loanNo: loan.loanNo,
          ok: false,
          error: isNotify
            ? "This debit date already has a sequence, or there is no unpaid installment"
            : "No scheduled pre-debit for today",
        });
        continue;
      }
      if (body.action === "mandate-notify-status-batch" && !row.canNotifyStatus) {
        results.push({
          loanId: id,
          loanNo: row.loanNo,
          ok: false,
          error: "No Setu notification id to refresh — send notification first",
        });
        continue;
      }
      try {
        let out;
        const useSeq = isNotify ? (seq || row?.sequence) : row.sequence;
        const useDate = isNotify ? (rowDate || row?.executeDate) : today;
        if (body.action === "mandate-notify-batch") {
          out = await preDebitNotifyForLoan(state, loan, {
            amountRupees: row?.amount || num(loan.mandateEmi),
            sequence: useSeq,
            executionDate: useDate,
          }, {
            notify,
            recordTrace: true,
            minLeadDays: 1,
            maxLeadDays: 14,
            resend: false,
            lockSequence,
          });
        } else if (body.action === "mandate-notify-status-batch") {
          out = await refreshPreDebitNotification(loan, useSeq);
        } else if (body.action === "mandate-execute-batch") {
          try {
            await refreshMandateExecution(state, loan, user, {
              sequence: useSeq,
              executionDate: useDate,
              headId: body.headId,
            }, notify);
          } catch { /* still attempt a manual debit */ }
          const latest = mandateExecuteRow(state, loan, useDate, useSeq) || row;
          if (latest?.status === "SUCCESS") {
            out = { execution: { status: "success", sequence: useSeq }, message: "Already collected" };
          } else {
            out = await executeMandateForLoan(state, loan, user, {
              amountRupees: latest.amount || row.amount,
              sequence: useSeq || latest.sequence || row.sequence,
              executionDate: useDate,
              remark: str(body.remark, 120) || `Manual collect ${loan.loanNo} EMI ${useSeq || latest.sequence}`,
              headId: body.headId,
            }, { notify, forceRetry: latest.status === "FAILED" });
          }
        } else {
          out = await refreshMandateExecution(state, loan, user, {
            sequence: useSeq,
            executionDate: useDate,
            headId: body.headId,
          }, notify);
        }
        let nextNotify = null;
        if (out.execution && body.action === "mandate-execute-batch" && body.notifyNext === true) {
          try {
            nextNotify = await ensureNextDebitNotification(state, loan, notify);
          } catch (error) {
            nextNotify = { notified: false, error: error.message };
          }
        }
        let ui;
        if (out.notification || body.action.includes("notify")) {
          const note = out.notification;
          const noteSeq = note?.sequence || useSeq;
          const debitOn = formatSheetDate(note?.date || useDate);
          const sent = Boolean(note?.id) && !note?.external;
          ui = sent
            ? { label: "SENT", tone: "success", reason: `Seq ${noteSeq} message sent. Payment will execute on ${debitOn}.` }
            : { label: "NOT SENT", tone: "warn", reason: `Seq ${noteSeq} message not sent.` };
        } else {
          ui = executionUiStatus(out.execution);
          if (nextNotify?.notified) {
            ui.reason = [ui.reason, `Tomorrow seq ${nextNotify.sequence || ""} message SENT`].filter(Boolean).join(". ");
          } else if (nextNotify?.already) {
            ui.reason = [ui.reason, "Tomorrow’s message already SENT"].filter(Boolean).join(". ");
          } else if (nextNotify?.error) {
            ui.reason = [ui.reason, `Tomorrow’s message NOT SENT: ${nextNotify.error}`].filter(Boolean).join(". ");
          }
        }
        results.push({
          loanId: id,
          loanNo: loan.loanNo,
          ok: true,
          message: out.message,
          status: ui.label,
          statusTone: ui.tone || "pending",
          statusReason: ui.reason,
          sequence: out.notification?.sequence || useSeq,
          nextNotify,
        });
        traces = mandateApiTracesView(loan);
      } catch (error) {
        const classified = humanizeSetuError(error);
        results.push({
          loanId: id,
          loanNo: loan.loanNo,
          ok: false,
          error: classified.message,
          status: classified.uiLabel,
          statusTone: classified.uiLabel === "SUCCESS" ? "success" : "failed",
          statusReason: classified.uiReason,
        });
        traces = mandateApiTracesView(loan);
      }
    }
    const ok = results.filter((row) => row.ok).length;
    return {
      results,
      traces,
      message: body.action === "mandate-execute-batch"
        ? `Execute Payment: ${ok}/${results.length} sent to Setu.`
        : body.action === "mandate-notify-batch"
          ? `Send Notification: ${ok}/${results.length} sent to Setu`
          : body.action === "mandate-notify-status-batch"
            ? `Notification status: ${ok}/${results.length} updated`
            : `Execution status: ${ok}/${results.length} updated`,
    };
  }
  const loan = loanInScope(state, user, body.loanId);
  const sequence = Math.round(num(body.sequence));
  const amountRupees = num(body.amount);
  const executionDate = body.executionDate || body.paymentDate;
  const remark = str(body.remark, 120);
  if (body.action === "mandate-trace") {
    return { traces: mandateApiTracesView(loan), mandate: mandatePublicView(loan, state) };
  }
  if (body.action === "mandate-register-external-notify") {
    return withMandateTraces(
      registerExternalPreDebitNotification(loan, {
        sequence,
        executionDate,
        amountRupees,
        notifyId: body.notifyId,
        source: body.source || "legacy",
      }),
      loan,
    );
  }
  if (body.action === "mandate-notify") {
    return withMandateTraces(
      await preDebitNotifyForLoan(state, loan, { amountRupees, sequence, executionDate }, {
        notify,
        minLeadDays: 1,
        maxLeadDays: 14,
        resend: Boolean(body.resend),
      }),
      loan,
    );
  }
  if (body.action === "mandate-notify-status") {
    return withMandateTraces(await refreshPreDebitNotification(loan, sequence), loan);
  }
  if (body.action === "mandate-execute") {
    return withMandateTraces(
      await executeMandateForLoan(state, loan, user, { amountRupees, sequence, executionDate, remark }, { notify }),
      loan,
    );
  }
  if (body.action === "mandate-execute-status") {
    return withMandateTraces(
      await refreshMandateExecution(state, loan, user, { sequence, executionDate }, notify),
      loan,
    );
  }
  if (body.action === "mandate-delete-notify") {
    return withMandateTraces({ message: deleteMandateNotificationDraft(loan, sequence) }, loan);
  }
  if (body.action === "mandate-correct-sequence") {
    if (!can(user, "dashboard", "edit") && user?.group !== "Admin") throw httpError(403, "Only admin can correct execution sequence");
    return withMandateTraces(correctPendingExecutionSequence(loan, {
      sequence,
      executionDate,
      amountRupees,
    }), loan);
  }
  if (body.action === "mandate-sync") {
    const mandate = await syncLoanMandate(state, loan, { notify });
    return withMandateTraces({ mandate, message: `Mandate status: ${mandate.mandateStatus}` }, loan);
  }
  if (body.action === "mandate-legacy-status") {
    if (!can(user, "dashboard", "edit") && user?.group !== "Admin") throw httpError(403, "Only admin can sync legacy status");
    try {
      const collection = await syncLegacyEmiCollection(loan, { sequence, executionDate, amountRupees });
      const legacy = await syncLegacyPredebitStatus(loan, { sequence, executionDate });
      return withMandateTraces({
        message: collection.message || legacy.message,
        legacy: { collection, status: legacy },
      }, loan);
    } catch (error) {
      return withMandateTraces({ message: error.message || "Legacy sync failed" }, loan);
    }
  }
  if (body.action === "mandate-revoke") {
    const mandate = await revokeLoanMandate(state, loan);
    return withMandateTraces({ mandate, message: "Mandate revoke initiated." }, loan);
  }
  throw httpError(400, "Unknown action");
}

POSTS["mandate-emi-debit"] = mandateEmiDebitPost;
POSTS["mandate-predebit-notify"] = mandateEmiDebitPost;

GETS["emi-collection"] = (state, user, query) => {
  const date = isDate(query.date) ? query.date : todayISO();
  const branchId = chosenBranch(state, user, query.branchId);
  const rows = [];
  for (const loan of state.loans) {
    if (!["Running", "NPA"].includes(loan.status)) continue;
    if (branchId && loan.branchId !== branchId) continue;
    if (!inScope(user, loan.branchId)) continue;
    const due = dueBreakdown(state, loan, date, 0);
    if (due.payable <= 0) continue;
    const customer = state.customers.find((row) => row.id === loan.customerId);
    rows.push({
      id: loan.id,
      payable: due.payable,
      installments: [...due.overdue, ...(due.current ? [due.current] : [])].map((row) => ({
        id: row.id, date: formatDate(row.dueDate), number: row.n,
        principal: num(row.principal - row.paidPrincipal),
        interest: num(row.interest - row.paidInterest),
      })),
      cells: {
        code: customer?.code || "",
        name: customer?.name || "",
        loanNo: loan.loanNo,
        principal: due.principal,
        interest: due.interest,
        total: due.principal + due.interest,
        arrear: due.arrear,
        late: due.late,
        payable: due.payable,
        outstanding: due.arrearP + due.curP,
        disburseDate: formatDate(loan.disburseDate),
      },
    });
  }
  return {
    kind: "collect",
    title: "EMI Collection",
    date,
    branchId,
    branches: branchOptions(state, user),
    heads: bookOptions(state).map((head) => ({ ...head, mode: state.heads.find((row) => row.id === head.value).book })),
    rows,
    canSave: can(user, "emi-collection", "add"),
    extraPay: extraPayScreen(state, user, query),
  };
};

function extraPayScreen(state, user, query) {
  const date = isDate(query.date) ? query.date : todayISO();
  const loans = state.loans
    .filter((loan) => ["Running", "NPA"].includes(loan.status) && inScope(user, loan.branchId))
    .map((loan) => {
      const customer = state.customers.find((row) => row.id === loan.customerId);
      const emi = nextEmiSplit(state, loan);
      return {
        value: loan.id,
        label: `${loan.loanNo} / ${customer?.code || ""} / ${customer?.name || ""}`,
        branchId: loan.branchId,
        code: customer?.code || "",
        name: customer?.name || "",
        nextDueDate: emi.nextDueDate,
        principal: emi.principal,
        interest: emi.interest,
        balances: extraPaymentBalances(state, loan, date),
      };
    });
  return {
    loans,
    branches: branchOptions(state, user),
    heads: state.heads.filter((head) => ["Cash", "Bank"].includes(head.book)).map((head) => ({ value: head.id, label: head.name, mode: head.book })),
    date,
    values: { date, mode: "Cash", paymentType: "Extra Paid" },
    canSave: can(user, "extra-amount", "add") || can(user, "emi-collection", "add"),
  };
}

function saveExtraPayment(state, user, body) {
  assertEntryDate(user, state, body.date);
  const loan = loanInScope(state, user, body.loanId);
  const mode = body.mode === "Bank" ? "Bank" : "Cash";
  if (!state.heads.some((head) => head.id === body.headId && head.book === mode)) throw httpError(400, "Select an account head for the payment mode");
  addExtra(state, {
    loanId: loan.id,
    date: body.date,
    amount: body.amount,
    mode,
    paymentType: str(body.paymentType, 30),
    headId: body.headId,
    remarks: str(body.remarks, 160),
    by: user.id,
  });
  return "Extra amount saved";
}

POSTS["emi-collection"] = (state, user, body) => {
  if (body.action === "extra") return saveExtraPayment(state, user, body);
  assertEntryDate(user, state, body.date);
  const loan = loanInScope(state, user, body.loanId);
  const mode = body.mode === "Bank" ? "Bank" : "Cash";
  if (body.headId && !state.heads.some((head) => head.id === body.headId && head.book === mode)) throw httpError(400, "Select an account for the payment mode");
  recordCollection(state, {
    loanId: loan.id,
    date: body.date,
    amount: body.amount,
    bounce: Math.max(0, num(body.bounce)),
    mode,
    installmentId: str(body.installmentId, 80),
    headId: body.headId,
    remarks: str(body.remarks, 160),
    by: user.id,
  });
  notify(state, "recovery", `Recovery received for ${loan.loanNo}`);
  return "Emi Collected successfully";
};

function settlementPayload(state, user, query, mode) {
  const date = isDate(query.date) ? query.date : todayISO();
  const loans = state.loans.filter((loan) => ["Running", "NPA"].includes(loan.status) && inScope(user, loan.branchId)).map((loan) => ({
    value: loan.id,
    branchId: loan.branchId,
    customerId: loan.customerId,
    status: loan.status,
    label: loan.loanNo,
  }));
  let quote = null;
  if (query.loanId) {
    const loan = loanInScope(state, user, query.loanId);
    const due = dueBreakdown(state, loan, date, 0);
    const allInst = state.installments.filter((row) => row.loanId === loan.id);
    const inst = allInst.filter((row) => row.status !== "Paid");
    const principal = sum(inst, (row) => row.principal - row.paidPrincipal);
    const interestDue = sum(inst, (row) => row.interest - row.paidInterest);
    const interest = due.arrearI + due.curI;
    const foreclosure = Math.round((principal * num(loan.foreclosePct)) / 100 * 100) / 100;
    const gross = principal + interest + foreclosure;
    const customer = state.customers.find((row) => row.id === loan.customerId);
    const paidInst = allInst.filter((row) => row.status === "Paid").length;
    const totalInterest = sum(allInst, (row) => row.interest);
    const collections = sum(state.collections.filter((row) => row.loanId === loan.id), (row) => row.amount);
    const fees = extraPaymentBalances(state, loan, date);
    quote = {
      loanNo: loan.loanNo,
      customerId: customer?.code || "",
      name: customer?.name || "",
      branch: branchName(state, loan.branchId),
      center: loan.center || "",
      plan: loan.planName,
      planAmount: loan.amount,
      amount: loan.amount,
      loanWithInterest: Math.round((loan.amount + totalInterest) * 100) / 100,
      installmentPaid: paidInst,
      installmentDue: inst.length,
      principalDue: Math.round(principal * 100) / 100,
      interestDue: Math.round(interestDue * 100) / 100,
      todayInterest: due.interest,
      late: fees["Late Fees"] || 0,
      overdueInterest: fees["OverDue Interest"] || 0,
      dueInstallments: allInst.filter((row) => row.dueDate <= date && row.status !== "Paid").length,
      dueInstallmentAmount: due.arrear + due.principal + due.interest,
      principalPaid: sum(allInst, (row) => row.paidPrincipal),
      totalInterest,
      interestPaid: sum(allInst, (row) => row.paidInterest),
      totalPaid: collections,
      totalDue: Math.round((principal + interestDue) * 100) / 100,
      totalDueNoInterest: principal,
      mobile: customer?.mobile || "",
      status: loan.status,
      principal,
      interest,
      foreclosure,
      advance: num(loan.advance),
      net: Math.max(gross - num(loan.advance), 0),
    };
  }
  const groups = state.groups.map((row) => ({ value: row.id, label: row.name }));
  return {
    kind: "settle",
    title: mode === "branch" ? "Branch Loan Settlement" : "Loan Settlement",
    mode,
    date,
    loans,
    branches: branchOptions(state, user),
    customers: state.customers.filter((row) => inScope(user, row.branchId)).map((row) => ({
      value: row.id, label: `${row.code}, ${row.name}`, branchId: row.branchId,
    })),
    loanId: query.loanId || "",
    quote,
    heads: state.heads.map((head) => ({ value: head.id, label: head.name, groupId: head.groupId, book: head.book })),
    groups,
    requests: state.settleRequests.filter((row) => row.status === "Pending" && loans.some((loan) => loan.value === row.loanId)).map((row, index) => {
      const loan = state.loans.find((item) => item.id === row.loanId);
      const requester = state.users.find((item) => item.id === row.by);
      return {
        id: row.id,
        reqId: `SR${1000 + index + 1}`,
        loanNo: loan?.loanNo || "",
        name: customerName(state, loan?.customerId),
        branchId: branchName(state, loan?.branchId),
        amount: row.amount,
        date: formatDate(row.date),
        requestedBy: requester?.username || "",
        requestedDate: formatDate(row.createdOn || row.date),
      };
    }),
  };
}

GETS["loan-settlement"] = (state, user, query) => settlementPayload(state, user, query, "customer");
GETS["branch-settlement"] = (state, user, query) => settlementPayload(state, user, query, "branch");

POSTS["branch-settlement"] = (state, user, body) => {
  assertEntryDate(user, state, body.date);
  const loan = loanInScope(state, user, body.loanId);
  if (state.settleRequests.some((row) => row.loanId === loan.id && row.status === "Pending")) throw httpError(400, "A settlement request is already pending");
  const quote = settlementPayload(state, user, { loanId: loan.id, date: body.date }, "branch").quote;
  const payment = settlementPayment(state, body);
  state.settleRequests.push({ id: nid("sr"), loanId: loan.id, date: body.date, createdOn: todayISO(), amount: quote.net, by: user.id, status: "Pending", ...payment });
  return "Settlement request sent";
};

function settlementPayment(state, body) {
  const head = state.heads.find((row) => row.id === body.headId);
  if (!head) throw httpError(400, "Select an account head");
  return { headId: head.id, mode: head.book === "Bank" ? "Bank" : "Cash", remarks: str(body.remarks, 160) };
}

POSTS["loan-settlement"] = (state, user, body) => {
  if (body.action === "approve") {
    const request = state.settleRequests.find((row) => row.id === body.id && row.status === "Pending");
    if (!request) throw httpError(400, "Request not found");
    const loan = loanInScope(state, user, request.loanId);
    const payment = settlementPayment(state, {
      headId: request.headId || body.headId || bookOptions(state)[0]?.value,
      mode: request.mode,
      remarks: request.remarks,
    });
    settleLoan(state, loan.id, { date: request.date, ...payment, by: user.id });
    notify(state, "settlement", `Settlement approved for ${loan.loanNo}`);
    return "Settlement approved";
  }
  assertEntryDate(user, state, body.date);
  const loan = loanInScope(state, user, body.loanId);
  settleLoan(state, loan.id, { date: body.date, ...settlementPayment(state, body), by: user.id });
  notify(state, "settlement", `Loan settled ${loan.loanNo}`);
  return `Loan ${loan.loanNo} settled`;
};

function nextEmiSplit(state, loan) {
  const next = state.installments
    .filter((row) => row.loanId === loan.id && row.status !== "Paid")
    .sort((a, b) => a.n - b.n)[0];
  if (!next) return { principal: 0, interest: 0 };
  return {
    nextDueDate: formatDate(next.dueDate),
    principal: Math.round((Number(next.principal) - Number(next.paidPrincipal)) * 100) / 100,
    interest: Math.round((Number(next.interest) - Number(next.paidInterest)) * 100) / 100,
  };
}

GETS["extra-amount"] = (state, user, query) => {
  const extra = extraPayScreen(state, user, query);
  return { kind: "extra", title: "Pay Extra Amount", ...extra };
};

POSTS["extra-amount"] = (state, user, body) => saveExtraPayment(state, user, body);

GETS["approve-collectors"] = (state) => ({
  kind: "rows",
  title: "Approve collectors",
  columns: [col("code", "Code"), col("name", "Name"), col("branch", "Branch"), col("mobile", "Mobile")],
  rows: state.employees.filter((row) => row.collector && !row.collectorApproved).map((row) => ({ id: row.id, cells: { code: row.code, name: row.name, branch: branchName(state, row.branchId), mobile: row.mobile } })),
  buttons: [{ action: "approve", label: "Approve" }, { action: "reject", label: "Reject", tone: "bad" }],
});

POSTS["approve-collectors"] = (state, user, body) => {
  const row = state.employees.find((item) => item.id === body.id);
  if (!row) throw httpError(400, "Employee not found");
  if (body.action === "reject") {
    row.collector = false;
    row.collectorApproved = false;
    return "Collector rejected";
  }
  row.collectorApproved = true;
  notify(state, "approve", `Collector approved ${row.name}`);
  return "Collector approved";
};

GETS.disbursement = (state, user) => {
  const branches = state.branches.filter((row) => inScope(user, row.id));
  const heads = state.heads.filter((row) => row.book === "Cash" || row.book === "Bank").map((head) => ({
    value: head.id,
    label: head.name,
    book: head.book,
    balances: Object.fromEntries(branches.map((branch) => [branch.id, balance(state, head.id, branch.id)])),
  }));
  return {
    kind: "disburse",
    branches: branchOptions(state, user),
    title: "Disbursement",
    heads,
    collectors: state.employees.filter((row) => row.status === "Active" && inScope(user, row.branchId)).map((row) => ({ value: row.id, label: row.name, branchId: row.branchId })),
    rows: state.loans.filter((loan) => loan.status === "Approved" && inScope(user, loan.branchId)).map((loan) => {
      const customer = state.customers.find((row) => row.id === loan.customerId);
      const employee = state.employees.find((row) => row.id === loan.employeeId);
      const fees = feeBreakup(loan, loan.amount);
      const previous = state.loans.filter((row) => row.customerId === loan.customerId && row.id !== loan.id && row.disburseDate).sort((a, b) => String(b.disburseDate).localeCompare(String(a.disburseDate)))[0];
      return {
        branchId: loan.branchId,
        id: loan.id,
        pack: { amount: loan.amount, processingPct: loan.processingPct, gstPct: loan.gstPct, documentPct: loan.documentPct, legal: loan.legal, insurance: loan.insurance, collectionPct: loan.collectionPct, charges: loan.charges },
        cells: {
          code: customer?.code || "",
          applicationNo: loan.applicationNo,
          branch: branchName(state, loan.branchId),
          center: loan.center,
          name: customer?.name || "",
          employee: employee?.name || "",
          amount: loan.amount,
          date: formatDate(loan.createdOn),
          status: loan.status,
        },
        form: {
          branch: branchName(state, loan.branchId),
          code: customer?.code || "",
          name: customer?.name || "",
          employeeCode: employee?.code || "",
          employeeName: employee?.name || "",
          previousLoan: previous?.loanNo || "",
          previousText: previous ? previous.loanNo : "NO PREVIOUS LOAN EXISTS",
          collectorId: loan.employeeId || "",
          method: loan.method || "Flat",
          amount: loan.amount,
          mode: loan.frequency || "Monthly",
          rate: loan.rate,
          interestAmount: loan.interestAmount == null ? null : loan.interestAmount,
          tenure: loan.tenure,
          processing: fees.processing,
          document: fees.document,
          gst: fees.gst,
          collection: loan.collectionCharge ?? fees.collection,
          insurance: fees.insurance,
          bounceType: loan.bounceType || "Flat",
          bounce: loan.bounceType === "Percent" ? (num(loan.bounceAmount) || num(loan.latePct)) : num(loan.bounceAmount),
          latePct: num(loan.latePct),
          lateUnder: loan.lateUnder || 0,
          lateOver: loan.lateOver || 0,
          applicationNo: loan.applicationNo,
        },
      };
    }),
  };
};

POSTS.disbursement = (state, user, body) => {
  assertEntryDate(user, state, body.date);
  const loan = loanInScope(state, user, body.id);
  if (body.startDate && !isDate(body.startDate)) throw httpError(400, "Enter the EMI start date");
  if (body.amount !== undefined && body.amount !== "") {
    const amount = num(body.amount);
    if (amount <= 0) throw httpError(400, "Enter the product amount");
    loan.amount = amount;
  }
  if (["processing", "document", "gst"].some((key) => body[key] !== undefined && body[key] !== "")) {
    const processing = num(body.processing);
    const document = num(body.document);
    const gst = num(body.gst);
    if ([processing, document, gst].some((value) => value < 0)) throw httpError(400, "Charges cannot be negative");
    loan.collectionCharge = Math.max(0, num(body.collection));
    loan.legal = 0;
    loan.charges = { processing, document, gst, insurance: 0, collection: 0 };
  }
  if (["Daily", "Weekly", "Monthly"].includes(body.installmentMode)) loan.frequency = body.installmentMode;
  if (body.collectorId && state.employees.some((row) => row.id === body.collectorId)) loan.employeeId = body.collectorId;
  if (body.bounceType === "Flat" || body.bounceType === "Percent") loan.bounceType = body.bounceType;
  if (body.bounce !== undefined && body.bounce !== "") loan.bounceAmount = Math.max(0, num(body.bounce));
  const mode = body.mode === "Cash" ? "Cash" : "Bank";
  if (body.headId) {
    const head = state.heads.find((row) => row.id === body.headId);
    if (!head || head.book !== mode) throw httpError(400, "Select an account head");
  }
  disburseLoan(state, loan.id, { date: body.date, startDate: body.startDate || body.date, headId: body.headId, mode, by: user.id });
  notify(state, "disbursement", `Disbursed ${loan.loanNo}`);
  return `Loan ${loan.loanNo} disbursed`;
};

function utilityRows(title, rows, button = "Delete") {
  return { kind: "rows", title, columns: [col("loanNo", "Loan No"), col("name", "Customer"), col("branch", "Branch"), col("date", "Date"), col("amount", "Amount", true)], rows, buttons: [{ action: "delete", label: button, tone: "bad" }] };
}

GETS["delete-disbursement"] = (state, user, query) => {
  const branches = branchOptions(state, user);
  const scoped = chosenBranch(state, user, query.branchId);
  const branchId = scoped || str(query.branchId, 40) || branches[0]?.value || "";
  const rows = state.loans
    .filter((loan) => loan.disburseDate && !state.collections.some((row) => row.loanId === loan.id) && !state.settlements.some((row) => row.loanId === loan.id) && inScope(user, loan.branchId))
    .filter((loan) => !branchId || loan.branchId === branchId)
    .map((loan) => {
      const customer = state.customers.find((row) => row.id === loan.customerId);
      const employee = state.employees.find((row) => row.id === loan.employeeId);
      return {
        id: loan.id,
        branchId: loan.branchId,
        cells: {
          code: customer?.code || "",
          applicationNo: loan.applicationNo || "",
          loanNo: loan.loanNo || "",
          branch: branchName(state, loan.branchId),
          name: customer?.name || "",
          agent: employee?.name || "",
          product: loan.planName || "",
          disbDate: formatSheetDate(loan.disburseDate),
        },
      };
    });
  return {
    kind: "delete-disbursement",
    title: "Delete Disbursement",
    sectionTitle: "Disbursement Details",
    branches,
    branchId,
    rows,
    canDelete: can(user, "delete-disbursement", "del"),
  };
};

POSTS["delete-disbursement"] = (state, user, body) => {
  const ids = Array.isArray(body.ids) && body.ids.length ? body.ids.map((id) => str(id, 80)).filter(Boolean) : body.id ? [str(body.id, 80)] : [];
  if (!ids.length) throw httpError(400, "Select at least one disbursement");
  let lastNo = "";
  for (const id of ids) {
    const loan = loanInScope(state, user, id);
    reverseDisbursement(state, loan.id);
    lastNo = loan.loanNo;
  }
  return ids.length === 1 ? `Disbursement ${lastNo} deleted` : `${ids.length} disbursements deleted`;
};

GETS["delete-recovery"] = (state, user, query) => {
  const branches = branchOptions(state, user);
  const scoped = chosenBranch(state, user, query.branchId);
  const branchId = scoped || str(query.branchId, 40) || branches[0]?.value || "";
  const scopedCollections = state.collections.filter((row) => inScope(user, row.branchId) && (!branchId || row.branchId === branchId));
  const loanOptions = [...new Map(
    scopedCollections.map((row) => {
      const loan = state.loans.find((item) => item.id === row.loanId);
      if (!loan) return null;
      const customer = state.customers.find((item) => item.id === loan.customerId);
      return [loan.id, { value: loan.id, label: `${loan.loanNo} / ${customer?.code || ""} / ${customer?.name || ""}` }];
    }).filter(Boolean),
  ).values()];
  const requestedLoan = str(query.loanId, 80);
  const loanId = (requestedLoan && loanOptions.some((row) => row.value === requestedLoan) ? requestedLoan : "") || loanOptions[0]?.value || "";
  const collections = scopedCollections
    .filter((row) => !loanId || row.loanId === loanId)
    .sort((left, right) => right.date.localeCompare(left.date) || right.id.localeCompare(left.id));
  const rows = collections.map((row, index) => {
    const loan = state.loans.find((item) => item.id === row.loanId);
    const customer = state.customers.find((item) => item.id === loan?.customerId);
    const voucher = state.vouchers.find((item) => item.id === row.voucherId);
    return {
      id: row.id,
      cells: {
        sno: index + 1,
        customerId: customer?.code || "",
        loanId: loan?.loanNo || "",
        customerName: customer?.name || "",
        paymentDate: formatSheetDate(row.date),
        totalPaid: formatMoney(row.amount),
        receiptNo: voucher?.no || "0",
      },
    };
  });
  return {
    kind: "delete-recovery",
    title: "Recovery Delete",
    sectionTitle: "Recovery Delete",
    branches,
    branchId,
    loanId,
    loans: loanOptions,
    rows,
    canDelete: can(user, "delete-recovery", "del"),
  };
};

POSTS["delete-recovery"] = (state, user, body) => {
  const row = state.collections.find((item) => item.id === body.id);
  if (!row || !inScope(user, row.branchId)) throw httpError(400, "Recovery not found");
  reverseCollection(state, row.id);
  return "Recovery deleted";
};

GETS["delete-settlement"] = (state, user) => {
  const screen = utilityRows("Delete Settlement", state.settlements.flatMap((row) => {
    const loan = state.loans.find((item) => item.id === row.loanId);
    if (!loan || !inScope(user, loan.branchId)) return [];
    return [{
      id: row.id,
      cells: {
        loanNo: loan.loanNo,
        name: customerName(state, loan.customerId),
        branch: branchName(state, loan.branchId),
        date: formatDate(row.date),
        amount: row.net,
        remarks: row.remarks || "",
      },
    }];
  }));
  screen.columns.push(col("remarks", "Remarks"));
  return screen;
};

POSTS["delete-settlement"] = (state, user, body) => {
  const row = state.settlements.find((item) => item.id === body.id);
  const loan = row && state.loans.find((item) => item.id === row.loanId);
  if (!loan || !inScope(user, loan.branchId)) throw httpError(400, "Settlement not found");
  reverseSettlement(state, row.id);
  return "Settlement deleted";
};

GETS["npa-transfer"] = (state, user) => formLoan(state, user, "NPA Transfer", "Only running loans are listed.", (loan) => loan.status === "Running", "mark");
POSTS["npa-transfer"] = (state, user, body) => {
  const loan = loanInScope(state, user, body.loanId);
  markNpa(state, loan.id);
  return `${loan.loanNo} marked NPA`;
};

GETS["ledger-transfer"] = (state, user) => ({
  kind: "form",
  title: "Disbursement Ledger Transfer",
  fields: [
    select("loanId", "Loan", state.loans.filter((loan) => loan.voucherId && inScope(user, loan.branchId)).map(loanLabel(state)), { required: true }),
    select("headId", "New Account Head", bookOptions(state), { required: true }),
  ],
  values: {},
  action: "save",
});

POSTS["ledger-transfer"] = (state, user, body) => {
  const loan = loanInScope(state, user, body.loanId);
  transferLedger(state, loan.id, body.headId);
  return "Disbursement ledger updated";
};

GETS["branch-transfer"] = (state, user) => ({
  kind: "form",
  title: "Branch Transfer & Start Date Update",
  fields: [
    select("loanId", "Loan", state.loans.filter((loan) => ["Running", "NPA", "Approved"].includes(loan.status) && inScope(user, loan.branchId)).map(loanLabel(state)), { required: true }),
    select("branchId", "New Branch", state.branches.map((row) => ({ value: row.id, label: row.name })), { required: true }),
    date("startDate", "New Start Date"),
  ],
  values: {},
  columns: [col("date", "Date"), col("loanNo", "Loan"), col("note", "Note")],
  rows: state.transfers.filter((row) => row.kind === "loan").slice(-20).reverse().map((row) => ({ id: row.id, cells: { date: formatDate(row.date), loanNo: state.loans.find((loan) => loan.id === row.refId)?.loanNo || "", note: `${branchName(state, row.fromBranch)} to ${branchName(state, row.toBranch)} ${row.note}` } })),
  action: "save",
});

POSTS["branch-transfer"] = (state, user, body) => {
  const loan = loanInScope(state, user, body.loanId);
  if (body.startDate && !isDate(body.startDate)) throw httpError(400, "Enter a valid start date");
  transferLoanBranch(state, { loanId: loan.id, branchId: body.branchId, startDate: body.startDate || "", date: todayISO(), by: user.id });
  return "Loan transfer saved";
};

const PRINTS = ["print-loan-receipt", "print-recovery-receipt", "print-individual-receipt", "print-noc", "print-schedule", "print-application", "print-demand", "print-guarantee", "print-pdc", "print-vernacular", "print-sanction", "print-agreement"];
for (const slug of PRINTS) {
  GETS[slug] = (state, user, query) => {
    const scope = branchScope(user);
    const options = printOptions(state, slug, scope);
    const signingDetails = ["print-guarantee", "print-agreement"].includes(slug);
    let doc = null;
    let message = "";
    if (query.id) {
      try {
        if (!options.some((option) => option.value === query.id)) throw httpError(404, "Record not available");
        doc = buildDoc(state, slug, query.id);
        if (doc && signingDetails) {
          const place = str(query.place, 120);
          if (place) doc.meta.push(["Place", place]);
          if (isDate(query.signingDate)) doc.meta.push(["Date", formatDate(query.signingDate)]);
        }
      } catch (error) {
        message = error.message;
      }
    }
    return { kind: "print", title: printTitle(slug), options, branches: branchOptions(state, user), signingDetails, id: query.id || "", doc, message, canRevoke: slug === "print-pdc" && can(user, slug, "edit") };
  };
}
POSTS["print-pdc"] = (state, user, body) => {
  const loan = loanInScope(state, user, body.id);
  if (!loan.mandateNo) throw httpError(400, "This loan has no mandate number");
  loan.mandateStatus = "Revoked";
  return "Mandate marked revoked";
};

GETS.reports = async (state, user) => ({
  kind: "hub",
  title: "Reports",
  groups: [...REPORT_HUB.map((group) => ({
    title: group.title,
    column: group.column ?? 0,
    links: group.links.filter(([slug]) => can(user, slug, "view")).map(([slug, label]) => ({ href: `/m/${slug}`, label })),
  })), ...(user.group === "Admin" ? [{ title: "Source Report Files", column: 0, links: await reportExportLinks() }] : [])]
    .filter((group) => group.links.length),
});

const REPORT_STATUSES = ["Pending", "Approved", "Sanctioned", "Running", "Closed", "NPA"].map((status) => ({ value: status, label: status }));

for (const slug of Object.keys(REPORTS)) {
  GETS[slug] = async (state, user, query) => {
    let report;
    try {
      report = await REPORTS[slug](state, query || {}, user);
    } catch (error) {
      report = {
        title: slug,
        columns: [{ key: "note", label: "Report" }],
        rows: [],
        filters: [],
        note: error?.message || "This report could not be opened",
      };
    }
    return {
      ...report,
      kind: "report",
      branches: branchOptions(state, user),
      employees: state.employees.map((row) => ({ value: row.id, label: `${row.code}; ${row.name}` })),
      users: state.employees.map((row) => ({ value: row.id, label: `${row.code}; ${row.name}` })),
      designations: state.designations.map((row) => ({ value: row.id, label: row.name })),
      loanTypes: state.loanTypes.map((row) => ({ value: row.id, label: row.name })),
      plans: state.plans.map((row) => ({ value: row.id, label: row.name })),
      centers: [...new Set(state.branches.flatMap((row) => String(row.centers || "").split(",").map((item) => item.trim()).filter(Boolean)).concat(state.loans.map((row) => row.center).filter(Boolean)))].map((center) => ({ value: center, label: center })),
      purposes: [...new Set(state.loans.map((row) => row.purpose).filter(Boolean))].map((purpose) => ({ value: purpose, label: purpose })),
      statuses: report.statuses || REPORT_STATUSES,
      customerTypes: [{ value: "NEW", label: "NEW" }, { value: "OLD", label: "OLD" }],
      dealerStatuses: [{ value: "Approved", label: "Approved" }, { value: "DisApproved", label: "DisApproved" }, { value: "Pending", label: "Pending" }],
      company: state.settings.company,
    };
  };
}

GETS["rpt-mandates-current"] = async (state, user, query) => {
  const report = await currentMandateScreen(state, user, query);
  return { ...report, kind: "report", company: state.settings?.company || {} };
};

const VOUCHER_SCREENS = {
  "cash-receipt": ["Cash Reciept", "CR", "debit-book"],
  "cash-payment": ["Cash Payment", "CP", "credit-book"],
  "bank-receipt": ["Bank Reciept", "BR", "debit-book", true],
  "bank-payment": ["Bank Payment", "BP", "credit-book", true],
};

for (const [slug, [title, type, side, bank]] of Object.entries(VOUCHER_SCREENS)) {
  GETS[slug] = (state, user) => voucherScreen(state, user, title, type, side, bank);
  POSTS[slug] = (state, user, body) => (body.action === "delete" ? deleteBookVoucher(state, user, body, type) : saveBookVoucher(state, user, body, type, side));
}

function voucherScreen(state, user, title, type, side, bank = false) {
  return {
    kind: "voucher",
    title,
    voucherType: type,
    side,
    bank: Boolean(bank),
    branches: branchOptions(state, user),
    books: bookOptions(state),
    heads: headOptions(state),
    rows: state.vouchers.filter((row) => row.type === type).slice(-30).reverse().map((row, index) => {
      const accountLine = row.lines.find((line) => !["hCash", "hBank"].includes(line.headId)) || row.lines[0];
      const account = state.heads.find((head) => head.id === accountLine?.headId);
      return {
        id: row.id,
        cells: {
          sno: index + 1,
          no: row.no,
          code: account?.code || "",
          account: account?.name || "",
          narration: row.narration,
          chequeNo: row.chequeNo || "",
          chequeDate: formatDate(row.chequeDate),
          clearDate: formatDate(row.clearDate),
          amount: sum(row.lines, (line) => line.dr),
        },
      };
    }),
  };
}

function deleteBookVoucher(state, user, body, type) {
  const voucher = state.vouchers.find((row) => row.id === body.id && row.type === type);
  if (!voucher) throw httpError(400, "Voucher not found");
  if (voucher.status === "Approved" && user.group === "Staff") throw httpError(403, "Approved vouchers cannot be deleted");
  if (state.loans.some((loan) => loan.voucherId === voucher.id) || state.collections.some((row) => row.voucherId === voucher.id)) throw httpError(400, "This voucher is linked to a loan entry");
  removeVoucher(state, voucher.id);
  return "Voucher deleted";
}

function saveBookVoucher(state, user, body, type, side) {
  assertEntryDate(user, state, body.date);
  const branchId = chosenBranch(state, user, body.branchId);
  if (!branchId) throw httpError(400, "Select a branch");
  const amount = num(body.amount);
  if (amount <= 0) throw httpError(400, "Enter the amount");
  if (body.bookId === body.accountId) throw httpError(400, "Book and account must be different");
  const bookLine = { headId: body.bookId, branchId, dr: side === "debit-book" ? amount : 0, cr: side === "debit-book" ? 0 : amount };
  const accountLine = { headId: body.accountId, branchId, dr: side === "debit-book" ? 0 : amount, cr: side === "debit-book" ? amount : 0 };
  const voucher = postVoucher(state, {
    type, date: body.date, branchId, narration: str(body.narration, 200), by: user.id, status: voucherStatus(user), lines: [bookLine, accountLine],
    chequeNo: str(body.chequeNo, 30), chequeDate: isDate(body.chequeDate) ? body.chequeDate : "", clearDate: isDate(body.clearDate) ? body.clearDate : "",
  });
  return `Voucher ${voucher.no} saved`;
}

function voucherStatus(user) {
  return user.group === "Staff" ? "Pending" : "Approved";
}

GETS.journal = (state, user) => ({ ...voucherScreen(state, user, "Journal Voucher", "JV", "journal"), kind: "voucher" });
POSTS.journal = (state, user, body) => {
  if (body.action === "delete") return deleteBookVoucher(state, user, body, "JV");
  assertEntryDate(user, state, body.date);
  const branchId = chosenBranch(state, user, body.branchId);
  if (!branchId) throw httpError(400, "Select a branch");
  const lines = (Array.isArray(body.lines) ? body.lines : []).map((line) => ({
    headId: line.headId,
    branchId,
    dr: line.dc === "D" ? num(line.amount) : 0,
    cr: line.dc === "C" ? num(line.amount) : 0,
  })).filter((line) => line.dr || line.cr);
  if (!lines.some((line) => line.dr) || !lines.some((line) => line.cr)) throw httpError(400, "Enter both a debit and a credit line");
  const voucher = postVoucher(state, { type: "JV", date: body.date, branchId, narration: str(body.narration, 200), by: user.id, status: voucherStatus(user), lines });
  return `Journal ${voucher.no} saved`;
};

GETS.contra = (state, user) => ({
  kind: "form",
  title: "Contra Voucher",
  fields: [date("date", "Date", { required: true }), select("branchId", "Branch", branchOptions(state, user), { required: true }), select("fromId", "From Book", bookOptions(state), { required: true }), select("toId", "To Book", bookOptions(state), { required: true }), number("amount", "Amount", { required: true }), text("narration", "Narration")],
  values: { date: todayISO() },
  columns: [col("no", "Voucher"), col("date", "Date"), col("amount", "Amount", true), col("status", "Status")],
  rows: state.vouchers.filter((row) => row.type === "CV").slice(-20).reverse().map((row) => ({ id: row.id, cells: { no: row.no, date: formatDate(row.date), amount: sum(row.lines, (line) => line.dr), status: row.status } })),
  action: "save",
});

POSTS.contra = (state, user, body) => {
  assertEntryDate(user, state, body.date);
  const branchId = chosenBranch(state, user, body.branchId);
  if (!branchId) throw httpError(400, "Select a branch");
  if (body.fromId === body.toId) throw httpError(400, "From and To books must be different");
  const amount = num(body.amount);
  const voucher = postVoucher(state, {
    type: "CV",
    date: body.date,
    branchId,
    narration: str(body.narration, 200) || "Contra",
    by: user.id,
    status: voucherStatus(user),
    lines: [
      { headId: body.toId, dr: amount, cr: 0, branchId },
      { headId: body.fromId, dr: 0, cr: amount, branchId },
    ],
  });
  return `Contra ${voucher.no} saved`;
};

function transferScreen(state, user, title, fixedTo) {
  const transferType = fixedTo ? "HO" : "BT";
  const columns = [
    col("no", "Voucher No."), col("from", "From Branch"), col("to", "To Branch"),
    col("date", "Date"), col("book", "Account"), col("amount", "Amount", true),
    col("narration", "Narration"), col("status", "Status"),
  ];
  const vouchers = state.vouchers.filter((row) => row.type === transferType && inScope(user, row.branchId));
  const tableRow = (row) => ({
    id: row.id,
    cells: {
      no: row.no, from: branchName(state, row.branchId), to: branchName(state, row.toBranchId),
      date: formatDate(row.date), book: state.heads.find((head) => head.id === row.lines[0]?.headId)?.name || "",
      amount: sum(row.lines, (line) => line.dr), narration: row.narration, status: row.status,
    },
  });
  return {
    kind: "form",
    title,
    fields: [
      date("date", "Date", { required: true }),
      select("fromBranch", "From Branch", branchOptions(state, user), { required: true }),
      ...(fixedTo ? [] : [select("toBranch", "To Branch", state.branches.map((row) => ({ value: row.id, label: row.name })), { required: true })]),
      select("bookId", "Cash / Bank Book", bookOptions(state), { required: true }),
      number("amount", "Amount", { required: true }),
      text("narration", "Narration"),
    ],
    values: { date: todayISO(), toBranch: fixedTo || "" },
    action: "save",
    columns,
    rows: vouchers.filter((row) => row.date === todayISO()).map(tableRow),
    rowsTitle: "Today's Transfer Vouchers",
    ...(fixedTo ? {} : {
      pending: vouchers.filter((row) => row.status === "Pending").map(tableRow),
      pendingButtons: [
        ...(user.group !== "Staff" && can(user, "fund-transfer", "edit") ? [{ action: "approve-transfer", label: "Approve" }] : []),
        ...(can(user, "fund-transfer", "del") ? [{ action: "delete", label: "Delete", tone: "bad" }] : []),
      ],
    }),
  };
}

GETS["fund-transfer"] = (state, user) => transferScreen(state, user, "Branch To Branch Fund Transfer", "");
GETS["ho-transfer"] = (state, user) => transferScreen(state, user, "Branch To Head Office Fund Transfer", state.branches.find((row) => /head/i.test(row.name))?.id || state.branches[0]?.id || "");

function saveTransfer(state, user, body, type) {
  assertEntryDate(user, state, body.date);
  const fromBranch = chosenBranch(state, user, body.fromBranch);
  const toBranch = type === "HO" ? state.branches.find((row) => /head/i.test(row.name))?.id : body.toBranch;
  if (!fromBranch || !state.branches.some((row) => row.id === toBranch) || fromBranch === toBranch) throw httpError(400, "Select two different branches");
  if (!bookOptions(state).some((head) => head.value === body.bookId)) throw httpError(400, "Select a cash or bank account");
  const amount = num(body.amount);
  if (amount <= 0) throw httpError(400, "Enter a positive amount");
  const voucher = postVoucher(state, {
    type,
    date: body.date,
    branchId: fromBranch,
    toBranchId: toBranch,
    narration: str(body.narration, 200) || "Branch transfer",
    by: user.id,
    status: type === "BT" ? "Pending" : voucherStatus(user),
    lines: [
      { headId: body.bookId, dr: amount, cr: 0, branchId: toBranch },
      { headId: body.bookId, dr: 0, cr: amount, branchId: fromBranch },
    ],
  });
  return `Transfer ${voucher.no} saved`;
}

POSTS["fund-transfer"] = (state, user, body) => {
  if (body.action === "save") return saveTransfer(state, user, body, "BT");
  const voucher = state.vouchers.find((row) => row.id === body.id && row.type === "BT" && row.status === "Pending" && inScope(user, row.branchId));
  if (!voucher) throw httpError(400, "Pending transfer not found");
  if (body.action === "delete") {
    removeVoucher(state, voucher.id);
    return "Pending transfer deleted";
  }
  if (body.action !== "approve-transfer" || user.group === "Staff") throw httpError(403, "Transfer approval is unavailable");
  voucher.status = "Approved";
  return `Transfer ${voucher.no} approved`;
};
POSTS["ho-transfer"] = (state, user, body) => saveTransfer(state, user, { ...body, toBranch: state.branches.find((row) => /head/i.test(row.name))?.id }, "HO");

// Registration wizard uploads use different keys from the older application form.
function reviewDocuments(loan) {
  if (!Object.hasOwn(loan.docs || {}, "photo")) return LOAN_DOCUMENTS;
  const files = WIZARD_DOCS.filter(([key, , required]) => required || loan.documentAttachments?.[key]);
  for (const key of Object.keys(loan.documentAttachments || {})) {
    const match = /^guarantor(\d+)(photo|panFile|aadhaarFront|aadhaarBack)$/.exec(key);
    if (match) files.push([key, `Guarantor ${Number(match[1]) + 1} · ${match[2]}`, false]);
  }
  return files;
}

GETS["doc-approval"] = (state, user, query) => {
  if (query.applicationId && query.document) {
    const loan = loanInScope(state, user, query.applicationId);
    const preview = loan.status === "Pending" && reviewDocuments(loan).some(([key]) => key === query.document)
      ? loan.documentAttachments?.[query.document] : null;
    if (!preview) throw httpError(404, "Document file is unavailable");
    return { preview };
  }
  return {
  kind: "document-review",
  title: "Loan & Document Approval",
  branches: branchOptions(state, user),
  canApproveLoan: user.group === "Admin" && can(user, "doc-approval", "add"),
  canApprove: can(user, "doc-approval", "add"),
  canReject: can(user, "doc-approval", "del"),
  rows: state.loans.filter((loan) => loan.status === "Pending" && inScope(user, loan.branchId)).map((loan) => ({
    id: loan.id,
    branchId: loan.branchId,
    amount: loan.amount,
    label: `${loan.applicationNo} - ${customerName(state, loan.customerId)}`,
    documents: reviewDocuments(loan).map(([key, label]) => ({
      key, label,
      name: loan.documentNames?.[key] || "",
      status: loan.docs?.[key] || "Pending",
      hasAttachment: Boolean(loan.documentAttachments?.[key]),
    })),
  })),
  };
};

POSTS["doc-approval"] = (state, user, body) => {
  const loan = loanInScope(state, user, body.id);
  if (loan.status !== "Pending") throw httpError(400, "This application is not pending");
  if (body.action === "approve-loan") {
    if (user.group !== "Admin") throw httpError(403, "Only an Admin can approve a loan");
    if (Object.values(loan.docs || {}).includes("Rejected")) throw httpError(400, "Resolve rejected documents before approving the loan");
    if (!loan.docsReady) throw httpError(400, "Approve required documents before approving this loan");
    loan.status = "Approved";
    loan.approvedBy = user.id;
    loan.approvedAt = new Date().toISOString();
    return "Loan approved";
  }
  if (!["approve", "reject"].includes(body.action)) throw httpError(400, "Select a review action");
  if (body.document) {
    const document = reviewDocuments(loan).find(([key]) => key === body.document);
    if (!document) throw httpError(400, "Unknown document");
    if (!["Uploaded", "Approved", "Rejected"].includes(loan.docs?.[body.document])) throw httpError(400, "The document has not been uploaded");
    const status = body.action === "approve" ? "Approved" : "Rejected";
    loan.docs = { ...loan.docs, [body.document]: status };
    loan.docsReady = Object.hasOwn(loan.docs, "photo")
      ? reviewDocuments(loan).every(([key, , required]) => !required || loan.docs[key] === "Approved")
      : LOAN_DOCUMENTS.every(([key]) =>
      loan.docs[key] === "Approved" || (!["applicant", "guarantor"].includes(key) && (!loan.docs[key] || loan.docs[key] === "Pending")));
    notify(state, body.action === "approve" ? "approve" : "disapprove", `${document[1]} ${status.toLowerCase()} for ${loan.applicationNo}`);
    return loan.docsReady ? "Documents approved" : `${document[1]} ${status.toLowerCase()}`;
  }
  if (body.action === "reject") {
    loan.status = "Rejected";
    loan.docs = { applicant: "Rejected", coApplicant: "Rejected", guarantor: "Rejected", security: "Rejected" };
    loan.docsReady = false;
    notify(state, "disapprove", `Documents rejected for ${loan.applicationNo}`);
    return "Documents rejected";
  }
  loan.docs = { applicant: "Approved", coApplicant: "Approved", guarantor: "Approved", security: "Approved" };
  loan.docsReady = true;
  notify(state, "approve", `Documents approved for ${loan.applicationNo}`);
  return "Documents approved";
};

GETS["ledger-approval"] = (state) => ({
  kind: "rows",
  title: "Ledger Approval",
  columns: [col("no", "Voucher"), col("date", "Date"), col("branch", "Branch"), col("narration", "Narration"), col("amount", "Amount", true)],
  rows: state.vouchers.filter((row) => row.status === "Pending").map((row) => ({ id: row.id, cells: { no: row.no, date: formatDate(row.date), branch: branchName(state, row.branchId), narration: row.narration, amount: sum(row.lines, (line) => line.dr) } })),
  buttons: [{ action: "approve", label: "Approve" }, { action: "reject", label: "Reject", tone: "bad" }],
});

POSTS["ledger-approval"] = (state, user, body) => {
  const voucher = state.vouchers.find((row) => row.id === body.id && row.status === "Pending");
  if (!voucher) throw httpError(400, "Voucher not found");
  voucher.status = body.action === "reject" ? "Rejected" : "Approved";
  return body.action === "reject" ? "Voucher rejected" : "Voucher approved";
};

GETS["transfer-employee"] = (state, user) => ({
  kind: "form",
  title: "Transfer Employee",
  fields: [
    select("employeeId", "Employee", state.employees.filter((row) => row.status === "Active" && inScope(user, row.branchId)).map((row) => ({ value: row.id, label: `${row.name} (${branchName(state, row.branchId)})` })), { required: true }),
    select("branchId", "New Branch", state.branches.map((row) => ({ value: row.id, label: row.name })), { required: true }),
    date("date", "Date", { required: true }),
  ],
  values: { date: todayISO() },
  columns: [col("date", "Date"), col("name", "Employee"), col("note", "Transfer")],
  rows: state.transfers.filter((row) => row.kind === "employee").slice(-20).reverse().map((row) => ({ id: row.id, cells: { date: formatDate(row.date), name: state.employees.find((item) => item.id === row.refId)?.name || "", note: `${branchName(state, row.fromBranch)} to ${branchName(state, row.toBranch)}` } })),
  action: "save",
});

POSTS["transfer-employee"] = (state, user, body) => {
  const employee = state.employees.find((row) => row.id === body.employeeId);
  if (!employee || !inScope(user, employee.branchId)) throw httpError(400, "Employee not found");
  if (!isDate(body.date)) throw httpError(400, "Enter a valid date");
  const from = employee.branchId;
  if (from === body.branchId) throw httpError(400, "Select a different branch");
  if (!state.branches.some((row) => row.id === body.branchId)) throw httpError(400, "Select a branch");
  employee.branchId = body.branchId;
  state.transfers.push({ id: nid("t"), kind: "employee", refId: employee.id, fromBranch: from, toBranch: body.branchId, date: body.date, by: user.id, note: "" });
  return "Employee transferred";
};

GETS.attendance = (state, user, query) => {
  const date = isDate(query.date) ? query.date : todayISO();
  const branchId = chosenBranch(state, user, query.branchId) || state.branches.find((row) => inScope(user, row.id))?.id || "";
  return {
    kind: "attendance",
    title: "Attandence Master",
    date,
    branchId,
    branches: branchOptions(state, user),
    rows: state.employees.filter((row) => row.status === "Active" && row.branchId === branchId).map((row) => ({
      employeeId: row.id,
      name: row.name,
      status: state.attendance.find((item) => item.employeeId === row.id && item.date === date)?.status || "P",
    })),
  };
};

POSTS.attendance = (state, user, body) => {
  if (!isDate(body.date)) throw httpError(400, "Enter a valid date");
  const branchId = chosenBranch(state, user, body.branchId);
  for (const mark of Array.isArray(body.marks) ? body.marks : []) {
    const employee = state.employees.find((row) => row.id === mark.employeeId && row.branchId === branchId);
    if (!employee) continue;
    const status = ["P", "A", "L", "H"].includes(mark.status) ? mark.status : "P";
    const existing = state.attendance.find((row) => row.employeeId === employee.id && row.date === body.date);
    if (existing) existing.status = status;
    else state.attendance.push({ id: nid("a"), employeeId: employee.id, date: body.date, status, branchId });
  }
  return "Attendance saved";
};

GETS["salary-calculation"] = (state, user, query) => {
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(query.month || "") ? query.month : todayISO().slice(0, 7);
  const branchId = chosenBranch(state, user, query.branchId);
  return {
    kind: "salary",
    title: "Salary Calculation",
    month,
    branchId,
    branches: branchOptions(state, user),
    canCalculate: can(user, "salary-calculation", "add"),
    columns: [
      col("name", "Employee"), col("basic", "Monthly Basic", true), col("hra", "HRA", true),
      col("fixedAllowance", "Fixed Allowance", true), col("otherEarn", "Other Earnings", true),
      col("absentDed", "Absence Deduction", true), col("fixedDeduction", "Fixed Deduction", true),
      col("incomeTax", "Income Tax", true), col("otherDed", "Other Deductions", true),
      col("gross", "Gross", true), col("deduction", "Total Deductions", true), col("net", "Net Pay", true),
    ],
    rows: state.slips.filter((row) => row.month === month && (!branchId || row.branchId === branchId)).map((row) => ({
      name: state.employees.find((item) => item.id === row.employeeId)?.name || "",
      basic: row.basic, hra: row.hra, fixedAllowance: row.fixedAllowance ?? 0,
      otherEarn: row.otherEarn, absentDed: row.absentDed, fixedDeduction: row.fixedDeduction ?? 0,
      incomeTax: row.incomeTax ?? 0, otherDed: row.otherDed,
      gross: row.gross,
      deduction: row.deduction,
      net: row.net,
    })),
  };
};

POSTS["salary-calculation"] = (state, user, body) => {
  const branchId = chosenBranch(state, user, body.branchId);
  const created = runSalary(state, { month: body.month, branchId, by: user.id });
  return `Salary calculated for ${created.length} employees`;
};

GETS["change-password"] = () => ({
  kind: "form",
  title: "Change Password",
  fields: [text("oldPassword", "Current Password", { type: "password", required: true }), text("password", "New Password", { type: "password", required: true }), text("confirm", "Confirm Password", { type: "password", required: true })],
  values: {},
  action: "save",
});

POSTS["change-password"] = async (state, user, body) => {
  const row = state.users.find((item) => item.id === user.id);
  if (!(await verifyPassword(String(body.oldPassword || ""), row.passwordHash))) throw httpError(400, "Current password is incorrect");
  if (String(body.password || "").length < 6) throw httpError(400, "New password must be at least 6 characters");
  if (body.password !== body.confirm) throw httpError(400, "New password and confirm password do not match");
  row.passwordHash = await hashPassword(body.password);
  return "Password changed";
};

function formLoan(state, user, title, note, test, action) {
  return {
    kind: "form",
    title,
    note,
    fields: [select("loanId", "Loan", state.loans.filter((loan) => test(loan) && inScope(user, loan.branchId)).map(loanLabel(state)), { required: true })],
    values: {},
    action,
  };
}

function loanLabel(state) {
  return (loan) => ({
    value: loan.id,
    label: `${loan.loanNo} - ${customerName(state, loan.customerId)} [${branchName(state, loan.branchId)}]`,
  });
}

for (const slug of ["account-groups", "account-heads", "cash-receipt", "cash-payment", "bank-receipt", "bank-payment", "list-groups", "list-heads", "cash-receipt-report", "cash-payment-report", "bank-receipt-report", "bank-payment-report", "contra", "contra-report", "fund-transfer", "fund-transfer-report", "ledger-report", "profit-loss", "balance-sheet", "cash-bank-report"]) {
  GETS[slug] = (state, user, query) => voucherChecklist(state, user, slug, query, accountScreen(slug, query || {}));
}

const absent = allSlugs().filter((slug) => slug !== "dashboard" && !GETS[slug]);
if (absent.length) throw new Error(`Missing screen handlers: ${absent.join(", ")}`);

function opFor(action, body) {
  if (action === "purge-demo" || action === "restore-legacy-loan-ids" || action === "restore-imported-dates") return "edit";
  if (action === "mandate-sync" || action === "mandate-notify-status" || action === "mandate-notify-status-batch" || action === "mandate-execute-status" || action === "mandate-execute-status-batch" || action === "mandate-wrong-sends-pdf" || action === "mandate-align-legacy-sequences") return "view";
  if (["mandate-notify", "mandate-notify-batch", "mandate-execute", "mandate-execute-batch", "mandate-delete-notify", "mandate-register-external-notify", "mandate-correct-sequence", "mandate-legacy-status", "mandate-import-legacy-catalog", "apply-legacy-loan-card", "apply-legacy-loan-cards"].includes(action)) return "add";
  if (action === "revoke" || action === "mandate-revoke" || action === "approve-transfer") return "edit";
  if (["delete", "reject", "reverse"].includes(action)) return "del";
  if (action === "save" && body?.id) return "edit";
  return "add";
}

export async function bootstrap(user) {
  const state = await peekState();
  return { user: publicUser(user), menu: filterMenu(user), company: state.settings.company };
}

export async function getDashboard(user, query) {
  if (!can(user, "dashboard", "view")) throw httpError(403, "You do not have permission to view the dashboard");
  const state = await peekState();
  const scoped = branchScope(user);
  const branchId = scoped || (state.branches.some((row) => row.id === query.branchId) ? query.branchId : "");
  const date = isDate(query.date) ? query.date : todayISO();
  const part = str(query.part, 20) || "all";
  const shell = {
    part,
    branches: branchOptions(state, user),
    branchId,
    date,
    canRevokeMandate: can(user, "dashboard", "edit"),
  };
  if (part === "shell") return shell;
  if (part === "summary") return { part, dashboard: buildDashboardSummary(state, branchId, date) };
  if (part === "balances") return { part, dashboard: buildDashboardBalances(state, branchId, date) };
  if (part === "ops") return { part, dashboard: buildDashboardOps(state, date) };
  if (part === "mandates") {
    const mandateRows = state.loans
      .filter((loan) => loan.setuMandateId && inScope(user, loan.branchId) && (!branchId || loan.branchId === branchId))
      .map((loan) => ({
        id: loan.id,
        loanNo: loan.loanNo,
        name: customerName(state, loan.customerId),
        branch: branchName(state, loan.branchId),
        status: loan.mandateStatus || "Pending",
        umn: loan.mandateUmn || loan.mandateNo || "",
        mandateId: loan.setuMandateId,
        frequency: loan.mandateUpiFrequency || "",
        amount: loan.mandateMaxAmount || loan.mandateEmi || 0,
        revokePending: Boolean(loan.mandateRevokePending),
      }));
    return { part, mandateRows };
  }
  return {
    ...shell,
    dashboard: buildDashboard(state, branchId, date),
    mandateRows: state.loans
      .filter((loan) => loan.setuMandateId && inScope(user, loan.branchId) && (!branchId || loan.branchId === branchId))
      .map((loan) => ({
        id: loan.id,
        loanNo: loan.loanNo,
        name: customerName(state, loan.customerId),
        branch: branchName(state, loan.branchId),
        status: loan.mandateStatus || "Pending",
        umn: loan.mandateUmn || loan.mandateNo || "",
        mandateId: loan.setuMandateId,
        frequency: loan.mandateUpiFrequency || "",
        amount: loan.mandateMaxAmount || loan.mandateEmi || 0,
        revokePending: Boolean(loan.mandateRevokePending),
      })),
  };
}

export async function getScreen(user, slug, query = {}) {
  if (!can(user, slug, "view")) throw httpError(403, "You do not have permission to view this screen");
  const state = await peekState();
  if (String(query.view || "") === "mandate-detail") return mandateDetailScreen(state, user, query);
  const scope = branchScope(user);
  let branchId = scope || str(query.branchId, 40);
  if (!scope && branchId && !state.branches.some((row) => row.id === branchId)) branchId = "";
  const fn = GETS[slug];
  if (!fn) throw httpError(404, "This screen is not available");
  return fn(state, user, {
    ...query,
    branchId,
    q: str(query.q, 60),
    date: query.date,
    from: query.from,
    to: query.to,
    loanId: str(query.loanId, 40),
    id: str(query.id, 40),
    headId: str(query.headId, 40),
    month: str(query.month, 7),
    userId: str(query.userId, 40),
    paymentDate: query.paymentDate,
    notifyDate: query.notifyDate,
    installmentDate: query.installmentDate,
  });
}

export function postScreen(user, slug, body) {
  const action = str(body?.action, 40) || "save";
  const op = opFor(action, body);
  if (!can(user, slug, op)) throw httpError(403, "You do not have permission for this action");
  return update(async (state) => {
    if (slug !== "change-password") assertOpen(user, state.settings);
    const fn = POSTS[slug];
    if (!fn) throw httpError(404, "This action is not available");
    const result = await fn(state, user, { ...body, action });
    if (result && typeof result === "object" && !Array.isArray(result)) return { ...result, message: result.message || "Saved" };
    return { message: result || "Saved" };
  });
}
