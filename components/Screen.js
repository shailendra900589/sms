"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { flushSync } from "react-dom";
import { api } from "./api";
import { cachedJson, forgetJson, loadJson, screenUrl, warmScreen } from "./screenStore";
import { UPLOAD_MAX_BYTES } from "../lib/uploadLimits.js";
import { bounceCharge, registrationBounce, registrationQuote, scheduleTotals } from "../lib/finance";
import { feeChoiceValues, feeChoices, matchFee, matchPlan, planForFeeChoices, rateChoices, totalAnnualRoi, withinPlanAmount } from "../lib/planTerms";
import { findDistrict, listDistricts, STATES } from "../lib/places";
import { OPERATORS, PERMISSION_ROLES, treeFor } from "../lib/permissions";
import { businessTodayISO, formatMoney, formatStamp, todayISO } from "../lib/format";
import { asSelectItems, sortOptionsByLabel } from "../lib/selectOptions";
import { Select } from "./SearchSelect";
import dynamic from "next/dynamic";
import AppLoader, { workLabel } from "./AppLoader";
import AccountDesk from "./AccountDesk";
import { usePageVisit } from "./pageVisit";

const ApplicationFormDoc = dynamic(() => import("./ApplicationFormDoc"));
const MandateEmiDebit = dynamic(() => import("./MandateEmiDebit"));
const MandateSetuCheckout = dynamic(() => import("./MandateSetuCheckout"));
const MandateNotificationControls = dynamic(() => import("./MandateSetuCheckout").then(m => m.MandateNotificationControls));
const MandateOpsBar = dynamic(() => import("./MandateSetuCheckout").then(m => m.MandateOpsBar));

const STATUSES = ["Running", "Approved", "Pending", "NPA", "Closed", "Rejected", "Paid", "Partial", "Due", "Active", "Uploaded"];

export default function Screen({ slug, initial, problem = "" }) {
  const [query, setQuery] = useState({});
  const [querySlug, setQuerySlug] = useState(slug);
  const [shown, setShown] = useState(initial);
  const [shownSlug, setShownSlug] = useState(slug);
  const [error, setError] = useState(problem);
  const [message, setMessage] = useState("");
  const [stamp, setStamp] = useState("");
  const busy = useRef(false);
  const epoch = useRef(0);
  const [loading, setLoading] = useState(!initial);
  const [working, setWorking] = useState("");
  if (querySlug !== slug) {
    const hit = cachedJson(screenUrl(slug));
    setQuerySlug(slug);
    setQuery({});
    setShownSlug(slug);
    setShown(hit?.screen || initial || null);
    setLoading(!(hit?.screen || initial));
    setWorking("");
    setMessage("");
    setError(problem);
  }
  const url = useMemo(() => screenUrl(slug, querySlug === slug ? query : {}), [slug, query, querySlug]);

  useEffect(() => {
    const tick = () => setStamp(formatStamp(new Date()));
    tick();
    const id = setInterval(tick, 30000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!message) return undefined;
    const id = setTimeout(() => setMessage(""), 4000);
    return () => clearTimeout(id);
  }, [message]);

  useLayoutEffect(() => {
    const hit = cachedJson(url);
    if (!hit?.screen) return;
    setShownSlug(slug);
    setShown(hit.screen);
    setLoading(false);
  }, [url, slug]);

  useEffect(() => {
    let live = true;
    const mine = epoch.current;
    const hit = cachedJson(url);
    if (hit?.screen) {
      setShownSlug(slug);
      setShown(hit.screen);
      setLoading(false);
    }
    loadJson(url).then((result) => {
      if (!live || mine !== epoch.current) return;
      setShownSlug(slug);
      setShown(result.screen);
      setError("");
    }).catch((err) => {
      if (live && mine === epoch.current) setError(err.message);
    }).finally(() => {
      if (live && mine === epoch.current) setLoading(false);
    });
    return () => { live = false; };
  }, [url, slug]);

  const data = shownSlug === slug ? shown : initial;

  async function send(body) {
    const { quiet, concurrent, deferRefresh, workingLabel, ...payload } = body;
    if (!concurrent) {
      if (busy.current) return;
      busy.current = true;
      setWorking(workingLabel || workLabel(payload.action));
    }
    setError("");
    try {
      const result = await api("/api/screen", { method: "POST", body: JSON.stringify({ slug, ...payload }) });
      if (!quiet) setMessage(result.message || "Saved");
      if (!concurrent) {
        epoch.current += 1;
        const requestEpoch = epoch.current;
        forgetJson(url);
        if (deferRefresh) return result;
        loadJson(url).then((fresh) => {
          if (requestEpoch !== epoch.current) return;
          setShownSlug(slug);
          setShown(fresh.screen);
        }).catch((err) => setError(err.message));
      }
      return result;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      if (!concurrent) {
        busy.current = false;
        setWorking("");
      }
    }
  }

  return (
    <div className="screen-shell">
      <div className="pagebar">
        <h1>{data?.title || ""}</h1>
        <time>{stamp}</time>
      </div>
      {message && <div className="banner good no-print">{message}</div>}
      {error && <div className="banner bad no-print">{error}</div>}
      {working && <AppLoader label={working} cover="view" />}
      {loading && !data && !working && (
        <div className="panel pad screen-skel" aria-busy="true">
          <span className="skel skel-title" />
          <span className="skel skel-row" />
          <span className="skel skel-row" />
          <span className="skel skel-row" />
        </div>
      )}
      <div key={slug}>
      {data?.kind === "crud" && data.layout !== "plan" && <Crud data={data} send={send} setQuery={setQuery} />}
      {data?.kind === "crud" && data.layout === "plan" && <LoanPlan data={data} send={send} clearError={() => setError("")} />}
      {data?.kind === "matrix" && <Matrix data={data} query={query} setQuery={setQuery} send={send} />}
      {data?.kind === "assign" && <AssignPermission data={data} send={send} />}
      {data?.kind === "sms" && <Sms data={data} send={send} />}
      {data?.kind === "form" && <FormScreen data={data} send={send} />}
      {data?.kind === "company" && <CompanyProfile data={data} send={send} />}
      {data?.kind === "extra" && <ExtraPay data={data} send={send} setQuery={setQuery} />}
      {data?.kind === "backdate" && <BackDate data={data} send={send} />}
      {data?.kind === "loan" && <Loan screenSlug={slug} data={data} send={send} setQuery={setQuery} setMessage={setMessage} />}
      {data?.kind === "collect" && <Collect data={data} query={query} setQuery={setQuery} send={send} />}
      {data?.kind === "mandate-emi-debit" && <MandateEmiDebit key={slug} screenSlug={slug} data={data} query={query} setQuery={setQuery} send={send} />}
      {data?.kind === "settle" && <Settle data={data} query={query} setQuery={setQuery} send={send} />}
      {data?.kind === "disburse" && <Disburse data={data} send={send} />}
      {data?.kind === "document-review" && <DocumentReview data={data} send={send} />}
      {data?.kind === "rows" && <Rows data={data} send={send} />}
      {data?.kind === "delete-disbursement" && <DeleteDisbursement data={data} setQuery={setQuery} send={send} />}
      {data?.kind === "delete-recovery" && <DeleteRecovery data={data} setQuery={setQuery} send={send} />}
      {data?.kind === "print" && <Print data={data} query={query} setQuery={setQuery} send={send} />}
      {data?.kind === "hub" && <Hub data={data} />}
      {data?.kind === "report" && <Report data={data} query={query} setQuery={setQuery} stamp={stamp} slug={slug} />}
      {data?.kind === "voucher" && <Voucher data={data} send={send} />}
      {data?.kind === "account" && <AccountDesk data={data} send={send} setQuery={setQuery} />}
      {data?.kind === "attendance" && <Attendance data={data} query={query} setQuery={setQuery} send={send} />}
      {data?.kind === "salary" && <Salary data={data} query={query} setQuery={setQuery} send={send} />}
      </div>
    </div>
  );
}

function blank(fields = []) {
  const values = {};
  for (const field of fields) {
    if (field.type === "checkbox") values[field.name] = ["active", "read", "add"].includes(field.name);
    else if (field.type === "multiselect") values[field.name] = [];
    else if (field.type === "date") values[field.name] = todayISO();
    else values[field.name] = "";
  }
  return values;
}

function PhotoField({ value, onChange }) {
  const [error, setError] = useState("");
  const currentRead = useRef(null);
  useEffect(() => () => currentRead.current?.abort(), []);
  return <>
    <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      currentRead.current?.abort();
      if (!file) return;
      if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > UPLOAD_MAX_BYTES) {
        setError("Choose a JPG, PNG or WebP photo up to 100 KB.");
        return;
      }
      setError("");
      const reader = new FileReader();
      currentRead.current = reader;
      reader.onload = () => onChange(reader.result);
      reader.onerror = () => setError("The photo could not be read.");
      reader.readAsDataURL(file);
    }} />
    {error && <small role="alert">{error}</small>}
    {value && <span>
      <img src={value} alt="Employee photo" width="96" height="96" style={{ objectFit: "cover" }} />
      <button type="button" className="btn ghost" onClick={() => {
        currentRead.current?.abort();
        setError("");
        onChange("");
      }}>Remove photo</button>
    </span>}
  </>;
}

