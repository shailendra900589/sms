import { blankState } from "./shape.js";
import { disburseLoan, postVoucher, recordCollection } from "./finance.js";

export function buildSeed({ adminHash, staffHash }) {
  const state = blankState();
  state.settings.company = {
    name: "Super Bond Micro Services Foundation",
    address: "Demo Office", web: "", phone: "",
  };
  state.settings.timings = { timeIn: "09:00", timeOut: "19:00", active: false };
  state.settings.sms = {
    events: {
      newMember: true,
      newEmployee: true,
      approve: true,
      disapprove: true,
      disbursement: true,
      recovery: true,
      settlement: true,
      mandateSetup: false,
      mandatePreDebit: false,
    },
    emails: [],
  };

  state.branches = [
    branch("b1", "001", "HEAD OFFICE", 800000, 50000, 0),
    branch("b2", "008", "DEMO BRANCH", 350000, 40000, 400000),
  ];

  state.designations = [
    { id: "d1", rank: 1, name: "Director" },
    { id: "d2", rank: 2, name: "Manager" },
    { id: "d3", rank: 3, name: "Accountant" },
    { id: "d4", rank: 4, name: "Branch Manager" },
    { id: "d5", rank: 5, name: "Collection Officer" },
    { id: "d6", rank: 6, name: "Office Assistant" },
  ];

  state.loanTypes = [
    { id: "lt1", name: "BUSINESS" },
  ];

  state.plans = [
    plan("p1", "lt1", "BUSINESS", "Reducing", 10000, 500000, 22, 2, 1, 18, 500, 200, 1, 2, 290, 390, 3, 4),
  ];

  state.users = [
    {
      id: "u1",
      username: "Admin",
      passwordHash: adminHash,
      group: "Admin",
      branchId: "b1",
      active: true,
      rights: { read: true, add: true, update: true, remove: true },
      modules: {},
      loanTypeIds: ["lt1"],
    },
    {
      id: "u2",
      username: "collector",
      passwordHash: staffHash,
      group: "Staff",
      branchId: "b2",
      active: true,
      rights: { read: true, add: true, update: false, remove: false },
      modules: {
        dashboard: flag(true, false, false, false),
        "emi-collection": flag(true, true, false, false),
        "loan-registration": flag(true, false, false, false),
        reports: flag(true, false, false, false),
        "print-individual-receipt": flag(true, false, false, false),
      },
      loanTypeIds: ["lt1"],
    },
  ];
  state.backDates = [
    { id: "bd1", userId: "u1", enabled: true, days: 30 },
    { id: "bd2", userId: "u2", enabled: false, days: 0 },
  ];

  state.groups = [
    { id: "g1", code: "100", name: "Assets", under: "Balance Sheet", nature: "Asset" },
    { id: "g2", code: "200", name: "Liabilities", under: "Balance Sheet", nature: "Liability" },
    { id: "g3", code: "300", name: "Income", under: "Profit & Loss", nature: "Income" },
    { id: "g4", code: "400", name: "Expenses", under: "Profit & Loss", nature: "Expense" },
  ];

  state.heads = [
    head("hCash", "CASH", "Cash in Hand", "g1", "Cash", "Cash", true),
    head("hBank", "YES", "Yes Bank", "g1", "Bank", "Bank", true),
    head("hUnion", "UNION", "Union Bank", "g1", "Bank", "Bank", true),
    head("hEsaf", "ESAF", "Esaf Bank", "g1", "Bank", "Bank", true),
    head("hPort", "PORT", "Loan Portfolio", "g1", "Asset", "", true),
    head("hAdv", "ADV", "Advance From Customers", "g2", "Liability", "", true),
    head("hGst", "GST", "GST Payable", "g2", "Liability", "", true),
    head("hCap", "CAP", "Capital", "g2", "Liability", "", true),
    head("hInt", "INT", "Interest Income", "g3", "Income", "", true),
    head("hFee", "FEE", "Fee Income", "g3", "Income", "", true),
    head("hLate", "LATE", "Late Fee Income", "g3", "Income", "", true),
    head("hFore", "FORE", "Foreclosure Income", "g3", "Income", "", true),
    head("hBounce", "BNC", "Bounce Charges Income", "g3", "Income", "", true),
    head("hSal", "SAL", "Salary Expense", "g4", "Expense", "", true),
    head("hExp", "EXP", "Office Expense", "g4", "Expense", "", true),
  ];

  state.employees = [
    employee("e1", "E1001", "Demo Collector", "b2", "d5", "9876500001", 16000, true, true),
  ];

  state.salaryHeads = [
    { id: "sh1", name: "Special Allowance", type: "Earning", amount: 500 },
    { id: "sh2", name: "Provident Fund", type: "Deduction", amount: 1000 },
  ];

  state.customers = [
    customer("c1", "SB1001", "b2", "Demo Member 01", "9876501001"),
    customer("c2", "SB1002", "b2", "Demo Member 02", "9876501002"),
    customer("c3", "SB1003", "b2", "Demo Member 03", "9876501003"),
  ];

  const p1 = state.plans[0];
  const loans = [
    loan("l1", "c1", "b2", "e1", p1, 80000, 12, "2026-06-26", "Business", "Center 1"),
    loan("l2", "c2", "b2", "e1", p1, 40000, 12, "2026-11-22", "Business", "Center 1", "Approved"),
    loan("l3", "c3", "b2", "e1", p1, 55000, 12, "2026-11-21", "Business", "Center 1", "Pending"),
  ];
  state.loans = loans;

  for (const row of state.branches) {
    postVoucher(state, {
      type: "OP",
      date: "2026-04-01",
      branchId: row.id,
      narration: `Opening ${row.name}`,
      by: "u1",
      lines: (() => {
        const yes = Math.round(row.openingBank * 46) / 100;
        const union = Math.round(row.openingBank * 32) / 100;
        const esaf = Math.round((row.openingBank - yes - union) * 100) / 100;
        return [
          { headId: "hBank", dr: yes, cr: 0, branchId: row.id },
          { headId: "hUnion", dr: union, cr: 0, branchId: row.id },
          { headId: "hEsaf", dr: esaf, cr: 0, branchId: row.id },
          { headId: "hCash", dr: row.openingCash, cr: 0, branchId: row.id },
          { headId: "hCap", dr: 0, cr: roundSum(row.openingBank, row.openingCash), branchId: row.id },
        ];
      })(),
    });
  }

  for (const id of ["l1"]) {
    const row = state.loans.find((item) => item.id === id);
    disburseLoan(state, id, { date: row.createdOn, startDate: row.createdOn, headId: "hBank", mode: "Bank", by: "u1" });
  }

  pay(state, "l1", 2);

  postVoucher(state, {
    type: "CP",
    date: "2026-11-25",
    branchId: "b1",
    narration: "Office stationery waiting for approval",
    by: "u2",
    status: "Pending",
    lines: [
      { headId: "hExp", dr: 750, cr: 0, branchId: "b1" },
      { headId: "hCash", dr: 0, cr: 750, branchId: "b1" },
    ],
  });

  state.notices = [{ id: "n1", at: "2026-11-26T05:00:00.000Z", event: "info", text: "Dummy books are ready" }];
  return state;
}

