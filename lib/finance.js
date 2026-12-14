import { addMonths, daysBetween, prevDate, round, todayISO } from "./format.js";
import { httpError, nid, num, sum } from "./guard.js";
import { matchFee, matchPlan, matchRate } from "./planTerms.js";
import { snapshotDashboard } from "./dashboardSnapshot.js";

function must(row, message) {
  if (!row) throw httpError(400, message);
  return row;
}

export function headByCode(state, code) {
  return must(state.heads.find((head) => head.code === code), `Account head ${code} is missing`);
}

/** Flat bounce when EMI is below / at or above this installment amount (₹). */
export const BOUNCE_EMI_THRESHOLD = 500;
export const BOUNCE_FLAT_BELOW = 290;
export const BOUNCE_FLAT_ABOVE = 390;

export function bounceCharge(emi, under, over) {
  const amount = num(emi);
  if (!(amount > 0)) return 0;
  const low = num(under) > 0 ? num(under) : BOUNCE_FLAT_BELOW;
  const high = num(over) > 0 ? num(over) : BOUNCE_FLAT_ABOVE;
  return amount < BOUNCE_EMI_THRESHOLD ? low : high;
}

export function planBounceSlab(plan) {
  const u = num(plan?.lateUnder);
  const o = num(plan?.lateOver);
  if (u === 50 && o === 100) {
    return { under: BOUNCE_FLAT_BELOW, over: BOUNCE_FLAT_ABOVE };
  }
  return {
    under: u > 0 ? u : BOUNCE_FLAT_BELOW,
    over: o > 0 ? o : BOUNCE_FLAT_ABOVE,
  };
}

export function flatBounceAmount(emi, under, over) {
  return bounceCharge(emi, under ?? BOUNCE_FLAT_BELOW, over ?? BOUNCE_FLAT_ABOVE);
}

export function registrationBounce(bounceType, inst, plan) {
  if (!bounceType) return 0;
  if (bounceType === "Percent") return num(plan?.latePct);
  if (bounceType === "Flat") {
    const { under, over } = planBounceSlab(plan);
    return bounceCharge(inst, under, over);
  }
  return 0;
}

/** Total deduction = (processing% + document%) of amount; processing at full plan %; GST only on documentation. */
export function planFeeBreakup(amount, processingPct, documentPct, gstPct) {
  const procPct = num(processingPct);
  const docPct = num(documentPct);
  const gstRate = num(gstPct);
  const overallPct = procPct + docPct;
  if (!(amount > 0) || !(overallPct > 0)) {
    return { processing: 0, gst: 0, document: 0 };
  }
  const totalCap = round((amount * overallPct) / 100);
  const processing = round((amount * procPct) / 100);
  const docBudget = Math.max(0, round(totalCap - processing));
  if (!(gstRate > 0)) {
    return { processing, gst: 0, document: docBudget };
  }
  const document = round(docBudget / (1 + gstRate / 100));
  const gst = round(docBudget - document);
  return { processing, gst, document };
}

function emiTotal(row) {
  if (!row) return 0;
  const total = num(row.total);
  if (total > 0) return total;
  return round(num(row.principal) + num(row.interest) + num(row.collection));
}

function periodsInYear(frequency) {
  if (frequency === "Weekly") return 48;
  if (frequency === "Daily") return 360;
  return 12;
}

function addDays(iso, days) {
  const [year, month, day] = String(iso).split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day) + days * 86400000).toISOString().slice(0, 10);
}

function addPeriod(iso, frequency, count) {
  if (frequency === "Weekly") return addDays(iso, count * 7);
  if (frequency === "Daily") return addDays(iso, count);
  return addMonths(iso, count);
}

export function buildSchedule({ amount, rate, tenure, method, startDate, frequency = "Monthly", interestTotal = null }) {
  const count = Math.max(1, Math.round(Number(tenure) || 1));
  const principal = round(amount);
  const annual = num(rate);
  const periods = periodsInYear(frequency);
  const rows = [];
  if (method === "Flat" || method === "Interest") {
    const interest = interestTotal == null ? round((principal * annual * count) / (100 * periods)) : round(interestTotal);
    const eachP = round(principal / count);
    const eachI = round(interest / count);
    for (let n = 1; n <= count; n += 1) rows.push(inst(n, startDate, eachP, eachI, frequency));
    return closeLastEmi(rows, principal, method, interest);
  }
  const periodic = annual / (100 * periods);
  const emi = periodic === 0 ? principal / count : (principal * periodic * (1 + periodic) ** count) / ((1 + periodic) ** count - 1);
  let balance = principal;
  for (let n = 1; n <= count; n += 1) {
    const i = round(balance * periodic);
    let p = round(emi - i);
    if (n === count || p > balance) p = round(balance);
    balance = round(balance - p);
    rows.push(inst(n, startDate, p, i, frequency));
  }
  return closeLastEmi(rows, principal, "Reducing", interestTotal == null ? undefined : interestTotal);
}

export function closeLastEmi(installments, loanAmount, method, interestTotal) {
  const count = installments.length;
  if (!count) return installments;
  const amount = round(loanAmount);
  const targetI = round(interestTotal == null ? installments.reduce((total, row) => total + Number(row.interest), 0) : interestTotal);
  if (method === "Reducing") {
    const prevP = round(installments.slice(0, -1).reduce((total, row) => total + Number(row.principal), 0));
    const prevI = round(installments.slice(0, -1).reduce((total, row) => total + Number(row.interest), 0));
    return installments.map((row, index) => {
      if (index !== count - 1) return row;
      const principal = round(amount - prevP);
      const interest = round(Math.max(targetI - prevI, 0));
      return { ...row, principal, interest, total: round(principal + interest + num(row.collection)) };
    });
  }
  const eachP = round(amount / count);
  const eachI = round(targetI / count);
  let usedP = 0;
  let usedI = 0;
  return installments.map((row, index) => {
    const last = index === count - 1;
    const principal = last ? round(amount - usedP) : eachP;
    const interest = last ? round(Math.max(targetI - usedI, 0)) : eachI;
    usedP = round(usedP + principal);
    usedI = round(usedI + interest);
    return { ...row, principal, interest, total: round(principal + interest + num(row.collection)) };
  });
}

