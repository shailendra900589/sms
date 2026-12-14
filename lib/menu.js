import { can } from "./guard.js";

export const MENU = [
  { label: "Dashboard", slug: "dashboard", href: "/" },
  {
    label: "Master",
    children: [
      ["permissions", "Assign Permission"],
      ["loan-plans", "Loan Plan Master"],
      ["sms-email", "SMS/EMAIL SETTING"],
      ["company", "Company Profile"],
      ["branches", "Branch"],
      ["designations", "Designation"],
      ["loan-types", "Loan Type"],
      ["timings", "Software Timings"],
      ["back-dates", "Back Date Entries"],
      ["users", "Users"],
    ],
  },
  {
    label: "Entry",
    children: [
      ["loan-registration", "Loan Registration"],
      ["emi-collection", "EMI Collection"],
      ["loan-settlement", "Loan Settlement"],
      ["branch-settlement", "Branch Loan Settlement"],
      ["extra-amount", "Pay Extra Amount"],
      ["update-customer", "Update Customer Details"],
      ["approve-collectors", "Approve collectors"],
    ],
  },
  { label: "Disbursement", slug: "disbursement", href: "/m/disbursement" },
  {
    label: "Utilities",
    children: [
      ["delete-disbursement", "Delete Disbursement"],
      ["delete-recovery", "Delete Recovery"],
      ["delete-settlement", "Delete Settlement"],
      ["npa-transfer", "NPA Transfer"],
      ["ledger-transfer", "Disbursement Ledger Transfer"],
      ["branch-transfer", "Branch Transfer & Start_Date Update"],
    ],
  },
  {
    label: "Document Prints",
    children: [
      ["print-loan-receipt", "Loan Reciept"],
      ["print-recovery-receipt", "Loan Recovery Reciept"],
      ["print-individual-receipt", "Individual Recovery Reciept"],
      ["print-noc", "NOC Letter"],
      ["print-schedule", "Schedule Fee Doc"],
      ["print-application", "Application Form"],
      ["print-demand", "Demand Promiss"],
      ["print-guarantee", "Deed Of Guarantee"],
      ["print-pdc", "PDC Cheque Letter"],
      ["print-vernacular", "Vernacular Declaration"],
      ["print-sanction", "Sanction Letter"],
      ["print-agreement", "Loan Agreement Letter"],
    ],
  },
  { label: "Reports", slug: "reports", href: "/m/reports" },
  {
    label: "Accounts",
    children: [
      ["account-groups", "Account Group"],
      ["account-heads", "Account Head"],
      ["cash-receipt", "Cash Reciept"],
      ["cash-payment", "Cash Payment"],
      ["bank-receipt", "Bank Reciept"],
      ["bank-payment", "Bank Payment"],
      ["list-groups", "List of Account Groups"],
      ["list-heads", "List of Account Heads"],
      ["cash-receipt-report", "Cash Reciept Voucher Report"],
      ["cash-payment-report", "Cash Payment Voucher Report"],
      ["bank-receipt-report", "Bank Reciept Voucher Report"],
      ["bank-payment-report", "Bank Payment Voucher Report"],
      ["contra", "Contra Voucher"],
      ["contra-report", "Contra Voucher Report"],
      ["fund-transfer", "Branch To Branch Fund Transfer"],
      ["fund-transfer-report", "Branch To Branch Fund Transfer Report"],
      ["ledger-report", "Ledger Report"],
      ["profit-loss", "Trading & Profit And Loass"],
      ["balance-sheet", "Balance Sheet"],
      ["cash-bank-report", "Cash/Bank Balance Report"],
    ],
  },
  {
    label: "Approval",
    children: [
      ["doc-approval", "Loan & Document Approval"],
      ["ledger-approval", "Ledger Approval"],
    ],
  },
  {
    label: "HRM",
    children: [
      ["employees", "Employee Registration"],
      ["employee-report", "Employee Report"],
      ["employee-salary-report", "Employee Sallery Report"],
      ["transfer-employee", "Transfer Employee"],
      ["leave-report", "Employee Leave Report"],
      ["absent-report", "Employee Absent Report"],
      ["attendance", "Attandence Master"],
      ["salary-master", "Salary Master"],
      ["salary-report", "Salary Report"],
      ["salary-calculation", "Salary Calculation"],
      ["salary-deduction", "Salary Deduction"],
      ["employee-designation", "Employee Designation"],
    ],
  },
];

function pairs(children) {
  return children.map(([slug, label]) => ({ slug, label, href: `/m/${slug}` }));
}

export const NAV = MENU.map((item) =>
  item.href ? item : { label: item.label, children: pairs(item.children) },
);

export const REPORT_HUB = [
  {
    title: "General Reports",
    column: 0,
    links: [
      ["rpt-customer", "Customer Report"],
      ["employee-report", "Employee Report"],
      ["rpt-demand", "Collection & Demand Sheet"],
    ],
  },
  {
    title: "Disbursement Reports",
    column: 0,
    links: [
      ["rpt-disbursement", "Disbursement Report"],
    ],
  },
  {
    title: "Reports",
    column: 0,
    links: [
      ["rpt-settlement", "Settlement Report"],
      ["rpt-closed", "Closed Loan Accounts Report"],
      ["rpt-extra", "Extra Paid Amount Report"],
      ["rpt-expiry", "Loan Expiry Report"],
      ["rpt-guarantor", "Loan Grantor Report"],
    ],
  },
  {
    title: "Recovery Reports",
    column: 1,
    links: [
      ["rpt-recovery", "Recovery Collection Report"],
      ["rpt-recovery-new", "New Recovery Summary Report"],
    ],
  },
  {
    title: "Reports",
    column: 1,
    links: [
      ["rpt-loan-card", "Loan Card"],
      ["rpt-accounts", "Loan Accounts Report"],
      ["rpt-default", "Default Loan Accounts(Due Installments)"],
    ],
  },
];

export function allSlugs() {
  const slugs = [];
  for (const item of NAV) {
    if (item.slug) slugs.push(item.slug);
    for (const child of item.children || []) slugs.push(child.slug);
  }
  return slugs;
}

const seen = allSlugs();
const dup = seen.filter((slug, index) => seen.indexOf(slug) !== index);
if (dup.length) throw new Error(`Duplicate menu slugs: ${dup.join(", ")}`);

export function permissionRows() {
  const rows = [{ slug: "dashboard", label: "Dashboard", group: "Main" }];
  for (const item of NAV) {
    if (item.slug === "dashboard") continue;
    if (item.slug) rows.push({ slug: item.slug, label: item.label, group: item.label });
    for (const child of item.children || []) rows.push({ slug: child.slug, label: child.label, group: item.label });
  }
  return rows;
}

export function filterMenu(user) {
  return NAV.map((item) => {
    if (item.href) return can(user, item.slug, "view") ? item : null;
    const children = (item.children || []).filter((child) => can(user, child.slug, "view"));
    return children.length ? { label: item.label, children } : null;
  }).filter(Boolean);
}
