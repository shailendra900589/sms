import { ACCOUNT_GROUPS, ACCOUNT_HEADS, ACCOUNT_HEAD_LIST } from "./accountLegacyData.js";
import { ACCOUNT_VOUCHER_BOOKS } from "./accountVoucherBooks.js";

export const ACCOUNT_BRANCHES = [{value:"001", label:"HEAD OFFICE"}, {value:"008", label:"DEMO BRANCH"}];

const VOUCHER_ACCOUNTS = [
  "Bank", "Camera", "Cibil", "Company Audit", "Directors Remuneration", "Electricity", "Enach",
  "ESAF Bank (Demo)", "Fuel", "Fund Recived", "Furniture", "Income Tax", "Insurance",
  "Interest", "Meeting", "Other", "Room Rent", "Salary", "Software", "Sweet And Tea",
  "Union Bank (Demo)", "Water Bill", "Wifi Bill", "Yes Bank (Demo)",
].map((label, index) => ({ value: String(index + 1), label }));

const BANK_BOOKS = [
  { value: "227", label: "ESAF Bank (Demo)" },
  { value: "171", label: "Union Bank (Demo)" },
  { value: "140", label: "Yes Bank (Demo)" },
];

const CASH_BOOKS = [{ value: "101", label: "Cash" }, ...BANK_BOOKS];

const GROUP_OPTIONS = ACCOUNT_GROUPS.map((row) => ({ value: row.code, label: row.name.trim() }));

const TRANSFER_PENDING = [];

function wanted(query, key) {
  return String(query?.[key] || "").trim();
}

function legacyDay(value) {
  const slash = String(value || "").match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (slash) return `${slash[3]}-${slash[2]}-${slash[1]}`;
  const named = String(value || "").match(/^(\d{2})-([A-Za-z]{3})-(\d{4})$/);
  if (!named) return String(value || "").slice(0, 10);
  const months = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };
  return `${named[3]}-${months[named[2].toLowerCase()] || "01"}-${named[1]}`;
}

const REPORT_HEADERS = {
  "bank-receipt-report": ["SNo.", "Date", "Account Name", "Account Code", "Voucher No.", "Bank Code", "Bank Name", "Cheque Date", "Clear Date", "Narration", "Amount", "Branch"],
};

function columnIndex(headers, names) {
  const wantedNames = names.map((name) => name.toLowerCase());
  return headers.findIndex((header) => wantedNames.includes(String(header).toLowerCase()));
}

function voucherRows(slug, query) {
  const book = ACCOUNT_VOUCHER_BOOKS[slug];
  const headers = book?.headers?.length ? book.headers : (REPORT_HEADERS[slug] || []);
  if (!book || wanted(query, "searched") !== "1") return { headers, rows: [] };
  const from = wanted(query, "from") || "2026-12-08";
  const to = wanted(query, "to") || from;
  const branch = ACCOUNT_BRANCHES.find((row) => row.value === wanted(query, "branch"))?.label || "";
  const party = wanted(query, "party");
  const cashier = wanted(query, "cashier");
  const bank = wanted(query, "bank");
  const bankLabel = BANK_BOOKS.find((row) => row.value === bank)?.label || "";
  const dateAt = columnIndex(headers, ["Date"]);
  const branchAt = columnIndex(headers, ["Branch", "From Branch"]);
  const partyAt = columnIndex(headers, ["Account Name", "A/C Name & A/C Code"]);
  const cashierAt = columnIndex(headers, ["Cashier"]);
  const bankAt = columnIndex(headers, ["Bank Name"]);
  const rows = book.rows.filter((cells) => {
    const day = dateAt >= 0 ? legacyDay(cells[dateAt]) : "";
    if (from && day && day < from) return false;
    if (to && day && day > to) return false;
    if (branch && branchAt >= 0 && !String(cells[branchAt] || "").toUpperCase().includes(branch)) return false;
    if (party && party !== "All" && partyAt >= 0 && !String(cells[partyAt] || "").toUpperCase().includes(party.toUpperCase())) return false;
    if (cashier && cashier !== "All" && cashierAt >= 0 && String(cells[cashierAt] || "") !== cashier) return false;
    if (bank && bank !== "All" && bankAt >= 0 && bankLabel && !String(cells[bankAt] || "").toUpperCase().includes(bankLabel.toUpperCase())) return false;
    return true;
  }).map((cells, index) => cells.map((cell, cellIndex) => (cellIndex === 0 ? String(index + 1) : cell)));
  return { headers, rows };
}

