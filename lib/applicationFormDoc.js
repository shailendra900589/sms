import { APPLICATION_FORM_CHECKS, APPLICATION_FORM_TEXT } from "./applicationFormFields.js";
import { formatMoney } from "./format.js";
import { emiAmount, feeBreakup, scheduleTotals } from "./finance.js";
import { findDistrict, STATES } from "./places.js";

function splitDate(iso) {
  const [y, m, d] = String(iso || "").slice(0, 10).split("-");
  return { day: d || "", month: m || "", year: y || "" };
}

function stateName(code) {
  return STATES.find((row) => row.value === code)?.label || code || "";
}

function districtName(code) {
  return findDistrict(code)?.label || code || "";
}

function pickBusinessType(loan) {
  const text = `${loan.purpose || ""} ${loan.planName || ""} ${loan.business?.name || ""}`.toLowerCase();
  if (text.includes("shop")) return "Shop";
  if (text.includes("manufact")) return "Manufacturing";
  if (text.includes("service")) return "Service";
  return "Other";
}

function show(value) {
  const clean = value === null || value === undefined ? "" : String(value).trim();
  return clean;
}

function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export function buildApplicationForm(state, pack) {
  const { loan, customer, branch } = pack;
  const fee = loan.fee || feeBreakup(loan, loan.amount);
  const totals = scheduleTotals({
    amount: loan.amount,
    rate: loan.rate,
    tenure: loan.tenure,
    method: loan.method || "Flat",
    frequency: loan.frequency || "Monthly",
    startDate: loan.startDate || loan.createdOn || loan.disburseDate,
  });
  const stored = state.installments.filter((row) => row.loanId === loan.id).sort((a, b) => a.n - b.n);
  const closing = stored[stored.length - 1]?.dueDate || "";
  const guarantor = (Array.isArray(loan.guarantors) && loan.guarantors[0]) || {};
  const priorLoans = state.loans.some((row) => row.customerId === customer.id && row.id !== loan.id && row.disburseDate);
  const business = loan.business || {};
  const dob = splitDate(customer.dob);
  const businessStart = splitDate(business.startDate || loan.createdOn);
  const loanDate = splitDate(loan.disburseDate || loan.createdOn);
  const closingDate = splitDate(closing);
  const gender = customer.gender || "";
  const marital = customer.maritalStatus || "";
  const ownership = String(customer.residenceType || "").toLowerCase();
  const bizType = pickBusinessType(loan);
  const frequency = loan.frequency || "Monthly";
  const payCash = true;
  const payBank = Boolean(loan.mandateBank || loan.disburseHeadId);
  const autoDebit = String(loan.mandateStatus || "").toLowerCase().includes("active") || String(loan.mandateStatus || "").toLowerCase().includes("given");
  const gDob = splitDate(guarantor.dob);

  const values = {
    branch: show(branch.name).toUpperCase(),
    branchCode: show(branch.code),
    applicantName: show(customer.name).toUpperCase(),
    dobDay: dob.day,
    dobMonth: dob.month,
    dobYear: dob.year,
    guardian: show(customer.guardian).toUpperCase(),
    genderMale: gender === "Male",
    genderFemale: gender === "Female",
    genderOther: gender === "Other",
    maritalMarried: marital === "Married",
    maritalUnmarried: marital === "Unmarried",
    mobile: show(customer.mobile),
    alternateMobile: show(customer.alternateMobile),
    aadhaar: show(customer.aadhaar || customer.aadhaarLast4),
    pan: show(customer.pan),
    nominee: show(customer.nominee).toUpperCase(),
    nomineeRelation: show(customer.nomineeRelation),
    nomineeAge: show(customer.nomineeAge),
    address: show(customer.address).toUpperCase(),
    postOffice: show(customer.postOffice),
    district: show(districtName(customer.districtCode) || customer.city).toUpperCase(),
    state: show(stateName(customer.stateCode)).toUpperCase(),
    pin: show(customer.pin),
    businessName: show(business.name || customer.occupation || loan.purpose).toUpperCase(),
    bizShop: bizType === "Shop",
    bizService: bizType === "Service",
    bizManufacturing: bizType === "Manufacturing",
    bizOther: bizType === "Other",
    ownOwned: ownership === "owned",
    ownRented: ownership === "rented",
    businessLocation: show(business.address || customer.address).toUpperCase(),
    bizStartDay: businessStart.day,
    bizStartMonth: businessStart.month,
    bizStartYear: businessStart.year,
    existingYes: priorLoans,
    existingNo: !priorLoans,
    bizIncome: customer.income != null ? formatMoney(customer.income) : "",
    bizExpense: customer.expenses != null ? formatMoney(customer.expenses) : "",
    bankName: show(customer.bankName),
    bankBranch: show(customer.bankBranch),
    accountNo: show(customer.accountNo),
    ifsc: show(customer.ifsc),
    memberId: show(customer.code),
    loanId: show(loan.loanNo || loan.applicationNo),
    loanDay: loanDate.day,
    loanMonth: loanDate.month,
    loanYear: loanDate.year,
    loanAmount: formatMoney(loan.amount),
    fileCharge: formatMoney(fee.document),
    processing: formatMoney(fee.processing),
    gst: formatMoney(fee.gst),
    insurance: formatMoney(fee.insurance),
    disbursement: formatMoney(fee.net ?? loan.net),
    interest: formatMoney(loan.interestAmount ?? totals.interest),
    loanTotal: formatMoney(round2(Number(loan.amount) + Number(loan.interestAmount ?? totals.interest))),
    freqDaily: frequency === "Daily",
    freqWeekly: frequency === "Weekly",
    freqMonthly: frequency === "Monthly",
    payCash,
    payBank,
    emiAmount: formatMoney(
      Number.isFinite(Number(loan.roundEmi)) && typeof loan.roundEmi !== "boolean" && Number(loan.roundEmi) > 0
        ? loan.roundEmi
        : totals.emi || emiAmount(loan.amount, loan.rate, loan.tenure, loan.method || "Flat", loan.frequency || "Monthly"),
    ),
    emiCount: show(loan.tenure),
    repayCash: !autoDebit,
    repayAuto: autoDebit,
    interestRate: show(String(loan.rate || "").replace(/%/g, "")),
    closingDay: closingDate.day,
    closingMonth: closingDate.month,
    closingYear: closingDate.year,
    guarantorName: show(guarantor.name || loan.guarantor).toUpperCase(),
    guarantorDobDay: gDob.day,
    guarantorDobMonth: gDob.month,
    guarantorDobYear: gDob.year,
    guarantorFather: show(guarantor.father).toUpperCase(),
    guarantorMobile: show(guarantor.mobile || loan.guarantorMobile),
    guarantorAadhaar: show(guarantor.aadhaar),
    guarantorPan: show(guarantor.pan),
    guarantorAddress: show(guarantor.address).toUpperCase(),
    guarantorPin: show(guarantor.pin),
    ref1Name: show(customer.knownName1).toUpperCase(),
    ref1Mobile: show(customer.knownContact1),
    ref2Name: show(customer.knownName2).toUpperCase(),
    ref2Mobile: show(customer.knownContact2),
  };

  return {
    layout: "application-form-fill",
    title: "Application Form",
    templateUrl: "/forms/ND_FROM.pdf",
    textFields: APPLICATION_FORM_TEXT,
    checkFields: APPLICATION_FORM_CHECKS,
    values,
  };
}