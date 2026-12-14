const item = (id, label, children) => (children ? { id, label, children } : { id, label });

export const ADMIN_TREE = [
  item("dashboard", "DASHBOARD"),
  item("master", "MASTER", [
    item("company", "Company Profile"),
    item("branches", "Branch"),
    item("allot-collector", "AllotLoanToCollector"),
    item("designations", "Designation"),
    item("loan-types", "Loan Type"),
    item("timings", "Software Timings"),
    item("back-dates", "Back Date Entries"),
    item("users", "Users"),
    item("fees-master", "Fees Master"),
    item("miscellaneous", "Miscelleneous"),
    item("permissions", "Assign Permission"),
    item("loan-plans", "Loan Plan Master"),
    item("sms-email", "SMS/EMAIL SETTING"),
    item("add-loan-emi", "Add Loan EMI"),
    item("add-plan-charge", "Add Plan Charge"),
    item("add-center", "Add Center"),
  ]),
  item("entry", "ENTRY", [
    item("loan-registration", "Loan Registration"),
    item("employees", "Employee Registration"),
    item("emi-collection", "EMI Collection"),
    item("mandate-predebit-notify", "Subscription Predebit Notification"),
    item("mandate-emi-debit", "Execute Payment"),
    item("approve-collection-app", "ApproveCollection_App"),
    item("new-loan-member", "New Loan For Registered Mem."),
    item("loan-settlement", "Loan Settlement"),
    item("upload-documents", "Upload Documents"),
    item("extra-amount", "Pay Extra Amount"),
    item("update-customer", "Update Customer Details"),
    item("dealer-master", "Dealer Master"),
    item("customer-bank", "Customer Bank/Vehicle Update"),
    item("recovery-cheque", "Recovery Cheque Status"),
    item("customer-registration", "Customer Registration"),
    item("approve-collectors", "Approve collectors"),
    item("fixed-registration", "Fixed Loan Registration"),
    item("fixed-collection", "Fixed Loan EMI Collection"),
    item("branch-settlement", "Branch Loan Settlement"),
    item("subscription-create", "Subscription Create"),
    item("subscription-notify", "Subscription Predebit Notification"),
    item("subscription-execute", "Subscription Predebit Execution"),
    item("subscription-retry", "Subscription Retry Predebit Execution"),
  ]),
  item("disbursement", "DISBURSMENT", [
    item("disbursement-entry", "Disbursement"),
    item("disbursement-request", "Disbursement Request"),
  ]),
  item("utilities", "UTILITIES", [
    item("delete-disbursement", "Delete Disbursement"),
    item("delete-recovery", "Delete Recovery"),
    item("delete-settlement", "Delete Settlement"),
    item("npa-transfer", "NPA Transfer"),
    item("ledger-transfer", "Disbursement Ledger Transfer"),
    item("branch-transfer", "Branch Transfer & Start_Date Update"),
  ]),
  item("prints", "DOCUMENT PRINTS", [
    item("print-loan-receipt", "Loan Reciept"),
    item("print-recovery-receipt", "Loan Recovery Reciept"),
    item("print-individual-receipt", "Individual Recovery Reciept"),
    item("print-noc", "NOC Letter"),
    item("print-schedule", "Schedule Fee Doc"),
    item("print-application", "Application Form"),
    item("print-demand", "Demand Promiss"),
    item("print-guarantee", "Deed Of Guarantee"),
    item("print-pdc", "PDC Cheque Letter"),
    item("print-vernacular", "Vernacular Declaration"),
    item("print-sanction", "Sanction Letter"),
    item("print-agreement", "Loan Agreement Letter"),
  ]),
  item("reports", "REPORTS"),
  item("accounts", "ACCOUNTS", [
    item("account-groups", "Account Group"),
    item("account-heads", "Account Head"),
    item("cash-receipt", "Cash Reciept"),
    item("cash-payment", "Cash Payment"),
    item("bank-receipt", "Bank Reciept"),
    item("bank-payment", "Bank Payment"),
    item("journal", "Journal Voucher"),
    item("list-groups", "List of Account Groups"),
    item("list-heads", "List of Account Heads"),
    item("cash-receipt-report", "Cash Reciept Voucher Report"),
    item("cash-payment-report", "Cash Payment Voucher Report"),
    item("bank-receipt-report", "Bank Reciept Voucher Report"),
    item("bank-payment-report", "Bank Payment Voucher Report"),
    item("journal-report", "Journal Voucher Report"),
    item("rp-report", "R/P Report"),
    item("contra", "Contra Voucher"),
    item("contra-report", "Contra Voucher Report"),
    item("fund-transfer", "Branch To Branch Fund Transfer"),
    item("fund-transfer-report", "Branch To Branch Fund Transfer Report"),
    item("ho-transfer", "Branch To Head Office Fund Transfer"),
    item("ledger-report", "Ledger Report"),
    item("profit-loss", "Trading & Profit And Loass"),
    item("trial-balance", "Trail Balance"),
    item("balance-sheet", "Balance Sheet"),
    item("cash-bank-report", "Cash/Bank Balance Report"),
  ]),
  item("approval", "APPROVAL", [
    item("pending-applications", "Pending Applications"),
    item("doc-approval", "Upload Documents Approval"),
    item("ledger-approval", "Ledger Approval"),
    item("customer-approval-basic", "Customer Approval"),
  ]),
  item("hrm", "HRM", [
    item("hrm-employees", "Employee Registration"),
    item("employee-report", "Employee Report"),
    item("employee-salary-report", "Employee Sallery Report"),
    item("transfer-employee", "Transfer Employee"),
    item("leave-report", "Employee Leave Report"),
    item("absent-report", "Employee Absent Report"),
    item("attendance", "Attandence Master"),
    item("salary-master", "Salary Master"),
    item("salary-report", "Salary Report"),
    item("salary-calculation", "Salary Calculation"),
    item("salary-deduction", "Salary Deduction"),
    item("employee-designation", "Employee Designation"),
  ]),
];

