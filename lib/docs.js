import { loanSnapshot, receiptParts } from "./loanReporting.js";
import { buildApplicationForm } from "./applicationFormDoc.js";
import { formatDate, formatMoney } from "./format.js";
import { feeBreakup } from "./finance.js";
import { httpError } from "./guard.js";

const TITLES = {
  "print-loan-receipt": "Loan Receipt",
  "print-recovery-receipt": "Loan Recovery Receipt",
  "print-individual-receipt": "Individual Recovery Receipt",
  "print-noc": "No Dues Certificate",
  "print-schedule": "Schedule of Fees",
  "print-application": "Application Form",
  "print-demand": "Demand Promissory Note",
  "print-guarantee": "Deed of Guarantee",
  "print-pdc": "PDC Cheque Letter",
  "print-vernacular": "Vernacular Declaration",
  "print-sanction": "Sanction Letter",
  "print-agreement": "Loan Agreement",
};

export function printTitle(slug) {
  return TITLES[slug] || "Document";
}

export function printOptions(state, slug, userBranch) {
  if (slug === "print-individual-receipt" || slug === "print-recovery-receipt") {
    return state.collections
      .filter((row) => !userBranch || row.branchId === userBranch)
      .slice()
      .reverse()
      .map((row) => {
        const loan = state.loans.find((item) => item.id === row.loanId);
        const customer = state.customers.find((item) => item.id === loan?.customerId);
        return { branchId: row.branchId, customerId: customer?.id, customerLabel: customer ? `${customer.code} - ${customer.name}` : "", value: slug === "print-recovery-receipt" ? loan?.id : row.id, label: `${formatDate(row.date)} · ${loan?.loanNo || ""} · ${customer?.name || ""} · ${formatMoney(row.amount)}` };
      })
      .filter((row, index, list) => row.value && list.findIndex((item) => item.value === row.value) === index);
  }
  return state.loans
    .filter((loan) => (!userBranch || loan.branchId === userBranch) && (slug !== "print-noc" || loan.status === "Closed"))
    .map((loan) => {
      const customer = state.customers.find((row) => row.id === loan.customerId);
      return {
        value: loan.id,
        branchId: loan.branchId,
        customerId: loan.customerId,
        customerLabel: customer ? `${customer.code} - ${customer.name}` : "",
        label: `${loan.applicationNo || loan.loanNo} / ${loan.loanNo} - ${customer?.name || ""}`,
      };
    });
}

export function buildDoc(state, slug, id) {
  if (!id) return null;
  if (slug === "print-individual-receipt") return receipt(state, id);
  const loan = state.loans.find((row) => row.id === id);
  if (!loan) throw httpError(400, "Record not found");
  const pack = context(state, loan);
  if (slug === "print-loan-receipt") return loanReceipt(state, pack);
  if (slug === "print-recovery-receipt") return recoveryList(state, pack);
  if (slug === "print-noc") return noc(state, pack);
  if (slug === "print-schedule") return fees(state, pack);
  if (slug === "print-application") return application(state, pack);
  if (slug === "print-demand") return note(state, pack, "Demand Promissory Note", `${pack.customer.name} promises to pay ${state.settings.company.name} the loan of ${formatMoney(loan.amount)} in ${loan.tenure} monthly installments, with interest as per the sanctioned plan.`);
  if (slug === "print-guarantee") return note(state, pack, "Deed of Guarantee", `${pack.loan.guarantor || "The guarantor"} guarantees repayment of loan ${loan.loanNo} if the borrower does not pay on the due dates.`);
  if (slug === "print-pdc") return note(state, pack, "PDC Cheque Letter", `Cheques / mandate ${loan.mandateNo || "-"} drawn on ${loan.mandateBank || "-"} may be used only against dues of loan ${loan.loanNo}. Status: ${loan.mandateStatus || "Not given"}.`);
  if (slug === "print-vernacular") return note(state, pack, "Vernacular Declaration", "The borrower confirms that the loan terms were explained in a language they understand before signing.");
  if (slug === "print-sanction") return sanction(state, pack);
  if (slug === "print-agreement") return agreement(state, pack);
  throw httpError(404, "Document not found");
}

function context(state, loan) {
  const customer = state.customers.find((row) => row.id === loan.customerId) || {};
  const branch = state.branches.find((row) => row.id === loan.branchId) || {};
  return { loan, customer, branch, company: state.settings.company };
}

function shell(company, title, meta, paragraphs = [], tables = []) {
  return { title, company: company.name, address: company.address, web: company.web, meta, paragraphs, tables };
}

function people(pack) {
  return [
    ["Loan No", pack.loan.loanNo],
    ["Application", pack.loan.applicationNo],
    ["Customer", pack.customer.name],
    ["Mobile", pack.customer.mobile],
    ["Branch", pack.branch.name],
    ["Center", pack.loan.center],
    ["Amount", formatMoney(pack.loan.amount)],
    ["Plan", pack.loan.planName],
    ["Tenure", `${pack.loan.tenure} months`],
    ["Status", pack.loan.status],
  ];
}

function loanReceipt(state, pack) {
  if (!pack.loan.disburseDate) throw httpError(400, "This loan is not disbursed yet");
  const fee = pack.loan.fee || feeBreakup(pack.loan, pack.loan.amount);
  return shell(pack.company, "Loan Receipt", people(pack), [
    `Received the loan account and paid net disbursement of ${formatMoney(fee.net)} on ${formatDate(pack.loan.disburseDate)}.`,
  ], [[
    ["Charge", "Amount"],
    ["Processing", formatMoney(fee.processing)],
    ["GST", formatMoney(fee.gst)],
    ["Document", formatMoney(fee.document)],
    ["Legal", formatMoney(fee.legal)],
    ["Insurance", formatMoney(fee.insurance)],
    ["Collection", formatMoney(fee.collection)],
    ["Net disbursed", formatMoney(fee.net)],
  ]]);
}