function spreadCollection(rows, collection) {
  const count = rows.length;
  const total = round(collection);
  if (!count || total <= 0) return rows;
  const each = round(total / count);
  let used = 0;
  return rows.map((row, index) => {
    const share = index === count - 1 ? round(total - used) : each;
    used = round(used + share);
    return { ...row, collection: share, total: round(row.principal + row.interest + share) };
  });
}

function instSettled(inst) {
  return inst.paidPrincipal >= inst.principal - 0.001
    && inst.paidInterest >= inst.interest - 0.001
    && num(inst.paidCollection) >= num(inst.collection) - 0.001;
}

function inst(n, startDate, principal, interest, frequency = "Monthly") {
  return {
    n,
    dueDate: addPeriod(startDate, frequency, n),
    principal: round(principal),
    interest: round(Math.max(interest, 0)),
    total: round(principal + Math.max(interest, 0)),
    collection: 0,
    paidPrincipal: 0,
    paidInterest: 0,
    paidCollection: 0,
    status: "Due",
  };
}

export function feeBreakup(source, amount) {
  const bag = source?.charges;
  const hasCharges = bag && typeof bag === "object" && Object.values(bag).some((value) => Number(value) > 0);
  if (hasCharges) {
    const processing = round(source.charges.processing);
    const gst = round(source.charges.gst);
    const document = round(source.charges.document);
    const legal = round(source.legal);
    const insurance = round(source.charges.insurance);
    const collection = round(source.charges.collection);
    const fees = round(processing + gst + document + legal + insurance + collection);
    return { processing, gst, document, legal, insurance, collection, fees, net: round(amount - fees) };
  }
  const feeParts = planFeeBreakup(amount, source.processingPct, source.documentPct, source.gstPct);
  const processing = feeParts.processing;
  const gst = feeParts.gst;
  const document = feeParts.document;
  const legal = round(source.legal);
  const insurance = round(source.insurance);
  const collection = round((amount * num(source.collectionPct)) / 100);
  const fees = round(processing + gst + document + legal + insurance + collection);
  return { processing, gst, document, legal, insurance, collection, fees, net: round(amount - fees) };
}

function showRoi(value) {
  const n = Math.round(Number(value) * 100000) / 100000;
  return Number.isFinite(n) ? String(n) : "";
}

function editedInterest(form) {
  if (!form?.interestEdit) return null;
  const text = String(form.interestAmt ?? "").trim();
  if (!/^\d+(\.\d*)?$/.test(text)) return null;
  return round(num(text));
}

export function annualRateForInterest({ amount, interest, tenure, frequency, method }) {
  const principal = num(amount);
  const target = num(interest);
  const count = Math.max(0, Math.round(num(tenure)));
  const periods = periodsInYear(frequency);
  if (!(principal > 0) || !(count > 0)) return 0;
  if (method === "Reducing") {
    let low = 0;
    let high = 5000;
    for (let step = 0; step < 60; step += 1) {
      const mid = (low + high) / 2;
      const got = scheduleTotals({ amount: principal, rate: mid, tenure: count, method: "Reducing", frequency }).interest;
      if (got < target) low = mid;
      else high = mid;
    }
    return (low + high) / 2;
  }
  return (target * 100 * periods) / (principal * count);
}

export function registrationQuote(form = {}, plans = []) {
  const amount = num(form.amount);
  const rate = num(form.rate);
  const tenure = Math.max(0, Math.round(num(form.tenure)));
  const mode = form.installmentMode || form.frequency || "Monthly";
  const insurance = num(form.insurance);
  const plan = matchPlan(plans, form);
  const rateSlab = plan ? matchRate(plan, form.rate) : null;
  const feeSlab = plan ? matchFee(plan, form.processingPct) : null;
  if (!plan || !rateSlab) {
    const selectedPct = form.processingPct === "" || form.processingPct == null ? null : num(form.processingPct);
    const periods = mode === "Weekly" ? 48 : mode === "Daily" ? 360 : 12;
    const procPct = selectedPct == null ? 1 : selectedPct;
    const docPct = 2;
    const gstRate = 18;
    const feeParts = planFeeBreakup(amount, procPct, docPct, gstRate);
    const processing = selectedPct == null ? null : feeParts.processing;
    const gst = feeParts.gst;
    const document = feeParts.document;
    const collection = round(amount * 0.18);
    const customInterest = editedInterest(form);
    const annualRate = customInterest == null || !(amount > 0) || !(tenure > 0) ? rate : (customInterest * 100 * periods) / (amount * tenure);
    const interest = customInterest == null ? round((amount * rate * tenure) / (100 * periods)) : customInterest;
    const total = round(amount + interest);
    return {
      processing, gst, document, collection, insurance, legal: 0, interest, total, tenure,
      inst: tenure > 0 ? round(total / tenure) : 0,
      disbursed: round(amount - (processing || 0) - gst - document - insurance),
      plan: null, rateSlab: null, feeSlab: null,
      annualRate, interestEdited: customInterest != null, rateShown: showRoi(annualRate),
    };
  }
  const shownFee = feeSlab || { processingPct: 0, documentPct: 0, gstPct: 0 };
  const feeParts = feeSlab
    ? planFeeBreakup(amount, feeSlab.processingPct, shownFee.documentPct, feeSlab.gstPct)
  : { processing: null, gst: 0, document: 0 };
  const processing = feeSlab ? feeParts.processing : null;
  const gst = feeParts.gst;
  const document = feeParts.document;
  const periods = periodsInYear(mode);
  const collection = tenure > 0 ? round((amount * num(rateSlab.collectionPct) * tenure) / (100 * periods)) : 0;
  const legal = round(plan.legal);
  const customInterest = editedInterest(form);
  const interestRate = customInterest == null
    ? num(rateSlab.annualRate)
    : annualRateForInterest({ amount, interest: customInterest, tenure, frequency: mode, method: plan.interestMethod });
  const totals = tenure > 0 && customInterest == null
    ? scheduleTotals({ amount, rate: interestRate, tenure, method: plan.interestMethod, frequency: mode, startDate: form.startDate || todayISO() })
    : { interest: customInterest == null ? 0 : customInterest };
  const total = round(amount + totals.interest + collection);
  const inst = tenure > 0 ? round(total / tenure) : 0;
  return {
    processing,
    gst,
    document,
    collection,
    insurance,
    legal,
    interest: totals.interest,
    total,
    tenure,
    inst,
    disbursed: round(amount - (processing || 0) - gst - document - insurance),
    plan,
    rateSlab,
    feeSlab,
    annualRate: interestRate,
    interestEdited: customInterest != null,
    rateShown: showRoi(interestRate + num(rateSlab.collectionPct)),
  };
}

