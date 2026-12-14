import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const SOURCE_REPORTS = {
  MemberReport: "Customer Report",
  EmployeeReport: "Employee Report",
  CollDemSheet: "Collection & Demand Sheet",
  Disbursement_Det_Report: "Disbursement Report",
  Recovery_Coll_Det_Report: "Recovery Collection Report",
  RecoverySummaryReport: "New Recovery Summary Report",
  SettledReportNews: "Settlement Report",
  ClosedLoanAccounts: "Closed Loan Accounts Report",
  ExtraAmountReport: "Extra Paid Amount Report",
  LoanExpiryReport: "Loan Expiry Report",
  LoanGrantorReport: "Loan Grantor Report",
  LoanCard: "Loan Card",
  LoanAccountReport: "Loan Accounts Report",
  DefaultLoanAccount: "Default Loan Accounts(Due Installments)",
  MandatesReport: "Mandates Report",
  MandatesOnDateReport: "Current Mandates Report",
  RevokeMandatesReport: "Revoke Mandates Report",
};

async function entries() {
  const directory = process.env.NDFA_REPORT_EXPORT_DIR;
  if (!directory) return [];
  const raw = await readFile(join(directory, "manifest.json"), "utf8").catch((error) => {
    if (error.code === "ENOENT") return "[]";
    throw error;
  });
  return JSON.parse(raw).flatMap(({ report, exports = [] }) => {
    if (!Object.hasOwn(SOURCE_REPORTS, report)) return [];
    return exports.filter(({ file, sha256 }) =>
      (file === `${report}.xls` || file === `${report}.doc`) && /^[a-f0-9]{64}$/.test(sha256),
    ).map((entry) => ({ ...entry, title: SOURCE_REPORTS[report] }));
  });
}

export async function reportExportLinks() {
  return (await entries()).map(({ file, title }) => ({
    label: `${title} (${file.endsWith(".xls") ? "Excel" : "Word"})`,
    href: `/api/report-export?file=${encodeURIComponent(file)}`,
    download: true,
  }));
}

export async function reportExport(file) {
  const entry = (await entries()).find((row) => row.file === file);
  if (!entry) return null;
  const bytes = await readFile(join(process.env.NDFA_REPORT_EXPORT_DIR, entry.file));
  if (createHash("sha256").update(bytes).digest("hex") !== entry.sha256) throw new Error("Report export checksum mismatch");
  return { ...entry, bytes };
}