function recoveryList(state, pack) {
  const payments = state.collections.filter(p => p.loanId === pack.loan.id).sort((a,b) => a.date.localeCompare(b.date));
  const totals = loanSnapshot(state.installments.filter(r => r.loanId === pack.loan.id), payments, pack.loan.status === "Closed");
  const rows = payments.map(p => [formatDate(p.date), state.vouchers.find(v => v.id === p.voucherId)?.no || "-", formatMoney(p.amount), p.mode, p.remarks || "-"]);
  return shell(pack.company, "Loan Recovery Receipt", [...people(pack),
    ["Collected", formatMoney(totals.totalPaid)], ["Principal outstanding", formatMoney(totals.principalDue)],
    ["Scheduled balance", formatMoney(totals.totalDue)]], rows.length ? [] : ["No recovery is recorded for this loan."],
    rows.length ? [[["Date", "Receipt", "Amount", "Mode", "Remarks"], ...rows]] : []);
}

function receipt(state, id) {
  const row = state.collections.find((item) => item.id === id);
  if (!row) throw httpError(400, "Receipt not found");
  const loan = state.loans.find((item) => item.id === row.loanId);
  const pack = context(state, loan);
  const payments = state.collections.filter(p => p.loanId === loan.id).sort((a,b) => a.date.localeCompare(b.date));
  const totals = loanSnapshot(state.installments.filter(r => r.loanId === loan.id), payments.slice(0, payments.indexOf(row) + 1));
  const part = receiptParts(row);
  return shell(pack.company, "Individual Recovery Receipt", [
    ...people(pack),
    ["Receipt date", formatDate(row.date)],
    ["Receipt No", state.vouchers.find(v => v.id === row.voucherId)?.no || row.id],
    ["Collected", formatMoney(row.amount)],
    ["Principal paid", formatMoney(part.principalPaid)],
    ["Interest paid", formatMoney(part.interestPaid)],
    ["Collection charges", formatMoney(part.chargePaid)],
    ["Late / bounce", formatMoney(part.latePaid)],
    ["Advance", formatMoney(part.extraPaid)],
    ["Principal after receipt", formatMoney(totals.principalDue)],
    ["Scheduled balance after receipt", formatMoney(totals.totalDue)],
    ["Mode", row.mode],
    ["Remarks", row.remarks || "-"],
  ], ["This receipt confirms the amount was entered in the loan account."]);
}

function noc(state, pack) {
  if (pack.loan.status !== "Closed") {
    return shell(pack.company, "No Dues Certificate", people(pack), ["NOC can be printed after the loan is closed."]);
  }
  return shell(pack.company, "No Dues Certificate", people(pack), [
    `This is to record that ${pack.customer.name} has no dues outstanding against loan ${pack.loan.loanNo} with ${pack.company.name} as on the records of this software.`,
  ]);
}

function fees(state, pack) {
  const fee = pack.loan.fee || feeBreakup(pack.loan, pack.loan.amount);
  return shell(pack.company, "Schedule of Fees", people(pack), [
    "Fees below are calculated from the loan plan captured on this application.",
  ], [[["Fee", "Amount"], ["Processing", formatMoney(fee.processing)], ["GST on processing", formatMoney(fee.gst)], ["Document", formatMoney(fee.document)], ["Legal", formatMoney(fee.legal)], ["Insurance", formatMoney(fee.insurance)], ["Collection", formatMoney(fee.collection)], ["Total fees", formatMoney(fee.fees)], ["Net disbursement", formatMoney(fee.net)]]]);
}

function application(state, pack) {
  return buildApplicationForm(state, pack);
}

function sanction(state, pack) {
  if (!["Approved", "Running", "NPA", "Closed"].includes(pack.loan.status)) {
    return shell(pack.company, "Sanction Letter", people(pack), ["Sanction letter is available after customer approval."]);
  }
  return shell(pack.company, "Sanction Letter", people(pack), [
    `${pack.company.name} has sanctioned a loan of ${formatMoney(pack.loan.amount)} to ${pack.customer.name} under ${pack.loan.planName}. Interest method: ${pack.loan.method}. Annual rate: ${pack.loan.rate}%.`,
  ]);
}

function agreement(state, pack) {
  if (!pack.loan.disburseDate) return shell(pack.company, "Loan Agreement", people(pack), ["Agreement can be printed after disbursement."]);
  const schedule = state.installments.filter((row) => row.loanId === pack.loan.id).sort((a, b) => a.n - b.n).slice(0, 6).map((row) => [row.n, formatDate(row.dueDate), formatMoney(row.total)]);
  return shell(pack.company, "Loan Agreement", people(pack), [
    `The borrower agrees to repay the loan in ${pack.loan.tenure} monthly installments beginning ${formatDate(state.installments.find((row) => row.loanId === pack.loan.id)?.dueDate || "")}.`,
  ], schedule.length ? [[["No", "Due date", "Installment"], ...schedule]] : []);
}

function note(state, pack, title, paragraph) {
  return shell(pack.company, title, people(pack), [paragraph, "Borrower signature: ____________________", "Authorised signatory: ____________________"]);
}