export function scheduleTotals({ amount, rate, tenure, method, frequency = "Monthly", startDate = "2026-01-01" }) {
  const rows = buildSchedule({ amount, rate, tenure, method, startDate, frequency });
  const interest = round(rows.reduce((total, row) => total + Number(row.interest), 0));
  return { interest, total: round(num(amount) + interest), emi: rows[0]?.total || 0, rows };
}

/** EMI rows for mandate / disbursement (incl. collection split on each installment). */
export function loanRepaymentPlan(loan) {
  const frequency = loan.frequency || "Monthly";
  const startDate = loan.startDate || loan.createdOn || todayISO();
  const rows = spreadCollection(
    buildSchedule({
      amount: loan.amount,
      rate: loan.rate,
      tenure: loan.tenure,
      method: loan.method || "Flat",
      startDate,
      frequency,
      interestTotal: loan.interestAmount == null ? null : loan.interestAmount,
    }),
    round(num(loan.collectionCharge) || num(loan.charges?.collection)),
  );
  const emi = Number.isFinite(Number(loan.roundEmi)) && typeof loan.roundEmi !== "boolean" && Number(loan.roundEmi) > 0
    ? round(loan.roundEmi)
    : round(rows[0]?.total || 0);
  const totalRepayment = round(rows.reduce((sum, row) => sum + Number(row.total), 0));
  return {
    emi,
    loanAmount: round(loan.amount),
    totalRepayment,
    installmentCount: rows.length,
    frequency,
    firstDueDate: rows[0]?.dueDate || startDate,
    lastDueDate: rows[rows.length - 1]?.dueDate || startDate,
    rows,
  };
}

export function emiAmount(amount, rate, tenure, method, frequency = "Monthly") {
  const rows = buildSchedule({ amount, rate, tenure, method, startDate: "2026-01-01", frequency });
  return rows[0]?.total || 0;
}

export function postVoucher(state, voucher) {
  const lines = (voucher.lines || [])
    .filter((line) => num(line.dr) || num(line.cr))
    .map((line) => ({
      headId: line.headId,
      dr: num(line.dr),
      cr: num(line.cr),
      branchId: line.branchId || voucher.branchId || "",
    }));
  const debit = sum(lines, (line) => line.dr);
  const credit = sum(lines, (line) => line.cr);
  if (Math.abs(debit - credit) > 0.05) throw httpError(400, "Voucher debit and credit do not match");
  if (debit <= 0) throw httpError(400, "Enter an amount");
  for (const line of lines) {
    if (!state.heads.some((head) => head.id === line.headId)) throw httpError(400, "Select a valid account head");
  }
  const row = {
    id: voucher.id || nid("v"),
    no: voucher.no || nextNo(state, voucher.type || "JV"),
    type: voucher.type || "JV",
    date: voucher.date,
    branchId: voucher.branchId || "",
    toBranchId: voucher.toBranchId || "",
    narration: voucher.narration || "",
    chequeNo: voucher.chequeNo || "",
    chequeDate: voucher.chequeDate || "",
    clearDate: voucher.clearDate || "",
    lines,
    status: voucher.status || "Approved",
    by: voucher.by || "",
  };
  state.vouchers.push(row);
  return row;
}

function nextNo(state, type) {
  const nums = state.vouchers
    .filter((row) => String(row.no || "").startsWith(`${type}-`))
    .map((row) => parseInt(String(row.no).slice(type.length + 1), 10))
    .filter((n) => Number.isFinite(n));
  return `${type}-${String(Math.max(0, ...nums) + 1).padStart(4, "0")}`;
}

export function removeVoucher(state, id) {
  if (!id) return;
  state.vouchers = state.vouchers.filter((row) => row.id !== id);
}

export function balance(state, headId, branchId = "", until = "") {
  const head = state.heads.find((row) => row.id === headId);
  if (!head) return 0;
  const debitNature = ["Asset", "Expense", "Cash", "Bank"].includes(head.nature);
  let total = branchId ? 0 : num(head.opening);
  for (const voucher of state.vouchers) {
    if (voucher.status !== "Approved") continue;
    if (until && voucher.date > until) continue;
    for (const line of voucher.lines) {
      if (line.headId !== headId) continue;
      if (branchId && line.branchId !== branchId) continue;
      total += debitNature ? num(line.dr) - num(line.cr) : num(line.cr) - num(line.dr);
    }
  }
  return round(total);
}

export function movement(state, head, from, to, branchId = "") {
  const debitNature = ["Asset", "Expense", "Cash", "Bank"].includes(head.nature);
  let total = 0;
  for (const voucher of state.vouchers) {
    if (voucher.status !== "Approved") continue;
    if (from && voucher.date < from) continue;
    if (to && voucher.date > to) continue;
    for (const line of voucher.lines) {
      if (line.headId !== head.id) continue;
      if (branchId && line.branchId !== branchId) continue;
      total += debitNature ? num(line.dr) - num(line.cr) : num(line.cr) - num(line.dr);
    }
  }
  return round(total);
}

export function decorateLoan(state, loan, asOf = todayISO()) {
  const customer = state.customers.find((row) => row.id === loan.customerId) || {};
  const branch = state.branches.find((row) => row.id === loan.branchId) || {};
  const employee = state.employees.find((row) => row.id === loan.employeeId) || {};
  const inst = state.installments.filter((row) => row.loanId === loan.id).sort((a, b) => a.n - b.n);
  const paidP = sum(inst, (row) => row.paidPrincipal);
  const paidI = sum(inst, (row) => row.paidInterest);
  const open = inst.filter((row) => row.status !== "Paid");
  const osP = sum(open, (row) => row.principal - row.paidPrincipal);
  const osI = sum(open, (row) => row.interest - row.paidInterest);
  const oldest = open.filter((row) => row.dueDate < asOf).sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
  return {
    loan,
    customer,
    branch,
    employee,
    inst,
    paidP,
    paidI,
    osP,
    osI,
    dpd: oldest ? daysBetween(oldest.dueDate, asOf) : 0,
    maturity: inst.at(-1)?.dueDate || "",
    name: customer.name || "",
    branchName: branch.name || "",
  };
}