export const USER_TREE = [
  item("dashboard", "DASHBOARD"),
  item("entry", "ENTRY", [
    item("loan-registration", "Loan Registration"),
    item("branch-emi", "Branch EMI Collection"),
    item("approve-collection-app", "ApproveCollection_App"),
    item("new-loan-member", "New Loan For Registered Mem."),
    item("loan-settlement", "Loan Settlement"),
    item("upload-documents", "Upload Documents"),
    item("extra-amount", "Pay Extra Amount"),
    item("update-customer", "Update Customer Details"),
    item("dealer-master", "Dealer Master"),
    item("customer-bank", "Customer Bank/Vehicle Update"),
    item("recovery-cheque", "Recovery Cheque Status"),
    item("customer-registration", "Customer Registration"),
    item("approve-collectors", "Approve collectors"),
    item("fixed-registration", "Fixed Loan Registration"),
    item("fixed-collection", "Fixed Loan EMI Collection"),
    item("branch-settlement", "Branch Loan Settlement"),
    item("subscription-create", "Subscription Create"),
    item("subscription-notify", "Subscription Predebit Notification"),
    item("subscription-execute", "Subscription Predebit Execution"),
    item("subscription-retry", "Subscription Retry Predebit Execution"),
  ]),
  item("prints", "DOCUMENT PRINTS", ADMIN_TREE.find((row) => row.id === "prints").children),
  item("reports", "REPORTS"),
  item("accounts", "ACCOUNTS", ADMIN_TREE.find((row) => row.id === "accounts").children),
  item("approval", "APPROVAL", ADMIN_TREE.find((row) => row.id === "approval").children),
];

export const PERMISSION_ROLES = [
  { value: "administrator", label: "Administrator" },
  { value: "customer", label: "Customer" },
  { value: "user", label: "User" },
];

export const OPERATORS = {
  administrator: [
    { id: "superadmin", label: "SUPERADMIN" },
    { id: "admin", label: "ADMIN" },
  ],
  user: [
    { id: "ndmfdeo", label: "NDMFDEO" },
    { id: "ndmfcc", label: "NDMFCC" },
    { id: "ndmfson", label: "NDMFSON" },
    { id: "headoffice", label: "HEADOFFICE" },
    { id: "ndptwl", label: "NDPTWL" },
  ],
  customer: [],
};

const SUPER_OFF = new Set([
  "fees-master", "add-loan-emi", "add-plan-charge", "add-center",
  "approve-collection-app", "new-loan-member", "upload-documents", "dealer-master",
  "customer-bank", "recovery-cheque", "customer-registration", "fixed-registration",
  "fixed-collection", "branch-settlement", "disbursement-request", "journal",
  "journal-report", "rp-report", "ho-transfer", "trial-balance",
  "pending-applications", "customer-approval-basic",
]);

const ADMIN_OFF = new Set([
  "allot-collector", "fees-master", "miscellaneous", "add-loan-emi", "add-plan-charge", "add-center",
  "approve-collection-app", "new-loan-member", "upload-documents", "dealer-master",
  "customer-bank", "recovery-cheque", "customer-registration", "fixed-registration",
  "fixed-collection", "subscription-create", "subscription-notify", "subscription-execute",
  "subscription-retry", "disbursement-request", "rp-report", "trial-balance", "balance-sheet",
  "pending-applications", "customer-approval-basic",
]);

const USER_ON = new Set([
  "dashboard", "entry", "loan-registration", "branch-emi", "extra-amount", "update-customer",
  "branch-settlement", "subscription-create", "prints", "print-loan-receipt", "print-recovery-receipt",
  "print-individual-receipt", "print-sanction", "reports", "accounts", "cash-receipt", "cash-payment",
  "bank-payment", "ho-transfer", "approval",
]);

function idsOf(tree) {
  const ids = [];
  for (const node of tree) {
    ids.push(node.id);
    if (node.children) ids.push(...idsOf(node.children));
  }
  return ids;
}

export function treeFor(role) {
  if (role === "administrator") return ADMIN_TREE;
  if (role === "user" || role === "customer") return USER_TREE;
  return [];
}

export function operatorIds() {
  return ["customer", ...OPERATORS.administrator.map((row) => row.id), ...OPERATORS.user.map((row) => row.id)];
}

export function defaultChecks(operator) {
  if (operator === "superadmin") return idsOf(ADMIN_TREE).filter((id) => !SUPER_OFF.has(id));
  if (operator === "admin") return idsOf(ADMIN_TREE).filter((id) => !ADMIN_OFF.has(id));
  if (operatorIds().includes(operator)) return [...USER_ON];
  return [];
}

export function knownOperator(id) {
  return operatorIds().includes(id);
}

export function allNodeIds() {
  return [...new Set([...idsOf(ADMIN_TREE), ...idsOf(USER_TREE)])];
}
