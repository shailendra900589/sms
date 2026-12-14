import test from "node:test";
import assert from "node:assert/strict";
import { loanSnapshot, localLoanReport } from "../lib/loanReporting.js";
import { buildDoc } from "../lib/docs.js";

const schedule = [
  {id:"a", loanId:"l", n:1, dueDate:"2027-01-14", principal:1910.28, interest:220, collection:10, total:2140.28},
  {id:"b", loanId:"l", n:2, dueDate:"2027-02-14", principal:1945.30, interest:184.98, collection:10, total:2140.28},
];
const payment = {id:"r", loanId:"l", date:"2027-01-14", amount:2140.28, voucherId:"v", mode:"Cash",
  allocation:{inst:[{id:"a", principal:1910.28, interest:220, collection:10}]}};
const loan = {id:"l", loanNo:"TEST", customerId:"c", branchId:"b", disburseDate:"2026-12-14", amount:3855.58};
const state = {settings:{company:{}}, branches:[{id:"b",name:"Demo"}], customers:[{id:"c",name:"Test"}],
  vouchers:[{id:"v",no:"TEST-1"}], loans:[loan], collections:[payment], installments:schedule, settlements:[]};
const user = {group:"Admin"};

test("cutoff excludes future receipts, includes date itself and respects branch scope", () => {
  const report = (to,u=user) => localLoanReport("accounts", state, {to},u).rows[0];
  assert.equal(report("2027-01-13").totalDue,4280.56);
  const row = report("2027-01-14");
  assert.equal(row.totalPaid,2140.28);
  assert.equal(row.principalDue,1945.30);
  assert.equal(row.totalDue,2140.28);
  assert.equal(row.chargeDue,10);
  assert.equal(report("2027-01-14",{group:"Staff",branchId:"other"}),undefined);
});

test("old receipt stays unchanged after later payments on the same day", () => {
  const later = {...payment,id:"r2", amount:100, allocation:{inst:[{id:"b", principal:100}]}};
  const doc = buildDoc({...state,collections:[payment,later]},"print-individual-receipt","r");
  const meta = Object.fromEntries(doc.meta);
  assert.equal(meta["Scheduled balance after receipt"],"2,140.28");
  assert.equal(meta["Receipt No"],"TEST-1");
  assert.equal(loanSnapshot(schedule,[payment,later]).totalDue,2040.28);
});

test("late fees and advances do not reduce scheduled principal", () => {
  const extra = {...payment, amount:2200.28, allocation:{...payment.allocation,late:50,extra:10}};
  const result = loanSnapshot(schedule,[extra]);
  assert.equal(result.totalPaid,2200.28);
  assert.equal(result.totalDue,2140.28);
  assert.equal(result.principalDue,1945.30);
});