export function dueBreakdown(state, loan, asOf, bounce = 0) {
  const inst = state.installments.filter((row) => row.loanId === loan.id).sort((a, b) => a.n - b.n);
  const unpaid = inst.filter((row) => row.status !== "Paid");
  const overdue = unpaid.filter((row) => row.dueDate < asOf);
  const current = unpaid.find((row) => row.dueDate === asOf) || null;
  const remain = (row) => ({ p: round(row.principal - row.paidPrincipal), i: round(row.interest - row.paidInterest), c: round(num(row.collection) - num(row.paidCollection)) });
  let arrearP = 0;
  let arrearI = 0;
  let arrearC = 0;
  for (const row of overdue) {
    const part = remain(row);
    arrearP = round(arrearP + part.p);
    arrearI = round(arrearI + part.i);
    arrearC = round(arrearC + part.c);
  }
  const cur = current ? remain(current) : { p: 0, i: 0, c: 0 };
  let late = 0;
  if (overdue.length) {
    const age = daysBetween(overdue[0].dueDate, asOf);
    if (age > Number(loan.graceDays || 0)) {
      const emi = overdue[0].total;
      late = bounceCharge(emi, loan.lateUnder, loan.lateOver);
      if (!late) late = round((emi * num(loan.latePct)) / 100);
    }
  }
  const principal = round(cur.p);
  const interest = round(cur.i);
  const collection = round(cur.c + arrearC);
  const arrear = round(arrearP + arrearI + arrearC);
  const payable = round(principal + interest + cur.c + arrear + late + num(bounce));
  return { overdue, current, principal, interest, collection, arrear, arrearP, arrearI, curP: cur.p, curI: cur.i, late, bounce: num(bounce), payable };
}

function loanOrThrow(state, loanId) {
  return must(state.loans.find((row) => row.id === loanId), "Loan not found");
}

export function disburseLoan(state, loanId, input) {
  const loan = loanOrThrow(state, loanId);
  if (loan.status !== "Approved") throw httpError(400, "Only an approved loan can be disbursed");
  if (!loan.docsReady) throw httpError(400, "Documents are not approved");
  const date = input.date;
  const startDate = input.startDate || date;
  if (startDate < date) throw httpError(400, "EMI start date cannot be before disbursement");
  const fee = feeBreakup(loan, loan.amount);
  if (fee.net < 0) throw httpError(400, "Charges are higher than the loan amount");
  const headId = input.headId || headByCode(state, input.mode === "Cash" ? "CASH" : "BANK").id;
  const lines = [{ headId: "hPort", dr: loan.amount, cr: 0, branchId: loan.branchId }];
  lines.push({ headId, dr: 0, cr: fee.net, branchId: loan.branchId });
  const feeIncome = round(fee.processing + fee.document + fee.legal + fee.insurance + fee.collection);
  if (feeIncome) lines.push({ headId: "hFee", dr: 0, cr: feeIncome, branchId: loan.branchId });
  if (fee.gst) lines.push({ headId: "hGst", dr: 0, cr: fee.gst, branchId: loan.branchId });
  const voucher = postVoucher(state, {
    type: "DS",
    date,
    branchId: loan.branchId,
    narration: `Disbursement ${loan.loanNo}`,
    by: input.by || "",
    lines,
  });
  const frequency = loan.frequency || "Monthly";
  const schedule = spreadCollection(buildSchedule({
    amount: loan.amount,
    rate: loan.rate,
    tenure: loan.tenure,
    method: loan.method,
    startDate,
    frequency,
    interestTotal: loan.interestAmount == null ? null : loan.interestAmount,
  }), round(num(loan.collectionCharge) || num(loan.charges?.collection)));
  for (const row of schedule) {
    state.installments.push({ id: nid("i"), loanId: loan.id, ...row });
  }
  loan.status = "Running";
  loan.disburseDate = date;
  loan.startDate = startDate;
  loan.fee = fee;
  loan.net = fee.net;
  loan.disburseHeadId = headId;
  loan.voucherId = voucher.id;
  return loan;
}

export function reverseDisbursement(state, loanId) {
  const loan = loanOrThrow(state, loanId);
  if (!loan.disburseDate) throw httpError(400, "This loan is not disbursed");
  if (state.collections.some((row) => row.loanId === loan.id)) throw httpError(400, "Delete the recoveries before deleting this disbursement");
  if (state.settlements.some((row) => row.loanId === loan.id)) throw httpError(400, "Delete the settlement before deleting this disbursement");
  if (state.extras.some((row) => row.loanId === loan.id)) throw httpError(400, "Extra payments exist on this loan");
  state.installments = state.installments.filter((row) => row.loanId !== loan.id);
  removeVoucher(state, loan.voucherId);
  loan.status = "Approved";
  loan.disburseDate = "";
  loan.fee = null;
  loan.net = 0;
  loan.voucherId = "";
  loan.disburseHeadId = "";
  return loan;
}

function applyInst(inst, left) {
  let rest = left;
  const needI = round(Math.max(inst.interest - inst.paidInterest, 0));
  const needP = round(Math.max(inst.principal - inst.paidPrincipal, 0));
  const needC = round(Math.max(num(inst.collection) - num(inst.paidCollection), 0));
  const takeI = round(Math.min(rest, needI));
  rest = round(rest - takeI);
  const takeP = round(Math.min(rest, needP));
  rest = round(rest - takeP);
  const takeC = round(Math.min(rest, needC));
  rest = round(rest - takeC);
  inst.paidInterest = round(inst.paidInterest + takeI);
  inst.paidPrincipal = round(inst.paidPrincipal + takeP);
  inst.paidCollection = round(num(inst.paidCollection) + takeC);
  const done = instSettled(inst);
  inst.status = done ? "Paid" : inst.paidInterest + inst.paidPrincipal + num(inst.paidCollection) > 0 ? "Partial" : "Due";
  return { rest, takeI, takeP, takeC };
}