function pay(state, loanId, count) {
  const rows = state.installments.filter((row) => row.loanId === loanId).sort((a, b) => a.n - b.n);
  for (let index = 0; index < count; index += 1) {
    const inst = rows[index];
    recordCollection(state, {
      loanId,
      amount: inst.total,
      date: inst.dueDate,
      mode: "Bank",
      headId: "hBank",
      bounce: 0,
      remarks: "Dummy receipt",
      by: "u1",
    });
  }
}

function branch(id, code, name, openingBank, openingCash, target) {
  return { id, code, name, address: `${name}, Uttar Pradesh`, centers: "Center 1, Center 2", target, openingBank, openingCash };
}

function plan(id, loanTypeId, name, interestMethod, minAmount, maxAmount, annualRate, processingPct, documentPct, gstPct, legal, insurance, collectionPct, latePct, lateUnder, lateOver, graceDays, foreclosePct) {
  return { id, loanTypeId, name, interestMethod, minAmount, maxAmount, annualRate, processingPct, documentPct, gstPct, legal, insurance, collectionPct, latePct, lateUnder, lateOver, graceDays, foreclosePct };
}

function flag(view, add, edit, del) {
  return { view, add, edit, del };
}

function head(id, code, name, groupId, nature, book, system) {
  return { id, code, name, groupId, nature, book, system, opening: 0, branchId: "", person: "", mobile: "", address: "", city: "", pin: "", pan: "", tin: "", creditDays: 0, creditLimit: 0 };
}

function employee(id, code, name, branchId, designationId, mobile, basic, collector, collectorApproved) {
  return {
    id, code, name, branchId, designationId, mobile, basic, hra: 2000, collector, collectorApproved,
    father: "", gender: "Female", dob: "1994-01-15", address: "Demo address", doj: "2024-04-01", bankAccount: `DEMO${code}`, status: "Active",
    introducerName: "Super Bond Micro Services Foundation", introducerCode: "09999999",
  };
}

function customer(id, code, branchId, name, mobile) {
  return {
    id, code, branchId, name, mobile, center: "Center 1", guardian: "Demo Guardian", gender: "Female", dob: "1992-05-10",
    address: "Demo address", city: "Gorakhpur", pin: "273001", aadhaarLast4: "1234", pan: "", occupation: "Business", income: 25000,
    nominee: "Demo Nominee", nomineeRelation: "Spouse", createdOn: "2026-04-01",
  };
}

function docs(applicant, coApplicant, guarantor, security) {
  return { applicant, coApplicant, guarantor, security };
}

function loan(id, customerId, branchId, employeeId, source, amount, tenure, createdOn, purpose, center, status = "Approved") {
  const ready = status !== "Pending";
  return {
    id,
    customerId,
    branchId,
    employeeId,
    center,
    purpose,
    amount,
    tenure,
    createdOn,
    applicationNo: `APP${1000 + Number(id.slice(1))}`,
    loanNo: `LN${1000 + Number(id.slice(1))}`,
    status,
    rate: source.annualRate,
    method: source.interestMethod,
    planId: source.id,
    planName: source.name,
    loanTypeId: source.loanTypeId,
    processingPct: source.processingPct,
    gstPct: source.gstPct,
    documentPct: source.documentPct,
    legal: source.legal,
    insurance: source.insurance,
    collectionPct: source.collectionPct,
    graceDays: source.graceDays,
    latePct: source.latePct,
    lateUnder: source.lateUnder,
    lateOver: source.lateOver,
    foreclosePct: source.foreclosePct,
    docs: docs(ready ? "Approved" : "Pending", ready ? "Approved" : "Pending", ready ? "Approved" : "Pending", ready ? "Approved" : "Pending"),
    docsReady: ready,
    advance: 0,
    fee: null,
    net: 0,
    voucherId: "",
    disburseDate: "",
    disburseHeadId: "",
    startDate: createdOn,
    mandateNo: "",
    mandateBank: "",
    mandateStatus: "",
    coName: "Demo Co-applicant",
    coMobile: "9876501999",
    guarantor: "Demo Guarantor",
    guarantorMobile: "9876501888",
    remarks: "",
  };
}

function roundSum(a, b) {
  return Math.round((a + b) * 100) / 100;
}
