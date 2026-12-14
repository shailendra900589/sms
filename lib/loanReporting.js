import { businessTodayISO, formatDate, round } from "./format.js";
import { inScope } from "./guard.js";

const sum = (rows, key) => round(rows.reduce((n, r) => n + Number(r[key] || 0), 0));
const open = (a, b) => Math.max(0, round(a - b));

export function receiptParts(payment) {
  const parts = payment.allocation?.inst || [];
  const principalPaid = sum(parts, "principal");
  const interestPaid = sum(parts, "interest");
  const chargePaid = sum(parts, "collection");
  return { principalPaid, interestPaid, chargePaid,
    latePaid: round((payment.allocation?.late || 0) + (payment.allocation?.bounce || 0)),
    extraPaid: payment.allocation?.extra || 0, totalPaid: payment.amount };
}

// Replay posted allocations for historical cutoffs without changing the live installments.
export function loanSnapshot(schedule, payments, settled = false) {
  const paid = new Map();
  for (const payment of payments) {
    for (const part of payment.allocation?.inst || []) {
      const bucket = paid.get(part.id) || { principal: 0, interest: 0, collection: 0 };
      for (const key of Object.keys(bucket)) bucket[key] = round(bucket[key] + Number(part[key] || 0));
      paid.set(part.id, bucket);
    }
  }
  const rows = schedule.map(row => {
    const part = paid.get(row.id);
    const paidPrincipal = part?.principal || 0, paidInterest = part?.interest || 0, paidCollection = part?.collection || 0;
    const applied = round(paidPrincipal + paidInterest + paidCollection);
    const remaining = settled ? 0 : open(row.total, applied);
    return { ...row, paidPrincipal, paidInterest, paidCollection, applied, remaining,
      status: !remaining ? "Paid" : applied ? "Partial" : "Due" };
  });
  const principal = sum(rows, "principal"), interest = sum(rows, "interest"), charges = sum(rows, "collection");
  const principalPaid = sum(rows, "paidPrincipal"), interestPaid = sum(rows, "paidInterest"), chargePaid = sum(rows, "paidCollection");
  return { rows, principal, interest, charges, totalLoan: sum(rows, "total"), principalPaid, interestPaid, chargePaid,
    totalPaid: sum(payments, "amount"), applied: sum(rows, "applied"),
    principalDue: settled ? 0 : open(principal, principalPaid), interestDue: settled ? 0 : open(interest, interestPaid),
    chargeDue: settled ? 0 : open(charges, chargePaid), totalDue: sum(rows, "remaining") };
}

const labels = {
  branch:"Branch", code:"Customer ID", name:"Borrower", loanNo:"Loan ID", date:"Date", voucher:"Voucher", mode:"Mode",
  n:"EMI No.", status:"Status", expiry:"Last EMI", start:"Disbursed on", count:"Receipts", next:"Next unpaid EMI",
  amount:"Loan amount", net:"Disbursed", fees:"Upfront fees", interest:"Interest", charges:"Collection charges",
  totalLoan:"Scheduled total", principalPaid:"Principal paid", interestPaid:"Interest paid", chargePaid:"Charges paid",
  totalPaid:"Collected", latePaid:"Late / bounce", extraPaid:"Advance", principalDue:"Principal outstanding",
  interestDue:"Interest remaining", chargeDue:"Charges remaining", totalDue:"Scheduled balance",
  demand:"EMI demand", applied:"EMI paid", remaining:"EMI balance", arrears:"Past due", period:"Period collected",
};
const numeric = new Set([
  "amount", "net", "fees", "interest", "charges", "totalLoan", "principalPaid", "interestPaid",
  "chargePaid", "totalPaid", "latePaid", "extraPaid", "principalDue", "interestDue", "chargeDue",
  "totalDue", "demand", "applied", "remaining", "arrears", "period",
]);
const reports = {
  accounts:["Loan Accounts Report","start amount interest charges totalLoan principalPaid interestPaid chargePaid totalPaid principalDue interestDue chargeDue totalDue next"],
  recovery:["Recovery Collection Report","date voucher mode principalPaid interestPaid chargePaid latePaid extraPaid totalPaid principalDue totalDue"],
  "recovery-new":["New Recovery Summary Report","count amount totalLoan period totalPaid principalDue interestDue chargeDue totalDue next"],
  demand:["Collection & Demand Sheet","n date demand applied remaining status"],
  default:["Default Loan Accounts","next arrears principalDue totalDue"],
  disbursement:["Disbursement Report","start voucher mode amount fees net totalLoan"],
  expiry:["Loan Expiry Report","start expiry amount totalPaid principalDue totalDue"],
  customer:["Customer Report","date status amount totalPaid principalDue totalDue"],
};
function group(items) {
  const index = new Map();
  for (const item of items) {
    if (!index.has(item.loanId)) index.set(item.loanId, []);
    index.get(item.loanId).push(item);
  }
  return index;
}