export function recordCollection(state, input) {
  const loan = loanOrThrow(state, input.loanId);
  if (!["Running", "NPA"].includes(loan.status)) throw httpError(400, "Recovery is allowed only on a running or NPA loan");
  const amount = num(input.amount);
  if (amount <= 0) throw httpError(400, "Enter the paid amount");
  const preview = dueBreakdown(state, loan, input.date, 0);
  const selected = input.installmentId ? [...preview.overdue, preview.current].find((row) => row?.id === input.installmentId) : null;
  let bounceDue = Math.max(0, num(input.bounce));
  if (bounceDue > 0 && loan.bounceType !== "Percent") {
    const row = selected || preview.current || preview.overdue[0];
    const set = bounceCharge(emiTotal(row), loan.lateUnder, loan.lateOver);
    if (set > 0) bounceDue = set;
  }
  const info = dueBreakdown(state, loan, input.date, bounceDue);
  if (input.installmentId && !selected) throw httpError(400, "Select an unpaid installment due on the payment date");
  if (selected) {
    const balance = round(selected.principal - selected.paidPrincipal + selected.interest - selected.paidInterest + num(selected.collection) - num(selected.paidCollection) + info.bounce);
    if (amount > balance) throw httpError(400, "Amount exceeds the selected installment balance");
  }
  if (info.payable <= 0) throw httpError(400, "Nothing is due for this loan on this date");
  const headId = input.headId || headByCode(state, input.mode === "Bank" ? "BANK" : "CASH").id;
  let left = amount;
  const parts = [];
  const take = (row) => {
    if (!row || left <= 0) return;
    const applied = applyInst(row, left);
    left = applied.rest;
    if (applied.takeI || applied.takeP || applied.takeC) parts.push({ id: row.id, principal: applied.takeP, interest: applied.takeI, collection: applied.takeC });
  };
  if (selected) take(selected);
  else {
    for (const row of info.overdue) take(row);
    if (info.current) take(info.current);
  }
  const late = selected ? 0 : round(Math.min(left, info.late));
  left = round(left - late);
  const bounce = round(Math.min(left, info.bounce));
  left = round(left - bounce);
  const extra = left;
  if (extra) loan.advance = round(num(loan.advance) + extra);
  const principal = sum(parts, (row) => row.principal);
  const interest = sum(parts, (row) => row.interest);
  const collectedFee = sum(parts, (row) => row.collection);
  const lines = [{ headId, dr: amount, cr: 0, branchId: loan.branchId }];
  if (principal) lines.push({ headId: "hPort", dr: 0, cr: principal, branchId: loan.branchId });
  if (interest) lines.push({ headId: "hInt", dr: 0, cr: interest, branchId: loan.branchId });
  if (collectedFee) lines.push({ headId: "hFee", dr: 0, cr: collectedFee, branchId: loan.branchId });
  if (late) lines.push({ headId: "hLate", dr: 0, cr: late, branchId: loan.branchId });
  if (bounce) lines.push({ headId: "hBounce", dr: 0, cr: bounce, branchId: loan.branchId });
  if (extra) lines.push({ headId: "hAdv", dr: 0, cr: extra, branchId: loan.branchId });
  const voucher = postVoucher(state, {
    type: "RC",
    date: input.date,
    branchId: loan.branchId,
    narration: `Recovery ${loan.loanNo}`,
    by: input.by || "",
    lines,
  });
  const collection = {
    id: nid("rc"),
    loanId: loan.id,
    date: input.date,
    amount,
    mode: input.mode || "Cash",
    headId,
    remarks: input.remarks || "",
    branchId: loan.branchId,
    by: input.by || "",
    voucherId: voucher.id,
    allocation: { inst: parts, late, bounce, extra },
  };
  state.collections.push(collection);
  const all = state.installments.filter((row) => row.loanId === loan.id);
  if (all.length && all.every((row) => row.status === "Paid")) loan.status = "Closed";
  return collection;
}

export function replaceImportedLoanSchedule(state, loan, scheduleRows) {
  for (const row of state.collections.filter((item) => item.loanId === loan.id)) {
    removeVoucher(state, row.voucherId);
  }
  state.collections = state.collections.filter((item) => item.loanId !== loan.id);
  state.installments = state.installments.filter((item) => item.loanId !== loan.id);
  for (const row of scheduleRows || []) {
    if (!row?.dueDate) continue;
    state.installments.push({
      id: nid("i"),
      loanId: loan.id,
      n: Math.round(Number(row.n) || 0),
      dueDate: row.dueDate,
      principal: round(row.principal),
      interest: round(row.interest),
      collection: 0,
      total: round(row.total || Number(row.principal || 0) + Number(row.interest || 0)),
      paidPrincipal: 0,
      paidInterest: 0,
      paidCollection: 0,
      status: "Due",
    });
  }
  loan.tenure = (scheduleRows || []).length;
  loan.advance = 0;
  if (loan.status === "Closed" || loan.status === "Approved") loan.status = "Running";
}

export function recordImportedRecovery(state, input) {
  const loan = loanOrThrow(state, input.loanId);
  if (loan.status === "Closed" || loan.status === "Approved") loan.status = "Running";
  if (!["Running", "NPA"].includes(loan.status)) throw httpError(400, "Recovery is allowed only on a running or NPA loan");
  const amount = num(input.amount);
  if (amount <= 0) throw httpError(400, "Enter the paid amount");
  const inst = state.installments.find((row) => row.id === input.installmentId && row.loanId === loan.id);
  if (!inst) throw httpError(400, "Select an unpaid installment due on the payment date");
  const balance = round(
    inst.principal - inst.paidPrincipal + inst.interest - inst.paidInterest + num(inst.collection) - num(inst.paidCollection),
  );
  if (balance <= 0) throw httpError(400, "Installment already paid");
  const applied = applyInst(inst, amount);
  const extra = round(Math.max(0, applied.rest));
  if (extra) loan.advance = round(num(loan.advance) + extra);
  const posted = round(amount - extra);
  const headId = input.headId || headByCode(state, input.mode === "Cash" ? "CASH" : "BANK").id;
  const lines = [{ headId, dr: amount, cr: 0, branchId: loan.branchId }];
  if (applied.takeP) lines.push({ headId: "hPort", dr: 0, cr: applied.takeP, branchId: loan.branchId });
  if (applied.takeI) lines.push({ headId: "hInt", dr: 0, cr: applied.takeI, branchId: loan.branchId });
  if (applied.takeC) lines.push({ headId: "hFee", dr: 0, cr: applied.takeC, branchId: loan.branchId });
  if (extra) lines.push({ headId: "hAdv", dr: 0, cr: extra, branchId: loan.branchId });
  const voucher = postVoucher(state, {
    type: "RC",
    date: input.date,
    branchId: loan.branchId,
    narration: `Recovery ${loan.loanNo}`,
    by: input.by || "",
    lines,
  });
  const collection = {
    id: nid("rc"),
    loanId: loan.id,
    date: input.date,
    amount,
    mode: input.mode || "Bank",
    headId,
    remarks: input.remarks || "",
    branchId: loan.branchId,
    by: input.by || "",
    voucherId: voucher.id,
    allocation: { inst: posted ? [{ id: inst.id, principal: applied.takeP, interest: applied.takeI, collection: applied.takeC }] : [], late: 0, bounce: 0, extra },
  };
  state.collections.push(collection);
  const all = state.installments.filter((row) => row.loanId === loan.id);
  if (all.length && all.every((row) => row.status === "Paid")) loan.status = "Closed";
  return collection;
}

