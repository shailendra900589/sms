export const ARRAY_KEYS = [
  "branches",
  "designations",
  "loanTypes",
  "plans",
  "users",
  "backDates",
  "customers",
  "loans",
  "installments",
  "collections",
  "settlements",
  "settleRequests",
  "extras",
  "groups",
  "heads",
  "vouchers",
  "employees",
  "attendance",
  "salaryHeads",
  "slips",
  "notices",
  "transfers",
];

export function blankState() {
  const state = {
    settings: {
      company: {
        name: "Super Bond Micro Services Foundation",
        address: "",
        web: "",
        phone: "",
      },
      timings: { timeIn: "09:00", timeOut: "19:00", active: false },
      sms: { events: {}, emails: [] },
    },
  };
  for (const key of ARRAY_KEYS) state[key] = [];
  return state;
}

function businessLoanType(state) {
  const hit = (state.loanTypes || []).find((row) => /business/i.test(String(row.name || "")));
  if (hit) return { ...hit, name: "BUSINESS" };
  return { id: "lt1", name: "BUSINESS" };
}

const LEGACY_BOUNCE_UNDER = 50;
const LEGACY_BOUNCE_OVER = 100;
const STANDARD_BOUNCE_UNDER = 290;
const STANDARD_BOUNCE_OVER = 390;

function legacyBouncePair(under, over) {
  const u = Number(under);
  const o = Number(over);
  return u === LEGACY_BOUNCE_UNDER && o === LEGACY_BOUNCE_OVER;
}

function applyStandardFlatBounce(state) {
  for (const plan of state.plans || []) {
    if (legacyBouncePair(plan.lateUnder, plan.lateOver)) {
      plan.lateUnder = STANDARD_BOUNCE_UNDER;
      plan.lateOver = STANDARD_BOUNCE_OVER;
    }
  }
  for (const loan of state.loans || []) {
    if (loan.bounceType && loan.bounceType !== "Flat") continue;
    if (legacyBouncePair(loan.lateUnder, loan.lateOver)) {
      loan.lateUnder = STANDARD_BOUNCE_UNDER;
      loan.lateOver = STANDARD_BOUNCE_OVER;
    }
    if (loan.bounceType === "Flat" && num(loan.bounceAmount) === LEGACY_BOUNCE_UNDER) {
      loan.bounceAmount = STANDARD_BOUNCE_UNDER;
    }
  }
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function applyBusinessOnlyLoanCatalog(state) {
  const business = businessLoanType(state);
  state.loanTypes = [business];

  let plans = (state.plans || []).filter((row) => row.loanTypeId === business.id);
  if (!plans.length) {
    const fallback = (state.plans || []).find((row) => /business|saral|msme/i.test(String(row.name || "")))
      || (state.plans || [])[0];
    if (fallback) {
      plans = [{ ...fallback, loanTypeId: business.id, name: "BUSINESS" }];
    }
  } else {
    plans = plans.map((row, index) => (index === 0 ? { ...row, name: "BUSINESS" } : row));
  }
  state.plans = plans;
  const plan = state.plans[0];

  for (const loan of state.loans || []) {
    if (loan.loanTypeId && loan.loanTypeId !== business.id) loan.loanTypeId = business.id;
    if (plan && (!loan.planId || !(state.plans || []).some((row) => row.id === loan.planId))) {
      loan.planId = plan.id;
      loan.planName = plan.name;
      loan.rate = loan.rate || plan.annualRate;
      loan.method = loan.method || plan.interestMethod;
    }
  }

  for (const user of state.users || []) {
    user.loanTypeIds = [business.id];
  }
}

export function normalizeState(input) {
  const base = blankState();
  const state = { ...base, ...(input || {}), settings: { ...base.settings, ...(input?.settings || {}) } };
  state.settings.company = { ...base.settings.company, ...(input?.settings?.company || {}) };
  state.settings.timings = { ...base.settings.timings, ...(input?.settings?.timings || {}) };
  state.settings.sms = { ...base.settings.sms, ...(input?.settings?.sms || {}) };
  state.settings.sms.events = { ...(input?.settings?.sms?.events || {}) };
  state.settings.sms.emails = Array.isArray(input?.settings?.sms?.emails) ? input.settings.sms.emails : [];
  for (const key of ARRAY_KEYS) {
    state[key] = Array.isArray(input?.[key]) ? input[key] : [];
  }
  applyBusinessOnlyLoanCatalog(state);
  applyStandardFlatBounce(state);
  return state;
}