export function localLoanReport(kind, state, q, user) {
  const [title, fields] = reports[kind];
  const keys = ("branch code name loanNo " + fields).split(" ");
  const columns = keys.map(key => ({ key, label:labels[key], numeric:numeric.has(key) }));
  const from = q.from || "";
  const to = q.to || q.till || q.date || (["default","demand"].includes(kind) ? businessTodayISO() : "");
  const through = date => !to || date <= to;
  const inside = date => date >= from && through(date);
  const schedules = group(state.installments);
  const receipts = group(state.collections.filter(p => through(p.date)).sort((a,b) => a.date.localeCompare(b.date)));
  const settlements = group(state.settlements.filter(p => through(p.date)));
  const vouchers = new Map(state.vouchers.map(v => [v.id, v.no]));
  const names = new Map(state.customers.map(c => [c.id,c]));
  const branches = new Map(state.branches.map(b => [b.id,b.name]));
  const customers = new Map(), loans = [], rows = [];
  const search = String(q.q || q.customer || "").trim().toLowerCase();
  for (const loan of state.loans) {
    if (!inScope(user,loan.branchId) || (q.branchId && loan.branchId !== q.branchId)) continue;
    if (kind !== "customer" && !loan.disburseDate) continue;
    const c = names.get(loan.customerId);
    if (!c) continue;
    customers.set(c.id,{value:c.id,label:c.code+" · "+c.name});
    if (q.customerId && q.customerId !== c.id) continue;
    loans.push({value:loan.id,label:loan.loanNo+" · "+c.name});
    if (q.loanId && q.loanId !== loan.id || q.employeeId && q.employeeId !== loan.employeeId) continue;
    if (q.planId && q.planId !== loan.planId || q.loanTypeId && q.loanTypeId !== loan.loanTypeId) continue;
    if (search && ![c.name,c.code,loan.loanNo,loan.applicationNo].join(" ").toLowerCase().includes(search)) continue;
    if (kind === "customer" ? !inside(loan.createdOn) : !through(loan.disburseDate)) continue;
    const schedule = (schedules.get(loan.id) || []).sort((a,b) => a.n-b.n);
    const payments = receipts.get(loan.id) || [];
    const closed = settlements.has(loan.id);
    const {rows: installments, ...totals} = loanSnapshot(schedule,payments,closed);
    const first = installments.find(r => r.remaining);
    const base = {branch:branches.get(loan.branchId),code:c.code,name:c.name,loanNo:loan.loanNo,
      start:formatDate(loan.disburseDate), amount:loan.amount, ...totals, next:first ? formatDate(first.dueDate) : ""};
    const period = payments.filter(p => inside(p.date));
    switch (kind) {
      case "recovery": {
        let principalDue = totals.principal, totalDue = totals.totalLoan;
        for (const payment of payments) {
          const part = receiptParts(payment);
          principalDue = open(principalDue,part.principalPaid);
          totalDue = open(totalDue,part.principalPaid + part.interestPaid + part.chargePaid);
          if (!inside(payment.date) || q.mode && q.mode !== payment.mode) continue;
          rows.push({...base,...part,principalDue,totalDue,date:formatDate(payment.date),mode:payment.mode,voucher:vouchers.get(payment.voucherId)});
        }
        break;
      }
      case "recovery-new":
        if (!period.length && from) break;
        rows.push({...base,count:period.length,period:sum(period,"amount")});
        break;
      case "demand":
        for (const r of installments.filter(r => inside(r.dueDate))) rows.push({...base,n:r.n,date:formatDate(r.dueDate),
          demand:r.total,applied:r.applied,remaining:r.remaining,status:closed && r.applied < r.total ? "Settled" : r.status});
        break;
      case "default": {
        const arrears = sum(installments.filter(r => r.dueDate < to),"remaining");
        if (arrears) rows.push({...base,arrears});
        break;
      }
      case "expiry": {
        const last = installments.at(-1)?.dueDate;
        if (last && inside(last)) rows.push({...base,expiry:formatDate(last)});
        break;
      }
      case "disbursement":
        if (inside(loan.disburseDate)) rows.push({...base,net:loan.net,fees:round(loan.amount-loan.net),
          voucher:vouchers.get(loan.voucherId),mode:state.heads.find(h=>h.id===loan.disburseHeadId)?.book || ""});
        break;
      case "customer":
        rows.push({...base,date:formatDate(loan.createdOn),status:loan.status});
        break;
      default: rows.push(base);
    }
  }
  const filters = ["branch","customerId","loan","employee",...(["accounts","default"].includes(kind)?[]:["from"]),"to","q"];
  const note = kind === "recovery" ? "Balances are shown after each receipt." : kind === "recovery-new"
    ? "Period collected uses both dates. Collected and balances include all receipts through the end date."
    : to ? "As of "+formatDate(to) : "All posted entries. Set Till Date for a historical balance.";
  if (rows.length && kind !== "customer") {
    const total = {_tone:"total",branch:"Total"};
    for (const key of keys) {
      if (kind === "recovery" && ["principalDue","totalDue"].includes(key)) continue;
      if (numeric.has(key) || key === "count") total[key] = sum(rows,key);
    }
    rows.push(total);
  }
  return {title,columns,rows,filters,customers:[...customers.values()],loans,note};
}

