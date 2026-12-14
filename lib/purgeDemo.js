const SEED_CUSTOMER_CODES = new Set(Array.from({ length: 12 }, (_, index) => `ND${1001 + index}`));
const SEED_LOAN_NOS = new Set(Array.from({ length: 12 }, (_, index) => `LN${1001 + index}`));
const SEED_LOAN_IDS = new Set(Array.from({ length: 12 }, (_, index) => `l${index + 1}`));
const SEED_EMPLOYEE_IDS = new Set(["e1", "e2", "e3", "e4", "e5", "e6"]);
const SEED_EMPLOYEE_CODES = new Set(["E1001", "E1002", "E1003", "E1004", "E1005", "E1006"]);

function digits(value) {
  return String(value || "").replace(/\D/g, "").replace(/^0+/, "");
}

function isDemoCustomer(row) {
  if (!row) return false;
  if (SEED_CUSTOMER_CODES.has(String(row.code || "").toUpperCase())) return true;
  if (/^c([1-9]|1[0-2])$/.test(String(row.id || ""))) return true;
  if (/^demo /i.test(String(row.guardian || ""))) return true;
  if (/^98765010\d{2}$/.test(String(row.mobile || ""))) return true;
  return false;
}

function isDemoEmployee(row) {
  if (!row) return false;
  if (SEED_EMPLOYEE_IDS.has(row.id)) return true;
  if (SEED_EMPLOYEE_CODES.has(String(row.code || "").toUpperCase())) return true;
  if (/demo address/i.test(String(row.address || ""))) return true;
  if (/^987650000\d$/.test(String(row.mobile || ""))) return true;
  return false;
}

function isDemoLoan(row, customers) {
  if (!row) return false;
  if (SEED_LOAN_IDS.has(row.id)) return true;
  if (SEED_LOAN_NOS.has(String(row.loanNo || "").toUpperCase())) return true;
  if (/demo bank/i.test(String(row.mandateBank || ""))) return true;
  if (/demo co-applicant/i.test(String(row.coName || ""))) return true;
  if (/demo guarantor/i.test(String(row.guarantor || ""))) return true;
  if (/^APP10(0[1-9]|1[0-2])$/.test(String(row.applicationNo || ""))) return true;
  const customer = (customers || []).find((item) => item.id === row.customerId);
  if (isDemoCustomer(customer) && !(row.setuMandateId && ["Running", "NPA"].includes(row.status))) return true;
  return false;
}

function isShortDuplicate(loan, loans) {
  const no = String(loan.loanNo || "");
  if (!/^LN\d{4}$/.test(no)) return false;
  const key = digits(no);
  if (!key) return false;
  return loans.some((other) => other.id !== loan.id && digits(other.loanNo) === key && String(other.loanNo).length > no.length);
}

function dropBy(list, test) {
  return (list || []).filter((row) => !test(row));
}

export function purgeDemoData(state) {
  const before = {
    customers: (state.customers || []).length,
    loans: (state.loans || []).length,
    employees: (state.employees || []).length,
    collections: (state.collections || []).length,
  };
  const demoLoanIds = new Set(
    (state.loans || [])
      .filter((loan) => isDemoLoan(loan, state.customers) || isShortDuplicate(loan, state.loans))
      .map((loan) => loan.id),
  );
  const demoCustomerIds = new Set(
    (state.customers || []).filter(isDemoCustomer).map((row) => row.id),
  );
  const demoEmployeeIds = new Set(
    (state.employees || []).filter(isDemoEmployee).map((row) => row.id),
  );

  const removedLoans = (state.loans || []).filter((loan) => demoLoanIds.has(loan.id)).map((loan) => loan.loanNo);
  const dummyVouchers = new Set(
    [
      ...(state.loans || []).filter((loan) => demoLoanIds.has(loan.id)).map((loan) => loan.voucherId),
      ...(state.collections || []).filter((row) => demoLoanIds.has(row.loanId)).map((row) => row.voucherId),
      ...(state.settlements || []).filter((row) => demoLoanIds.has(row.loanId)).map((row) => row.voucherId),
    ].filter(Boolean),
  );
  state.loans = dropBy(state.loans, (loan) => demoLoanIds.has(loan.id));
  state.installments = dropBy(state.installments, (row) => demoLoanIds.has(row.loanId));
  state.collections = dropBy(state.collections, (row) => demoLoanIds.has(row.loanId) || /dummy receipt/i.test(String(row.remarks || "")));
  state.extras = dropBy(state.extras, (row) => demoLoanIds.has(row.loanId));
  state.settlements = dropBy(state.settlements, (row) => demoLoanIds.has(row.loanId));
  state.settleRequests = dropBy(state.settleRequests, (row) => demoLoanIds.has(row.loanId));
  const liveCustomerIds = new Set((state.loans || []).map((loan) => loan.customerId));
  state.customers = dropBy(state.customers, (row) => demoCustomerIds.has(row.id) && !liveCustomerIds.has(row.id));
  state.employees = dropBy(state.employees, (row) => demoEmployeeIds.has(row.id));
  state.attendance = dropBy(state.attendance, (row) => demoEmployeeIds.has(row.employeeId));
  state.slips = dropBy(state.slips, (row) => demoEmployeeIds.has(row.employeeId));
  state.vouchers = dropBy(state.vouchers, (row) => {
    if (dummyVouchers.has(row.id)) return true;
    if (/dummy receipt|office stationery waiting|dummy books|disbursement ln10/i.test(String(row.narration || ""))) return true;
    return false;
  });
  state.notices = dropBy(state.notices, (row) => /dummy/i.test(String(row.text || "")));
  const after = {
    customers: (state.customers || []).length,
    loans: (state.loans || []).length,
    employees: (state.employees || []).length,
    collections: (state.collections || []).length,
  };
  return {
    removedLoans,
    before,
    after,
    message: `Removed dummy books: ${removedLoans.length} loans, ${before.customers - after.customers} customers, ${before.employees - after.employees} employees`,
  };
}

export function remainingDemoSummary(state) {
  return {
    demoLoans: (state.loans || []).filter((row) => isDemoLoan(row, state.customers)).map((row) => row.loanNo || row.applicationNo),
    demoCustomers: (state.customers || []).filter(isDemoCustomer).map((row) => row.code),
    demoEmployees: (state.employees || []).filter(isDemoEmployee).map((row) => row.code),
    liveLoans: (state.loans || []).length,
    liveCustomers: (state.customers || []).length,
    mandateLoans: (state.loans || []).filter((row) => row.setuMandateId).length,
  };
}