export function reverseCollection(state, collectionId) {
  const collection = must(state.collections.find((row) => row.id === collectionId), "Recovery not found");
  const loan = loanOrThrow(state, collection.loanId);
  if (state.settlements.some((row) => row.loanId === loan.id)) throw httpError(400, "Delete the settlement before deleting this recovery");
  const index = state.collections.findIndex((row) => row.id === collection.id);
  const later = state.collections.some((row, i) => row.loanId === loan.id && (row.date > collection.date || (row.date === collection.date && i > index)));
  if (later) throw httpError(400, "Delete the latest recovery of this loan first");
  for (const part of collection.allocation?.inst || []) {
    const inst = state.installments.find((row) => row.id === part.id);
    if (!inst) continue;
    inst.paidPrincipal = round(Math.max(inst.paidPrincipal - part.principal, 0));
    inst.paidInterest = round(Math.max(inst.paidInterest - part.interest, 0));
    inst.paidCollection = round(Math.max(num(inst.paidCollection) - num(part.collection), 0));
    const done = instSettled(inst);
    inst.status = done ? "Paid" : inst.paidPrincipal + inst.paidInterest + num(inst.paidCollection) > 0 ? "Partial" : "Due";
  }
  loan.advance = round(Math.max(num(loan.advance) - num(collection.allocation?.extra), 0));
  if (loan.status === "Closed") loan.status = "Running";
  removeVoucher(state, collection.voucherId);
  state.collections = state.collections.filter((row) => row.id !== collection.id);
  return loan;
}

export function settleLoan(state, loanId, input) {
  const loan = loanOrThrow(state, loanId);
  if (!["Running", "NPA"].includes(loan.status)) throw httpError(400, "This loan cannot be settled");
  if (state.settlements.some((row) => row.loanId === loan.id)) throw httpError(400, "This loan is already settled");
  const inst = state.installments.filter((row) => row.loanId === loan.id);
  if (!inst.length) throw httpError(400, "This loan has no schedule");
  const info = dueBreakdown(state, loan, input.date, 0);
  const principal = sum(inst.filter((row) => row.status !== "Paid"), (row) => row.principal - row.paidPrincipal);
  const overdueInterest = round(info.arrearI + info.curI);
  const foreclosure = round((principal * num(loan.foreclosePct)) / 100);
  const gross = round(principal + overdueInterest + foreclosure);
  const advanceUsed = round(Math.min(num(loan.advance), gross));
  const net = round(gross - advanceUsed);
  const snapshot = {
    status: loan.status,
    advance: num(loan.advance),
    installments: inst.map((row) => ({
      id: row.id,
      paidPrincipal: row.paidPrincipal,
      paidInterest: row.paidInterest,
      paidCollection: row.paidCollection || 0,
      status: row.status,
    })),
  };
  for (const row of inst) {
    if (row.status === "Paid") continue;
    row.paidPrincipal = row.principal;
    if (row.dueDate <= input.date) row.paidInterest = row.interest;
    row.paidCollection = row.collection || 0;
    row.status = "Paid";
  }
  const lines = [];
  if (advanceUsed) lines.push({ headId: "hAdv", dr: advanceUsed, cr: 0, branchId: loan.branchId });
  if (net) lines.push({ headId: input.headId, dr: net, cr: 0, branchId: loan.branchId });
  if (principal) lines.push({ headId: "hPort", dr: 0, cr: principal, branchId: loan.branchId });
  if (overdueInterest) lines.push({ headId: "hInt", dr: 0, cr: overdueInterest, branchId: loan.branchId });
  if (foreclosure) lines.push({ headId: "hFore", dr: 0, cr: foreclosure, branchId: loan.branchId });
  const voucher = lines.length
    ? postVoucher(state, { type: "ST", date: input.date, branchId: loan.branchId, narration: input.remarks ? `Settlement ${loan.loanNo}: ${input.remarks}` : `Settlement ${loan.loanNo}`, by: input.by || "", lines })
    : null;
  loan.advance = round(num(loan.advance) - advanceUsed);
  loan.status = "Closed";
  const settlement = {
    id: nid("s"),
    loanId: loan.id,
    date: input.date,
    principal,
    interest: overdueInterest,
    foreclosure,
    advanceUsed,
    net,
    headId: input.headId,
    mode: input.mode || "Cash",
    remarks: input.remarks || "",
    voucherId: voucher?.id || "",
    snapshot,
    by: input.by || "",
  };
  state.settlements.push(settlement);
  state.settleRequests = state.settleRequests.map((row) => (row.loanId === loan.id && row.status === "Pending" ? { ...row, status: "Approved" } : row));
  return settlement;
}

export function reverseSettlement(state, settlementId) {
  const settlement = must(state.settlements.find((row) => row.id === settlementId), "Settlement not found");
  const loan = loanOrThrow(state, settlement.loanId);
  if (state.collections.some((row) => row.loanId === loan.id && row.date > settlement.date)) {
    throw httpError(400, "A recovery exists after this settlement");
  }
  for (const snap of settlement.snapshot?.installments || []) {
    const inst = state.installments.find((row) => row.id === snap.id);
    if (!inst) continue;
    inst.paidPrincipal = snap.paidPrincipal;
    inst.paidInterest = snap.paidInterest;
    inst.paidCollection = snap.paidCollection || 0;
    inst.status = snap.status;
  }
  loan.status = settlement.snapshot.status;
  loan.advance = settlement.snapshot.advance;
  removeVoucher(state, settlement.voucherId);
  state.settlements = state.settlements.filter((row) => row.id !== settlement.id);
  return loan;
}