function Fields({ fields, values, onChange }) {
  return (
    <div className="grid">
      {(fields || []).map((field) => (
        <label key={field.name} className={field.wide ? "wide" : ""}>
          <span>{field.label}{field.required ? " *" : ""}</span>
          {field.type === "select" && (
            <Select
              value={values[field.name] ?? ""}
              placeholder="Select"
              items={field.options || []}
              onChange={(event) => onChange(field.name, event.target.value)}
            />
          )}
          {field.type === "multiselect" && (
            <select multiple value={values[field.name] || []} onChange={(event) => onChange(field.name, [...event.target.selectedOptions].map((option) => option.value))}>
              {sortOptionsByLabel(field.options || []).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          )}
          {field.type === "checkbox" && <input type="checkbox" checked={Boolean(values[field.name])} onChange={(event) => onChange(field.name, event.target.checked)} />}
          {field.type === "textarea" && <textarea value={values[field.name] ?? ""} onChange={(event) => onChange(field.name, event.target.value)} />}
          {field.type === "photo" && <PhotoField value={values[field.name]} onChange={(value) => onChange(field.name, value)} />}
          {!["select", "multiselect", "checkbox", "textarea", "photo"].includes(field.type) && (
            <input type={field.type || "text"} value={values[field.name] ?? ""} onChange={(event) => onChange(field.name, event.target.value)} />
          )}
        </label>
      ))}
    </div>
  );
}

function DataTable({ columns = [], rows = [], onEdit, onDelete, buttons, onAction, sheet = false, caps = false, tableClass = "" }) {
  const [page, setPage] = useState(0);
  const [painted, setPainted] = useState(sheet ? Math.min(rows.length, 48) : rows.length);
  const filtered = rows;
  const size = sheet ? filtered.length || 1 : 20;
  const head = sheet ? filtered.slice(0, painted) : filtered.slice(page * size, page * size + size);
  const totals = sheet && painted < filtered.length ? filtered.filter((row, index) => index >= painted && row.tone === "total") : [];
  const slice = totals.length ? [...head, ...totals] : head;
  const actionLabel = buttons?.length > 1 ? "Action" : (buttons?.[0]?.label || (onDelete && !onEdit ? "Delete" : "Edit"));
  const paintMark = `${rows.length}:${rows[0]?.id ?? ""}:${rows[rows.length - 1]?.id ?? ""}`;
  useEffect(() => setPage(0), [rows.length]);
  useEffect(() => {
    if (!sheet) return;
    setPainted(Math.min(rows.length, 48));
  }, [sheet, paintMark, rows.length]);
  useEffect(() => {
    if (!sheet || painted >= rows.length) return undefined;
    const id = requestAnimationFrame(() => setPainted((value) => Math.min(rows.length, value + 120)));
    return () => cancelAnimationFrame(id);
  }, [sheet, painted, rows.length]);
  useEffect(() => {
    if (!sheet) return undefined;
    const showAll = () => flushSync(() => setPainted(rows.length));
    window.addEventListener("beforeprint", showAll);
    return () => window.removeEventListener("beforeprint", showAll);
  }, [sheet, rows.length]);
  return (
    <div className="records">
      <div className={`table-wrap${tableClass ? ` ${tableClass}-wrap` : ""}`}>
        <table className={[caps ? "caps" : "", tableClass].filter(Boolean).join(" ") || undefined}>
          <thead>
            <tr>
              {columns.map((column) => <th key={column.key} className={column.numeric ? "num" : ""}>{column.label}</th>)}
              {(onEdit || onDelete || buttons) && <th className="no-print">{actionLabel}</th>}
            </tr>
          </thead>
          <tbody>
            {slice.length === 0 && <tr className="empty"><td colSpan={columns.length + 1}>No records</td></tr>}
            {slice.map((row) => (
              <tr key={row.id || JSON.stringify(row.cells || row)} className={row.tone || undefined}>
                {columns.map((column) => <td key={column.key} className={column.numeric ? "num" : ""}>{cellText(column, (row.cells || row)[column.key])}</td>)}
                {(onEdit || onDelete || buttons) && (
                  <td className="no-print row-actions">
                    {onEdit && <button type="button" className="btn ghost" onClick={() => onEdit(row)}>Edit</button>}
                    {onDelete && <button type="button" className="btn bad" onClick={() => onDelete(row)}>Delete</button>}
                    {buttons?.filter((button) => !button.when || button.when(row)).map((button) => <button type="button" key={button.action} className={`btn ${button.tone || ""}`} onClick={() => onAction(button, row)}>{button.label}</button>)}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {filtered.length > size && (
        <div className="pager no-print">
          <button type="button" className="btn ghost" disabled={page === 0} onClick={() => setPage((value) => value - 1)}>Previous</button>
          <span>{page + 1} / {Math.ceil(filtered.length / size)}</span>
          <button type="button" className="btn ghost" disabled={(page + 1) * size >= filtered.length} onClick={() => setPage((value) => value + 1)}>Next</button>
        </div>
      )}
    </div>
  );
}

function cellText(column, value) {
  if (value === "" || value === null || value === undefined || typeof value === "object") return "";
  if (typeof value === "string" && /^https?:\/\//i.test(value)) return <a href={value} target="_blank" rel="noreferrer">{value}</a>;
  if (column.numeric && value !== "") return column.plain ? Number(value).toFixed(2) : formatMoney(value);
  if (STATUSES.includes(value)) return <span className={`badge ${value}`}>{value}</span>;
  return value;
}

function Crud({ data, send, setQuery }) {
  const [employeeCode, setEmployeeCode] = useState("");
  const [values, setValues] = useState(() => blank(data.fields));
  const [id, setId] = useState("");
  useEffect(() => { if (!id) setValues(blank(data.fields)); }, [data.fields, id]);
  const searchCustomers = (filters) => {
    setId("");
    setValues(blank(data.fields));
    setQuery({ ...filters, customerSearch: "1" });
  };
  return (
    <section className="panel">
      <div className="pad">
        {data.customerSearch && <div className="filters sheetbar">
          <BranchFilter branches={data.customerSearch.branches} value={data.customerSearch.branchId || ""} onChange={(branchId) => searchCustomers({ branchId })} />
          <label><span>Application No</span><Select value={data.customerSearch.applicationNo} onChange={(event) => searchCustomers({
            branchId: data.customerSearch.branchId, applicationNo: event.target.value,
          })}>
            <option value="">All applications</option>
            {data.customerSearch.applications.map((application) => <option key={application.value} value={application.value}>{application.label}</option>)}
          </Select></label>
        </div>}
        {data.searchByEmployeeCode && <form className="filters" onSubmit={(event) => {
          event.preventDefault();
          setQuery({ employeeCode, employeeSearch: "1" });
        }}>
          <label><span>Employee ID</span><input value={employeeCode} onChange={(event) => setEmployeeCode(event.target.value)} /></label>
          <button className="btn">View</button>
        </form>}
        {(data.canAdd || id) && (
          <div className="entry">
            <Fields key={id} fields={data.fields} values={values} onChange={(name, value) => setValues((current) => ({ ...current, [name]: value }))} />
            <div className="actions">
              <button type="button" className="btn ghost" onClick={() => { setId(""); setValues(blank(data.fields)); }}>New</button>
              {id && <button type="button" className="btn ghost" onClick={() => { setId(""); setValues(blank(data.fields)); }}>Cancel</button>}
              <button type="button" className="btn" onClick={async () => { const ok = await send({ action: "save", id, ...values }); if (ok) { setId(""); setValues(blank(data.fields)); } }}>Save</button>
            </div>
          </div>
        )}
        <DataTable columns={data.columns} rows={data.rows} onEdit={data.canEdit ? (row) => { setId(row.id); setValues(row.values); } : null} onDelete={data.canDelete ? (row) => { if (confirm("Delete this record?")) send({ action: "delete", id: row.id }); } : null} />
      </div>
    </section>
  );
}

function planBlank() {
  return {
    loanTypeId: "",
    name: "",
    minAmount: "0",
    maxAmount: "0",
    legal: "0",
    annualRate: "",
    collectionPct: "",
    processingPct: "",
    documentPct: "",
    gstPct: "",
    latePct: "0",
    lateUnder: "0",
    lateOver: "0",
    graceDays: "0",
    insurance: "0",
    foreclosePct: "0",
    interestMethod: "",
    rateRows: [],
    feeRows: [],
  };
}

function planFixed(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(2) : "0.00";
}

function planShow(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "";
  return String(Math.round(n * 100000) / 100000);
}

function planDecimals(value, digits) {
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(digits) : (0).toFixed(digits);
}

function rateTotal(row) {
  return planShow(totalAnnualRoi(row));
}

function feeTotal(row) {
  return planShow(Number(row.processingPct || 0) + Number(row.documentPct || 0));
}

function planNumber(value) {
  if (String(value ?? "").trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function LoanPlan({ data, send, clearError }) {
  const [values, setValues] = useState(planBlank);
  const [id, setId] = useState("");
  const [rateRows, setRateRows] = useState([]);
  const [feeRows, setFeeRows] = useState([]);
  const [view, setView] = useState(null);
  const [note, setNote] = useState("");
  const types = data.fields.find((field) => field.name === "loanTypeId")?.options || [];
  const set = (name, value) => setValues((current) => ({ ...current, [name]: value }));
  const reset = () => {
    setId("");
    setValues(planBlank());
    setRateRows([]);
    setFeeRows([]);
    setNote("");
  };
  const load = (row) => {
    if (!data.canEdit) return;
    const source = row.values || {};
    setId(row.id);
    setValues({ ...planBlank(), ...source, annualRate: "", collectionPct: "", processingPct: "", documentPct: "", gstPct: "" });
    setRateRows([{ annualRate: source.annualRate, collectionPct: source.collectionPct }, ...(source.rateRows || [])]);
    setFeeRows([{ processingPct: source.processingPct, documentPct: source.documentPct, gstPct: source.gstPct }, ...(source.feeRows || [])]);
    setNote("");
    clearError?.();
  };
  const addRate = () => {
    const annualRate = planNumber(values.annualRate);
    if (annualRate == null) {
      setNote("Enter the annual interest rate, then click Add Row");
      return;
    }
    const collectionPct = planNumber(values.collectionPct) ?? 0;
    setRateRows((rows) => [...rows, { annualRate, collectionPct }]);
    setValues((current) => ({ ...current, annualRate: "", collectionPct: "" }));
    setNote("");
    clearError?.();
  };
  const addFee = () => {
    const processingPct = planNumber(values.processingPct);
    const documentPct = planNumber(values.documentPct);
    const gstPct = planNumber(values.gstPct);
    if (processingPct == null && documentPct == null && gstPct == null) {
      setNote("Enter a processing fee, document charge, or GST, then click Add Row");
      return;
    }
    setFeeRows((rows) => [...rows, { processingPct: processingPct ?? 0, documentPct: documentPct ?? 0, gstPct: gstPct ?? 0 }]);
    setValues((current) => ({ ...current, processingPct: "", documentPct: "", gstPct: "" }));
    setNote("");
    clearError?.();
  };
  const save = async (event) => {
    event.preventDefault();
    const rates = [...rateRows];
    const fees = [...feeRows];
    const pendingRate = planNumber(values.annualRate);
    if (pendingRate != null) rates.push({ annualRate: pendingRate, collectionPct: planNumber(values.collectionPct) ?? 0 });
    const pendingFee = [planNumber(values.processingPct), planNumber(values.documentPct), planNumber(values.gstPct)];
    if (pendingFee.some((value) => value != null)) {
      fees.push({ processingPct: pendingFee[0] ?? 0, documentPct: pendingFee[1] ?? 0, gstPct: pendingFee[2] ?? 0 });
    }
    if (!values.loanTypeId) {
      setNote("Select a loan type");
      return;
    }
    if (!rates.length) {
      setNote("Enter the annual interest rate, then click Add Row");
      return;
    }
    if (!values.interestMethod) {
      setNote("Select an interest method");
      return;
    }
    const rate = rates[0];
    const fee = fees[0] || { processingPct: 0, documentPct: 0, gstPct: 0 };
    const ok = await send({
      action: "save",
      id,
      ...values,
      annualRate: rate.annualRate,
      collectionPct: rate.collectionPct,
      processingPct: fee.processingPct,
      documentPct: fee.documentPct,
      gstPct: fee.gstPct,
      rateRows: rates.slice(1),
      feeRows: fees.slice(1),
      minAmount: values.minAmount === "" ? 0 : values.minAmount,
      insurance: values.insurance === "" ? 0 : values.insurance,
    });
    if (ok) reset();
  };
  const edit = (row) => {
    load(row);
    document.querySelector(".plan-grid")?.closest("form")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const remove = async (row) => {
    const name = row.cells.loanTypeId || "this loan plan";
    if (!window.confirm(`Delete ${name}?`)) return;
    const ok = await send({ action: "delete", id: row.id });
    if (ok && id === row.id) reset();
  };
  const openRates = (row) => {
    const source = row.values || {};
    const index = types.findIndex((option) => option.value === source.loanTypeId);
    setView({
      productId: `P${String(Math.max(index, 0) + 1).padStart(2, "0")}`,
      productName: types.find((option) => option.value === source.loanTypeId)?.label || row.cells.loanTypeId || "",
      fees: [{ processingPct: source.processingPct, documentPct: source.documentPct, gstPct: source.gstPct }, ...(source.feeRows || [])],
      rates: [{ annualRate: source.annualRate, collectionPct: source.collectionPct }, ...(source.rateRows || [])],
    });
  };
  return (
    <>
      {(data.canAdd || id) && (
        <section className="panel">
          <h2>LOAN PLAN MASTER</h2>
          <form className="pad" onSubmit={save}>
            {note && <p className="plan-note">{note}</p>}
            <div className="plan-grid">
              <label><span>Loan Plan Type *</span>
                <Select value={values.loanTypeId} onChange={(event) => set("loanTypeId", event.target.value)}>
                  <option value="">Select Loan Type</option>
                  {types.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </Select>
              </label>
              <label><span>Max.Loan Amount *</span><input value={values.maxAmount} onChange={(event) => set("maxAmount", event.target.value)} /></label>
              <label><span>Legal Charge (Flat) *</span><input value={values.legal} onChange={(event) => set("legal", event.target.value)} /></label>
              <label><span>Annual Intrest Rate(%) *</span><input value={values.annualRate} onChange={(event) => set("annualRate", event.target.value)} /></label>
              <label><span>Collection Charge % *</span><input value={values.collectionPct} onChange={(event) => set("collectionPct", event.target.value)} /></label>
              <div className="plan-add"><button type="button" className="btn" onClick={addRate}>Add Row</button></div>
            </div>
            {rateRows.length > 0 && <SlabTable rows={rateRows} columns={[["annualRate", "Annual Intrest Rate(%)"], ["collectionPct", "Collection Charge (%)"]]} extra={{ label: "Total Annual ROI (%)", value: rateTotal }} onRemove={(index) => setRateRows((rows) => rows.filter((_, i) => i !== index))} />}
            <div className="plan-grid">
              <label><span>Loan Processing Fee (%) *</span><input value={values.processingPct} onChange={(event) => set("processingPct", event.target.value)} /></label>
              <label><span>Document Charge (%) *</span><input value={values.documentPct} onChange={(event) => set("documentPct", event.target.value)} /></label>
              <div className="with-add">
                <label><span>GST on Document Charge (%) *</span><input value={values.gstPct} onChange={(event) => set("gstPct", event.target.value)} /></label>
                <button type="button" className="btn" onClick={addFee}>Add Row</button>
              </div>
            </div>
            {feeRows.length > 0 && <SlabTable rows={feeRows} columns={[["processingPct", "Loan Processing Fee (%)"], ["documentPct", "Document Charge (%)"], ["gstPct", "GST Rate (%)"]]} extra={{ label: "Total Deduction incl. GST (%)", value: feeTotal }} onRemove={(index) => setFeeRows((rows) => rows.filter((_, i) => i !== index))} />}
            <div className="plan-grid late">
              <label><span>Late Fee (%) *</span><input value={values.latePct} onChange={(event) => set("latePct", event.target.value)} /></label>
              <label><span>For EMI less than 500/-*</span><input value={values.lateUnder} onChange={(event) => set("lateUnder", event.target.value)} /></label>
              <label><span>For EMI more than 500/-*</span><input value={values.lateOver} onChange={(event) => set("lateOver", event.target.value)} /></label>
              <label><span>Grace Days *</span><input value={values.graceDays} onChange={(event) => set("graceDays", event.target.value)} /></label>
              <label><span>ForeCloser Charge (%) *</span><input value={values.foreclosePct} onChange={(event) => set("foreclosePct", event.target.value)} /></label>
              <label><span>Intrest Methods *</span>
                <Select value={values.interestMethod} onChange={(event) => set("interestMethod", event.target.value)}>
                  <option value="">Select</option>
                  <option value="Flat">Flat</option>
                  <option value="Reducing">Reducing</option>
                  <option value="Interest">Interest</option>
                </Select>
              </label>
            </div>
            <button type="submit" className="btn">SAVE</button>
          </form>
        </section>
      )}
      <section className="panel">
        <h2>LOAN PLAN DETAILS</h2>
        <div className="pad">
          <div className="table-wrap">
            <table className="plan-list">
              <thead>
                <tr>
                  <th>SR NO.</th>
                  <th>LOAN TYPE</th>
                  <th>MAX LOAN AMOUNT</th>
                  <th>LEGAL CHARGE (FLAT)</th>
                  <th>INTREST RATE & LOAN FEES</th>
                  <th>LATE FEES (%)</th>
                  <th>LATE FEES FOR EMI LESS THAN 500/-</th>
                  <th>LATE FEES FOR EMI MORE THAN 500/-</th>
                  <th>GRACE DAYS</th>
                  <th>FORECLOSER CHARGE (%)</th>
                  <th>INTREST METHOD</th>
                  {(data.canEdit || data.canDelete) && <th>ACTION</th>}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.cells.sno}</td>
                    <td>{row.cells.loanTypeId}</td>
                    <td>{planFixed(row.values.maxAmount)}</td>
                    <td>{planFixed(row.values.legal)}</td>
                    <td><button type="button" className="btn" onClick={() => openRates(row)}>View Interest Rate & Loan Fees</button></td>
                    <td>{planFixed(row.values.latePct)}</td>
                    <td>{planFixed(row.values.lateUnder)}</td>
                    <td>{planFixed(row.values.lateOver)}</td>
                    <td>{planFixed(row.values.graceDays)}</td>
                    <td>{planFixed(row.values.foreclosePct)}</td>
                    <td>{row.values.interestMethod}</td>
                    {(data.canEdit || data.canDelete) && (
                      <td className="plan-actions">
                        {data.canEdit && <button type="button" className="btn" onClick={() => edit(row)}>Edit</button>}
                        {data.canDelete && <button type="button" className="btn bad" onClick={() => remove(row)}>Delete</button>}
                      </td>
                    )}
                  </tr>
                ))}
                {!data.rows.length && <tr><td colSpan={data.canEdit || data.canDelete ? 12 : 11}>No records</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </section>
      {view && (
        <div className="modal plan-modal" onClick={() => setView(null)}>
          <div className="sheet plan-rates" role="dialog" aria-modal="true" aria-label="Interest rate and loan fees" onClick={(event) => event.stopPropagation()}>
            <div className="plan-rate-bar">
              <span>LOAN FEES RATES</span>
              <button type="button" className="plan-rate-x" aria-label="Close" onClick={() => setView(null)}>×</button>
            </div>
            <div className="plan-rate-pad">
              <table className="plan-rate-table">
                <thead><tr><th>Sr. No</th><th>Product Id</th><th>Product Name</th><th>Loan Processing Fees</th><th>Document Charge</th><th>GST</th></tr></thead>
                <tbody>
                  {view.fees.map((row, index) => (
                    <tr key={`fee-${index}`}>
                      <td>{index + 1}</td>
                      <td>{view.productId}</td>
                      <td>{String(view.productName || "").toUpperCase()}</td>
                      <td>{planDecimals(row.processingPct, 5)}</td>
                      <td>{planDecimals(row.documentPct, 5)}</td>
                      <td>{planDecimals(row.gstPct, 5)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="plan-rate-bar"><span>LOAN INTREST RATES</span></div>
            <div className="plan-rate-pad">
              <table className="plan-rate-table">
                <thead><tr><th>Sr No.</th><th>Product Id</th><th>Product Name</th><th>Annual ROI</th><th>Collection Charge</th></tr></thead>
                <tbody>
                  {view.rates.map((row, index) => (
                    <tr key={`rate-${index}`}>
                      <td>{index + 1}</td>
                      <td>{view.productId}</td>
                      <td>{String(view.productName || "").toUpperCase()}</td>
                      <td>{planDecimals(row.annualRate, 2)}</td>
                      <td>{planDecimals(row.collectionPct, 2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="plan-rate-foot">
              <button type="button" className="plan-rate-close" onClick={() => setView(null)}>close</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function SlabTable({ rows, columns, extra, onRemove }) {
  return (
    <table className="plan-slabs">
      <thead>
        <tr>
          <th>SN</th>
          {columns.map(([, label]) => <th key={label}>{label}</th>)}
          {extra && <th>{extra.label}</th>}
          <th>DELETE</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr key={`${index}-${columns.map(([key]) => row[key]).join("-")}`}>
            <td>{index + 1}</td>
            {columns.map(([key]) => <td key={key}>{planShow(row[key])}</td>)}
            {extra && <td>{extra.value(row)}</td>}
            <td>
              <button type="button" className="icon-del" aria-label="Delete" onClick={() => onRemove(index)}>
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M9 3h6l1 2h5v2H3V5h5l1-2zm1 6h2v9h-2V9zm4 0h2v9h-2V9zM6 9h2v9H6V9z" /></svg>
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function AssignPermission({ data, send }) {
  const [role, setRole] = useState("");
  const [operator, setOperator] = useState("");
  const [open, setOpen] = useState({});
  const [checks, setChecks] = useState([]);
  const operators = OPERATORS[role] || [];
  const tree = treeFor(role);
  const active = role === "customer" ? "customer" : operator;
  function load(id) {
    setOperator(id);
    setOpen({});
    setChecks([...(data.profiles?.[id] || [])]);
  }
  function chooseRole(next) {
    setRole(next);
    setOpen({});
    if (next === "customer") load("customer");
    else { setOperator(""); setChecks([]); }
  }
  function idsUnder(node) {
    return [node.id, ...(node.children || []).flatMap(idsUnder)];
  }
  function toggleNode(node) {
    const ids = idsUnder(node);
    const on = checks.includes(node.id);
    setChecks((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (on) next.delete(id);
        else next.add(id);
      }
      return [...next];
    });
  }
  return (
    <div className="permit">
      <section className="panel">
        <h2>OPERATOR DETAILS</h2>
        <div className="pad">
          <label className="role-line"><span>Role</span>
            <Select value={role} onChange={(event) => chooseRole(event.target.value)}>
              <option value="">Select</option>
              {PERMISSION_ROLES.map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}
            </Select>
          </label>
          {operators.length > 0 && (
            <div className="ops">
              {operators.map((row) => (
                <label key={row.id}>
                  <input type="radio" name="operator" checked={operator === row.id} onChange={() => load(row.id)} />
                  <span>{row.label}</span>
                </label>
              ))}
            </div>
          )}
        </div>
      </section>
      <section className="panel">
        <h2>PERMISSION DETAILS</h2>
        <div className="pad">
          {active && <ul className="ptree">{tree.map((node) => <PermitNode key={node.id} node={node} open={open} setOpen={setOpen} checks={checks} toggleNode={toggleNode} />)}</ul>}
          <button type="button" className="btn" onClick={() => send({ action: "save", operator: active, checks })}>Submit</button>
        </div>
      </section>
    </div>
  );
}

function PermitNode({ node, open, setOpen, checks, toggleNode }) {
  const hasChildren = Boolean(node.children?.length);
  const expanded = Boolean(open[node.id]);
  return (
    <li>
      <div className="node">
        {hasChildren ? <button type="button" className="twist" aria-label={expanded ? "Collapse" : "Expand"} onClick={() => setOpen((current) => ({ ...current, [node.id]: !current[node.id] }))}>{expanded ? "−" : "+"}</button> : <button type="button" className="twist blank" tabIndex={-1} aria-hidden="true">+</button>}
        <label>
          <input type="checkbox" checked={checks.includes(node.id)} onChange={() => toggleNode(node)} />
          <span>{node.label}</span>
        </label>
      </div>
      {hasChildren && expanded && (
        <ul>
          {node.children.map((child) => <PermitNode key={child.id} node={child} open={open} setOpen={setOpen} checks={checks} toggleNode={toggleNode} />)}
        </ul>
      )}
    </li>
  );
}

function Matrix({ data, setQuery, send }) {
  const [modules, setModules] = useState(data.modules || []);
  useEffect(() => setModules(data.modules || []), [data.userId, data.modules]);
  function toggle(slug, key) {
    setModules((current) => current.map((row) => row.slug === slug ? { ...row, [key]: !row[key] } : row));
  }
  const packed = Object.fromEntries(modules.map((row) => [row.slug, { view: row.view, add: row.add, edit: row.edit, del: row.del }]));
  return (
    <section className="panel">
      <div className="pad">
        <div className="filters sheetbar"><label><span>User</span>
          <Select value={data.userId || ""} onChange={(event) => setQuery((current) => ({ ...current, userId: event.target.value }))}>
            {(data.users || []).map((user) => <option key={user.value} value={user.value}>{user.label}</option>)}
          </Select>
        </label></div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Menu</th><th>Screen</th><th>View</th><th>Add</th><th>Edit</th><th>Delete</th></tr></thead>
            <tbody>
              {modules.map((row) => (
                <tr key={row.slug}>
                  <td>{row.group}</td><td>{row.label}</td>
                  {["view", "add", "edit", "del"].map((key) => <td key={key}><input type="checkbox" checked={Boolean(row[key])} onChange={() => toggle(row.slug, key)} /></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="actions"><button type="button" className="btn" onClick={() => send({ action: "save", userId: data.userId, modules: packed })}>Save</button></div>
      </div>
    </section>
  );
}

function Sms({ data, send }) {
  const [events, setEvents] = useState(() => Object.fromEntries(data.events.map((row) => [row.key, row.on])));
  const [emails, setEmails] = useState(data.emails || []);
  const [email, setEmail] = useState("");
  return (
    <section className="panel">
      <div className="pad">
        <div className="grid">
          {data.events.map((row) => (
            <label key={row.key}><span>{row.label}</span><input type="checkbox" checked={Boolean(events[row.key])} onChange={(event) => setEvents((current) => ({ ...current, [row.key]: event.target.checked }))} /></label>
          ))}
        </div>
        <div className="row-actions gap-top">
          <input value={email} placeholder="Email id" onChange={(event) => setEmail(event.target.value)} />
          <button type="button" className="btn ghost" onClick={() => { if (email.includes("@")) { setEmails((current) => [...current, email.trim()]); setEmail(""); } }}>Add Email</button>
        </div>
        {emails.map((item) => <div key={item}>{item} <button type="button" className="btn ghost" onClick={() => setEmails((current) => current.filter((row) => row !== item))}>Remove</button></div>)}
        <div className="actions"><button type="button" className="btn" onClick={() => send({ action: "save", events, emails })}>Save</button></div>
        <h3>Queued notices</h3>
        {(data.notices || []).map((row) => <p key={row.id}>{row.text}</p>)}
      </div>
    </section>
  );
}

function CompanyProfile({ data, send }) {
  const [values, setValues] = useState({ ...blank(data.fields), ...(data.values || {}) });
  const [id, setId] = useState(data.rows?.[0]?.id || "");
  useEffect(() => setValues({ ...blank(data.fields), ...(data.values || {}) }), [data.values]);
  return (
    <section className="panel">
      <div className="pad">
        {data.canEdit && (
          <div className="entry">
            <Fields fields={data.fields} values={values} onChange={(name, value) => setValues((current) => ({ ...current, [name]: value }))} />
            <div className="actions">
              <button type="button" className="btn" onClick={async () => { if (await send({ action: "save", ...values })) setId("company"); }}>Save</button>
            </div>
          </div>
        )}
        <DataTable columns={data.columns} rows={data.rows} onEdit={data.canEdit ? (row) => { setId(row.id); setValues(row.values || {}); } : null} />
      </div>
    </section>
  );
}

function MessageModal({ message, onClose }) {
  return (
    <div className="modal" role="presentation" onClick={onClose}>
      <div className="sheet message-modal" role="dialog" aria-modal="true" aria-labelledby="message-modal-title" onClick={(event) => event.stopPropagation()}>
        <div className="message-modal-icon" aria-hidden="true">✓</div>
        <p id="message-modal-title" className="message-modal-text">{message}</p>
        <div className="actions message-modal-actions">
          <button type="button" className="btn" onClick={onClose}>OK</button>
        </div>
      </div>
    </div>
  );
}

function MandateApiTracePanel({ traces, loading, loadError, onClose, onReload }) {
  return (
    <section className="mandate-trace-panel" aria-labelledby="mandate-trace-title">
      <div className="mandate-trace-toolbar">
        <h3 id="mandate-trace-title">Setu API — request &amp; response</h3>
        <div className="mandate-trace-actions">
          <button type="button" className="btn ghost" disabled={loading} onClick={onReload}>Reload</button>
          <button type="button" className="btn ghost" onClick={onClose}>Hide</button>
        </div>
      </div>
      {loading && <p className="muted mandate-trace-status">Loading latest trace…</p>}
      {loadError && <p className="loan-note mandate-note bad">{loadError}</p>}
      {!loading && !traces?.length && (
        <p className="muted mandate-trace-status">No Setu API calls recorded yet. Use Retry QR or Refresh status, then Reload.</p>
      )}
      <div className="mandate-trace-body">
        {traces?.map((trace, index) => (
          <article key={`${trace.at}-${index}`} className="mandate-trace-entry">
            <p className="mandate-trace-head">
              <b>{trace.op || "call"}</b>
              {" · "}
              {trace.method} {trace.path}
              {" · "}
              <span className={trace.ok === false ? "bad" : "ok"}>{trace.ok === false ? "Failed" : "OK"}</span>
              {trace.at && <> · {trace.at}</>}
            </p>
            {trace.note && <p className="muted mandate-trace-note">{trace.note}</p>}
            {trace.body && (
              <>
                <p className="mandate-trace-label">Request body</p>
                <pre className="mandate-trace-pre">{JSON.stringify(trace.body, null, 2)}</pre>
              </>
            )}
            {trace.error && (
              <>
                <p className="mandate-trace-label bad">Error</p>
                <pre className="mandate-trace-pre bad">{trace.error}</pre>
              </>
            )}
            {trace.response != null && (
              <>
                <p className="mandate-trace-label">Response{trace.httpStatus ? ` (HTTP ${trace.httpStatus})` : ""}</p>
                <pre className="mandate-trace-pre">{JSON.stringify(trace.response, null, 2)}</pre>
              </>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

function ExtraPay({ data, send, setQuery, saveAction = "save", showTitle = true, onSuccess }) {
  const [values, setValues] = useState({ ...data.values, branchId: data.branches?.[0]?.value || "", loanId: "", amount: "", remarks: "" });
  const [dateOpen, setDateOpen] = useState(false);
  useEffect(() => {
    if (!data.date) return;
    setValues((current) => ({ ...current, date: data.date }));
  }, [data.date]);
  const picked = (data.loans || []).find((row) => row.value === values.loanId);
  const emiCollect = values.paymentType === "Extra Paid";
  const useDues = emiCollect && Array.isArray(data.dueRows);
  const due = useDues ? data.dueRows.find(row => row.id === picked?.value) : null;
  const split = key => {
    if (!picked) return null;
    if (!useDues) return Number(picked[key]) || 0;
    return due?.installments.reduce((sum, row) => sum + row[key], 0) ?? 0;
  };
  const principal = split("principal");
  const interest = split("interest");
  const total = !picked ? null : useDues ? due?.payable ?? 0 : Math.round((principal + interest) * 100) / 100;
  const charges = total == null ? 0 : Math.round((total - principal - interest) * 100) / 100;
  const paid = Number(values.amount);
  const paidAmount = Number.isFinite(paid) ? paid : 0;
  const dueLeft = picked ? Number(picked.balances?.[values.paymentType]) || 0 : null;
  const left = !picked ? null : Math.max(0, Math.round(((emiCollect ? total : dueLeft) - paidAmount) * 100) / 100);
  const money = (value) => (value == null ? "" : formatMoney(value));
  const set = (name, value) => setValues((current) => ({ ...current, [name]: value }));
  return (
    <section className="panel">
      {showTitle && <h2 className="panel-h">Pay Extra Amount</h2>}
      <div className="pad">
        <div className="entry">
          <div className="grid extra-pay">
            <BranchFilter all={false} branches={data.branches} value={values.branchId} onChange={(branchId) => setValues((current) => ({ ...current, branchId, loanId: "" }))} />
            <label><span>Loan ID</span><Select value={values.loanId} onChange={(event) => set("loanId", event.target.value)}><option value="">Select</option>{(data.loans || []).filter((row) => !values.branchId || row.branchId === values.branchId).map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</Select></label>
            <label><span>Payment Type</span><Select value={values.paymentType} onChange={(event) => set("paymentType", event.target.value)}><option value="Extra Paid">Emi Collect</option><option>Late Fees</option><option>OverDue Interest</option></Select></label>
            {emiCollect && <label><span>Principal Amount</span><input readOnly value={money(principal)} /></label>}
            {emiCollect && <label><span>Interest Amount</span><input readOnly value={money(interest)} /></label>}
            {useDues && charges > 0 && <label><span>Collection &amp; late charges</span><input readOnly value={money(charges)} /></label>}
            {useDues && picked && !due && <p role="status">No EMI due on this date.{picked.nextDueDate && ` Next due on ${picked.nextDueDate}.`}</p>}
            {emiCollect && <label><span>Total Amount</span><input readOnly value={money(total)} /></label>}
            <label><span>Only Paid Amount</span><input type="number" value={values.amount || ""} onChange={(event) => set("amount", event.target.value)} /></label>
            <label><span>Remaining Amount</span><input readOnly value={money(left)} /></label>
            <label>
              <span className="tick-label">Date <input type="checkbox" checked={dateOpen} aria-label="Edit date" onChange={(event) => setDateOpen(event.target.checked)} /></span>
              <input type="date" disabled={!dateOpen} value={values.date || todayISO()} onChange={(event) => { set("date", event.target.value); setQuery({ date: event.target.value, paymentSearch: "1", collectionSearch: "1" }); }} />
            </label>
            <label><span>Payment Mode</span><Select value={values.mode} onChange={(event) => setValues((current) => ({ ...current, mode: event.target.value, headId: "" }))}><option value="Cash">Cash Accounts</option><option value="Bank">Bank Accounts</option></Select></label>
            <label><span>Account Head</span><Select value={values.headId || ""} onChange={(event) => set("headId", event.target.value)}><option value="">Select</option>{(data.heads || []).filter((row) => row.mode === values.mode).map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</Select></label>
            <div className="extra-remark">
              <label><span>Remarks</span><input value={values.remarks || ""} onChange={(event) => set("remarks", event.target.value)} /></label>
              <button type="button" className="btn" onClick={async () => {
                if (!values.loanId) return window.alert("Select a loan.");
                if (!values.headId) return window.alert("Select an account head.");
                if (!values.date || values.date !== data.date) return window.alert("Set the payment date, then submit.");
                if (useDues && !due) return window.alert("No EMI is due on this date.");
                if (!(Number(values.amount) > 0)) return window.alert("Enter the paid amount.");
                if (!data.canSave) return window.alert("You cannot save this payment.");
                const payload = emiCollect
                  ? { action: "collect", loanId: values.loanId, date: values.date, amount: values.amount, mode: values.mode, headId: values.headId, remarks: values.remarks, bounce: 0 }
                  : { action: saveAction, ...values };
                if (await send(payload)) {
                  setValues((current) => ({ ...current, amount: "", remarks: "", loanId: emiCollect ? "" : current.loanId }));
                  onSuccess?.(emiCollect ? "Emi Collected successfully" : "Payment saved successfully");
                }
              }}>Submit</button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function FormScreen({ data, send }) {
  const [values, setValues] = useState({ ...blank(data.fields), ...(data.values || {}) });
  useEffect(() => setValues({ ...blank(data.fields), ...(data.values || {}) }), [data.title]);
  return (
    <section className="panel">
      <div className="pad">
        <div className={data.columns ? "entry" : ""}>
        {data.note && <p>{data.note}</p>}
        <Fields fields={data.fields} values={values} onChange={(name, value) => setValues((current) => ({ ...current, [name]: value }))} />
        <div className="actions">
          <button type="button" className="btn" onClick={() => send({ action: data.action || "save", ...values })}>Save</button>
        </div>
        </div>
        {data.pending && <>
          <h2>Pending Fund for Approval</h2>
          <DataTable columns={data.columns} rows={data.pending} buttons={data.pendingButtons} onAction={(button, row) => {
            if (button.action === "delete" && !confirm("Delete this pending transfer?")) return;
            send({ action: button.action, id: row.id });
          }} />
        </>}
        {data.rowsTitle && <h2>{data.rowsTitle}</h2>}
        {data.columns && <DataTable columns={data.columns} rows={data.rows || []} />}
      </div>
    </section>
  );
}

function BackDate({ data, send }) {
  const [selected, setSelected] = useState([]);
  const [days, setDays] = useState("");
  const [enabled, setEnabled] = useState(true);
  const allSelected = data.rows.length > 0 && data.rows.every((row) => selected.includes(row.userId));
  const toggle = (id) => setSelected((current) =>
    current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  return (
    <section className="panel"><div className="pad">
      {data.canSave && <form className="filters sheetbar" onSubmit={async (event) => {
        event.preventDefault();
        if (!selected.length) return window.alert("Select at least one user.");
        const rows = selected.map((userId) => ({ userId, enabled, days: enabled ? days : 0 }));
        if (await send({ action: "save", rows })) {
          setSelected([]);
          setDays("");
        }
      }}>
        <label><span>Enable Back Date Entry</span><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} /></label>
        <label><span>Eligible Back Days</span><input type="number" min="0" max="60" step="1" value={days} disabled={!enabled} required={enabled} onChange={(event) => setDays(event.target.value)} /></label>
        <button className="btn" type="submit">Save</button>
      </form>}
      <div className="table-wrap"><table>
        <thead><tr>
          {data.canSave && <th><input type="checkbox" aria-label="Select all users" checked={allSelected} onChange={() => setSelected(allSelected ? [] : data.rows.map((row) => row.userId))} /></th>}
          <th>SNo.</th><th>Branch Code</th><th>Branch Name</th><th>User Name</th><th>Back Date Enabled</th><th>Eligible Back Days</th>
          {data.canRemove && <th>Action</th>}
        </tr></thead>
        <tbody>{data.rows.map((row, index) => (
          <tr key={row.userId}>
            {data.canSave && <td><input type="checkbox" aria-label={`Select ${row.username}`} checked={selected.includes(row.userId)} onChange={() => toggle(row.userId)} /></td>}
            <td>{index + 1}</td><td>{row.branchCode}</td><td>{row.branch}</td><td>{row.username}</td>
            <td>{row.enabled ? "Yes" : "No"}</td><td>{row.days}</td>
            {data.canRemove && <td><button type="button" className="btn bad" onClick={async () => {
              if (!row.enabled && !row.days) return window.alert("This user has no back date access to remove.");
              if (confirm(`Remove back date access for ${row.username}?`) && await send({ action: "delete", id: row.userId })) {
                setSelected((current) => current.filter((id) => id !== row.userId));
              }
            }}>Remove</button></td>}
          </tr>
        ))}</tbody>
      </table></div>
    </div></section>
  );
}

const LOAN_UPLOADS = [
  ["applicant", "Applicant Document"], ["guarantor", "Guarantor Document"],
  ["coApplicant", "Co-applicant Document"], ["security", "Security Document"],
];

function LoanAttachment({ label, file, onChange, onBusy, boxed = false }) {
  const [error, setError] = useState("");
  const reader = useRef(null);
  useEffect(() => () => reader.current?.abort(), []);
  return <div>
    <label><span>{label}</span><input type="file" accept="image/png,image/jpeg,image/webp,application/pdf" onChange={(event) => {
      const selected = event.target.files?.[0];
      event.target.value = "";
      reader.current?.abort();
      if (!selected) return;
      if (!["image/png", "image/jpeg", "image/webp", "application/pdf"].includes(selected.type) || selected.size > UPLOAD_MAX_BYTES || !selected.size) {
        setError("Choose a JPG, PNG, WebP or PDF file up to 100 KB.");
        return;
      }
      setError("");
      const next = new FileReader();
      reader.current = next;
      onBusy(true);
      next.onload = () => onChange({ name: selected.name, data: next.result });
      next.onerror = () => setError("The document could not be read.");
      next.onloadend = () => { if (reader.current === next) onBusy(false); };
      next.readAsDataURL(selected);
    }} /></label>
    {boxed && <div className="doc-preview">{file?.data?.startsWith("data:image/") ? <img src={file.data} alt="" /> : <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="#7d7d7d" d="M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z" opacity=".35"/><circle cx="9" cy="9" r="1.5" fill="#7d7d7d"/><path fill="#7d7d7d" d="M6 16l3.2-3.6 2.1 2.2L14.5 10 19 16z"/></svg>}</div>}
    {file && !boxed && <p>{file.name} <button type="button" className="btn ghost" onClick={() => {
      reader.current?.abort();
      onChange(null);
    }}>Remove</button></p>}
    {error && <small role="alert">{error}</small>}
  </div>;
}

const MEMBER_FIELDS = ["customerId", "name", "guardian", "gender", "dob", "mobile", "alternateMobile", "email", "aadhaar", "pan", "address", "stateCode", "districtCode", "postOffice", "pin", "residenceType", "education", "maritalStatus", "occupation", "income", "expenses", "knownName1", "knownContact1", "knownName2", "knownContact2", "sameAddress", "permanentAddress", "permanentStateCode", "permanentDistrictCode", "permanentPostOffice", "permanentPin"];

function blankMember() {
  return Object.fromEntries(MEMBER_FIELDS.map((key) => [key, key === "sameAddress" ? false : ""]));
}

function blankGuarantor() {
  return { memberId: "", name: "", relation: "", dob: "", father: "", gender: "", mobile: "", aadhaar: "", pan: "", address: "", stateCode: "", districtCode: "", pin: "" };
}

const GUARANTOR_RELATIONS = ["Aunty", "Brother", "Daughter", "Father", "Friend", "Husband", "Mother", "Others"];
const LEGAL_STATUSES = ["Proprietorship", "Partnership", "Private Limited", "Public Limited", "LLP", "HUF", "Trust", "Society", "Other"];

function businessFields(current = {}) {
  return {
    businessName: current.businessName || "",
    legalStatus: current.legalStatus || "",
    businessPan: current.businessPan || "",
    udyam: current.udyam || "",
    staffCount: current.staffCount || "",
    businessAddress: current.businessAddress || "",
    businessPin: current.businessPin || "",
    businessYears: current.businessYears || "",
    bankName: current.bankName || "",
    bankHolder: current.bankHolder || "",
    accountNo: current.accountNo || "",
    ifsc: current.ifsc || "",
    branchAddress: current.branchAddress || "",
  };
}

const INSTALLMENT_MODES = ["Monthly", "Weekly", "Daily"];
const WORD_ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const WORD_TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function loanFields(current = {}) {
  return {
    loanTypeId: current.loanTypeId || "",
    loanProduct: current.loanProduct || "",
    amount: current.amount ?? "0",
    rate: current.rate || "",
    installmentMode: current.installmentMode || "Daily",
    tenure: current.tenure ?? "0",
    processingPct: current.processingPct || "",
    insurance: current.insurance ?? "0",
    bounceType: current.bounceType || "",
    interestEdit: Boolean(current.interestEdit),
    interestAmt: current.interestAmt ?? "",
    startDate: current.startDate || todayISO(),
    collectorId: current.collectorId || "",
    documents: current.documents || {},
  };
}

function twoDigitWords(value) {
  if (value < 20) return WORD_ONES[value];
  const rest = value % 10;
  return rest ? `${WORD_TENS[Math.floor(value / 10)]} ${WORD_ONES[rest]}` : WORD_TENS[Math.floor(value / 10)];
}

function amountInWords(value) {
  const amount = Math.round(Number(value) || 0);
  if (!amount) return "Zero";
  const parts = [
    [Math.floor(amount / 10000000), "Crore"],
    [Math.floor((amount % 10000000) / 100000), "Lakh"],
    [Math.floor((amount % 100000) / 1000), "Thousand"],
    [Math.floor((amount % 1000) / 100), "Hundred"],
  ].filter(([count]) => count).map(([count, label]) => `${twoDigitWords(count)} ${label}`);
  if (amount % 100) parts.push(twoDigitWords(amount % 100));
  return parts.join(" ");
}

function moneyText(value) {
  return (Number(value) || 0).toFixed(2);
}

const UPLOAD_DOCS = [
  ["photo", "Photo *"],
  ["pan", "Upload PAN"],
  ["aadhaarFront", "Upload Aadhar (Front) *"],
  ["aadhaarBack", "Upload Aadhar (Back) *"],
  ["shop", "Shop"],
  ["udyam", "Udyam Certificate/GST"],
  ["cheque", "Cheque"],
  ["other", "Upload Other Doc"],
];

function monthDob(value) {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const text = String(value || "").trim();
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const numeric = text.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  const day = iso ? iso[3] : numeric?.[1];
  const month = iso ? iso[2] : numeric?.[2];
  const year = iso ? iso[1] : numeric?.[3];
  const name = months[Number(month) - 1];
  if (!day || !name || !year) return text;
  return `${day}-${name}-${year}`;
}

function showDob(value) {
  const [year, month, day] = String(value || "").slice(0, 10).split("-");
  if (year?.length === 4 && month && day) return `${day}-${month}-${year}`;
  return value || "";
}

function withChoice(rows, current) {
  if (!current || rows.some((row) => row.value === current)) return rows;
  return [{ value: current, label: current }, ...rows];
}

function ApplicationDetails({ row, slug, onClose, onOpenMandate }) {
  const [application, setApplication] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    let active = true;
    const query = new URLSearchParams({ slug, id: row.id });
    api(`/api/screen?${query}`).then(({ screen }) => {
      if (active) setApplication(screen.application);
    }).catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [row.id, slug]);
  async function update(action) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await api("/api/screen", { method: "POST", body: JSON.stringify({ slug, action, loanId: row.id }) });
      setApplication((current) => ({ ...current, mandate: result.mandate }));
      setNotice(result.mandate.revokePending ? "Revocation requested. Awaiting Setu confirmation." : `Mandate status ${result.mandate.mandateStatus}.`);
      setConfirming(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  const mandate = application?.mandate;
  const sections = application?.sections || [];
  return <div className="modal no-print" onClick={onClose}>
    <div className="sheet loan-detail-sheet application-details" role="dialog" aria-modal="true" aria-labelledby="application-details-title" onClick={(event) => event.stopPropagation()}>
      <h3 id="application-details-title">Application {row.cells?.applicationNo}</h3>
      {!application && !error && <p role="status">Loading application details…</p>}
      {error && <p className="banner bad" role="alert">{error}</p>}
      {notice && <p className="banner good" role="status">{notice}</p>}
      {sections.map(({ title, fields }) => <section key={title}>
        <h4>{title}</h4>
        <dl className="meta application-detail-grid">{fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value === "" || value == null ? "—" : value}</dd></div>)}</dl>
      </section>)}
      {confirming && <div className="banner" role="group" aria-label="Confirm mandate revocation">
        <p>Request revocation of the AutoPay mandate for loan <strong>{mandate.loanNo}</strong>? Setu may ask the borrower to approve it in their UPI app.</p>
        <div className="row-actions">
          <button type="button" className="btn bad" disabled={busy} onClick={() => update("mandate-revoke")}>Confirm revoke</button>
          <button type="button" className="btn ghost" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
        </div>
      </div>}
      <div className="loan-detail-actions row-actions">
        {onOpenMandate && application?.canCreateMandate && mandate && !confirming && (
          <button type="button" className="btn ghost" disabled={busy} onClick={() => { onClose(); onOpenMandate(row.id, mandate); }}>
            {mandate.mandateStatus === "Skipped" || mandate.mandateStatus === "Not started"
              ? "Set up UPI mandate"
              : "Open mandate setup"}
          </button>
        )}
        {mandate?.mandateId && <button type="button" className="btn ghost" disabled={busy || confirming} onClick={() => update("mandate-sync")}>Refresh mandate status</button>}
        {application?.canRevoke && mandate?.mandateId && ["Active", "Paused"].includes(mandate.mandateStatus) && !mandate.revokePending && !confirming && (
          <button type="button" className="btn bad" disabled={busy} onClick={() => setConfirming(true)}>Revoke mandate</button>
        )}
        <button type="button" className="btn" onClick={onClose}>Close</button>
      </div>
    </div>
  </div>;
}

function Loan({ screenSlug, data, send, setQuery, setMessage }) {
  const { reopen } = usePageVisit();
  const blankLoan = { mode: "new", clientType: "Individual", purpose: "Business", date: businessTodayISO(), ...blankMember(), ...loanFields() };
  const [form, setForm] = useState(blankLoan);
  const [step, setStep] = useState(reopen ? 1 : 0);
  const [readingFiles, setReadingFiles] = useState({});
  const [presentOffices, setPresentOffices] = useState([]);
  const [permanentOffices, setPermanentOffices] = useState([]);
  const [officeLoading, setOfficeLoading] = useState({ present: false, permanent: false });
  const [search, setSearch] = useState({ date: "", customerCode: "" });
  const [detail, setDetail] = useState(null);
  const [mandateLoanId, setMandateLoanId] = useState("");
  const [mandateView, setMandateView] = useState(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [mandateBusy, setMandateBusy] = useState(false);
  const [mandateApiTraces, setMandateApiTraces] = useState([]);
  const [mandateTraceOpen, setMandateTraceOpen] = useState(false);
  const [traceLoading, setTraceLoading] = useState(false);
  const [traceLoadError, setTraceLoadError] = useState("");
  const mandateSyncInFlight = useRef(false);
  const mandateScanAsset = useRef(null);

  function applyMandateView(next) {
    if (!next) {
      mandateScanAsset.current = null;
      setMandateView(null);
      return;
    }
    const merged = { ...next };
    if (merged.mandateStatus !== "Pending") setCheckoutOpen(false);
    const frozen = mandateScanAsset.current;
    if (
      frozen?.mandateId
      && frozen.mandateId === merged.mandateId
      && merged.mandateStatus !== "Rejected"
      && merged.mandateStatus !== "Revoked"
    ) {
      if (frozen.intentUrl) merged.intentUrl = frozen.intentUrl;
      if (frozen.qrDataUrl) merged.qrDataUrl = frozen.qrDataUrl;
    } else if (merged.mandateId && (merged.qrDataUrl || merged.intentUrl)) {
      mandateScanAsset.current = {
        mandateId: merged.mandateId,
        intentUrl: merged.intentUrl || "",
        qrDataUrl: merged.qrDataUrl || "",
        status: merged.mandateStatus,
      };
    }
    setMandateView(merged);
  }
  const applyDateSearch = (text) => {
    const iso = parseFlexible(text) || todayISO();
    setQuery({ date: iso, customerCode: "", registrationSearch: "1" });
    setSearch({ date: sheetDay(iso), customerCode: "" });
  };
  const applyCustomerSearch = (code) => {
    const trimmed = String(code || "").trim();
    setQuery({ date: "", customerCode: trimmed, registrationSearch: "1" });
    setSearch({ date: "", customerCode: trimmed });
  };
  useEffect(() => {
    setQuery((current) => (current.registrationSearch ? current : { ...current, registrationSearch: "1" }));
  }, [setQuery]);
  useEffect(() => {
    if (!reopen || step !== 1) return undefined;
    const id = requestAnimationFrame(() => document.getElementById("loan-step")?.scrollIntoView({ block: "start" }));
    return () => cancelAnimationFrame(id);
  }, [reopen, step]);
  useEffect(() => {
    if (data.listDate) setSearch((current) => ({ ...current, date: sheetDay(data.listDate), customerCode: current.customerCode }));
  }, [data.listDate]);
  const copyAddress = (next) => {
    if (!next.sameAddress) return next;
    next.permanentAddress = next.address || "";
    next.permanentStateCode = next.stateCode || "";
    next.permanentDistrictCode = next.districtCode || "";
    next.permanentPostOffice = next.postOffice || "";
    next.permanentPin = next.pin || "";
    return next;
  };
  const set = (name, value) => setForm((current) => copyAddress({ ...current, [name]: value }));
  const members = data.members || [];
  const guarantor = form.guarantor || blankGuarantor();
  const plans = data.plans || [];
  const matchedPlan = matchPlan(plans, form);
  const feePlan = planForFeeChoices(plans, form);
  const priced = registrationQuote(form, plans);
  const quote = { ...priced, bounce: registrationBounce(form.bounceType, priced.inst, matchedPlan) };
  const rateOptions = asSelectItems(form.loanTypeId ? rateChoices(plans, form.loanTypeId) : []);
  const feeOptions = asSelectItems(feePlan ? feeChoices(feePlan) : []);
  const feePickEnabled = Boolean(feePlan) && feeOptions.length > 0;
  const installmentModes = asSelectItems(INSTALLMENT_MODES);
  const documents = form.documents || {};
  const uploadBusy = UPLOAD_DOCS.some(([key]) => readingFiles[key]);
  function chooseBranch(branchId) {
    setForm((current) => {
      const employeeOk = (data.employees || []).some((row) => row.value === current.employeeId && (!branchId || row.branchId === branchId));
      const collectorOk = (data.employees || []).some((row) => row.value === current.collectorId && (!branchId || row.branchId === branchId));
      return {
        ...current,
        branchId,
        employeeId: employeeOk ? current.employeeId : "",
        collectorId: collectorOk ? current.collectorId : "",
      };
    });
  }
  function chooseMember(id) {
    setForm((current) => {
      const kept = { clientType: current.clientType, branchId: current.branchId, date: current.date, employeeId: current.employeeId };
      if (!id) return { ...blankLoan, ...kept, ...businessFields(current), ...loanFields(current), guarantors: current.guarantors || [], guarantor: current.guarantor || blankGuarantor(), mode: "new" };
      const member = (data.members || []).find((row) => row.id === id);
      if (!member) return current;
      const branchId = member.branchId || current.branchId;
      const employeeOk = (data.employees || []).some((row) => row.value === current.employeeId && (!branchId || row.branchId === branchId));
      return copyAddress({
        ...current,
        ...member.profile,
        dob: showDob(member.profile.dob),
        mode: "existing",
        customerId: id,
        branchId,
        employeeId: employeeOk ? current.employeeId : "",
      });
    });
  }
  function setGuarantor(name, value) {
    setForm((current) => ({ ...current, guarantor: { ...(current.guarantor || blankGuarantor()), [name]: value } }));
  }
  function chooseGuarantor(id) {
    setForm((current) => {
      const kept = current.guarantor || blankGuarantor();
      if (!id) return { ...current, guarantor: { ...blankGuarantor(), relation: kept.relation || "" } };
      const member = (data.members || []).find((row) => row.id === id);
      if (!member) return current;
      const profile = member.profile || {};
      return {
        ...current,
        guarantor: {
          ...kept,
          memberId: id,
          name: profile.name || "",
          dob: monthDob(profile.dob),
          father: profile.guardian || "",
          gender: profile.gender || "",
          mobile: profile.mobile || "",
          aadhaar: profile.aadhaar || "",
          pan: profile.pan || "",
          address: profile.permanentAddress || profile.address || "",
          stateCode: profile.permanentStateCode || profile.stateCode || "",
          districtCode: profile.permanentDistrictCode || profile.districtCode || "",
          pin: profile.permanentPin || profile.pin || "",
        },
      };
    });
  }
  function addGuarantor() {
    const draft = form.guarantor || blankGuarantor();
    if (!draft.name?.trim() || !draft.relation) {
      window.alert("Enter the guarantor name and relation.");
      return;
    }
    setForm((current) => ({
      ...current,
      guarantors: [...(current.guarantors || []), { ...draft, id: `${Date.now()}` }],
      guarantor: blankGuarantor(),
    }));
  }
  function setDocument(key, file) {
    setForm((current) => ({ ...current, documents: { ...(current.documents || {}), [key]: file } }));
  }
  function chooseType(loanTypeId) {
    const type = (data.types || []).find((row) => row.value === loanTypeId);
    const plan = planForFeeChoices(plans, { loanTypeId });
    const feeValues = plan ? feeChoiceValues(plan) : [];
    setForm((current) => ({
      ...current,
      loanTypeId,
      loanProduct: type?.label || "",
      rate: "",
      processingPct: feeValues.length === 1 ? feeValues[0] : "",
      insurance: "0",
      interestEdit: false,
      interestAmt: "",
    }));
  }
  function chooseRate(rate) {
    setForm((current) => {
      const plan = matchPlan(data.plans || [], { ...current, rate });
      const feeValues = feeChoiceValues(plan);
      return {
        ...current,
        rate,
        interestEdit: false,
        interestAmt: "",
        processingPct: feeValues.includes(current.processingPct)
          ? current.processingPct
          : (feeValues.length === 1 ? feeValues[0] : ""),
      };
    });
  }
  function saveBlocker() {
    if (!form.branchId) return "Select a branch.";
    if (form.mode === "existing" ? !form.customerId : !form.name?.trim()) return form.mode === "existing" ? "Select a customer." : "Enter the customer name.";
    if (form.mode !== "existing" && !/^[6-9]\d{9}$/.test(form.mobile || "")) return "Enter a valid 10 digit mobile number.";
    if (!form.loanTypeId) return "Select a loan type.";
    if (!(Number(form.amount) > 0)) return "Enter the loan amount.";
    if (!form.rate) return "Select a rate of interest.";
    const plan = matchPlan(data.plans || [], form);
    if (!plan) return "Add this interest rate on a loan plan before applying it.";
    if (!withinPlanAmount(plan, form.amount)) return `Loan amount must be between ${plan.minAmount} and ${plan.maxAmount}.`;
    if (!form.processingPct || !matchFee(plan, form.processingPct)) return "Select total deduction incl. GST from this loan plan.";
    if (!(Number(form.tenure) >= 1)) return "Enter the time period.";
    if (form.interestEdit && !/^\d+(\.\d*)?$/.test(String(form.interestAmt ?? "").trim())) return "Enter the interest amount.";
    if (!form.collectorId) return "Select a collector.";
    if (uploadBusy) return "Wait until the documents finish uploading.";
    if (!documents.photo || !documents.aadhaarFront || !documents.aadhaarBack) return "Upload the photo and both Aadhaar sides.";
    return "";
  }
  async function saveApplication() {
    const blocker = saveBlocker();
    if (blocker) {
      window.alert(blocker);
      return;
    }
    const first = (form.guarantors || [])[0] || {};
    const saved = await send({
      quiet: true,
      deferRefresh: true,
      action: "save",
      wizard: true,
      mode: form.mode,
      customerId: form.customerId,
      branchId: form.branchId,
      clientType: form.clientType,
      date: form.date || businessTodayISO(),
      employeeId: form.collectorId || form.employeeId,
      loanTypeId: form.loanTypeId,
      startDate: form.startDate,
      name: form.name,
      guardian: form.guardian,
      gender: form.gender,
      dob: form.dob,
      mobile: form.mobile,
      alternateMobile: form.alternateMobile,
      email: form.email,
      aadhaar: form.aadhaar,
      pan: form.pan,
      address: form.address,
      stateCode: form.stateCode,
      districtCode: form.districtCode,
      postOffice: form.postOffice,
      pin: form.pin,
      residenceType: form.residenceType,
      education: form.education,
      maritalStatus: form.maritalStatus,
      occupation: form.occupation,
      income: form.income,
      expenses: form.expenses,
      knownName1: form.knownName1,
      knownContact1: form.knownContact1,
      knownName2: form.knownName2,
      knownContact2: form.knownContact2,
      sameAddress: form.sameAddress,
      permanentAddress: form.permanentAddress,
      permanentStateCode: form.permanentStateCode,
      permanentDistrictCode: form.permanentDistrictCode,
      permanentPostOffice: form.permanentPostOffice,
      permanentPin: form.permanentPin,
      businessName: form.businessName,
      legalStatus: form.legalStatus,
      businessPan: form.businessPan,
      udyam: form.udyam,
      staffCount: form.staffCount,
      businessAddress: form.businessAddress,
      businessPin: form.businessPin,
      businessYears: form.businessYears,
      bankName: form.bankName,
      bankHolder: form.bankHolder,
      accountNo: form.accountNo,
      ifsc: form.ifsc,
      branchAddress: form.branchAddress,
      loanProduct: form.loanProduct,
      amount: form.amount,
      rate: form.rate,
      installmentMode: form.installmentMode,
      tenure: form.tenure,
      interestEdit: Boolean(form.interestEdit),
      interestAmt: form.interestEdit ? form.interestAmt : "",
      processingPct: form.processingPct,
      insurance: form.insurance,
      bounceType: form.bounceType,
      guarantor: first.name || "",
      guarantorMobile: first.mobile || "",
      guarantors: form.guarantors || [],
      attachments: documents,
    });
    if (saved?.loanId) {
      await send({ action: "mandate-skip", loanId: saved.loanId, quiet: true });
      finishMandateStep("Application saved. Awaiting Admin approval.");
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (saved) {
      setForm(blankLoan);
      setStep(0);
      applyDateSearch(search.date || sheetDay(todayISO()));
    }
  }
  function openMandateStep(loanId, mandate) {
    setDetail(null);
    setMandateLoanId(loanId);
    setCheckoutOpen(false);
    setMandateApiTraces([]);
    setMandateTraceOpen(false);
    mandateScanAsset.current = null;
    applyMandateView(mandate);
    setStep(6);
  }

  async function createMandate({ force = false, mandateInstallMode, mandateMaxEmiAmount } = {}) {
    if (!mandateLoanId || mandateBusy) return;
    setMessage("");
    setMandateBusy(true);
    try {
      if (force) mandateScanAsset.current = null;
      const result = await send({
        action: "mandate-create",
        loanId: mandateLoanId,
        quiet: true,
        ...(force ? { force: true } : {}),
        ...(mandateInstallMode ? { mandateInstallMode } : {}),
        ...(mandateMaxEmiAmount != null && mandateMaxEmiAmount !== ""
          ? { mandateMaxEmiAmount }
          : {}),
      });
      if (result?.traces) setMandateApiTraces(result.traces);
      if (result?.mandate) {
        applyMandateView(result.mandate);
        if (result.mandate.mandateStatus === "Pending") {
          setCheckoutOpen(true);
          setMessage("Open the UPI app or scan the Setu QR to approve AutoPay. If you already tried, refresh the mandate status.");
        }
      }
    } finally {
      setMandateBusy(false);
    }
  }
  async function syncMandate() {
    if (!mandateLoanId) return;
    setMandateBusy(true);
    try {
      const result = await send({ action: "mandate-sync", loanId: mandateLoanId });
      if (result?.traces) setMandateApiTraces(result.traces);
      if (result?.mandate) applyMandateView(result.mandate);
    } finally {
      setMandateBusy(false);
    }
  }
  async function syncMandateBackground() {
    if (!mandateLoanId || mandateSyncInFlight.current) return;
    mandateSyncInFlight.current = true;
    try {
      const result = await send({
        action: "mandate-sync",
        loanId: mandateLoanId,
        quiet: true,
        quietSync: true,
        concurrent: true,
      });
      if (!result) return;
      if (result.traces) setMandateApiTraces(result.traces);
      if (result.mandate) applyMandateView(result.mandate);
    } finally {
      mandateSyncInFlight.current = false;
    }
  }
  async function loadMandateApiTraces() {
    if (!mandateLoanId) return;
    setTraceLoading(true);
    setTraceLoadError("");
    try {
      const result = await api("/api/screen", {
        method: "POST",
        body: JSON.stringify({ slug: screenSlug || "loan-registration", action: "mandate-trace", loanId: mandateLoanId }),
      });
      setMandateApiTraces(result?.traces || []);
    } catch (err) {
      setTraceLoadError(err.message || "Could not load API trace");
    } finally {
      setTraceLoading(false);
    }
  }
  async function toggleMandateApiTrace() {
    if (mandateTraceOpen) {
      setMandateTraceOpen(false);
      return;
    }
    await loadMandateApiTraces();
    setMandateTraceOpen(true);
  }
  useEffect(() => {
    if (step === 6) setMessage("");
  }, [step, mandateLoanId, setMessage]);
  function handleMandateCreateClick(options = {}) {
    const status = mandateView?.mandateStatus;
    if (mandateView?.mandateId && !["Rejected", "Revoked"].includes(status)) return;
    createMandate({
      force: Boolean(mandateView?.mandateId),
      mandateInstallMode: options.mandateInstallMode || "select",
      mandateMaxEmiAmount: options.mandateMaxEmiAmount,
    });
  }
  useEffect(() => {
    if (step !== 6 || !mandateLoanId || !mandateView?.mandateId) return undefined;
    const status = mandateView.mandateStatus;
    if (status !== "Pending") return undefined;
    const tick = () => syncMandateBackground();
    const timer = window.setInterval(tick, 10000);
    return () => window.clearInterval(timer);
  }, [step, mandateLoanId, mandateView?.mandateId, mandateView?.mandateStatus, mandateBusy]);
  async function revokeCurrentMandate() {
    if (!mandateLoanId || mandateBusy || !window.confirm("Request revocation of this UPI mandate?")) return;
    setMandateBusy(true);
    try {
      const result = await send({ action: "mandate-revoke", loanId: mandateLoanId });
      if (result?.mandate) applyMandateView(result.mandate);
      if (result?.traces) setMandateApiTraces(result.traces);
    } finally {
      setMandateBusy(false);
    }
  }

  function finishMandateStep(doneMessage = "") {
    setForm(blankLoan);
    setMandateLoanId("");
    setMandateView(null);
    setCheckoutOpen(false);
    setStep(0);
    applyDateSearch(search.date || sheetDay(todayISO()));
    if (doneMessage) setMessage(doneMessage);
  }
  async function skipMandateStep() {
    if (!mandateLoanId || mandateBusy) return;
    if (!window.confirm(
      "Skip UPI mandate for this loan?\n\nThe application is already saved. You can set up AutoPay later from application View → Set up UPI mandate.",
    )) return;
    setMandateBusy(true);
    try {
      const result = await send({
        action: "mandate-skip",
        loanId: mandateLoanId,
        quiet: true,
      });
      const msg = result?.message || "Loan saved without UPI mandate. Set up AutoPay later from application View.";
      finishMandateStep(msg);
    } finally {
      setMandateBusy(false);
    }
  }
  function districtsFor(stateCode, current) {
    return withChoice(listDistricts(stateCode), current);
  }
  function officesFor(rows, current) {
    return withChoice(rows, current);
  }
  useEffect(() => {
    if (!form.stateCode || !form.districtCode) {
      setPresentOffices([]);
      return undefined;
    }
    let cancelled = false;
    setOfficeLoading((load) => ({ ...load, present: true }));
    api(`/api/places/post-offices?state=${encodeURIComponent(form.stateCode)}&district=${encodeURIComponent(form.districtCode)}`)
      .then((data) => { if (!cancelled) setPresentOffices(data.rows || []); })
      .catch(() => { if (!cancelled) setPresentOffices([]); })
      .finally(() => { if (!cancelled) setOfficeLoading((load) => ({ ...load, present: false })); });
    return () => { cancelled = true; };
  }, [form.stateCode, form.districtCode]);
  useEffect(() => {
    if (!form.permanentStateCode || !form.permanentDistrictCode) {
      setPermanentOffices([]);
      return undefined;
    }
    let cancelled = false;
    setOfficeLoading((load) => ({ ...load, permanent: true }));
    api(`/api/places/post-offices?state=${encodeURIComponent(form.permanentStateCode)}&district=${encodeURIComponent(form.permanentDistrictCode)}`)
      .then((data) => { if (!cancelled) setPermanentOffices(data.rows || []); })
      .catch(() => { if (!cancelled) setPermanentOffices([]); })
      .finally(() => { if (!cancelled) setOfficeLoading((load) => ({ ...load, permanent: false })); });
    return () => { cancelled = true; };
  }, [form.permanentStateCode, form.permanentDistrictCode]);
  function chooseState(name, value) {
    setForm((current) => {
      const present = name === "stateCode";
      const districtKey = present ? "districtCode" : "permanentDistrictCode";
      const officeKey = present ? "postOffice" : "permanentPostOffice";
      const pinKey = present ? "pin" : "permanentPin";
      const next = { ...current, [name]: value };
      const district = findDistrict(value, current[districtKey]) || findDistrict("", current[districtKey]);
      if (!value || !district || district.state !== value) {
        next[districtKey] = "";
        next[officeKey] = "";
        next[pinKey] = "";
      }
      return copyAddress(next);
    });
  }
  function chooseDistrict(name, value) {
    setForm((current) => {
      const present = name === "districtCode";
      const officeKey = present ? "postOffice" : "permanentPostOffice";
      const pinKey = present ? "pin" : "permanentPin";
      const next = { ...current, [name]: value };
      next[officeKey] = "";
      next[pinKey] = "";
      return copyAddress(next);
    });
  }
  function chooseOffice(name, pinName, value, offices) {
    const office = (offices || []).find((row) => row.value === value);
    setForm((current) => copyAddress({ ...current, [name]: value, [pinName]: office?.pin || current[pinName] }));
  }
  function goCustomerNext() {
    if (!form.branchId) return window.alert("Select a branch.");
    if (form.mode === "existing" && !form.customerId) return window.alert("Select a customer.");
    if (form.mode !== "existing" && !form.name?.trim()) return window.alert("Enter the customer name.");
    if (form.mode !== "existing" && !/^[6-9]\d{9}$/.test(form.mobile || "")) return window.alert("Enter a valid 10 digit mobile number.");
    setStep(2);
  }
  return (
    <>
      {step === 0 && (
      <section className="panel loan-find">
        <p className="loan-note"><b>NOTE!</b> YOU CAN SEARCH DETAILS OF MEMBERS BY DATE WISE IN THE FIRST BOX BY ENTERING OR YOU CAN SEARCH MEMBER DETAILS BY MEMBER ID WISE BY OTHER BOX</p>
        <div className="loan-tools">
          <div className="loan-actions">
            {data.canAdd && <button type="button" className="btn" onClick={() => { setForm(blankLoan); setStep(1); requestAnimationFrame(() => document.getElementById("loan-step")?.scrollIntoView({ block: "start" })); }}>New</button>}
          </div>
          <input
            aria-label="Registration date"
            placeholder="dd-MMM-yyyy"
            value={search.date}
            onChange={(event) => setSearch({ date: event.target.value, customerCode: "" })}
            onBlur={() => { if (search.date.trim()) applyDateSearch(search.date); else setQuery({ customerCode: "", registrationSearch: "1" }); }}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); if (search.date.trim()) applyDateSearch(search.date); else setQuery({ customerCode: "", registrationSearch: "1" }); } }}
          />
          <input
            aria-label="Customer ID"
            placeholder="Customer ID"
            value={search.customerCode}
            onChange={(event) => setSearch({ date: "", customerCode: event.target.value })}
            onBlur={() => { if (search.customerCode.trim()) applyCustomerSearch(search.customerCode); }}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); applyCustomerSearch(search.customerCode); } }}
          />
        </div>
      </section>
      )}
      {step === 0 && (
        <section className="panel loan-results">
          <div className="loan-results-head">
            <h2>Customer details</h2>
          </div>
          <div className="table-wrap">
            <table className="disb-list caps loan-list">
              <thead>
                <tr>
                  {(data.columns || []).map((column) => <th key={column.key} className={column.numeric ? "num" : ""}>{column.label}</th>)}
                  {data.canDelete && <th className="no-print">Delete</th>}
                  <th className="no-print">View</th>
                </tr>
              </thead>
              <tbody>
                {!(data.rows || []).length && <tr className="empty"><td colSpan={(data.columns?.length || 0) + 1 + (data.canDelete ? 1 : 0)}>No records</td></tr>}
                {(data.rows || []).map((row) => (
                  <tr key={row.id}>
                    {(data.columns || []).map((column) => <td key={column.key} className={column.numeric ? "num" : ""}>{cellText(column, row.cells?.[column.key])}</td>)}
                    {data.canDelete && (
                      <td className="no-print">
                        <button type="button" className="loan-doc-del" aria-label={`Delete application ${row.cells?.applicationNo || ""}`} title="Delete" onClick={() => { if (confirm("Delete this application?")) send({ action: "delete", id: row.id }); }}>📄</button>
                      </td>
                    )}
                    <td className="no-print">
                      <button type="button" className="loan-view-link" onClick={() => setDetail(row)}>View</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {detail && <ApplicationDetails key={detail.id} row={detail} slug={screenSlug || "loan-registration"} onClose={() => setDetail(null)} />}
      {data.canAdd && step > 0 && step < 6 && (
        <>
        {step === 1 && <p id="loan-step" className="step-label">STEP 1</p>}
        <section className="panel">
          <h2>{["Customer Details", "Guarantor Details", "Business Details", "Customer Loan Details", "Upload Document"][step - 1]}</h2>
          <div className="pad loan-form">
            {step === 1 && <>
              <label><span>Form No *</span><input readOnly value={data.nextFormNo || ""} /></label>
              <label><span>Client Type *</span><Select value={form.clientType} onChange={(event) => set("clientType", event.target.value)}>{(data.clientTypes || []).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</Select></label>
              <label><span>Branch *</span><Select value={form.branchId || ""} placeholder="Select" items={data.branches || []} onChange={(event) => chooseBranch(event.target.value)} /></label>
              <label><span>Registration Date *</span><input readOnly value={form.date || ""} /></label>
              <label><span>Select Customer *</span><Select value={form.customerId || ""} placeholder="Select Member" items={asSelectItems(members)} onChange={(event) => chooseMember(event.target.value)} /></label>
              <label><span>Customer Name *</span><input value={form.name || ""} onChange={(event) => set("name", event.target.value)} /></label>
              <label><span>Gender *</span><Select value={form.gender || ""} onChange={(event) => set("gender", event.target.value)}><option value="">Select an option</option>{withChoice([{ value: "Female", label: "Female" }, { value: "Male", label: "Male" }, { value: "Other", label: "Other" }], form.gender).map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</Select></label>
              <label><span>DOB (DD-MM-YYYY) *</span><input placeholder="dd-mm-yyyy" value={form.dob || ""} onChange={(event) => set("dob", event.target.value)} /></label>
              <label><span>Father *</span><input value={form.guardian || ""} onChange={(event) => set("guardian", event.target.value)} /></label>
              <label><span>Mobile No *</span><input value={form.mobile || ""} onChange={(event) => set("mobile", event.target.value)} /></label>
              <label><span>Alternate Mobile No</span><input value={form.alternateMobile || ""} onChange={(event) => set("alternateMobile", event.target.value)} /></label>
              <label><span>Email ID</span><input value={form.email || ""} onChange={(event) => set("email", event.target.value)} /></label>
              <label><span>Aadhar No *</span><input value={form.aadhaar || ""} onChange={(event) => set("aadhaar", event.target.value)} /></label>
              <label><span>PAN No.</span><input value={form.pan || ""} onChange={(event) => set("pan", event.target.value)} /></label>
              <label><span>Present Residence Address *</span><textarea value={form.address || ""} onChange={(event) => set("address", event.target.value)} /></label>
              <label><span>Present State Code *</span><Select value={form.stateCode || ""} onChange={(event) => chooseState("stateCode", event.target.value)}><option value="">Select</option>{withChoice(STATES, form.stateCode).map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</Select></label>
              <label><span>Present District *</span><Select aria-label="Present district" disabled={!form.stateCode} value={form.districtCode || ""} onChange={(event) => chooseDistrict("districtCode", event.target.value)}><option value="">Select District</option>{districtsFor(form.stateCode, form.districtCode).map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</Select></label>
              <label><span>Post Office *</span><Select disabled={!form.districtCode || officeLoading.present} value={form.postOffice || ""} onChange={(event) => chooseOffice("postOffice", "pin", event.target.value, presentOffices)}><option value="">{officeLoading.present ? "Loading…" : "Select Post Office"}</option>{officesFor(presentOffices, form.postOffice).map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</Select></label>
              <label><span>Pincode *</span><input value={form.pin || ""} onChange={(event) => set("pin", event.target.value)} /></label>
              <label><span>Residence Type *</span><Select value={form.residenceType || ""} onChange={(event) => set("residenceType", event.target.value)}><option value="">Select</option>{withChoice([{ value: "Owned", label: "Owned" }, { value: "Rented", label: "Rented" }, { value: "Parental", label: "Parental" }], form.residenceType).map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</Select></label>
              <label><span>Marital Status *</span><Select value={form.maritalStatus || ""} onChange={(event) => set("maritalStatus", event.target.value)}><option value="">Select Marital</option>{withChoice([{ value: "Married", label: "Married" }, { value: "Unmarried", label: "Unmarried" }, { value: "Separated", label: "Separated" }, { value: "Divorced", label: "Divorced" }, { value: "Widowed", label: "Widowed" }], form.maritalStatus).map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</Select></label>
              <label><span>Occupation *</span><Select value={form.occupation || ""} onChange={(event) => set("occupation", event.target.value)}><option value="">Select</option>{withChoice([{ value: "Business", label: "Business" }, { value: "Service", label: "Service" }, { value: "Agriculture", label: "Agriculture" }, { value: "Student", label: "Student" }, { value: "Self-Employed", label: "Self-Employed" }, { value: "Housewife", label: "Housewife" }, { value: "Profession Retired", label: "Profession Retired" }, { value: "Other", label: "Other" }], form.occupation).map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</Select></label>
              <label><span>Monthly Family Income</span><input value={form.income ?? ""} onChange={(event) => set("income", event.target.value)} /></label>
              <label><span>Monthly Family Expenses</span><input value={form.expenses ?? ""} onChange={(event) => set("expenses", event.target.value)} /></label>
              <div className="ref-row">
                <label><span>Reference Name</span><input aria-label="Reference name 1" value={form.knownName1 || ""} onChange={(event) => set("knownName1", event.target.value)} /></label>
                <label><span>Reference Number</span><input aria-label="Reference number 1" value={form.knownContact1 || ""} onChange={(event) => set("knownContact1", event.target.value)} /></label>
              </div>
              <div className="ref-row">
                <label><span>Reference Name</span><input aria-label="Reference name 2" value={form.knownName2 || ""} onChange={(event) => set("knownName2", event.target.value)} /></label>
                <label><span>Reference Number</span><input aria-label="Reference number 2" value={form.knownContact2 || ""} onChange={(event) => set("knownContact2", event.target.value)} /></label>
              </div>
              <div className="same-bar">Permanent Residence Address Same as Present Residence Address<input type="checkbox" checked={Boolean(form.sameAddress)} onChange={(event) => set("sameAddress", event.target.checked)} /></div>
              <label><span>Permanent Residence Address *</span><textarea value={form.permanentAddress || ""} onChange={(event) => set("permanentAddress", event.target.value)} /></label>
              <label><span>Permanent State Code *</span><Select value={form.permanentStateCode || ""} onChange={(event) => chooseState("permanentStateCode", event.target.value)}><option value="">Select</option>{withChoice(STATES, form.permanentStateCode).map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</Select></label>
              <label><span>Permanent District *</span><Select aria-label="Permanent district" disabled={!form.permanentStateCode} value={form.permanentDistrictCode || ""} onChange={(event) => chooseDistrict("permanentDistrictCode", event.target.value)}><option value="">Select District</option>{districtsFor(form.permanentStateCode, form.permanentDistrictCode).map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</Select></label>
              <label><span>Post Office *</span><Select aria-label="Permanent post office" disabled={!form.permanentDistrictCode || officeLoading.permanent} value={form.permanentPostOffice || ""} onChange={(event) => chooseOffice("permanentPostOffice", "permanentPin", event.target.value, permanentOffices)}><option value="">{officeLoading.permanent ? "Loading…" : "Select Post Office"}</option>{officesFor(permanentOffices, form.permanentPostOffice).map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</Select></label>
              <label><span>Pincode *</span><input value={form.permanentPin || ""} onChange={(event) => set("permanentPin", event.target.value)} /></label>
              <label><span>Employee Code *</span><Select value={form.employeeId || ""} onChange={(event) => set("employeeId", event.target.value)}><option value="">Select an option</option>{(data.employees || []).filter((row) => !form.branchId || row.branchId === form.branchId).map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</Select></label>
              <div className="loan-next"><button type="button" className="btn bad" onClick={goCustomerNext}>Next</button></div>
            </>}
            {step === 2 && <>
              <label><span>Select Customer</span>
                <Select value={guarantor.memberId || ""} onChange={(event) => chooseGuarantor(event.target.value)}>
                  <option value="">Select Member</option>
                  {members.map((row) => <option key={row.id} value={row.id}>{String(row.label).replace(/\s*\[[^\]]*\]\s*$/, "")}</option>)}
                </Select>
              </label>
              <div />
              <label><span>Guarantor Name *</span><input value={guarantor.name || ""} onChange={(event) => setGuarantor("name", event.target.value)} /></label>
              <label><span>Guarantor Relation *</span>
                <Select value={guarantor.relation || ""} onChange={(event) => setGuarantor("relation", event.target.value)}>
                  <option value="">Select an option</option>
                  {GUARANTOR_RELATIONS.map((relation) => <option key={relation}>{relation}</option>)}
                </Select>
              </label>
              <label><span>Guarantor DOB *</span><input placeholder="dd-mmm-yyyy" value={guarantor.dob || ""} onChange={(event) => setGuarantor("dob", event.target.value)} /></label>
              <label><span>Guarantor Father *</span><input value={guarantor.father || ""} onChange={(event) => setGuarantor("father", event.target.value)} /></label>
              <label><span>Gender *</span>
                <Select value={guarantor.gender || ""} onChange={(event) => setGuarantor("gender", event.target.value)}>
                  <option value="">Select Gender</option>
                  {withChoice([{ value: "Female", label: "Female" }, { value: "Male", label: "Male" }, { value: "Other", label: "Other" }], guarantor.gender).map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}
                </Select>
              </label>
              <label><span>Guarantor Mobile No *</span><input value={guarantor.mobile || ""} onChange={(event) => setGuarantor("mobile", event.target.value)} /></label>
              <label><span>Aadhar No *</span><input value={guarantor.aadhaar || ""} onChange={(event) => setGuarantor("aadhaar", event.target.value)} /></label>
              <label><span>PAN No.</span><input value={guarantor.pan || ""} onChange={(event) => setGuarantor("pan", event.target.value)} /></label>
              <label><span>Guarantor Permanent Address *</span><textarea value={guarantor.address || ""} onChange={(event) => setGuarantor("address", event.target.value)} /></label>
              <label><span>Guarantor Permanent State *</span>
                <Select value={guarantor.stateCode || ""} onChange={(event) => {
                  const value = event.target.value;
                  setForm((current) => {
                    const row = { ...(current.guarantor || blankGuarantor()), stateCode: value };
                    if (!value || !findDistrict(value, row.districtCode)) row.districtCode = "";
                    return { ...current, guarantor: row };
                  });
                }}>
                  <option value="">Select</option>
                  {withChoice(STATES, guarantor.stateCode).map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}
                </Select>
              </label>
              <label><span>Guarantor Permanent District *</span>
                <Select value={guarantor.districtCode || ""} onChange={(event) => setGuarantor("districtCode", event.target.value)}>
                  <option value="">Select District</option>
                  {withChoice(listDistricts(guarantor.stateCode), guarantor.districtCode).map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}
                </Select>
              </label>
              <label><span>Guarantor Permanent Pincode *</span><input value={guarantor.pin || ""} onChange={(event) => setGuarantor("pin", event.target.value)} /></label>
              {[["photo", "Photo"], ["panFile", "Upload PAN"], ["aadhaarFront", "Upload Aadhar (Front)"], ["aadhaarBack", "Upload Aadhar (Back)"]].map(([key, label]) => (
                <LoanAttachment key={key} label={label} file={guarantor[key]} onBusy={(busy) => setReadingFiles((current) => ({ ...current, [key]: busy }))} onChange={(file) => setGuarantor(key, file)} />
              ))}
              <div><button type="button" className="btn good" onClick={addGuarantor}>Add</button></div>
              <div className="guarantor-box">
                {(form.guarantors || []).length > 0 && <table>
                  <thead><tr><th>Name</th><th>Relation</th><th>Mobile</th><th>Aadhar</th><th /></tr></thead>
                  <tbody>{form.guarantors.map((row) => <tr key={row.id}>
                    <td>{row.name}</td><td>{row.relation}</td><td>{row.mobile}</td><td>{row.aadhaar}</td>
                    <td><button type="button" className="icon-del" aria-label="Remove guarantor" onClick={() => setForm((current) => ({ ...current, guarantors: current.guarantors.filter((item) => item.id !== row.id) }))}>🗑</button></td>
                  </tr>)}</tbody>
                </table>}
              </div>
              <div className="loan-nav">
                <button type="button" className="btn bad" onClick={() => setStep(1)}>Previous</button>
                <button type="button" className="btn bad" onClick={() => setStep(3)}>Next</button>
              </div>
            </>}
            {step === 3 && <>
              <label><span>Name of Business</span><input value={form.businessName || ""} onChange={(event) => set("businessName", event.target.value)} /></label>
              <label><span>Legal Status of Business</span>
                <Select value={form.legalStatus || ""} onChange={(event) => set("legalStatus", event.target.value)}>
                  <option value=""></option>
                  {LEGAL_STATUSES.map((status) => <option key={status}>{status}</option>)}
                </Select>
              </label>
              <label><span>PAN</span><input value={form.businessPan || ""} onChange={(event) => set("businessPan", event.target.value)} /></label>
              <label><span>Udyam Certificate/GST Details</span><input value={form.udyam || ""} onChange={(event) => set("udyam", event.target.value)} /></label>
              <label><span>No. of Employees</span><input value={form.staffCount || ""} onChange={(event) => set("staffCount", event.target.value)} /></label>
              <label><span>Address</span><textarea value={form.businessAddress || ""} onChange={(event) => set("businessAddress", event.target.value)} /></label>
              <label><span>Pincode</span><input value={form.businessPin || ""} onChange={(event) => set("businessPin", event.target.value)} /></label>
              <label><span>Years of Business</span><input value={form.businessYears || ""} onChange={(event) => set("businessYears", event.target.value)} /></label>
              <h3 className="loan-section">Bank Details</h3>
              <label><span>Bank Name</span><input value={form.bankName || ""} onChange={(event) => set("bankName", event.target.value)} /></label>
              <label><span>Bank Holder Name</span><input value={form.bankHolder || ""} onChange={(event) => set("bankHolder", event.target.value)} /></label>
              <label><span>Account No</span><input value={form.accountNo || ""} onChange={(event) => set("accountNo", event.target.value)} /></label>
              <label><span>IFSC Code</span><input value={form.ifsc || ""} onChange={(event) => set("ifsc", event.target.value)} /></label>
              <label className="wide"><span>Branch Address</span><input value={form.branchAddress || ""} onChange={(event) => set("branchAddress", event.target.value)} /></label>
              <div className="loan-nav">
                <button type="button" className="btn bad" onClick={() => setStep(2)}>Previous</button>
                <button type="button" className="btn bad" onClick={() => setStep(4)}>Next</button>
              </div>
            </>}
            {step === 4 && <>
              <label><span>Loan Type *</span>
                <Select value={form.loanTypeId || ""} placeholder="Select" items={data.types || []} onChange={(event) => chooseType(event.target.value)} />
              </label>
              <label><span>Loan Amount *</span><input value={form.amount ?? "0"} onChange={(event) => set("amount", event.target.value)} /></label>
              <label><span>Loan Amount in Words</span><input readOnly value={amountInWords(form.amount)} /></label>
              <label><span>Rate of Interest *</span>
                {form.interestEdit ? <input readOnly aria-label="Calculated rate of interest" value={quote.interestEdited ? quote.rateShown : (form.rate || "")} /> : (
                  <Select value={form.rate || ""} placeholder="Select Interest" items={rateOptions} onChange={(event) => chooseRate(event.target.value)} />
                )}
              </label>
              <label><span>Mode of Installments *</span>
                <Select value={form.installmentMode || "Daily"} placeholder="Select" items={installmentModes} onChange={(event) => set("installmentMode", event.target.value)} />
              </label>
              <label><span>Time Period *</span><input value={form.tenure ?? "0"} onChange={(event) => set("tenure", event.target.value)} /></label>
              <label><span>Total Deduction Incl. GST *</span>
                <Select
                  value={form.processingPct || ""}
                  placeholder={feePickEnabled ? "Select Deduction incl.GST" : (form.loanTypeId ? "Select rate of interest first" : "Select loan type first")}
                  items={feeOptions}
                  disabled={!feePickEnabled}
                  onChange={(event) => set("processingPct", event.target.value)}
                />
              </label>
              <label><span>Processing Fees</span><input readOnly value={quote.processing == null ? "" : moneyText(quote.processing)} /></label>
              <label><span>GST Fee</span><input readOnly value={moneyText(quote.gst)} /></label>
              <label><span>Documentation Charge</span><input readOnly value={moneyText(quote.document)} /></label>
              <label><span>Collection Charge</span><input readOnly value={moneyText(quote.collection)} /></label>
              <label><span>Intrest Method</span><input readOnly value={matchedPlan?.interestMethod || "Flat"} /></label>
              <label><span>Insurance Fees</span><input value={form.insurance ?? "0"} onChange={(event) => set("insurance", event.target.value)} /></label>
              <label><span>Legal Charge</span><input readOnly value={moneyText(quote.legal)} /></label>
              <label><span>Disbursed Amount</span><input readOnly value={moneyText(quote.disbursed)} /></label>
              <label>
                <span className="tick-label">Interest Amt *
                  <input type="checkbox" checked={Boolean(form.interestEdit)} aria-label="Edit interest amount" onChange={(event) => {
                    const on = event.target.checked;
                    setForm((current) => ({
                      ...current,
                      interestEdit: on,
                      interestAmt: on ? moneyText(quote.interest) : "",
                    }));
                  }} />
                </span>
                <input readOnly={!form.interestEdit} value={form.interestEdit ? (form.interestAmt ?? "") : moneyText(quote.interest)} onChange={(event) => set("interestAmt", event.target.value)} />
              </label>
              <label><span>Total Return *</span><input readOnly value={moneyText(quote.total)} /></label>
              <label><span>Inst Amount *</span><input readOnly value={moneyText(quote.inst)} /></label>
              <label><span>Bounce Charge Type *</span>
                <Select value={form.bounceType || ""} onChange={(event) => set("bounceType", event.target.value)}>
                  <option value="">Select</option>
                  <option>Flat</option>
                  <option>Percent</option>
                </Select>
              </label>
              <label><span>{form.bounceType === "Percent" ? "Bounce Charge (Late Fee %)" : "Bounce Charge Amount"} *</span><input readOnly value={form.bounceType === "Percent" ? planFixed(quote.bounce) : form.bounceType === "Flat" ? moneyText(quote.bounce) : ""} /></label>
              <label><span>Loan Start Date *</span><input type="date" value={form.startDate || todayISO()} onChange={(event) => set("startDate", event.target.value)} /></label>
              <label><span>Collector *</span>
                <Select
                  value={form.collectorId || ""}
                  placeholder="Select"
                  items={asSelectItems((data.employees || []).filter((row) => !form.branchId || row.branchId === form.branchId))}
                  onChange={(event) => set("collectorId", event.target.value)}
                />
              </label>
              <div className="loan-nav">
                <button type="button" className="btn bad" onClick={() => setStep(3)}>Previous</button>
                <button type="button" className="btn bad" onClick={() => setStep(5)}>Next</button>
              </div>
            </>}
            {step === 5 && <>
              {UPLOAD_DOCS.map(([key, label]) => (
                <LoanAttachment key={key} boxed label={label} file={documents[key]} onBusy={(busy) => setReadingFiles((current) => ({ ...current, [key]: busy }))} onChange={(file) => setDocument(key, file)} />
              ))}
              <div className="loan-nav">
                <button type="button" className="btn bad" onClick={() => setStep(4)}>Previous</button>
                <button type="button" className="btn bad" onClick={saveApplication}>Next</button>
              </div>
            </>}
          </div>
        </section>
        </>
      )}
      {step === 6 && (
        <section className="panel mandate-step mandate-step-setu">
          <p className="step-label">STEP 6 — UPI MANDATE</p>
          <div className="pad mandate-panel">
            {!mandateView?.mandateId && !mandateBusy && mandateView?.mandateStatus !== "Skipped" && (
              <p className="loan-note">
                Application saved (loan created). Use <strong>Create Mandate</strong> for UPI AutoPay, or <strong>Skip Mandate</strong> to finish now and set up later from <strong>View</strong>.
              </p>
            )}
            <MandateOpsBar
              mandateView={mandateView}
              mandateBusy={mandateBusy}
              onCreate={handleMandateCreateClick}
              onSync={syncMandate}
              onSkip={skipMandateStep}
            />
            <MandateNotificationControls key={mandateLoanId} mandateView={mandateView} onAction={(body) => send({ ...body, loanId: mandateLoanId })} />
            {mandateView?.mandateStatus === "Rejected" && (
              <p className="loan-note mandate-note bad">
                UPI / Setu: {mandateView?.error || "Mandate failed"}
                {mandateView?.failureDetail?.suggestedAction ? ` — ${mandateView.failureDetail.suggestedAction}` : ""}
                {mandateView?.failureDetail?.npciErrCode ? ` (NPCI ${mandateView.failureDetail.npciErrCode})` : ""}
              </p>
            )}
            {mandateView?.mandateStatus === "Revoked" && (
              <p className="loan-note mandate-note">
                Mandate revoked{mandateView?.revocation ? `: ${mandateView.revocation}` : ""}. Use <b>Create Mandate</b> for a new QR.
              </p>
            )}
            {mandateView?.mandateStatus === "Active" && (
              <p className="loan-note mandate-note good">Mandate is active. UMN: {mandateView?.umn || "—"}</p>
            )}
            {mandateBusy && !mandateView?.qrDataUrl && !mandateView?.intentUrl && (
              <p className="setu-busy muted">Generating Setu AutoPay QR…</p>
            )}
            {mandateView?.mandateStatus === "Pending" && (mandateView.intentUrl || mandateView.qrDataUrl) && (
              <button type="button" className="btn ghost" onClick={() => setCheckoutOpen(true)}>Open existing Setu QR</button>
            )}
            {checkoutOpen && mandateView?.mandateStatus === "Pending" && (
              <div className="modal no-print" onClick={() => setCheckoutOpen(false)}>
                <div className="sheet setu-checkout-dialog" role="dialog" aria-modal="true" aria-label="Setu AutoPay approval" onClick={(event) => event.stopPropagation()}>
                  <MandateSetuCheckout mandateView={mandateView} />
                  <div className="row-actions">
                    <button type="button" className="btn" disabled={mandateBusy} onClick={syncMandate}>Update Mandate Status</button>
                    <button type="button" className="btn ghost" onClick={() => setCheckoutOpen(false)}>Close QR</button>
                  </div>
                </div>
              </div>
            )}
            <details className="mandate-technical">
              <summary>Loan &amp; mandate technical details</summary>
              {mandateView && (
                <dl className="meta mandate-summary">
                  <div><dt>Loan amount</dt><dd>{formatMoney(mandateView.loanAmount)}</dd></div>
                  <div><dt>Total repayment</dt><dd>{formatMoney(mandateView.totalRepayment)}</dd></div>
                  <div><dt>EMI cap</dt><dd>{formatMoney(mandateView.emiAmount || mandateView.mandateMaxAmount)}</dd></div>
                  <div><dt>Installments</dt><dd>{mandateView.installmentCount} ({mandateView.frequency || "Monthly"})</dd></div>
                  <div><dt>First EMI due</dt><dd>{prettyDate(mandateView.firstDueDate)}</dd></div>
                  <div><dt>Mandate valid till</dt><dd>{prettyDate(mandateView.lastDueDate)}</dd></div>
                </dl>
              )}
              <dl className="meta mandate-meta">
                {mandateView?.borrowerName && <div><dt>Borrower</dt><dd>{mandateView.borrowerName} {mandateView.borrowerCode && `(${mandateView.borrowerCode})`}</dd></div>}
                {mandateView?.loanNo && <div><dt>Loan ID</dt><dd>{mandateView.loanNo}</dd></div>}
                <div><dt>Setu mandate ID</dt><dd>{mandateView?.mandateId || "—"}</dd></div>
                <div><dt>UPI UMN</dt><dd>{mandateView?.umn || "After customer approval"}</dd></div>
                <div><dt>Revocation</dt><dd>{mandateView?.revocation || (mandateView?.mandateStatus === "Revoked" ? "Completed" : "—")}</dd></div>
              </dl>
            </details>
            {mandateTraceOpen && (
              <MandateApiTracePanel
                traces={mandateApiTraces}
                loading={traceLoading}
                loadError={traceLoadError}
                onClose={() => setMandateTraceOpen(false)}
                onReload={loadMandateApiTraces}
              />
            )}
            <div className="loan-nav">
              <button
                type="button"
                className={`btn ghost${mandateTraceOpen ? " on" : ""}`}
                disabled={!mandateLoanId || traceLoading}
                onClick={toggleMandateApiTrace}
              >
                {mandateTraceOpen ? "Hide API request / response" : "View API request / response"}
              </button>
              {data.canRevokeMandate && ["Active", "Paused"].includes(mandateView?.mandateStatus) && (
                <button type="button" className="btn bad" disabled={mandateBusy || mandateView.revokePending} onClick={revokeCurrentMandate}>Revoke mandate</button>
              )}
              <button type="button" className="btn ghost" onClick={finishMandateStep}>Close</button>
            </div>
          </div>
        </section>
      )}
    </>
  );
}

function Collect({ data, setQuery, send }) {
  const [success, setSuccess] = useState("");
  const extra = data.extraPay ? { ...data.extraPay, dueRows: data.rows, canSave: data.extraPay.canSave || data.canSave } : null;
  const post = (body) => send({ ...body, quiet: true });
  return (
    <>
      {extra && (
        <ExtraPay
          data={extra}
          saveAction="extra"
          showTitle={false}
          setQuery={setQuery}
          send={post}
          onSuccess={(message) => setSuccess(message)}
        />
      )}
      {success && <MessageModal message={success} onClose={() => setSuccess("")} />}
    </>
  );
}

function Settle({ data, setQuery, send }) {
  const [headId, setHeadId] = useState("");
  const [group, setGroup] = useState("");
  const [backDate, setBackDate] = useState(false);
  const [remarks, setRemarks] = useState("");
  const [payLate, setPayLate] = useState("");
  const [payOverdue, setPayOverdue] = useState("");
  const [branchId, setBranchId] = useState(data.branches?.[0]?.value || "");
  const [customerId, setCustomerId] = useState("");
  const [status, setStatus] = useState("");
  const q = data.quote;
  const loans = data.loans.filter((loan) => (!branchId || loan.branchId === branchId) && (!customerId || loan.customerId === customerId) && (!status || loan.status === status));
  const customers = data.customers.filter((row) => !branchId || row.branchId === branchId);
  const heads = group ? (data.heads || []).filter((row) => row.groupId === group) : [];
  const paidNow = Math.round(((Number(payLate) || 0) + (Number(payOverdue) || 0)) * 100) / 100;
  const money = (value) => (q ? formatMoney(value) : "");
  const selectLoan = (loanId) => {
    setRemarks("");
    setQuery((current) => ({ ...current, loanId, settlementSearch: "1" }));
  };
  useEffect(() => {
    setPayLate(q ? String(q.late ?? 0) : "");
    setPayOverdue(q ? String(q.overdueInterest ?? 0) : "");
  }, [data.loanId, data.date, q?.late, q?.overdueInterest]);
  return (
    <>
      <div className="settle-split">
        <section className="panel">
          <div className="panel-h settle-head">
            <span>SETTLEMENT</span>
            <label>Back Date Entry <input type="checkbox" checked={backDate} onChange={(event) => { setBackDate(event.target.checked); if (!event.target.checked) setQuery((current) => ({ ...current, date: todayISO() })); }} /></label>
          </div>
          <div className="pad">
            <div className="settle-grid">
              <label><span>Branch</span><Select value={branchId} onChange={(event) => { setBranchId(event.target.value); setCustomerId(""); selectLoan(""); }}>{data.branches.map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</Select></label>
              <label><span>Customer Id</span><Select value={customerId} onChange={(event) => { setCustomerId(event.target.value); selectLoan(""); }}><option value="">Select</option>{customers.map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</Select></label>
            </div>
            <div className="settle-grid three">
              <label><span>Plan Name</span><input readOnly value={q?.plan || ""} /></label>
              <label><span>Plan Amount</span><input readOnly value={money(q?.planAmount)} /></label>
              <label><span>Loan Amount With Interest</span><input readOnly value={money(q?.loanWithInterest)} /></label>
              <label><span>Total Installment Paid</span><input readOnly value={q ? q.installmentPaid : ""} /></label>
              <label><span>Total Amount Paid</span><input readOnly value={money(q?.totalPaid)} /></label>
              <label><span>Total Amount Due</span><input readOnly value={money(q?.totalDue)} /></label>
            </div>
            <div className="settle-grid">
              <label><span>Account Group</span><Select value={group} onChange={(event) => { setGroup(event.target.value); setHeadId(""); }}><option value="">Select</option>{(data.groups || []).map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</Select></label>
              <label><span>Account Head *</span><Select value={headId} disabled={!group} onChange={(event) => setHeadId(event.target.value)}><option value="">{group ? "Select" : ""}</option>{heads.map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</Select></label>
            </div>
          </div>
        </section>
        <section className="panel">
          <h2>CUSTOMER DETAILS</h2>
          <div className="pad">
            <div className="settle-grid">
              <label><span>Loan Id</span><Select value={data.loanId || ""} onChange={(event) => selectLoan(event.target.value)}><option value="">Select</option>{loans.map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</Select></label>
              <label><span>Payment Date</span>{backDate
                ? <input type="date" max={todayISO()} value={data.date} onChange={(event) => setQuery((current) => ({ ...current, date: event.target.value }))} />
                : <input readOnly value={prettyDate(data.date)} />}</label>
              <label><span>Status</span><Select value={status} onChange={(event) => { setStatus(event.target.value); selectLoan(""); }}><option value="">Select an option</option><option>Running</option><option>NPA</option></Select></label>
              <label><span>Customer Name</span><input readOnly value={q?.name || ""} /></label>
            </div>
            <div className="settle-grid three">
              <label><span>Total Installment Due</span><input readOnly value={q ? q.installmentDue : ""} /></label>
              <label><span>Total Principal Due</span><input readOnly value={money(q?.principalDue)} /></label>
              <label><span>Total Principal Paid</span><input readOnly value={money(q?.principalPaid)} /></label>
              <label><span>Total Interest Due</span><input readOnly value={money(q?.interestDue)} /></label>
              <label><span>Today Interest Due</span><input readOnly value={money(q?.todayInterest)} /></label>
              <label><span>Total Interest Paid</span><input readOnly value={money(q?.interestPaid)} /></label>
            </div>
            <div className="settle-grid">
              <label><span>Remaining Late Fee / Bounce</span><input readOnly value={money(q?.late)} /></label>
              <label><span>Pay Late Fee / Bounce</span><input type="number" value={payLate} onChange={(event) => setPayLate(event.target.value)} /></label>
              <label><span>Remaining Overdue Interest</span><input readOnly value={money(q?.overdueInterest)} /></label>
              <label><span>Pay Overdue Interest</span><input type="number" value={payOverdue} onChange={(event) => setPayOverdue(event.target.value)} /></label>
              <label><span>Total Amount Paid</span><input readOnly value={q ? formatMoney(paidNow) : ""} /></label>
              <label><span>Payment Remark</span><input maxLength={160} value={remarks} onChange={(event) => setRemarks(event.target.value)} /></label>
            </div>
            <div className="settle-submit">
              <button type="button" className="btn" onClick={() => {
                if (!data.loanId) return window.alert("Select a loan.");
                if (!headId) return window.alert("Select an account head.");
                send({ action: data.mode === "branch" ? "save" : "settle", loanId: data.loanId, date: data.date, headId, remarks });
              }}>{data.mode === "branch" ? "Submit Settlement Request" : "Submit"}</button>
            </div>
          </div>
        </section>
      </div>
      {data.mode === "customer" && data.requests?.length > 0 && (
        <DataTable
          columns={[
            { key: "reqId", label: "Req ID" },
            { key: "loanNo", label: "Loan ID" },
            { key: "name", label: "Member Name" },
            { key: "branchId", label: "Branch ID" },
            { key: "amount", label: "Requested Sett. Amt", numeric: true },
            { key: "date", label: "Pay Date" },
            { key: "requestedBy", label: "Requested By" },
            { key: "requestedDate", label: "Requested Date" },
          ]}
          rows={data.requests.map((row) => ({ id: row.id, cells: row }))}
          buttons={[{ action: "approve", label: "Approve" }]}
          onAction={(button, row) => send({ action: button.action, id: row.id, headId })}
        />
      )}
    </>
  );
}

function SheetbarNativeSelect({ value, onChange, rows, placeholder = "All", allowEmpty = true }) {
  return (
    <select className="sheetbar-field" value={value || ""} onChange={onChange}>
      {allowEmpty && <option value="">{placeholder}</option>}
      {(rows || []).map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}
    </select>
  );
}

function BranchFilter({ branches, value, onChange, all = true, native = false, allowEmpty }) {
  const rows = (branches || []).map((branch) => ({ value: branch.value, label: branch.label }));
  const emptyOk = allowEmpty ?? all;
  if (native) {
    return (
      <label>
        <span>Branch</span>
        <SheetbarNativeSelect
          value={value}
          placeholder={all ? "All branches" : "Select branch"}
          allowEmpty={emptyOk}
          rows={rows}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
    );
  }
  return <label><span>Branch</span><Select value={value} onChange={(event) => onChange(event.target.value)}>
    {all && <option value="">All branches</option>}
    {branches.map((branch) => <option key={branch.value} value={branch.value}>{branch.label}</option>)}
  </Select></label>;
}

function prettyDate(iso) {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const [year, month, day] = String(iso || "").split("-");
  const name = months[Number(month) - 1];
  if (!year || !name || !day) return "";
  return `${day}-${name}-${year}`;
}

function disburseFigures(form) {
  const amount = Number(form.amount) || 0;
  const rate = Number(form.rate) || 0;
  const tenure = Math.max(1, Math.round(Number(form.tenure) || 1));
  const mode = form.mode || "Monthly";
  const computedInterest = scheduleTotals({ amount, rate, tenure, method: form.method || "Flat", frequency: mode }).interest;
  const interest = form.interestAmount == null || form.interestAmount === "" ? computedInterest : Number(form.interestAmount);
  const processing = Number(form.processing) || 0;
  const document = Number(form.document) || 0;
  const gst = Number(form.gst) || 0;
  const collection = Number(form.collection) || 0;
  return {
    interest,
    disbursed: Math.round((amount - processing - document - gst) * 100) / 100,
    totalCI: Math.round((collection + interest) * 100) / 100,
    inst: Math.round(((amount + interest + collection) / tenure) * 100) / 100,
  };
}

function Disburse({ data, send }) {
  const readyBranch = data.branches?.find((branch) => data.rows?.some((row) => row.branchId === branch.value));
  const [branchId, setBranchId] = useState(readyBranch?.value || data.branches?.[0]?.value || "");
  const [picked, setPicked] = useState(null);
  const [form, setForm] = useState(null);
  const [unlock, setUnlock] = useState({});
  const [backDate, setBackDate] = useState(false);
  const [date, setDate] = useState(todayISO());
  const [startDate, setStartDate] = useState(todayISO());
  const [collectorId, setCollectorId] = useState("");
  const [group, setGroup] = useState("");
  const [headId, setHeadId] = useState("");
  const rows = (data.rows || []).filter((row) => !branchId || row.branchId === branchId);
  const figures = form ? disburseFigures(form) : null;
  const bounceValue = form && !unlock.bounce
    ? (form.bounceType === "Percent"
      ? planFixed(form.latePct ?? form.bounce ?? 0)
      : money2(bounceCharge(figures?.inst, form.lateUnder, form.lateOver)))
    : (form?.bounce ?? "");
  const heads = group ? (data.heads || []).filter((row) => row.book === group) : [];
  const balance = (data.heads || []).find((row) => row.value === headId)?.balances?.[picked?.branchId] ?? "";
  const set = (name, value) => setForm((current) => ({ ...current, [name]: value }));
  const tick = (key) => (
    <input type="checkbox" checked={Boolean(unlock[key])} onChange={(event) => setUnlock((current) => ({ ...current, [key]: event.target.checked }))} />
  );
  function openLoan(row) {
    setPicked(row);
    setBackDate(false);
    setUnlock({});
    setDate(todayISO());
    setStartDate(todayISO());
    setCollectorId(row.form.collectorId || "");
    setGroup("");
    setHeadId("");
    setForm({
      ...row.form,
      amount: money2(row.form.amount),
      processing: money2(row.form.processing),
      document: money2(row.form.document),
      gst: money2(row.form.gst),
      collection: money2(row.form.collection),
      rate: money2(row.form.rate),
      bounce: money2(row.form.bounce),
      tenure: String(row.form.tenure ?? ""),
      roundOff: "",
    });
  }
  return (
    <>
      <section className="panel">
        <div className={picked ? "disb-bar" : "disb-bar solo"}>
          {picked && <button type="button" className="btn" onClick={async () => {
            if (!date || !startDate) return window.alert("Enter the disbursement date and the EMI start date.");
            if (!collectorId) return window.alert("Select a collector.");
            if (!group || !headId) return window.alert("Select an account group and account head.");
            const saved = await send({
              action: "disburse", id: picked.id, date, startDate, headId, collectorId,
              mode: group === "Cash" ? "Cash" : "Bank",
              amount: form.amount, processing: form.processing, document: form.document, gst: form.gst,
              collection: form.collection, installmentMode: form.mode, bounceType: form.bounceType, bounce: bounceValue,
            });
            if (saved) { setPicked(null); setForm(null); }
          }}>Submit</button>}
          <label><span>Branch :</span>
            <Select value={branchId} onChange={(event) => { setBranchId(event.target.value); setPicked(null); setForm(null); }}>
              {(data.branches || []).map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}
            </Select>
          </label>
        </div>
      </section>
      {picked && form && figures && (
        <div className="disb-split">
          <section className="panel">
            <h2 className="disb-head"><span>Disbursement</span><label><input type="checkbox" checked={backDate} onChange={(event) => setBackDate(event.target.checked)} /> Back Date Entry</label></h2>
            <div className="pad disb-fields">
              <label className="wide"><span>Branch</span><input readOnly value={String(form.branch || "").toUpperCase()} /></label>
              <label><span>Customer ID</span><input readOnly value={form.code || ""} /></label>
              <label><span>Customer Name</span><input readOnly value={String(form.name || "").toUpperCase()} /></label>
              <label><span>Employee Code</span><input readOnly value={form.employeeCode || ""} /></label>
              <label><span>Employee Name</span><input readOnly value={String(form.employeeName || "").toUpperCase()} /></label>
              <label className="wide"><span>Loan ID</span><input readOnly value={form.previousLoan || ""} /></label>
              <label className="wide"><span className="sr-only">Previous loan</span><input readOnly value={form.previousText || "NO PREVIOUS LOAN EXISTS"} /></label>
            </div>
          </section>
          <section className="panel">
            <h2>Disbursement Details</h2>
            <div className="pad disb-fields">
              <label><span>Collector *</span>
                <Select value={collectorId} onChange={(event) => setCollectorId(event.target.value)}>
                  <option value="">Select</option>
                  {(data.collectors || []).map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}
                </Select>
              </label>
              <label><span>Intrest Method</span><input readOnly value={form.method || "Flat"} /></label>
              <label><span className="tick-label">Product Amount {tick("amount")}</span><input readOnly={!unlock.amount} value={form.amount} onChange={(event) => set("amount", event.target.value)} /></label>
              <label><span className="tick-label">Mode of Installments {tick("mode")}</span>
                <Select disabled={!unlock.mode} value={form.mode || "Monthly"} onChange={(event) => set("mode", event.target.value)}>
                  <option>Daily</option><option>Weekly</option><option>Monthly</option>
                </Select>
              </label>
              <label><span>Rate of Interest</span><input readOnly value={form.rate} /></label>
              <label><span>No of Ins</span><input readOnly value={form.tenure} /></label>
              <label><span className="tick-label">Processing Fees {tick("processing")}</span><input readOnly={!unlock.processing} value={form.processing} onChange={(event) => set("processing", event.target.value)} /></label>
              <label><span className="tick-label">Document Charges {tick("document")}</span><input readOnly={!unlock.document} value={form.document} onChange={(event) => set("document", event.target.value)} /></label>
              <label><span className="tick-label">GST {tick("gst")}</span><input readOnly={!unlock.gst} value={form.gst} onChange={(event) => set("gst", event.target.value)} /></label>
              <label><span className="tick-label">Bounce Charge Type {tick("bounceType")}</span>
                <Select disabled={!unlock.bounceType} value={form.bounceType || "Flat"} onChange={(event) => set("bounceType", event.target.value)}>
                  <option>Flat</option><option>Percent</option>
                </Select>
              </label>
              <label><span className="tick-label">Bounce Charge {tick("bounce")}</span><input readOnly={!unlock.bounce} value={bounceValue} onChange={(event) => set("bounce", event.target.value)} /></label>
              <label><span>Disbursement Date</span><input readOnly={!backDate} type={backDate ? "date" : "text"} value={backDate ? date : prettyDate(date)} onChange={(event) => setDate(event.target.value)} /></label>
              <label><span>Disbursement Amount</span><input readOnly value={money2(figures.disbursed)} /></label>
              <label><span>Loan Start Date</span><input readOnly={!backDate} type={backDate ? "date" : "text"} value={backDate ? startDate : prettyDate(startDate)} onChange={(event) => setStartDate(event.target.value)} /></label>
              <label><span>Application No</span><input readOnly value={form.applicationNo || ""} /></label>
              <label><span>Collection Charge</span><input readOnly value={form.collection} /></label>
              <label><span>Interest Amt</span><input readOnly value={money2(figures.interest)} /></label>
              <label><span>Total (Collection+Interest) Amt</span><input readOnly value={money2(figures.totalCI)} /></label>
              <label><span>Installment Amount</span><input readOnly value={money2(figures.inst)} /></label>
              <label><span>Round off Installment Amount</span><input value={form.roundOff} onChange={(event) => set("roundOff", event.target.value)} /></label>
              <label><span>Account Group *</span>
                <Select value={group} onChange={(event) => { setGroup(event.target.value); setHeadId(""); }}>
                  <option value="">Select</option>
                  <option value="Bank">Bank Accounts</option>
                  <option value="Cash">Cash Accounts</option>
                </Select>
              </label>
              <label><span>Account Head *</span>
                <Select value={headId} onChange={(event) => setHeadId(event.target.value)}>
                  <option value="">Select</option>
                  {heads.map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}
                </Select>
              </label>
              <label className="wide"><span>Balance Amount</span><input readOnly value={headId ? money2(balance) : ""} /></label>
            </div>
          </section>
        </div>
      )}
      {!picked && (
        <section className="panel">
          <h2>Customer Details</h2>
          <div className="table-wrap">
            <table className="disb-list">
              <thead><tr>
                <th>Customer Code</th><th>Application No</th><th>Branch</th><th>Name</th><th>Employee</th><th className="num">Product Amount</th><th>Request Status</th><th>Disbursement</th>
              </tr></thead>
              <tbody>
                {rows.length === 0 && <tr className="empty"><td colSpan="8">No approved applications in this branch</td></tr>}
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.cells.code}</td>
                    <td>{row.cells.applicationNo}</td>
                    <td>{String(row.cells.branch || "").toUpperCase()}</td>
                    <td>{String(row.cells.name || "").toUpperCase()}</td>
                    <td>{String(row.cells.employee || "").toUpperCase()}</td>
                    <td className="num">{money2(row.cells.amount)}</td>
                    <td>{String(row.cells.status || "").toUpperCase()}</td>
                    <td><button type="button" className="btn" onClick={() => openLoan(row)}>Verify and Disburse</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}


function AttachmentPreview({ applicationId, documentKey }) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    let active = true;
    const query = new URLSearchParams({ slug: "doc-approval", applicationId, document: documentKey });
    api(`/api/screen?${query}`).then(({ screen }) => {
      if (active) setResult(screen.preview);
    }).catch((error) => {
      if (active) setResult({ error: error.message });
    });
    return () => { active = false; };
  }, [applicationId, documentKey]);
  if (!result) return <p>Loading document…</p>;
  if (result.error) return <p role="alert">{result.error}</p>;
  return <>
    {result.data.startsWith("data:image/") && <img src={result.data} alt={result.name} style={{ display: "block", maxWidth: "100%", maxHeight: "55vh" }} />}
    <p><a href={result.data} download={result.name}>Download {result.name}</a></p>
  </>;
}

function money2(value) {
  return Number(value || 0).toFixed(2);
}

function DocumentReview({ data, send }) {
  const [branchId, setBranchId] = useState("");
  const [applicationId, setApplicationId] = useState("");
  const [reviewKey, setReviewKey] = useState("");
  const applications = data.rows.filter((row) => !branchId || row.branchId === branchId);
  const selected = applications.find((row) => row.id === applicationId);
  const review = selected?.documents.find((document) => document.key === reviewKey);
  return <section className="panel"><div className="pad">
    <div className="filters sheetbar">
      <BranchFilter branches={data.branches} value={branchId} onChange={(value) => {
        setBranchId(value);
        setApplicationId("");
        setReviewKey("");
      }} />
      <label><span>Application</span><Select value={selected?.id || ""} onChange={(event) => {
        setApplicationId(event.target.value);
        setReviewKey("");
      }}>
        <option value="">Select application</option>
        {applications.map((row) => <option key={row.id} value={row.id}>{row.label}</option>)}
      </Select></label>
    </div>
    {!applications.length && <p>No applications are awaiting approval.</p>}
    {selected && data.canApproveLoan && <div className="approval-strip">
      <strong>{selected.label} · ₹{formatMoney(selected.amount)}</strong>
      <button type="button" className="btn" onClick={async () => {
        if (!window.confirm(`Approve loan ${selected.label} for ₹${formatMoney(selected.amount)}?`)) return;
        if (await send({ action: "approve-loan", id: selected.id })) {
          setApplicationId("");
          setReviewKey("");
        }
      }}>Approve Loan</button>
    </div>}
    {selected && <div className="table-wrap"><table>
      <thead><tr><th>Document</th><th>File</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>{selected.documents.map((document) => <tr key={document.key}>
        <td>{document.label}</td><td>{document.name || "—"}</td><td>{document.status}</td>
        <td><div className="row-actions">
          <button type="button" className="btn ghost" onClick={() => setReviewKey(document.key)}>Review</button>
          {data.canApprove && <button type="button" className="btn" onClick={() => {
            if (document.status === "Pending") return window.alert("Review this document before approving it.");
            if (document.status === "Approved") return window.alert("This document is already approved.");
            send({ action: "approve", id: selected.id, document: document.key });
          }}>Approve</button>}
          {data.canReject && <button type="button" className="btn bad" onClick={() => {
            if (document.status === "Pending") return window.alert("Review this document before rejecting it.");
            if (document.status === "Rejected") return window.alert("This document is already rejected.");
            if (confirm(`Reject ${document.label.toLowerCase()}?`)) send({ action: "reject", id: selected.id, document: document.key });
          }}>Reject</button>}
        </div></td>
      </tr>)}</tbody>
    </table></div>}
    {review && <div className="modal" onClick={() => setReviewKey("")}><div className="sheet" role="dialog" aria-modal="true" aria-label={review.label} onClick={(event) => event.stopPropagation()}>
      <h3>{review.label}</h3>
      <p>{review.name || "No file name on record"}</p>
      <p>Status {review.status}</p>
      {review.hasAttachment ? <AttachmentPreview key={`${selected.id}-${review.key}`} applicationId={selected.id} documentKey={review.key} /> : <p>No file is attached to this document record.</p>}
      <button type="button" className="btn ghost" onClick={() => setReviewKey("")}>Close</button>
    </div></div>}
  </div></section>;
}

function Rows({ data, send }) {
  const [branchId, setBranchId] = useState("");
  return (
    <section className="panel">
      <div className="pad">
        {data.branches && <div className="filters"><BranchFilter branches={data.branches} value={branchId} onChange={setBranchId} /></div>}
        <DataTable columns={data.columns} rows={data.rows.filter((row) => !branchId || row.branchId === branchId)} buttons={data.buttons} onAction={(button, row) => {
          if (["delete", "reject"].includes(button.action) && !confirm("Are you sure?")) return;
          send({ action: button.action, id: row.id });
        }} />
      </div>
    </section>
  );
}

function DeleteRecovery({ data, setQuery, send }) {
  const branchId = data.branchId || data.branches?.[0]?.value || "";
  const loanId = data.loanId || "";
  const rows = data.rows || [];
  const changeFilter = (patch) => setQuery((current) => ({ ...current, ...patch, utilitySearch: "1" }));
  return (
    <>
      <section className="panel delete-disb-filter no-print">
        <div className="delete-recovery-filters">
          <BranchFilter all={false} branches={data.branches} value={branchId} onChange={(value) => changeFilter({ branchId: value, loanId: "" })} />
          <label>
            <span>LoanID</span>
            <Select value={loanId} onChange={(event) => changeFilter({ loanId: event.target.value })}>
              {(data.loans || []).length === 0 && <option value="">Select loan</option>}
              {(data.loans || []).map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}
            </Select>
          </label>
        </div>
      </section>
      <section className="panel delete-disb-page">
        <div className="delete-disb-head">
          <span>{String(data.sectionTitle || "Recovery Delete").toUpperCase()}</span>
        </div>
        <div className="table-wrap delete-disb-table-wrap">
          <table className="disb-list delete-disb-table">
            <thead>
              <tr>
                <th>S No</th>
                <th>Customer ID</th>
                <th>Loan ID</th>
                <th>Customer Name</th>
                <th>Payment Date</th>
                <th>TotalPaid</th>
                <th>Reciept No</th>
                <th aria-label="Action" />
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr className="empty">
                  <td colSpan={8}>No recovery records found</td>
                </tr>
              )}
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.cells.sno}</td>
                  <td>{row.cells.customerId}</td>
                  <td>{row.cells.loanId}</td>
                  <td>{String(row.cells.customerName || "").toUpperCase()}</td>
                  <td>{row.cells.paymentDate}</td>
                  <td className="num">{row.cells.totalPaid}</td>
                  <td>{row.cells.receiptNo}</td>
                  <td>
                    {data.canDelete && (
                      <button
                        type="button"
                        className="btn"
                        onClick={() => {
                          if (!confirm("Delete this recovery?")) return;
                          send({ action: "delete", id: row.id });
                        }}
                      >
                        Delete
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {rows.length > 0 && <tr className="disb-blank"><td colSpan={8} aria-hidden="true" /></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function DeleteDisbursement({ data, setQuery, send }) {
  const [selected, setSelected] = useState([]);
  const branchId = data.branchId || data.branches?.[0]?.value || "";
  const rows = data.rows || [];
  const toggle = (id) => setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  useEffect(() => setSelected([]), [branchId, rows.length]);
  return (
    <>
      <section className="panel delete-disb-filter no-print">
        <div className="delete-disb-branch">
          <BranchFilter all={false} branches={data.branches} value={branchId} onChange={(value) => setQuery((current) => ({ ...current, branchId: value, utilitySearch: "1" }))} />
        </div>
      </section>
      <section className="panel delete-disb-page">
        <div className="delete-disb-head">
          <span>{String(data.sectionTitle || "Disbursement Details").toUpperCase()}</span>
          {data.canDelete && (
            <button
              type="button"
              className="btn"
              onClick={async () => {
                if (!selected.length) return window.alert("Select at least one disbursement.");
                if (!confirm("Delete the selected disbursements?")) return;
                if (await send({ action: "delete", ids: selected })) setSelected([]);
              }}
            >
              Delete
            </button>
          )}
        </div>
        <div className="table-wrap delete-disb-table-wrap">
          <table className="disb-list delete-disb-table">
            <thead>
              <tr>
                <th>Customer Code</th>
                <th>Application No</th>
                <th>Loan No</th>
                <th>Branch</th>
                <th>Name</th>
                <th>Agent Name</th>
                <th>Product</th>
                <th>Disb Date</th>
                <th className="pick-col" aria-label="Select" />
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr className="empty">
                  <td colSpan={9}>No disbursements available for deletion</td>
                </tr>
              )}
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.cells.code}</td>
                  <td>{row.cells.applicationNo}</td>
                  <td>{row.cells.loanNo}</td>
                  <td>{String(row.cells.branch || "").toUpperCase()}</td>
                  <td>{String(row.cells.name || "").toUpperCase()}</td>
                  <td>{String(row.cells.agent || "").toUpperCase()}</td>
                  <td>{String(row.cells.product || "").toUpperCase()}</td>
                  <td>{row.cells.disbDate}</td>
                  <td className="pick-col">
                    {data.canDelete && (
                      <input
                        type="checkbox"
                        aria-label={`Select ${row.cells.loanNo}`}
                        checked={selected.includes(row.id)}
                        onChange={() => toggle(row.id)}
                      />
                    )}
                  </td>
                </tr>
              ))}
              {rows.length > 0 && <tr className="disb-blank"><td colSpan={9} aria-hidden="true" /></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function Print({ data, query, setQuery, send }) {
  const applicationForm = data.title === "Application Form";
  const applicationPdfRef = useRef(null);
  const [branchId, setBranchId] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [form, setForm] = useState({ id: query.id || data.id || "", place: query.place || "", signingDate: query.signingDate || "" });
  const branchOptions = data.options.filter((option) => !branchId || option.branchId === branchId);
  const customers = [...new Map(branchOptions.filter((option) => option.customerId).map((option) => [option.customerId, option.customerLabel]))]
    .map(([value, label]) => ({ value, label }));
  const options = branchOptions.filter((option) => !customerId || option.customerId === customerId);
  function loadRecord(id, extra = {}) {
    const nextId = id || "";
    setForm((current) => ({ ...current, id: nextId, ...extra }));
    setQuery((current) => {
      const next = { ...current, ...extra, printSearch: "1" };
      if (nextId) next.id = nextId;
      else delete next.id;
      return next;
    });
  }
  useEffect(() => {
    const picked = data.id ? data.options.find((row) => row.value === data.id) : null;
    if (picked) {
      setBranchId(picked.branchId || "");
      setCustomerId(picked.customerId || "");
    }
    if (data.id) setForm((current) => ({ ...current, id: data.id }));
  }, [data.id, data.options]);
  useEffect(() => {
    if (!applicationForm || branchId) return;
    const preferred = data.options.find((row) => String(row.customerLabel || "").toUpperCase().includes("ND1001"))?.branchId;
    setBranchId(preferred || data.branches?.[0]?.value || "");
  }, [applicationForm, branchId, data.branches, data.options]);
  useEffect(() => {
    if (!applicationForm || !branchId || customerId) return;
    const scoped = data.options.filter((option) => option.branchId === branchId && option.customerId);
    const rows = [...new Map(scoped.map((option) => [option.customerId, option.customerLabel]))]
      .map(([value, label]) => ({ value, label }));
    const preferred = rows.find((row) => String(row.label).toUpperCase().includes("ND1001"));
    setCustomerId(preferred?.value || rows[0]?.value || "");
  }, [applicationForm, branchId, customerId, data.options]);
  const readyToPrint = Boolean(form.id && data.doc && data.id === form.id && !data.message);
  return (
    <section className="panel print-page">
      <div className="pad">
        <form className="filters sheetbar print-bar no-print" onSubmit={(event) => {
          event.preventDefault();
          if (!form.id) return window.alert("Select a record to search.");
          loadRecord(form.id, { place: form.place, signingDate: form.signingDate });
        }}>
          <BranchFilter
            native
            all={!applicationForm}
            allowEmpty={!applicationForm}
            branches={data.branches}
            value={branchId}
            onChange={(value) => { setBranchId(value); setCustomerId(""); loadRecord(""); }}
          />
          <label>
            <span>Customer</span>
            <SheetbarNativeSelect
              value={customerId}
              placeholder={applicationForm ? "Select customer" : "All customers"}
              allowEmpty={!applicationForm}
              rows={customers}
              onChange={(event) => { setCustomerId(event.target.value); loadRecord(""); }}
            />
          </label>
          <label>
            <span>{data.title === "Individual Recovery Receipt" ? "Receipt" : "Application / Loan"}</span>
            <SheetbarNativeSelect
              value={form.id}
              placeholder="Select"
              rows={options}
              onChange={(event) => loadRecord(event.target.value, { place: form.place, signingDate: form.signingDate })}
            />
          </label>
          {data.signingDetails && <>
            <label><span>Place</span><input className="sheetbar-field" maxLength={120} value={form.place} onChange={(event) => setForm((current) => ({ ...current, place: event.target.value }))} /></label>
            <label><span>Date</span><input className="sheetbar-field" type="date" value={form.signingDate} onChange={(event) => setForm((current) => ({ ...current, signingDate: event.target.value }))} /></label>
          </>}
          <button type="submit" className="btn">Search</button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              if (!form.id) return window.alert("Select a record to print.");
              if (!readyToPrint) {
                loadRecord(form.id, { place: form.place, signingDate: form.signingDate });
                return window.alert(data.message || "Loading certificate. Wait a moment and click Print again.");
              }
              if (applicationForm && applicationPdfRef.current?.print?.()) return;
              window.print();
            }}
          >
            Print
          </button>
          {data.canRevoke && data.id && <button type="button" className="btn bad" onClick={() => confirm("Mark this mandate revoked?") && send({ action: "revoke", id: data.id })}>Revoke Mandate</button>}
        </form>
        {data.message && <div className="banner bad">{data.message}</div>}
        {data.doc && <Document doc={data.doc} applicationPdfRef={applicationForm ? applicationPdfRef : null} />}
        {form.id && !data.doc && !data.message && <p className="loan-card-note no-print">Loading document…</p>}
      </div>
    </section>
  );
}

function Document({ doc, applicationPdfRef }) {
  if (doc?.layout === "application-form-fill") return <ApplicationFormDoc ref={applicationPdfRef} doc={doc} />;
  return (
    <article className="doc">
      <h2>{doc.company}</h2>
      <p className="center">{doc.address}<br />{doc.web}</p>
      <h3 className="center">{doc.title}</h3>
      <dl className="meta">
        {(doc.meta || []).map(([label, value], index) => (
          <div key={`${index}-${label}`}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {(doc.paragraphs || []).map((line, index) => <p key={`${index}-${line}`}>{line}</p>)}
      {(doc.tables || []).map((table, index) => (
        <table key={index}>
          <tbody>
            {table.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => rowIndex === 0 ? <th key={cellIndex}>{cell}</th> : <td key={cellIndex}>{cell}</td>)}</tr>)}
          </tbody>
        </table>
      ))}
      <div className="sign"><span>Borrower</span><span>Authorised Signatory</span></div>
    </article>
  );
}

function Hub({ data }) {
  const { go } = usePageVisit();
  const columns = [0, 1].map((column) => (data.groups || []).filter((group) => (group.column ?? 0) === column)).filter((groups) => groups.length);
  return (
    <div className="hub">
      {columns.map((groups, index) => (
        <div className="hub-col" key={index}>
          {groups.map((group) => (
            <section className="panel" key={`${group.title}-${group.links[0]?.href || index}`}>
              <h2>{group.title}</h2>
              <table className="plain">
                <tbody>
                  {group.links.map((link) => (
                    <tr key={link.href}>
                      <td>{link.label}</td>
                      <td className="go">{link.download
                        ? <a href={link.href}>Download</a>
                        : <Link href={link.href} onPointerEnter={() => warmScreen(link.href)} onFocus={() => warmScreen(link.href)} onClick={() => go(link.href)}>View Report</Link>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))}
        </div>
      ))}
    </div>
  );
}

function plain(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function reportBlocks(data) {
  if (data.blocks?.length) return data.blocks;
  return [{ columns: data.columns || [], rows: data.rows || [] }];
}

function profileSections(data) {
  if (data.profileBlocks?.length) return data.profileBlocks;
  if (data.profile?.length) return [{ title: "CUSTOMER INFO", rows: data.profile }];
  return [];
}

function profileRowCells(row, columns = 2) {
  const cells = [];
  const perRow = columns * 2;
  for (let index = 0; index < perRow; index += 2) {
    cells.push(row[index] || "", row[index + 1] ?? "");
  }
  return cells;
}

function ProfileTables({ blocks }) {
  if (!blocks.length) return null;
  return blocks.map((block) => {
    const columns = block.columns || 2;
    return (
      <div className="info-block" key={block.title}>
        <h3 className="info-label">{block.title}</h3>
        <table className={`customer-info${columns === 3 ? " cols-3" : ""}`}>
          <tbody>
            {block.rows.map((row, index) => {
              const fields = profileRowCells(row, columns);
              return (
                <tr key={`${block.title}-${index}`}>
                  {fields.map((value, fieldIndex) => {
                    const isLabel = fieldIndex % 2 === 0;
                    const Tag = isLabel ? "th" : "td";
                    return <Tag key={`${block.title}-${index}-${fieldIndex}`}>{value}</Tag>;
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  });
}

function sheetFile(data, kind) {
  const company = data.company || {};
  const info = profileSections(data).map((block) => {
    const columns = block.columns || 2;
    const infoRows = block.rows.map((row) => {
      const fields = profileRowCells(row, columns);
      return `<tr>${fields.map((value, fieldIndex) => {
        const tag = fieldIndex % 2 === 0 ? "th" : "td";
        return `<${tag}>${plain(value)}</${tag}>`;
      }).join("")}</tr>`;
    }).join("");
    return `<h3>${plain(block.title)}</h3><table border="1" cellspacing="0" cellpadding="4">${infoRows}</table><br>`;
  }).join("");
  const tables = info + reportBlocks(data).map((block) => {
    const columns = block.columns || [];
    const head = columns.map((column) => `<th>${plain(column.label)}</th>`).join("");
    const body = (block.rows || []).map((row) => `<tr>${columns.map((column) => {
      const value = row[column.key];
      const text = column.numeric && value !== "" && value !== null && value !== undefined ? (column.plain ? Number(value).toFixed(2) : formatMoney(value)) : value;
      return `<td>${plain(text)}</td>`;
    }).join("")}</tr>`).join("");
    const title = block.title ? `<h3>${plain(block.title)}</h3>` : "";
    return `${title}<table border="1" cellspacing="0" cellpadding="4"><tr>${head}</tr>${body}</table>`;
  }).join("<br>");
  const heading = data.hideLetter ? "" : `<h2>${plain(company.name)}</h2><p>${plain(company.address)}<br>${plain(company.phone)}</p>`;
  const html = `<html><head><meta charset="utf-8"></head><body>${heading}<h3>${plain(data.sheetNote || data.title)}</h3>${tables}</body></html>`;
  const blob = new Blob([html], { type: kind === "doc" ? "application/msword" : "application/vnd.ms-excel" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${(data.title || "report").replace(/\s+/g, "-")}.${kind === "doc" ? "doc" : "xls"}`;
  link.click();
  URL.revokeObjectURL(url);
}

function txtFile(data) {
  const lines = [];
  for (const block of reportBlocks(data)) {
    const columns = block.columns || [];
    lines.push(columns.map((column) => column.label).join("\t"));
    for (const row of block.rows || []) lines.push(columns.map((column) => row[column.key] ?? "").join("\t"));
    lines.push("");
  }
  const blob = new Blob([lines.join("\r\n")], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${(data.title || "report").replace(/\s+/g, "-")}.txt`;
  link.click();
  URL.revokeObjectURL(url);
}

function sheetDay(iso) {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const [year, month, day] = String(iso || "").slice(0, 10).split("-");
  if (!year || !month || !day) return "";
  return `${day}-${months[Number(month) - 1]}-${year}`;
}

function parseFlexible(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const numeric = text.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (numeric) return `${numeric[3]}-${numeric[2]}-${numeric[1]}`;
  return parseSheetDay(text);
}

function parseSheetDay(value) {
  const months = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };
  const match = String(value || "").trim().match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/);
  if (!match || !months[match[2].toLowerCase()]) return "";
  return `${match[3]}-${months[match[2].toLowerCase()]}-${match[1].padStart(2, "0")}`;
}

function LegacyDate({ value, onChange }) {
  const shown = value ? sheetDay(value) : "";
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  return <input className="date-box" value={text} onChange={(event) => {
    const next = event.target.value;
    setText(next);
    if (!next.trim()) onChange("");
    const iso = parseSheetDay(next);
    if (iso) onChange(iso);
  }} />;
}

function TillDate({ value, onChange }) {
  const shown = sheetDay(value || todayISO());
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  return <input className="date-box" value={text} onChange={(event) => {
    setText(event.target.value);
    const iso = parseSheetDay(event.target.value);
    if (iso) onChange(iso);
  }} />;
}

function sheetStamp(date = new Date()) {
  const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  let hour = date.getHours();
  const am = hour >= 12 ? "PM" : "AM";
  hour = hour % 12 || 12;
  const minute = String(date.getMinutes()).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${day}-${months[date.getMonth()]}-${date.getFullYear()} ${hour}:${minute}${am}`;
}

function MandateDetailSheet({ row, slug = "rpt-mandates", onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let stop = false;
    const params = new URLSearchParams({
      slug: slug || "rpt-mandates",
      view: "mandate-detail",
      loanId: row._loanId || "",
      loanNo: row.loanNo || "",
    });
    api(`/api/screen?${params}`).then((result) => {
      if (!stop) setData(result.screen || null);
    }).catch((err) => {
      if (!stop) setError(err.message || "Could not open the mandate sheet");
    });
    return () => { stop = true; };
  }, [row._loanId, row.loanNo, slug]);
  const company = data?.company || {};
  const columns = data?.columns || [];
  const rows = data?.rows || [];
  return (
    <>
      <div className="panel-h sheet-head no-print">
        <span>Mandates Collection Report Sheet</span>
        <div className="exports">
          <button type="button" className="btn" onClick={onClose}>Back</button>
          <button type="button" className="btn good" disabled={!data} onClick={() => sheetFile(data, "xls")}>Execl</button>
          <button type="button" className="btn" disabled={!data} onClick={() => sheetFile(data, "doc")}>Doc</button>
          <button type="button" className="btn warn" onClick={() => window.print()}>Print</button>
        </div>
      </div>
      <div className="pad">
        <div className="letter caps">
          <strong>{data?.letterName || company.name || "Super Bond Micro Services Foundation"}</strong>
          {company.address && <span>{company.address}</span>}
          {company.phone && <span>{company.phone}</span>}
        </div>
        <div className="sheetmeta">
          <span>PRINT DATE & TIME : {sheetStamp()}</span>
          <span>{data?.sheetTitle || "MANDATES REPORT SHEET ( )"}</span>
        </div>
        {error && <p className="loan-card-note">{error}</p>}
        {!data && !error && <p className="loan-card-note">Loading mandate sheet…</p>}
        {data && (
          <DataTable
            sheet
            caps
            tableClass="mandate-detail-grid"
            columns={columns}
            rows={rows.map((item, index) => ({ id: `${item.mandate || "m"}-${item.sequence || index}`, cells: item }))}
          />
        )}
      </div>
    </>
  );
}

function Report({ data, query, setQuery, stamp, slug }) {
  const [mandateView, setMandateView] = useState(null);
  const filters = data.filters || [];
  const company = data.company || {};
  const labels = data.labels || {};
  const exports = data.exports || ["xls", "doc", "print"];
  const loanCard = data.reportLayout === "loan-card";
  const printed = data.stampStyle === "sheet" ? sheetStamp() : stamp;
  const profileInfo = profileSections(data);
  useEffect(() => {
    if (!loanCard) return;
    const patch = {};
    if (data.selectedCustomerId && !query.customerId) patch.customerId = data.selectedCustomerId;
    if (data.selectedLoanId && !query.loanId) patch.loanId = data.selectedLoanId;
    if (!Object.hasOwn(query, "status")) patch.status = "All";
    if (!Object.keys(patch).length) return;
    setQuery((current) => ({ ...current, ...patch }));
  }, [loanCard, data.selectedCustomerId, data.selectedLoanId, query.customerId, query.loanId, query.status, setQuery]);
  const [mandateDraft, setMandateDraft] = useState({ to: "", branch: "", loanNo: "", status: "" });
  useEffect(() => {
    if (data.filterStyle !== "mandate") return;
    setMandateDraft({
      to: query.to || data.defaultTo || "",
      branch: query.branchName || "",
      loanNo: query.mandateLoan || "",
      status: query.mandateStatus || "",
    });
  }, [data.filterStyle, data.defaultTo, query.to, query.branchName, query.mandateLoan, query.mandateStatus]);
  const [onDateDraft, setOnDateDraft] = useState({ from: "", to: "", branch: "", loanNo: "", notice: "", execution: "" });
  useEffect(() => {
    if (data.filterStyle !== "on-date") return;
    setOnDateDraft({
      from: query.from || data.defaultFrom || "",
      to: query.to || data.defaultTo || "",
      branch: query.branchCode || "",
      loanNo: query.mandateLoan || "",
      notice: query.notice || "",
      execution: query.execution || "",
    });
  }, [data.filterStyle, data.defaultFrom, data.defaultTo, query.from, query.to, query.branchCode, query.mandateLoan, query.notice, query.execution]);
  const [recoveryDraft, setRecoveryDraft] = useState({ from: "", to: "", branch: "", loan: "", employee: "", status: "", mode: "" });
  useEffect(() => {
    if (data.filterStyle !== "recovery") return;
    setRecoveryDraft({
      from: query.from || (data.recoveryKind === "collection" ? data.defaultFrom || "" : ""),
      to: query.to || (data.recoveryKind === "collection" ? data.defaultTo || "" : ""),
      branch: query.branchId || "",
      loan: query.loanId || "",
      employee: query.employeeId || "",
      status: query.loanStatus || "",
      mode: query.payMode || "",
    });
  }, [data.filterStyle, data.recoveryKind, data.defaultFrom, data.defaultTo, query.from, query.to, query.branchId, query.loanId, query.employeeId, query.loanStatus, query.payMode]);
  const [generalDraft, setGeneralDraft] = useState({ from: "", to: "", branch: "", status: "" });
  const [customerDraft, setCustomerDraft] = useState({ branch: "", center: "", user: "", name: "", status: "", purpose: "", kind: "" });
  const [closedDraft, setClosedDraft] = useState({ loanNo: "", branch: "" });
  useEffect(() => {
    if (data.filterStyle !== "general" || data.generalKind !== "demand") return;
    setGeneralDraft({
      from: query.from || data.defaultFrom || "",
      to: query.to || data.defaultTo || "",
      branch: query.branchId || "",
      status: query.status || "",
    });
  }, [data.filterStyle, data.generalKind, data.defaultFrom, data.defaultTo, query.from, query.to, query.branchId, query.status]);
  const set = (key) => (event) => setQuery((current) => {
    const next = { ...current, [key]: event.target.value };
    if (filters.includes("customerId") && key === "branchId") {
      next.customerId = "";
      next.loanId = "";
    }
    if (filters.includes("customerId") && (key === "status" || key === "customerId")) next.loanId = "";
    return next;
  });
  const choices = (rows) => (rows || []).map((row) => <option key={row.value} value={row.value}>{row.label}</option>);
  const exportButtons = (
    <div className="exports no-print">
      {exports.includes("txt") && <button type="button" className="btn" onClick={() => txtFile(data)}>TXT File</button>}
      {exports.includes("xls") && <button type="button" className="btn good" onClick={() => sheetFile(data, "xls")}>{data.excelLabel || "Execl"}</button>}
      {exports.includes("doc") && <button type="button" className="btn" onClick={() => sheetFile(data, "doc")}>Doc</button>}
      {exports.includes("print") && <button type="button" className="btn warn" onClick={() => window.print()}>Print</button>}
      {loanCard && <button type="button" className="btn" onClick={() => window.print()}>Show Document</button>}
    </div>
  );
  if (data.filterStyle === "on-date") {
    const searchOnDate = () => setQuery((current) => ({
      ...current,
      from: onDateDraft.from || data.defaultFrom || "",
      to: onDateDraft.to || data.defaultTo || "",
      branchCode: onDateDraft.branch || "",
      mandateLoan: onDateDraft.loanNo || "",
      notice: onDateDraft.notice || "",
      execution: onDateDraft.execution || "",
    }));
    return (
      <>
        <section className="panel mandate-report-page">
          <div className="filters sheetbar mandate-filters on-date-filters no-print">
            <label><span>From Date</span><TillDate value={onDateDraft.from || data.defaultFrom} onChange={(iso) => setOnDateDraft((current) => ({ ...current, from: iso }))} /></label>
            <label><span>To</span><TillDate value={onDateDraft.to || data.defaultTo} onChange={(iso) => setOnDateDraft((current) => ({ ...current, to: iso }))} /></label>
            <label><span>Branch</span><Select value={onDateDraft.branch || ""} onChange={(event) => setOnDateDraft((current) => ({ ...current, branch: event.target.value }))}><option value="">All</option>{choices(data.mandateBranches)}</Select></label>
            <label><span>Mandates Customer Name</span><Select value={onDateDraft.loanNo || ""} onChange={(event) => setOnDateDraft((current) => ({ ...current, loanNo: event.target.value }))}><option value="">All</option>{choices(data.mandateCustomers)}</Select></label>
            <label><span>Notification Status</span><Select value={onDateDraft.notice || ""} onChange={(event) => setOnDateDraft((current) => ({ ...current, notice: event.target.value }))}><option value="">All</option>{choices(data.noticeStatuses)}</Select></label>
            <label><span>Execution Status</span><Select value={onDateDraft.execution || ""} onChange={(event) => setOnDateDraft((current) => ({ ...current, execution: event.target.value }))}><option value="">All</option>{choices(data.executionStatuses)}</Select></label>
            <button type="button" className="btn" onClick={searchOnDate}>Search</button>
          </div>
        </section>
        <section className="panel mandate-report-page">
          <div className="panel-h sheet-head no-print"><span>{data.sheetHeading || "Mandates Collection Report Sheet"}</span>{exportButtons}</div>
          <div className="pad">
            <div className="sheetmeta">
              <span>PRINT DATE & TIME : {printed}</span>
              <span>{String(data.sheetTitle || "Mandates Report Sheet ( )").toUpperCase()}</span>
            </div>
            {reportBlocks(data).map((block, index) => (
              <DataTable
                key={index}
                sheet
                caps
                tableClass="mandate-report-grid"
                columns={block.columns || []}
                rows={(block.rows || []).map((row, rowIndex) => ({ id: `${row.mandate || "m"}-${row.sequence || rowIndex}`, cells: row }))}
              />
            ))}
          </div>
        </section>
      </>
    );
  }
  if (data.filterStyle === "mandate" && !mandateView) {
    const searchMandates = () => setQuery((current) => ({
      ...current,
      to: mandateDraft.to || data.defaultTo || "",
      branchName: mandateDraft.branch || "",
      mandateLoan: mandateDraft.loanNo || "",
      status: "",
      mandateStatus: mandateDraft.status || "",
    }));
    return (
      <>
        <section className="panel mandate-report-page">
          <div className="filters sheetbar mandate-filters no-print">
            <label><span>Till Date</span><TillDate value={mandateDraft.to || data.defaultTo} onChange={(iso) => setMandateDraft((current) => ({ ...current, to: iso }))} /></label>
            <label><span>Branch</span><Select value={mandateDraft.branch || ""} onChange={(event) => setMandateDraft((current) => ({ ...current, branch: event.target.value }))}><option value="">All</option>{choices(data.mandateBranches)}</Select></label>
            <label><span>Mandates Customer Name</span><Select value={mandateDraft.loanNo || ""} onChange={(event) => setMandateDraft((current) => ({ ...current, loanNo: event.target.value }))}><option value="">All</option>{choices(data.mandateCustomers)}</Select></label>
            <label><span>Mandate Status</span><Select value={mandateDraft.status || ""} onChange={(event) => setMandateDraft((current) => ({ ...current, status: event.target.value }))}><option value="">All</option>{choices(data.mandateStatuses)}</Select></label>
            <button type="button" className="btn" onClick={searchMandates}>Search</button>
          </div>
        </section>
        <section className="panel mandate-report-page">
          <div className="panel-h sheet-head no-print"><span />{exportButtons}</div>
          <div className="pad">
            <div className="sheetmeta">
              <span>PRINT DATE & TIME : {printed}</span>
              <span>{String(data.sheetTitle || "Mandates Report Sheet").toUpperCase()}</span>
            </div>
            {reportBlocks(data).map((block, index) => (
              <DataTable
                key={index}
                sheet
                caps
                tableClass="mandate-report-grid"
                columns={block.columns || []}
                rows={(block.rows || []).map((row, rowIndex) => ({ id: `${row._loanId || "r"}-${row.mandate || ""}-${rowIndex}`, cells: row }))}
                buttons={[{ action: "view", label: "View", when: (item) => Boolean(item.cells?.mandate || item.cells?._loanId) }]}
                onAction={(_, item) => setMandateView(item.cells)}
              />
            ))}
          </div>
        </section>
      </>
    );
  }
  if (mandateView) {
    return (
      <section className="panel mandate-detail-page">
        <MandateDetailSheet row={mandateView} slug={slug} onClose={() => setMandateView(null)} />
      </section>
    );
  }
  if (data.filterStyle === "disburse") {
    const summaryBlock = (data.blocks || []).find((block) => block.title === "FO Summary") || { columns: [], rows: [] };
    const detailBlock = (data.blocks || []).find((block) => block.title === "Customer Details") || { columns: data.columns || [], rows: data.rows || [] };
    const sheetTable = (block) => (block.rows || []).length > 0 && (
      <DataTable sheet tableClass="account-grid" columns={block.columns || []} rows={(block.rows || []).map((row, rowIndex) => ({ id: rowIndex, cells: row, tone: row._tone || "" }))} />
    );
    return (
      <>
        <section className="panel account-page">
          <h2>Current Criteria</h2>
          <div className="recovery-filters">
            <b>Select date range</b>
            <LegacyDate value={query.from || data.defaultFrom || ""} onChange={(iso) => setQuery((current) => ({ ...current, from: iso }))} />
            <b>To</b>
            <LegacyDate value={query.to || data.defaultTo || ""} onChange={(iso) => setQuery((current) => ({ ...current, to: iso }))} />
            <b>Branch</b>
            <Select value={query.branchId || ""} onChange={(event) => setQuery((current) => ({ ...current, branchId: event.target.value }))}><option value="">All</option>{choices(data.branches)}</Select>
            <b>Product</b>
            <Select value={query.product || ""} onChange={(event) => setQuery((current) => ({ ...current, product: event.target.value }))}><option value="">All</option>{choices(data.productOptions)}</Select>
            <b>Employee</b>
            <Select value={query.employeeId || ""} onChange={(event) => setQuery((current) => ({ ...current, employeeId: event.target.value }))}><option value="">All</option>{choices(data.employeeOptions)}</Select>
            <b>Payment Mode</b>
            <Select value={query.mode || ""} onChange={(event) => setQuery((current) => ({ ...current, mode: event.target.value }))}><option value="">All</option>{choices(data.payModes)}</Select>
            <b>Loan Status</b>
            <Select value={query.status || ""} onChange={(event) => setQuery((current) => ({ ...current, status: event.target.value }))}><option value="">All</option>{choices(data.loanStatuses)}</Select>
            <b>New Business Member</b>
            <Select value={query.member || ""} onChange={(event) => setQuery((current) => ({ ...current, member: event.target.value }))}><option value="">All</option>{choices(data.memberOptions)}</Select>
          </div>
        </section>
        <section className="panel account-page due-sheet">
          <div className="panel-h sheet-head"><span>{data.sheetHeading}</span>{exportButtons}</div>
          <div className="pad">
            <div className="sheetmeta">
              <span>PRINT DATE & TIME : {printed}</span>
              <span>{String(data.sheetNote || "").toUpperCase()}</span>
            </div>
            <h4 className="recovery-title">FO Summary</h4>
            {sheetTable(summaryBlock)}
            <h4 className="recovery-title">Customer Details</h4>
            {sheetTable(detailBlock)}
          </div>
        </section>
      </>
    );
  }
  if (data.filterStyle === "general") {
    const kind = data.generalKind;
    const searchDemand = () => setQuery((current) => ({
      ...current,
      from: generalDraft.from || "",
      to: generalDraft.to || "",
      branchId: generalDraft.branch || "",
      status: generalDraft.status || "",
    }));
    const sheetRows = (data.rows || []).map((row, rowIndex) => ({ id: rowIndex, cells: row, tone: row._tone || "" }));
    return (
      <>
        <section className="panel account-page">
          <h2>Current Criteria</h2>
          <div className="recovery-filters">
            {kind === "employee" ? (
              <>
                <b>Till Date</b>
                <LegacyDate value={query.to || ""} onChange={(iso) => setQuery((current) => ({ ...current, to: iso }))} />
                <b>Branch</b>
                <Select value={query.branchId || ""} onChange={(event) => setQuery((current) => ({ ...current, branchId: event.target.value }))}><option value="">All</option>{choices(data.branches)}</Select>
                <b>Employee</b>
                <Select value={query.employeeId || ""} onChange={(event) => setQuery((current) => ({ ...current, employeeId: event.target.value }))}><option value="">All</option>{choices(data.employeeOptions)}</Select>
                <b>Position</b>
                <Select value={query.positionId || ""} onChange={(event) => setQuery((current) => ({ ...current, positionId: event.target.value }))}><option value="">All</option>{choices(data.positionOptions)}</Select>
              </>
            ) : kind === "demand" ? (
              <>
                <b>From Date</b>
                <LegacyDate value={generalDraft.from} onChange={(iso) => setGeneralDraft((current) => ({ ...current, from: iso }))} />
                <b>To Date</b>
                <LegacyDate value={generalDraft.to} onChange={(iso) => setGeneralDraft((current) => ({ ...current, to: iso }))} />
                <b>Branch</b>
                <Select value={generalDraft.branch || ""} onChange={(event) => setGeneralDraft((current) => ({ ...current, branch: event.target.value }))}><option value="">All</option>{choices(data.branches)}</Select>
                <b>Status</b>
                <span className="status-line">
                  <Select value={generalDraft.status || ""} onChange={(event) => setGeneralDraft((current) => ({ ...current, status: event.target.value }))}><option value="">All</option>{choices(data.demandStatuses)}</Select>
                  <button type="button" className="btn" onClick={searchDemand}>Search</button>
                </span>
              </>
            ) : (
              <>
                <b>Date From</b>
                <LegacyDate value={query.from || data.defaultFrom || ""} onChange={(iso) => setQuery((current) => ({ ...current, from: iso }))} />
                <b>Date To</b>
                <LegacyDate value={query.to || data.defaultTo || ""} onChange={(iso) => setQuery((current) => ({ ...current, to: iso }))} />
                <b>Branch</b>
                <Select value={customerDraft.branch} onChange={(event) => setCustomerDraft((current) => ({ ...current, branch: event.target.value }))}><option value="">All</option>{choices(data.branches)}</Select>
                <b>Center</b>
                <Select value={customerDraft.center} onChange={(event) => setCustomerDraft((current) => ({ ...current, center: event.target.value }))}><option value="">All</option>{choices(data.centerOptions)}</Select>
                <b>User ID</b>
                <Select value={customerDraft.user} onChange={(event) => setCustomerDraft((current) => ({ ...current, user: event.target.value }))}><option value="">All</option>{choices(data.userOptions)}</Select>
                <b>Customer Name</b>
                <input value={customerDraft.name} onChange={(event) => setCustomerDraft((current) => ({ ...current, name: event.target.value }))} />
                <b>Status</b>
                <Select value={customerDraft.status} onChange={(event) => setCustomerDraft((current) => ({ ...current, status: event.target.value }))}><option value="">All</option>{choices(data.customerStatuses)}</Select>
                <b>Purpose</b>
                <Select value={customerDraft.purpose} onChange={(event) => setCustomerDraft((current) => ({ ...current, purpose: event.target.value }))}><option value="">All</option>{choices(data.purposeOptions)}</Select>
                <b>Customer Type</b>
                <Select value={customerDraft.kind} onChange={(event) => setCustomerDraft((current) => ({ ...current, kind: event.target.value }))}><option value="">All</option>{choices(data.customerKindOptions)}</Select>
              </>
            )}
          </div>
        </section>
        <section className="panel account-page due-sheet">
          <div className="panel-h sheet-head"><span>{data.sheetHeading}</span>{exportButtons}</div>
          <div className="pad">
            <div className="sheetmeta">
              <span>PRINT DATE & TIME : {printed}</span>
              <span>{String(data.sheetNote || "").toUpperCase()}</span>
            </div>
            {(data.columns || []).length > 0 && (
              <DataTable sheet tableClass="account-grid" columns={data.columns || []} rows={sheetRows} />
            )}
          </div>
        </section>
      </>
    );
  }
  if (data.filterStyle === "recovery") {
    const collection = data.recoveryKind === "collection";
    const searchRecovery = () => setQuery((current) => ({
      ...current,
      from: recoveryDraft.from || "",
      to: recoveryDraft.to || "",
      branchId: recoveryDraft.branch || "",
      loanId: recoveryDraft.loan || "",
      employeeId: recoveryDraft.employee || "",
      loanStatus: recoveryDraft.status || "",
      payMode: recoveryDraft.mode || "",
    }));
    return (
      <>
        <section className="panel account-page">
          <h2>Current Criteria</h2>
          <div className="recovery-filters">
            <b>Select date range</b>
            <LegacyDate value={recoveryDraft.from} onChange={(iso) => setRecoveryDraft((current) => ({ ...current, from: iso }))} />
            <b>To</b>
            <LegacyDate value={recoveryDraft.to} onChange={(iso) => setRecoveryDraft((current) => ({ ...current, to: iso }))} />
            <b>Branch</b>
            <Select value={recoveryDraft.branch || ""} onChange={(event) => setRecoveryDraft((current) => ({ ...current, branch: event.target.value }))}><option value="">All</option>{choices(data.branches)}</Select>
            {collection ? (
              <>
                <b>Customer Name</b>
                <Select value={recoveryDraft.loan || ""} onChange={(event) => setRecoveryDraft((current) => ({ ...current, loan: event.target.value }))}><option value="">All</option>{choices(data.loanOptions)}</Select>
                <b>Payment Mode</b>
                <Select value={recoveryDraft.mode || ""} onChange={(event) => setRecoveryDraft((current) => ({ ...current, mode: event.target.value }))}><option value="">All</option>{choices(data.payModes)}</Select>
                <button type="button" className="btn" onClick={searchRecovery}>Search</button>
              </>
            ) : (
              <>
                <b>Loan ID</b>
                <Select value={recoveryDraft.loan || ""} onChange={(event) => setRecoveryDraft((current) => ({ ...current, loan: event.target.value }))}><option value="">All</option>{choices(data.loanOptions)}</Select>
                <b>Collector</b>
                <Select value={recoveryDraft.employee || ""} onChange={(event) => setRecoveryDraft((current) => ({ ...current, employee: event.target.value }))}><option value="">All</option>{choices(data.employees)}</Select>
                <b>Loan Status</b>
                <span className="status-line">
                  <Select value={recoveryDraft.status || ""} onChange={(event) => setRecoveryDraft((current) => ({ ...current, status: event.target.value }))}>
                    <option value="">All</option>
                    <option value="Close">Close</option>
                    <option value="Active">Active</option>
                  </Select>
                  <button type="button" className="btn" onClick={searchRecovery}>Search</button>
                </span>
              </>
            )}
          </div>
        </section>
        <section className="panel account-page due-sheet">
          <div className="panel-h sheet-head"><span>{data.sheetHeading || "Recovery Summary Sheet"}</span>{exportButtons}</div>
          <div className="pad">
            {!data.hideLetter && (
              <div className="letter caps">
                <strong>{data.letterName || company.name}</strong>
                {company.address && <span>{company.address}</span>}
                {company.phone && <span>{company.phone}</span>}
              </div>
            )}
            <div className="sheetmeta">
              <span>PRINT DATE & TIME : {printed}</span>
              <span>{String(data.sheetNote || "Recovery Summary Sheet ( )").toUpperCase()}</span>
            </div>
            {!collection && <h4 className="recovery-title">Recovery Summary Details</h4>}
            {reportBlocks(data).map((block, index) => (
              <DataTable key={index} sheet caps tableClass="account-grid" columns={block.columns || []} rows={(block.rows || []).map((row, rowIndex) => ({ id: `${index}-${rowIndex}`, cells: row, tone: row._tone || "" }))} />
            ))}
          </div>
        </section>
      </>
    );
  }
  if (data.filterStyle === "account") {
    return (
      <>
        <section className="panel account-page no-print">
          <h2>Search Criteria</h2>
          <table className="criteria account-criteria">
            <tbody>
              <tr>
                <th className="right">Till Date</th>
                <td><TillDate value={query.to} onChange={(iso) => setQuery((current) => ({ ...current, to: iso }))} /></td>
                <th className="right">Branch</th>
                <td><Select value={query.branchId || ""} onChange={set("branchId")}><option value="">All</option>{choices(data.branches)}</Select></td>
                <th className="right">Employee</th>
                <td><Select value={query.employeeId || ""} onChange={set("employeeId")}><option value="">All</option>{choices(data.employees)}</Select></td>
              </tr>
              <tr>
                <th className="right">Member</th>
                <td><Select value={query.customerId || ""} onChange={set("customerId")}><option value="">All</option>{choices(data.customers)}</Select></td>
                <th className="right">Product</th>
                <td><Select value={query.planId || ""} onChange={set("planId")}><option value="">All</option>{choices(data.plans)}</Select></td>
                <th className="right">NPA Status</th>
                <td>
                  <Select value={query.npaStatus || ""} onChange={set("npaStatus")}>
                    <option value="">All</option>
                    <option value="Yes">Active</option>
                    <option value="No">De-Active</option>
                  </Select>
                </td>
              </tr>
            </tbody>
          </table>
        </section>
        <section className="panel account-page">
          <div className="panel-h sheet-head"><span>{data.sheetHeading || "Default Loan Accounts Sheet"}</span>{exportButtons}</div>
          <div className="pad">
            {!data.hideLetter && (
              <div className="letter caps">
                <strong>{data.letterName || company.name}</strong>
                {company.address && <span>{company.address}</span>}
                {company.phone && <span>{company.phone}</span>}
              </div>
            )}
            <div className="sheetmeta">
              <span>PRINT DATE & TIME : {printed}</span>
              <span>{String(data.sheetNote || "").toUpperCase()}</span>
            </div>
            {reportBlocks(data).map((block, index) => (
              <DataTable key={index} sheet caps tableClass="account-grid" columns={block.columns || []} rows={(block.rows || []).map((row, rowIndex) => ({ id: `${index}-${rowIndex}`, cells: row, tone: row._tone || "" }))} />
            ))}
          </div>
        </section>
      </>
    );
  }
  if (data.filterStyle === "criteria") {
    return (
      <>
        <section className="panel">
          <h2>Search Criteria</h2>
          <table className="criteria">
            <colgroup>
              <col className="c-label" /><col className="c-wide" /><col className="c-mid" /><col className="c-field" /><col className="c-mid" /><col />
            </colgroup>
            <tbody>
              <tr>
                <th>Till Date</th>
                <td><TillDate value={query.to} onChange={(iso) => setQuery((current) => ({ ...current, to: iso }))} /></td>
                <th className="right">Branch</th>
                <td><Select value={query.branchId || ""} onChange={set("branchId")}><option value="">All</option>{choices(data.branches)}</Select></td>
                <th>Employee</th>
                <td><Select value={query.employeeId || ""} onChange={set("employeeId")}><option value="">All</option>{choices(data.employees)}</Select></td>
              </tr>
              <tr>
                <th>Customer ID</th>
                <td><Select value={query.customerId || ""} onChange={set("customerId")}><option value="">All</option>{choices(data.customers)}</Select></td>
                <th>Product</th>
                <td><Select value={query.planId || ""} onChange={set("planId")}><option value="">All</option>{choices(data.plans)}</Select></td>
                <th>Collector</th>
                <td><Select value={query.collectorId || ""} onChange={set("collectorId")}><option value="">All</option>{choices(data.employees)}</Select></td>
              </tr>
              <tr>
                <th>Select Bucketwise</th>
                <td>
                  <Select className="wide" value={query.bucket || ""} onChange={set("bucket")}>
                    <option value="">Please Select</option>
                    <option value="3">0-3</option>
                    <option value="7">4-7</option>
                    <option value="15">8-15</option>
                    <option value="30">16-30</option>
                    <option value="500">&gt;30</option>
                  </Select>
                </td>
                <th>NPA Status</th>
                <td>
                  <Select value={query.npaStatus || ""} onChange={set("npaStatus")}>
                    <option value="">All</option>
                    <option value="Yes">Active</option>
                    <option value="No">De-Active</option>
                  </Select>
                </td>
                <td colSpan="2" />
              </tr>
            </tbody>
          </table>
        </section>
        <section className="panel account-page due-sheet">
          <div className="panel-h sheet-head"><span>{data.sheetHeading || "Default Loan Accounts Sheet"}</span>{exportButtons}</div>
          <div className="pad">
            {!data.hideLetter && (
              <div className="letter caps">
                <strong>{data.letterName || company.name}</strong>
                {company.address && <span>{company.address}</span>}
                {company.phone && <span>{company.phone}</span>}
              </div>
            )}
            <div className="sheetmeta">
              <span>PRINT DATE & TIME : {printed}</span>
              <span>{String(data.sheetNote || "").toUpperCase()}</span>
            </div>
            {reportBlocks(data).map((block, index) => (
              <DataTable key={index} sheet caps tableClass="account-grid" columns={block.columns || []} rows={(block.rows || []).map((row, rowIndex) => ({ id: `${index}-${rowIndex}`, cells: row, tone: row._tone || "" }))} />
            ))}
          </div>
        </section>
      </>
    );
  }
  if (data.filterStyle === "closed-loan" || data.filterStyle === "expiry" || data.filterStyle === "grantor" || data.filterStyle === "settlement") {
    const kind = data.filterStyle;
    const sheetRows = (data.rows || []).map((row, rowIndex) => ({ id: rowIndex, cells: row, tone: row._tone || "" }));
    const searchClosed = () => setQuery((current) => ({ ...current, loanNo: closedDraft.loanNo || "", branchId: closedDraft.branch || "" }));
    return (
      <>
        <section className="panel account-page">
          <h2>{kind === "settlement" ? "Current Criteria" : "Search Criteria"}</h2>
          <div className="recovery-filters">
            {kind === "settlement" && (
              <>
                <b>Date From</b>
                <LegacyDate value={query.from || data.defaultFrom || ""} onChange={(iso) => setQuery((current) => ({ ...current, from: iso }))} />
                <b>Date To</b>
                <LegacyDate value={query.to || data.defaultTo || ""} onChange={(iso) => setQuery((current) => ({ ...current, to: iso }))} />
                <b>Branch</b>
                <Select value={query.branchId || ""} onChange={set("branchId")}><option value="">All</option>{choices(data.branches)}</Select>
                <b>Pay Mode</b>
                <Select value={query.mode || ""} onChange={set("mode")}><option value="">All</option>{choices(data.payModes)}</Select>
                <b>Customer Name</b>
                <input value={query.customer || ""} onChange={set("customer")} />
                <b>Status</b>
                <Select value={query.status || ""} onChange={set("status")}><option value="">All</option>{choices(data.settlementStatuses)}</Select>
              </>
            )}
            {kind === "closed-loan" && (
              <>
                <b>Enter LoanID :</b>
                <input value={closedDraft.loanNo} onChange={(event) => setClosedDraft((current) => ({ ...current, loanNo: event.target.value }))} />
                <b>Branch</b>
                <span className="status-line">
                  <Select value={closedDraft.branch} onChange={(event) => setClosedDraft((current) => ({ ...current, branch: event.target.value }))}><option value="">All</option>{choices(data.branches)}</Select>
                  <button type="button" className="btn" onClick={searchClosed}>Search</button>
                </span>
              </>
            )}
            {kind === "expiry" && (
              <>
                <b>Till Date</b>
                <LegacyDate value={query.to || data.defaultTo || ""} onChange={(iso) => setQuery((current) => ({ ...current, to: iso }))} />
                <b>Member</b>
                <Select value={query.member || ""} onChange={(event) => setQuery((current) => ({ ...current, member: event.target.value }))}><option value="">All</option>{choices(data.memberOptions)}</Select>
                <b>Branch</b>
                <Select value={query.branchId || ""} onChange={set("branchId")}><option value="">All</option>{choices(data.branches)}</Select>
                <b>Employee</b>
                <Select value={query.employeeId || ""} onChange={set("employeeId")}><option value="">All</option>{choices(data.employeeOptions)}</Select>
                <b>Product</b>
                <Select value={query.product || ""} onChange={(event) => setQuery((current) => ({ ...current, product: event.target.value }))}><option value="">All</option>{choices(data.productOptions)}</Select>
                <b>Collector</b>
                <Select value={query.collectorId || ""} onChange={(event) => setQuery((current) => ({ ...current, collectorId: event.target.value }))}><option value="">All</option>{choices(data.collectorOptions)}</Select>
                <b>NPA Status</b>
                <Select value={query.npa || ""} onChange={(event) => setQuery((current) => ({ ...current, npa: event.target.value }))}><option value="">All</option>{choices(data.npaOptions)}</Select>
              </>
            )}
            {kind === "grantor" && (
              <>
                <b>Branch</b>
                <Select value={query.branchId || ""} onChange={set("branchId")}><option value="">All</option>{choices(data.branches)}</Select>
              </>
            )}
          </div>
        </section>
        <section className="panel account-page due-sheet">
          <div className="panel-h sheet-head"><span>{data.sheetHeading}</span>{exportButtons}</div>
          <div className="pad">
            <div className="sheetmeta">
              {!data.hideStamp && <span>PRINT DATE & TIME : {printed}</span>}
              <span>{String(data.sheetNote || "").toUpperCase()}</span>
            </div>
            {(kind === "settlement" ? sheetRows.length > 0 : (data.columns || []).length > 0) && (
              <DataTable sheet tableClass="account-grid" columns={data.columns || []} rows={sheetRows} />
            )}
          </div>
        </section>
      </>
    );
  }
  const loanCardFilter = (key, rows, { placeholder = "All", label, allowEmpty = true } = {}) => (
    <label key={key}>
      <span>{label}</span>
      <SheetbarNativeSelect
        value={query[key] || (key === "loanId" ? data.selectedLoanId || "" : "")}
        rows={rows}
        placeholder={placeholder}
        allowEmpty={allowEmpty}
        onChange={set(key)}
      />
    </label>
  );

  return (
    <section className={`panel${loanCard ? " loan-card-page" : ""}`}>
      {filters.length > 0 && data.filterStyle === "band" && (
        <div className="filters sheetbar band no-print">
          <label className="range"><span>Select Date Range</span><input type="date" value={query.from || ""} onChange={set("from")} /><b>To</b><input type="date" value={query.to || ""} onChange={set("to")} /></label>
          <label><span>Branch</span><Select value={query.branchId || ""} onChange={set("branchId")}><option value="">All</option>{choices(data.branches)}</Select></label>
          <label><span>Product</span><Select value={query.planId || ""} onChange={set("planId")}><option value="">All</option>{choices(data.plans)}</Select></label>
          <label><span>Employee</span><Select value={query.employeeId || ""} onChange={set("employeeId")}><option value="">All</option>{(data.employees || []).map((row) => <option key={row.value} value={row.value}>{String(row.label).split("; ").pop()}</option>)}</Select></label>
          <label><span>Payment Mode</span><Select value={query.mode || ""} onChange={set("mode")}><option value="">All</option><option value="Cash">Cash</option><option value="Bank">Bank</option></Select></label>
          <label><span>Loan Status</span><Select value={query.status || ""} onChange={set("status")}><option value="">All</option><option value="Disbursed">Disbursed</option><option value="Closed">Closed</option><option value="NPA">NPA</option></Select></label>
          <label><span>New Business Member</span><Select value={query.customerType || ""} onChange={set("customerType")}><option value="">All</option><option value="NEW">New</option><option value="OLD">Old</option></Select></label>
        </div>
      )}
      {filters.length > 0 && data.filterStyle !== "band" && (
        <div className={`filters sheetbar no-print ${data.filterStyle === "inline" ? "inline" : ""}`}>
          {filters.includes("from") && <label><span>{labels.from || "Date From"}</span><input type="date" value={query.from || ""} onChange={set("from")} /></label>}
          {filters.includes("to") && <label><span>{labels.to || "Till Date"}</span><input type="date" value={query.to || ""} onChange={set("to")} /></label>}
          {filters.includes("branch") && (loanCard ? loanCardFilter("branchId", data.branches, { label: "Branch" }) : <label><span>Branch</span><Select value={query.branchId || ""} onChange={set("branchId")}><option value="">All</option>{choices(data.branches)}</Select></label>)}
          {filters.includes("loanType") && <label><span>Loan Type</span><Select value={query.loanTypeId || ""} onChange={set("loanTypeId")}><option value="">All</option>{choices(data.loanTypes)}</Select></label>}
          {filters.includes("center") && <label><span>Center</span><Select value={query.center || ""} onChange={set("center")}><option value="">All</option>{choices(data.centers)}</Select></label>}
          {filters.includes("user") && <label><span>User ID</span><Select value={query.userId || ""} onChange={set("userId")}><option value="">All</option>{choices(data.users)}</Select></label>}
          {filters.includes("employee") && <label><span>{labels.employee || "Employee"}</span><Select value={query.employeeId || ""} onChange={set("employeeId")}><option value="">All</option>{choices(data.employees)}</Select></label>}
          {filters.includes("position") && <label><span>Position</span><Select value={query.designationId || ""} onChange={set("designationId")}><option value="">All</option>{choices(data.designations)}</Select></label>}
          {filters.includes("product") && <label><span>Product</span><Select value={query.planId || ""} onChange={set("planId")}><option value="">All</option>{choices(data.plans)}</Select></label>}
          {filters.includes("customer") && <label><span>{labels.customer || "Customer Name"}</span><input value={query.customer || ""} onChange={set("customer")} /></label>}
          {filters.includes("status") && (loanCard ? loanCardFilter("status", data.statuses, { label: labels.status || "Loan Status", placeholder: "All", allowEmpty: true }) : <label><span>{labels.status || "Status"}</span><Select value={query.status || ""} onChange={set("status")}><option value="">All</option>{choices(data.statuses)}</Select></label>)}
          {filters.includes("customerId") && (loanCard ? loanCardFilter("customerId", data.customers, { label: "Customer ID", placeholder: "Select customer", allowEmpty: false }) : <label><span>Customer ID</span><Select value={query.customerId || ""} onChange={set("customerId")}><option value="">All</option>{choices(data.customers)}</Select></label>)}
          {filters.includes("purpose") && <label><span>Purpose</span><Select value={query.purpose || ""} onChange={set("purpose")}><option value="">All</option>{choices(data.purposes)}</Select></label>}
          {filters.includes("customerType") && <label><span>Customer Type</span><Select value={query.customerType || ""} onChange={set("customerType")}><option value="">All</option>{choices(data.customerTypes)}</Select></label>}
          {filters.includes("dealerStatus") && <label><span>Dealer Status</span><Select value={query.dealerStatus || ""} onChange={set("dealerStatus")}><option value="">All</option>{choices(data.dealerStatuses)}</Select></label>}
          {filters.includes("npa") && <label><span>NPA Status</span><Select value={query.npa || ""} onChange={set("npa")}><option value="">All</option><option value="Regular">Regular</option><option value="NPA">NPA</option></Select></label>}
          {filters.includes("notice") && <label><span>{labels.notice || "Notification Status"}</span><Select value={query.notice || ""} onChange={set("notice")}><option value="">All</option><option value="success">Success</option><option value="pending">Pending</option><option value="failed">Failed</option><option value="initiated">Initiated</option></Select></label>}
          {filters.includes("execution") && <label><span>{labels.execution || "Execution Status"}</span><Select value={query.execution || ""} onChange={set("execution")}><option value="">All</option><option value="success">Success</option><option value="pending">Pending</option><option value="failed">Failed</option><option value="initiated">Initiated</option></Select></label>}
          {filters.includes("q") && <label><span>Search</span><input value={query.q || ""} onChange={set("q")} /></label>}
          {filters.includes("loan") && (loanCard ? loanCardFilter("loanId", (data.loans || []).filter((row) => {
            const customerId = query.customerId || data.selectedCustomerId || "";
            return !customerId || row.customerId === customerId;
          }), { label: labels.loan || "Loan ID", placeholder: "Select" }) : <label><span>{labels.loan || "Loan"}</span><Select value={query.loanId || ""} onChange={set("loanId")}><option value="">Select</option>{choices(data.loans)}</Select></label>)}
          {filters.includes("head") && <label><span>Account</span><Select value={query.headId || ""} onChange={set("headId")}><option value="">Select</option>{choices(data.heads)}</Select></label>}
        </div>
      )}
      <div className="pad">
        {loanCard ? (
          <div className="panel-h sheet-head no-print">
            <span>{data.title || "Loan Card"}</span>
            {exportButtons}
          </div>
        ) : exportButtons}
        <div className={`letter ${profileInfo.length || data.caps ? "caps" : ""}`}>
          <strong>{data.letterName || company.name}</strong>
          {company.address && <span>{company.address}</span>}
          {company.phone && <span>{company.phone}</span>}
        </div>
        <div className="sheetmeta">
          <span>PRINT DATE & TIME : {printed}</span>
          <span>{String(data.sheetTitle || `${data.title || ""} Sheet`).toUpperCase()}</span>
        </div>
        <ProfileTables blocks={profileInfo} />
        {data.note && <p className="loan-card-note no-print">{data.note}</p>}
        {reportBlocks(data).map((block, index) => (
          <div className="loan-card-schedule" key={index}>
            {block.title && <h3 className="info-label">{block.title}</h3>}
            <DataTable
              sheet
              caps={Boolean(data.caps)}
              tableClass={loanCard ? "loan-card-grid" : (data.tableClass || "")}
              columns={block.columns || []}
              rows={(block.rows || []).map((row, rowIndex) => ({ id: `${row._loanId || "r"}-${row.mandate || ""}-${row.sequence || ""}-${index}-${rowIndex}`, cells: row, tone: row._tone || "" }))}
              buttons={data.rowView ? [{ action: "view", label: "View", when: (item) => Boolean(item.cells?.mandate || item.cells?._loanId) }] : undefined}
              onAction={(_, item) => setMandateView(item.cells)}
            />
          </div>
        ))}
      </div>
    </section>
  );
}

function Voucher({ data, send }) {
  const blankForm = { date: todayISO(), mode: "Cash" };
  const [form, setForm] = useState(blankForm);
  const [lines, setLines] = useState([{ headId: "", dc: "D", amount: "" }, { headId: "", dc: "C", amount: "" }]);
  const set = (name, value) => setForm((current) => ({ ...current, [name]: value }));
  const journal = data.side === "journal";
  const columns = data.bank
    ? [{ key: "sno", label: "SNo." }, { key: "no", label: "Voucher No" }, { key: "code", label: "Account Code" }, { key: "account", label: "Account Name" }, { key: "narration", label: "Narration" }, { key: "chequeNo", label: "Cheque No" }, { key: "chequeDate", label: "Cheque Date" }, { key: "clearDate", label: "Clear Date" }, { key: "amount", label: "Amount", numeric: true }]
    : [{ key: "sno", label: "SNo." }, { key: "no", label: "Voucher No" }, { key: "code", label: "Account Code" }, { key: "account", label: "Account Name" }, { key: "narration", label: "Narration" }, { key: "amount", label: "Amount", numeric: true }];
  function reset() {
    setForm(blankForm);
    setLines([{ headId: "", dc: "D", amount: "" }, { headId: "", dc: "C", amount: "" }]);
  }
  return (
    <section className="panel">
      <div className="pad">
        <div className="entry">
        <div className="grid">
          <label><span>Date *</span><input type="date" value={form.date} onChange={(event) => set("date", event.target.value)} /></label>
          <label><span>Branch *</span><Select value={form.branchId || ""} onChange={(event) => set("branchId", event.target.value)}><option value="">Select</option>{data.branches.map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</Select></label>
          {!journal && <label><span>Cash / Bank Book *</span><Select value={form.bookId || ""} onChange={(event) => set("bookId", event.target.value)}><option value="">Select</option>{data.books.map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</Select></label>}
          {!journal && <label><span>Account *</span><Select value={form.accountId || ""} onChange={(event) => set("accountId", event.target.value)}><option value="">Select</option>{data.heads.map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</Select></label>}
          {!journal && <label><span>Amount *</span><input type="number" value={form.amount || ""} onChange={(event) => set("amount", event.target.value)} /></label>}
          {data.bank && <label><span>Cheque No.</span><input value={form.chequeNo || ""} onChange={(event) => set("chequeNo", event.target.value)} /></label>}
          {data.bank && <label><span>Cheque Date</span><input type="date" value={form.chequeDate || ""} onChange={(event) => set("chequeDate", event.target.value)} /></label>}
          {data.bank && <label><span>Clear Date</span><input type="date" value={form.clearDate || ""} onChange={(event) => set("clearDate", event.target.value)} /></label>}
          <label className="wide"><span>Narration</span><input value={form.narration || ""} onChange={(event) => set("narration", event.target.value)} /></label>
        </div>
        {journal && lines.map((line, index) => (
          <div className="grid" key={index}>
            <label><span>Account</span><Select value={line.headId} onChange={(event) => setLines((current) => current.map((row, i) => i === index ? { ...row, headId: event.target.value } : row))}><option value="">Select</option>{data.heads.map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</Select></label>
            <label><span>Dr / Cr</span><Select value={line.dc} onChange={(event) => setLines((current) => current.map((row, i) => i === index ? { ...row, dc: event.target.value } : row))}><option value="D">Debit</option><option value="C">Credit</option></Select></label>
            <label><span>Amount</span><input type="number" value={line.amount} onChange={(event) => setLines((current) => current.map((row, i) => i === index ? { ...row, amount: event.target.value } : row))} /></label>
          </div>
        ))}
        <div className="actions">
          <button type="button" className="btn ghost" onClick={reset}>New</button>
          {journal && <button type="button" className="btn ghost" onClick={() => setLines((current) => [...current, { headId: "", dc: "D", amount: "" }])}>Add Line</button>}
          <button type="button" className="btn" onClick={async () => { const ok = await send(journal ? { action: "save", ...form, lines } : { action: "save", ...form }); if (ok) reset(); }}>Save</button>
          <button type="button" className="btn ghost" onClick={reset}>Reset</button>
          <button type="button" className="btn warn" onClick={() => window.print()}>Print</button>
        </div>
        </div>
        <DataTable
          columns={journal ? [{ key: "sno", label: "SNo." }, { key: "no", label: "Voucher No" }, { key: "narration", label: "Narration" }, { key: "amount", label: "Amount", numeric: true }, { key: "delete", label: "Delete", hidden: true }] : columns}
          rows={data.rows || []}
          onDelete={(row) => { if (confirm("Delete this voucher?")) send({ action: "delete", id: row.id }); }}
        />
      </div>
    </section>
  );
}

function Attendance({ data, setQuery, send }) {
  const [marks, setMarks] = useState(data.rows || []);
  useEffect(() => setMarks(data.rows || []), [data.date, data.branchId, data.rows]);
  return (
    <section className="panel">
      <div className="pad">
        <div className="filters">
          <label><span>Branch</span><Select value={data.branchId || ""} onChange={(event) => setQuery((current) => ({ ...current, branchId: event.target.value }))}>{data.branches.map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</Select></label>
          <label><span>Date</span><input type="date" value={data.date} onChange={(event) => setQuery((current) => ({ ...current, date: event.target.value }))} /></label>
        </div>
        <table>
          <thead><tr><th>Employee</th><th>Status</th></tr></thead>
          <tbody>
            {marks.map((row, index) => (
              <tr key={row.employeeId}>
                <td>{row.name}</td>
                <td>
                  <Select value={row.status} onChange={(event) => setMarks((current) => current.map((item, i) => i === index ? { ...item, status: event.target.value } : item))}>
                    <option value="P">Present</option><option value="A">Absent</option><option value="L">Leave</option><option value="H">Half day</option>
                  </Select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="actions"><button type="button" className="btn" onClick={() => send({ action: "save", date: data.date, branchId: data.branchId, marks })}>Save Attendance</button></div>
      </div>
    </section>
  );
}

function Salary({ data, setQuery, send }) {
  return (
    <section className="panel">
      <div className="pad">
        <div className="filters">
          <label><span>Month</span><input type="month" value={data.month} onChange={(event) => setQuery((current) => ({ ...current, month: event.target.value, salarySearch: "1" }))} /></label>
          <label><span>Branch</span><Select value={data.branchId || ""} onChange={(event) => setQuery((current) => ({ ...current, branchId: event.target.value, salarySearch: "1" }))}><option value="">All</option>{data.branches.map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</Select></label>
          {data.canCalculate && <button type="button" className="btn" onClick={() => send({ action: "run", month: data.month, branchId: data.branchId })}>Calculate</button>}
        </div>
        <p>Timed deductions start in the joining month. Leave the duration blank for an ongoing deduction.</p>
        <DataTable columns={data.columns} rows={(data.rows || []).map((row, index) => ({ id: index, cells: row }))} />
      </div>
    </section>
  );
}
