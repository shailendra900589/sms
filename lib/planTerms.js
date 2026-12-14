import { num } from "./guard.js";

export function sameNumber(left, right) {
  const a = Number(left);
  const b = Number(right);
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 0.00001;
}

export function rateKey(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(2) : "";
}

export function totalAnnualRoi(row) {
  const n = num(row?.annualRate) + num(row?.collectionPct);
  return Math.round(n * 100000) / 100000;
}

export function roiLabel(row) {
  const n = totalAnnualRoi(row);
  return Number.isFinite(n) ? String(n) : "";
}

export function rateSlabs(plan) {
  if (!plan) return [];
  return [{ annualRate: plan.annualRate, collectionPct: plan.collectionPct }, ...(plan.rateRows || [])]
    .filter((row) => rateKey(row?.annualRate));
}

export function feeSlabs(plan) {
  if (!plan) return [];
  return [{ processingPct: plan.processingPct, documentPct: plan.documentPct, gstPct: plan.gstPct }, ...(plan.feeRows || [])]
    .filter((row) => rateKey(row?.processingPct) || rateKey(row?.documentPct) || rateKey(row?.gstPct));
}

export function matchRate(plan, rate) {
  const slabs = rateSlabs(plan);
  const byTotal = slabs.find((row) => sameNumber(totalAnnualRoi(row), rate));
  const byAnnual = slabs.find((row) => sameNumber(row.annualRate, rate));
  if (byTotal && byAnnual && byTotal !== byAnnual) return byAnnual;
  return byTotal || byAnnual || null;
}

export function matchPlan(plans, { loanTypeId, rate } = {}) {
  const pool = (plans || []).filter((plan) => !loanTypeId || plan.loanTypeId === loanTypeId);
  return pool.find((plan) => matchRate(plan, rate)) || null;
}

export function feeChoiceTotalPct(slab) {
  return num(slab?.processingPct) + num(slab?.documentPct);
}

/** Stable value for a fee slab (stored on loan form as processingPct). */
export function feeSlabKey(slab) {
  if (!slab) return "";
  const proc = rateKey(slab.processingPct);
  const doc = rateKey(slab.documentPct);
  const gst = rateKey(slab.gstPct);
  if (!proc && !doc && !gst) return "";
  return `${proc || "0.00"}:${doc || "0.00"}:${gst || "0.00"}`;
}

export function solePlanForType(plans, loanTypeId) {
  if (!loanTypeId) return null;
  const pool = (plans || []).filter((plan) => plan.loanTypeId === loanTypeId);
  return pool.length === 1 ? pool[0] : null;
}

export function planForFeeChoices(plans, form = {}) {
  return matchPlan(plans, form) || solePlanForType(plans, form.loanTypeId);
}

export function matchFee(plan, token) {
  if (token === "" || token == null) return null;
  const slabs = feeSlabs(plan);
  const key = String(token);
  const byKey = slabs.find((row) => feeSlabKey(row) === key);
  if (byKey) return byKey;
  const byProc = slabs.find((row) => sameNumber(row.processingPct, token));
  if (byProc) return byProc;
  return slabs.find((row) => sameNumber(feeChoiceTotalPct(row), token)) || null;
}

export function rateChoices(plans, loanTypeId) {
  const seen = new Set();
  const options = [];
  for (const plan of (plans || []).filter((row) => !loanTypeId || row.loanTypeId === loanTypeId)) {
    for (const slab of rateSlabs(plan)) {
      const key = roiLabel(slab);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      options.push(key);
    }
  }
  return options;
}

export function feeChoices(plan) {
  const seen = new Set();
  const options = [];
  for (const slab of feeSlabs(plan)) {
    const value = feeSlabKey(slab);
    const label = rateKey(feeChoiceTotalPct(slab)) || value;
    if (!value || seen.has(value)) continue;
    seen.add(value);
    options.push({ value, label });
  }
  return options;
}

export function feeChoiceValues(plan) {
  return feeChoices(plan).map((row) => row.value);
}

export function withinPlanAmount(plan, amount) {
  const value = num(amount);
  const min = num(plan?.minAmount);
  const max = num(plan?.maxAmount);
  if (value < min) return false;
  if (max > 0 && value > max) return false;
  return true;
}