export function extraPaymentBalances(state, loan, date) {
  const due = dueBreakdown(state, loan, date);
  const extras = state.extras.filter((row) => row.loanId === loan.id && row.date <= date);
  const latePaid = sum(extras.filter((row) => row.paymentType === "Late Fees"), (row) => row.amount);
  const collectionLate = sum(state.collections.filter((row) => row.loanId === loan.id && row.date <= date), (row) => row.allocation?.late);
  return {
    "Late Fees": round(Math.max(0, due.late - latePaid - collectionLate)),
    "Extra Paid": null,
    "OverDue Interest": due.arrearI,
  };
}

export function addExtra(state, input) {
  const loan = loanOrThrow(state, input.loanId);
  if (!["Running", "NPA"].includes(loan.status)) throw httpError(400, "Extra payment is allowed only on an open loan");
  const amount = num(input.amount);
  if (amount <= 0) throw httpError(400, "Enter the amount");
  const paymentType = input.paymentType || "Extra Paid";
  const balances = extraPaymentBalances(state, loan, input.date);
  if (!Object.hasOwn(balances, paymentType)) throw httpError(400, "Select a payment type");
  if (balances[paymentType] !== null && amount > balances[paymentType]) throw httpError(400, "Amount exceeds the remaining balance");
  const creditHead = { "Extra Paid": "hAdv", "Late Fees": "hLate", "OverDue Interest": "hInt" }[paymentType];
  const voucher = postVoucher(state, {
    type: "EX",
    date: input.date,
    branchId: loan.branchId,
    narration: `${paymentType} ${loan.loanNo}`,
    by: input.by || "",
    lines: [
      { headId: input.headId, dr: amount, cr: 0, branchId: loan.branchId },
      { headId: creditHead, dr: 0, cr: amount, branchId: loan.branchId },
    ],
  });
  if (paymentType === "Extra Paid") loan.advance = round(num(loan.advance) + amount);
  if (paymentType === "OverDue Interest") {
    let remaining = amount;
    for (const installment of dueBreakdown(state, loan, input.date).overdue) {
      if (!remaining) break;
      const interest = round(Math.min(remaining, installment.interest - installment.paidInterest));
      applyInst(installment, interest);
      remaining = round(remaining - interest);
    }
  }
  const row = {
    id: nid("x"),
    loanId: loan.id,
    date: input.date,
    amount,
    paymentType,
    mode: input.mode || "Cash",
    headId: input.headId,
    remarks: input.remarks || "",
    voucherId: voucher.id,
    by: input.by || "",
  };
  state.extras.push(row);
  return row;
}

export function markNpa(state, loanId) {
  const loan = loanOrThrow(state, loanId);
  if (loan.status !== "Running") throw httpError(400, "Only a running loan can be marked NPA");
  loan.status = "NPA";
  return loan;
}

export function transferLedger(state, loanId, headId) {
  const loan = loanOrThrow(state, loanId);
  if (!loan.voucherId) throw httpError(400, "This loan has no disbursement voucher");
  const head = must(state.heads.find((row) => row.id === headId), "Select an account head");
  const voucher = must(state.vouchers.find((row) => row.id === loan.voucherId), "Disbursement voucher not found");
  const line = voucher.lines.find((row) => row.headId === loan.disburseHeadId && row.cr > 0) || voucher.lines.find((row) => row.cr > 0);
  if (!line) throw httpError(400, "Disbursement credit line was not found");
  line.headId = head.id;
  loan.disburseHeadId = head.id;
  return loan;
}

export function transferLoanBranch(state, input) {
  const loan = loanOrThrow(state, input.loanId);
  if (!["Running", "NPA", "Approved"].includes(loan.status)) throw httpError(400, "This loan cannot be transferred");
  const branch = must(state.branches.find((row) => row.id === input.branchId), "Select a branch");
  const from = loan.branchId;
  if (from === branch.id && !input.startDate) throw httpError(400, "Choose a new branch or a new start date");
  loan.branchId = branch.id;
  if (input.startDate && loan.status !== "Approved") {
    const unpaid = state.installments.filter((row) => row.loanId === loan.id && row.status !== "Paid").sort((a, b) => a.n - b.n);
    unpaid.forEach((row, index) => {
      row.dueDate = addMonths(input.startDate, index + 1);
    });
    loan.startDate = input.startDate;
  }
  state.transfers.push({
    id: nid("t"),
    kind: "loan",
    refId: loan.id,
    fromBranch: from,
    toBranch: branch.id,
    date: input.date || todayISO(),
    by: input.by || "",
    note: input.startDate ? `Start date ${input.startDate}` : "",
  });
  return loan;
}

function salaryDeduction(amount, duration, monthsSinceJoining) {
  const months = Math.max(0, Math.trunc(num(duration)));
  return months === 0 || monthsSinceJoining < months ? num(amount) : 0;
}

export function runSalary(state, input) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.month || "")) throw httpError(400, "Select a valid month");
  const employees = state.employees.filter((row) =>
    row.status === "Active" && (!input.branchId || row.branchId === input.branchId) && (!row.doj || row.doj.slice(0, 7) <= input.month));
  const old = state.slips.filter((row) => row.month === input.month && (!input.branchId || row.branchId === input.branchId));
  for (const slip of old) removeVoucher(state, slip.voucherId);
  state.slips = state.slips.filter((row) => !(row.month === input.month && (!input.branchId || row.branchId === input.branchId)));
  const created = [];
  for (const employee of employees) {
    const marks = state.attendance.filter((row) => row.employeeId === employee.id && String(row.date).startsWith(input.month));
    const absent = marks.filter((row) => row.status === "A").length + marks.filter((row) => row.status === "H").length * 0.5;
    const basic = num(employee.annualBasic) > 0 ? round(num(employee.annualBasic) / 12) : num(employee.basic);
    const hra = num(employee.hra);
    const fixedAllowance = num(employee.fixedAllowance);
    const [year, month] = input.month.split("-").map(Number);
    const [joiningYear, joiningMonth] = String(employee.doj || input.month).split("-").map(Number);
    const monthsSinceJoining = (year - joiningYear) * 12 + month - joiningMonth;
    const fixedDeduction = salaryDeduction(employee.fixedDeduction, employee.fixedDeductionMonths, monthsSinceJoining);
    const incomeTax = salaryDeduction(employee.incomeTax, employee.incomeTaxMonths, monthsSinceJoining);
    const otherEarn = sum(state.salaryHeads.filter((row) => row.type === "Earning"), (row) => row.amount);
    const otherDed = sum(state.salaryHeads.filter((row) => row.type === "Deduction"), (row) => row.amount);
    const absentDed = round((basic / 30) * absent);
    const gross = round(basic + hra + fixedAllowance + otherEarn);
    const deduction = round(absentDed + fixedDeduction + incomeTax + otherDed);
    const net = round(Math.max(gross - deduction, 0));
    const voucher = net > 0
      ? postVoucher(state, {
          type: "SL",
          date: `${input.month}-28`,
          branchId: employee.branchId,
          narration: `Salary ${employee.name} ${input.month}`,
          by: input.by || "",
          lines: [
            { headId: "hSal", dr: net, cr: 0, branchId: employee.branchId },
            { headId: "hBank", dr: 0, cr: net, branchId: employee.branchId },
          ],
        })
      : null;
    const slip = {
      id: nid("sl"),
      employeeId: employee.id,
      branchId: employee.branchId,
      month: input.month,
      basic,
      hra,
      fixedAllowance,
      fixedDeduction,
      incomeTax,
      otherEarn,
      absentDed,
      otherDed,
      gross,
      deduction,
      net,
      voucherId: voucher?.id || "",
      by: input.by || "",
    };
    state.slips.push(slip);
    created.push(slip);
  }
  return created;
}