function sheet(title, panel, filters, columns, rows) {
  return { kind: "account", layout: "sheet", title, panel, filters, columns, rows };
}

export function accountScreen(slug, query = {}) {
  if (slug === "account-groups") {
    return {
      kind: "account",
      layout: "group",
      title: "Account Group Details",
      records: ACCOUNT_GROUPS,
      closes: ["Balance Sheet", "P/L Account", "Trading Account", "Manuf. Account"],
    };
  }
  if (slug === "account-heads") {
    return {
      kind: "account",
      layout: "head",
      title: "Account Head Details",
      records: ACCOUNT_HEADS,
      branches: ACCOUNT_BRANCHES,
      groups: GROUP_OPTIONS,
    };
  }
  if (slug === "cash-receipt" || slug === "cash-payment") {
    return {
      kind: "account",
      layout: "voucher",
      title: slug === "cash-receipt" ? "Cash Reciept Voucher Details" : "Cash Payment Voucher Details",
      todayTitle: slug === "cash-receipt" ? "Today's Reciepts" : "Today's Payments",
      branches: ACCOUNT_BRANCHES,
      accounts: VOUCHER_ACCOUNTS,
      balance: slug === "cash-receipt" ? "2460260.27" : "",
      note: "Note:- From Where you want to credit",
    };
  }
  if (slug === "bank-receipt" || slug === "bank-payment") {
    return {
      kind: "account",
      layout: "bank",
      title: slug === "bank-receipt" ? "Bank Reciept Voucher Details" : "Bank Payment Voucher Details",
      todayTitle: slug === "bank-receipt" ? "Today's Bank Receipts" : "Today's Bank Payment",
      branches: ACCOUNT_BRANCHES,
      banks: BANK_BOOKS,
      accounts: VOUCHER_ACCOUNTS,
      balance: "",
      note: "Note:- From Where you want to credit",
    };
  }
  if (slug === "contra") {
    return {
      kind: "account",
      layout: "contra",
      title: "Contra Voucher Details",
      todayTitle: "Today's Contra Voucher",
      branches: ACCOUNT_BRANCHES,
      accounts: CASH_BOOKS,
    };
  }
  if (slug === "fund-transfer") {
    return {
      kind: "account",
      layout: "transfer",
      title: "Branch To Branch Transfer Voucher Details",
      branches: ACCOUNT_BRANCHES,
      accounts: CASH_BOOKS,
      pending: TRANSFER_PENDING,
    };
  }
  if (slug === "list-groups") {
    return sheet("List of Account Groups", "Account Group Details", [], [
      { key: "code", label: "Group Code" },
      { key: "name", label: "Group Name" },
      { key: "closes", label: "Closes To" },
      { key: "personal", label: "Personal Accounts Group" },
    ], ACCOUNT_GROUPS.map((row) => ({
      code: row.code,
      name: row.name,
      closes: row.closes,
      personal: row.personal ? "Yes" : "",
    })));
  }
  if (slug === "list-heads") {
    const branch = wanted(query, "branch") || "001";
    const group = wanted(query, "group");
    const rows = wanted(query, "searched") === "1"
      ? ACCOUNT_HEAD_LIST.filter((row) => row.branch === branch && (!group || group === "All" || row.groupCode === group))
      : [];
    return {
      ...sheet("Account Head Report", "Account Head Report", ["group", "branch"], [
        { key: "sno", label: "SNo." },
        { key: "name", label: "Account Name" },
        { key: "group", label: "Group Name" },
        { key: "groupCode", label: "Group Code" },
      ], rows.map((row, index) => ({ sno: String(index + 1), name: row.name, group: row.group, groupCode: row.groupCode }))),
      groups: [{ value: "All", label: "All" }, ...GROUP_OPTIONS],
      branches: ACCOUNT_BRANCHES,
      branch,
      group: group || "All",
    };
  }
  if (["cash-receipt-report", "cash-payment-report", "bank-receipt-report", "contra-report", "fund-transfer-report"].includes(slug)) {
    const titles = {
      "cash-receipt-report": "Cash Reciept Check Report",
      "cash-payment-report": "Cash Payment Check Report",
      "bank-receipt-report": "Bank Reciept Check Report",
      "contra-report": "Contra Voucher Check Report",
      "fund-transfer-report": "Branch To Branch Voucher Check Report",
    };
    const parsed = voucherRows(slug, query);
    return {
      kind: "account",
      layout: "checklist",
      title: titles[slug],
      panel: titles[slug],
      bank: slug.startsWith("bank"),
      user: slug === "cash-receipt-report" || slug === "cash-payment-report" || slug === "bank-receipt-report" || slug === "contra-report",
      branches: [{ value: "Select", label: "Select" }, ...ACCOUNT_BRANCHES],
      parties: [{ value: "All", label: "All" }, ...VOUCHER_ACCOUNTS],
      headers: parsed.headers,
      rows: parsed.rows,
      from: wanted(query, "from") || "2026-12-08",
      to: wanted(query, "to") || "2026-12-08",
    };
  }
  if (slug === "bank-payment-report") {
    const parsed = voucherRows(slug, query);
    return {
      kind: "account",
      layout: "checklist",
      title: "Bank Payment Check Report",
      panel: "Bank Payment Check Report",
      bank: true,
      user: true,
      branches: [{ value: "Select", label: "Select" }, ...ACCOUNT_BRANCHES],
      parties: [{ value: "All", label: "All" }, ...VOUCHER_ACCOUNTS],
      banks: [{ value: "All", label: "All" }, ...BANK_BOOKS],
      headers: parsed.headers,
      rows: parsed.rows,
      from: wanted(query, "from") || "2026-12-08",
      to: wanted(query, "to") || "2026-12-08",
    };
  }
  if (slug === "ledger-report") {
    return {
      kind: "account",
      layout: "ledger",
      title: "Branch wise A/C Ledger",
      branches: [{ value: "Select", label: "Select" }, ...ACCOUNT_BRANCHES],
      groups: [{ value: "All", label: "All" }, ...GROUP_OPTIONS],
      parties: [{ value: "All", label: "All" }, ...VOUCHER_ACCOUNTS],
      from: wanted(query, "from") || "2026-12-08",
      to: wanted(query, "to") || "2026-12-08",
    };
  }
  if (slug === "profit-loss") {
    return {
      kind: "account",
      layout: "statement",
      title: "Branch wise Profit And Loss A/C",
      branches: [{ value: "All", label: "All" }, ...ACCOUNT_BRANCHES],
      from: wanted(query, "from") || "2026-12-08",
      to: wanted(query, "to") || "2026-12-08",
    };
  }
  if (slug === "balance-sheet") {
    return {
      kind: "account",
      layout: "statement",
      title: "Balance Sheet",
      branches: [{ value: "Select", label: "Select" }, ...ACCOUNT_BRANCHES],
      from: wanted(query, "from") || "2026-12-08",
      to: wanted(query, "to") || "2026-12-08",
      print: true,
    };
  }
  if (slug === "cash-bank-report") {
    const branch = wanted(query, "branch") || "001";
    const account = wanted(query, "account") || "101";
    const from = wanted(query, "from") || "2026-12-08";
    const to = wanted(query, "to") || "2026-12-08";
    const same = branch === "001" && account === "101" && from === "2026-12-08" && to === "2026-12-08";
    return {
      kind: "account",
      layout: "cashbank",
      title: "Reciept and Payment Report",
      panel: "Reciept and Payment Report",
      section: "Today's Receipts",
      branches: ACCOUNT_BRANCHES,
      accounts: CASH_BOOKS,
      branch,
      account,
      from,
      to,
      receipts: same ? [[".Opening Balance", "4376377.23"], ["", ""], ["Total Receipt", "4376377.23"], ["Total", "4376377.23"]] : [[".Opening Balance", ""], ["", ""], ["Total Receipt", ""], ["Total", ""]],
      payments: same ? [["", ""], ["Total Payment", "0.00"], ["Closing Balance", "4376377.23"], ["Total", "4376377.23"]] : [["", ""], ["Total Payment", ""], ["Closing Balance", ""], ["Total", ""]],
    };
  }
  return { kind: "account", layout: "sheet", title: slug, columns: [], rows: [] };
}