// The four cash/bank checklists share the same approved voucher journal.
export function voucherChecklist(state, user, slug, query, screen) {
  if (!/^(cash|bank)-(receipt|payment)-report$/.test(slug)) return screen;
  const book = slug.startsWith("bank") ? "Bank" : "Cash";
  const side = slug.includes("receipt") ? "dr" : "cr";
  const branches = state.branches.filter(b => inScope(user,b.id));
  const heads = state.heads.filter(h => h.book === book);
  const from = query.from || businessTodayISO(), to = query.to || from;
  const parties = new Set(), rows = [];
  const headers = ["SNo.","Date","Account","Voucher No.","Narration","User","Amount","Branch"];
  for (const voucher of state.vouchers) {
    if (voucher.status !== "Approved" || voucher.type === "OP") continue;
    const branch = branches.find(b => b.id === voucher.branchId);
    if (!branch) continue;
    const cashier = state.users.find(u => u.id === voucher.by)?.username || "";
    for (const line of voucher.lines) {
      const head = heads.find(h => h.id === line.headId);
      if (!head || !(line[side] > 0)) continue;
      parties.add(voucher.narration);
      if (query.searched !== "1" || voucher.date < from || voucher.date > to) continue;
      if (query.branch && !["Select",branch.code,branch.id].includes(query.branch)) continue;
      if (query.bank && !["All",head.id].includes(query.bank)) continue;
      if (query.party && !["All",voucher.narration].includes(query.party)) continue;
      if (query.cashier && query.cashier !== "All" && cashier.toLowerCase() !== query.cashier.toLowerCase()) continue;
      rows.push([rows.length+1,formatDate(voucher.date),head.name,voucher.no,voucher.narration,cashier,Number(line[side]).toFixed(2),branch.name]);
    }
  }
  const all = {value:"All",label:"All"};
  return {...screen, from, to, headers, rows,
    branches:[{value:"Select",label:"All branches"},...branches.map(b=>({value:b.code,label:b.name}))],
    parties:[all,...Array.from(parties,label=>({value:label,label}))],
    banks:book === "Bank" ? [all,...heads.map(h=>({value:h.id,label:h.name}))] : undefined};
}