function dashboardLoanSlice(state, branchId) {
  const loans = state.loans.filter((row) => !branchId || row.branchId === branchId);
  const activeIds = new Set(loans.map((row) => row.id));
  const inst = state.installments.filter((row) => activeIds.has(row.loanId));
  return { loans, inst, disbursed: loans.filter((row) => row.disburseDate) };
}

function totalOf(rows, key) {
  return round((rows || []).reduce((total, row) => total + Number(row[key] || 0), 0));
}

export function buildDashboardSummary(state, branchId, date) {
  const overlay = snapshotDashboard(date, branchId ? (state.branches.find((row) => row.id === branchId)?.name || "") : "");
  if (overlay && !branchId) return { cards: overlay.cards };
  const { inst, disbursed } = dashboardLoanSlice(state, branchId);
  const principal = sum(disbursed, (row) => row.amount);
  const interest = sum(inst, (row) => row.interest);
  const paidP = sum(inst, (row) => row.paidPrincipal);
  const paidI = sum(inst, (row) => row.paidInterest);
  const dueInst = inst.filter((row) => row.status !== "Paid" && row.dueDate <= date);
  const dueP = sum(dueInst, (row) => row.principal - row.paidPrincipal);
  const dueI = sum(dueInst, (row) => row.interest - row.paidInterest);
  return {
    cards: [
      ["Total Disbursement Amt", principal],
      ["Total Loan Amt", principal],
      ["Total Principle Amt", paidP + dueP],
      ["Total Interest", interest],
      ["Total Loan", round(principal + interest)],
      ["Total Interest Paid", paidI],
      ["Total Principal Paid", paidP],
      ["Total Paid", round(paidP + paidI)],
      ["Total Interest Due", dueI],
      ["Total Principal Due", dueP],
      ["Total Due", round(dueP + dueI)],
      ["Total Member Loan", disbursed.length, "count"],
      ["Yes Bank Balance", 0],
      ["Union Bank Balance", 0],
      ["Esaf Bank Balance", 0],
    ],
  };
}

export function buildDashboardBalances(state, branchId, date) {
  const overlay = snapshotDashboard(date, branchId ? (state.branches.find((row) => row.id === branchId)?.name || "") : "");
  if (overlay) {
    return {
      cashRows: overlay.cashRows,
      cashTotal: overlay.cashTotal,
      bankRows: overlay.bankRows,
      bankTotal: overlay.bankTotal,
      bankBalance: overlay.bankBalance,
    };
  }
  const branches = state.branches.filter((row) => !branchId || row.id === branchId);
  const bankHeads = state.heads.filter((row) => row.book === "Bank");
  const cashHeads = state.heads.filter((row) => row.book === "Cash");
  const cashRows = branches.map((branch) => ({
    branch: branch.name,
    amount: round(cashHeads.reduce((total, head) => total + balance(state, head.id, branch.id, date), 0)),
  }));
  const bankRows = branches.map((branch) => ({
    branch: branch.name,
    amount: round(bankHeads.reduce((total, head) => total + balance(state, head.id, branch.id, date), 0)),
  }));
  const bankBalance = round(bankHeads.reduce((total, head) => total + balance(state, head.id, branchId, date), 0));
  return {
    cashRows,
    cashTotal: totalOf(cashRows, "amount"),
    bankRows,
    bankTotal: totalOf(bankRows, "amount"),
    bankBalance,
  };
}

export function buildDashboardOps(state, date) {
  const overlay = snapshotDashboard(date, "");
  if (overlay) {
    return {
      recovery: overlay.recovery,
      recoveryTotal: overlay.recoveryTotal,
      pending: overlay.pending,
      pendingTotal: overlay.pendingTotal,
    };
  }
  const recovery = state.branches.map((branch) => {
    const ids = new Set(state.loans.filter((row) => row.branchId === branch.id && row.disburseDate).map((row) => row.id));
    const demand = sum(state.installments.filter((row) => ids.has(row.loanId) && row.dueDate === date), (row) => row.total);
    const recovered = sum(state.collections.filter((row) => row.branchId === branch.id && row.date === date), (row) => row.amount);
    return { branch: branch.name, demand, recovered, due: round(Math.max(demand - recovered, 0)) };
  });
  const pending = state.branches.map((branch) => ({
    branch: branch.name,
    count: state.loans.filter((row) => row.branchId === branch.id && row.status === "Approved").length,
  }));
  return {
    recovery,
    recoveryTotal: {
      demand: totalOf(recovery, "demand"),
      recovered: totalOf(recovery, "recovered"),
      due: totalOf(recovery, "due"),
    },
    pending,
    pendingTotal: pending.reduce((total, row) => total + row.count, 0),
  };
}

export function buildDashboard(state, branchId, date) {
  const summary = buildDashboardSummary(state, branchId, date);
  const balances = buildDashboardBalances(state, branchId, date);
  const ops = buildDashboardOps(state, date);
  return { ...summary, ...balances, ...ops, cards: summary.cards };
}

export { prevDate };
