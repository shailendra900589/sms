"use client";

import { useState } from "react";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function legacyDate(iso) {
  const [year, month, day] = String(iso || "").slice(0, 10).split("-");
  if (!year || !month || !day) return "";
  return `${day}-${MONTHS[Number(month) - 1]}-${year}`;
}

function isoDate(value) {
  const match = String(value || "").trim().match(/^(\d{2})-([A-Za-z]{3})-(\d{4})$/);
  if (!match) return "";
  const month = MONTHS.findIndex((name) => name.toLowerCase() === match[2].toLowerCase());
  if (month < 0) return "";
  return `${match[3]}-${String(month + 1).padStart(2, "0")}-${match[1]}`;
}

function Bar({ buttons, onClick }) {
  return (
    <div className="account-toolbar">
      {buttons.map((label) => (
        <button type="button" key={label} className={label === "Save" ? "btn" : "btn ghost"} onClick={() => onClick(label)}>{label}</button>
      ))}
    </div>
  );
}

function Dates({ from, to, onFrom, onTo }) {
  return (
    <>
      <label><span>Date From</span><input value={legacyDate(from)} onChange={(event) => onFrom(isoDate(event.target.value) || from)} /></label>
      <label><span>Date To</span><input value={legacyDate(to)} onChange={(event) => onTo(isoDate(event.target.value) || to)} /></label>
    </>
  );
}

function Grid({ headers, rows }) {
  if (!headers?.length) return null;
  return (
    <div className="table-wrap">
      <table className="account-grid">
        <thead><tr>{headers.map((header) => <th key={header}>{header}</th>)}</tr></thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>{row.map((cell, cellIndex) => <td key={cellIndex} className={cellIndex === row.length - 2 ? "num" : ""}>{cell}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function blankGroup() {
  return { code: "", name: "", personal: false, closes: "P/L Account" };
}

export default function AccountDesk({ data, send, setQuery }) {
  const layout = data.layout;
  if (layout === "group") return <GroupDesk data={data} send={send} />;
  if (layout === "head") return <HeadDesk data={data} send={send} />;
  if (layout === "voucher" || layout === "bank") return <VoucherDesk data={data} send={send} />;
  if (layout === "contra") return <ContraDesk data={data} send={send} />;
  if (layout === "transfer") return <TransferDesk data={data} send={send} />;
  if (layout === "sheet") return <SheetDesk data={data} setQuery={setQuery} />;
  if (layout === "checklist") return <CheckDesk data={data} setQuery={setQuery} />;
  if (layout === "cashbank") return <CashBankDesk data={data} setQuery={setQuery} />;
  if (layout === "ledger" || layout === "statement") return <StatementDesk data={data} setQuery={setQuery} />;
  return null;
}

function GroupDesk({ data, send }) {
  const [records, setRecords] = useState(data.records || []);
  const [index, setIndex] = useState(-1);
  const [form, setForm] = useState(blankGroup);
  const [finding, setFinding] = useState(false);
  const [findCode, setFindCode] = useState("");
  const show = (next, row) => {
    setIndex(next);
    setForm(row ? { code: row.code, name: row.name, personal: Boolean(row.personal), closes: row.closes } : blankGroup());
  };
  async function press(label) {
    if (label === "New") return show(-1, null);
    if (label === "Find") return setFinding(true);
    if (label === "First") return records[0] && show(0, records[0]);
    if (label === "Last") return records.length && show(records.length - 1, records.at(-1));
    if (label === "Next") {
      const next = Math.min(records.length - 1, index + 1);
      return records[next] && show(next, records[next]);
    }
    if (label === "Previous") {
      const next = Math.max(0, index - 1);
      return records[next] && show(next, records[next]);
    }
    if (label === "Delete") {
      if (index < 0 || !window.confirm("Are you sure you want to Delete this Group!")) return;
      setRecords((current) => current.filter((_, row) => row !== index));
      show(-1, null);
      return;
    }
    if (label === "Save") {
      await send({ action: "save", code: form.code, name: form.name, under: form.closes, nature: form.closes === "Balance Sheet" ? "Asset" : "Expense" });
    }
  }
  return (
    <section className="panel account-page">
      <div className="pad">
        <Bar buttons={["New", "Find", "Delete", "First", "Previous", "Next", "Last", "Save"]} onClick={press} />
        <h2>Account Group Details</h2>
        <div className="account-form">
          <label><span>Group Code</span><input value={form.code} disabled /></label>
          <label><span>Group Name *</span><input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value.toUpperCase() })} /></label>
          <label className="check"><input type="checkbox" checked={form.personal} onChange={(event) => setForm({ ...form, personal: event.target.checked })} /><span>Personal Accounts Group</span></label>
          <fieldset>
            <legend>Closes To *</legend>
            {data.closes.map((label) => (
              <label key={label} className="check"><input type="radio" name="closes" checked={form.closes === label} onChange={() => setForm({ ...form, closes: label })} /><span>{label}</span></label>
            ))}
          </fieldset>
        </div>
        {finding && (
          <div className="account-find">
            <h3>Find Group</h3>
            <label><span>Enter Group Code</span><input value={findCode} onChange={(event) => setFindCode(event.target.value)} /></label>
            <button type="button" className="btn" onClick={() => {
              const found = records.findIndex((row) => row.code === findCode.trim());
              if (found >= 0) show(found, records[found]);
              setFinding(false);
            }}>Find</button>
          </div>
        )}
      </div>
    </section>
  );
}

function HeadDesk({ data, send }) {
  const [index, setIndex] = useState(-1);
  const [form, setForm] = useState({});
  const [open, setOpen] = useState("");
  const [finding, setFinding] = useState(false);
  const [findCode, setFindCode] = useState("");
  const records = data.records || [];
  const show = (next) => {
    setIndex(next);
    setForm(next >= 0 ? records[next] : {});
  };
  function press(label) {
    if (label === "New") return show(-1);
    if (label === "Find") return setFinding(true);
    if (label === "First") return records[0] && show(0);
    if (label === "Last") return records.length && show(records.length - 1);
    if (label === "Next") return show(Math.min(records.length - 1, Math.max(0, index + 1)));
    if (label === "Previous") return show(Math.max(0, index - 1));
    if (["Address", "Phone", "Others", "More", "Hide"].includes(label)) setOpen(label === "Hide" || open === label ? "" : label);
    if (label === "Save") send({ action: "save", code: form.code, name: form.name, groupId: form.groupCode, opening: form.amount });
    if (label === "Delete" && index >= 0 && window.confirm("Are you sure you want to Delete this Group!")) show(-1);
  }
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  return (
    <section className="panel account-page">
      <div className="pad">
        <Bar buttons={["New", "Find", "Delete", "First", "Previous", "Next", "Last", "Save", "Address", "Phone", "Others", "More", "Hide"]} onClick={press} />
        <h2>Account Head Details</h2>
        <div className="account-form">
          <label><span>Account Code</span><input value={form.code || ""} disabled /></label>
          <label><span>Branch</span><select value={form.branch || data.branches[0]?.label || ""} onChange={(event) => set("branch", event.target.value)}>{data.branches.map((row) => <option key={row.value}>{row.label}</option>)}</select></label>
          <label><span>Account Name *</span><input value={form.name || ""} onChange={(event) => set("name", event.target.value.toUpperCase())} /></label>
          <label><span>Group Code</span><input value={form.groupCode || ""} onChange={(event) => set("groupCode", event.target.value)} /></label>
          <label><span>Group Name *</span><select value={form.group || ""} onChange={(event) => set("group", event.target.value)}><option value=""></option>{data.groups.map((row) => <option key={row.value}>{row.label}</option>)}</select></label>
          <label><span>Refer'cee Code</span><input value={form.refCode || ""} onChange={(event) => set("refCode", event.target.value)} /></label>
          <label><span>Refer'cee Name</span><input value={form.refName || ""} onChange={(event) => set("refName", event.target.value)} /></label>
          <label><span>Short Name</span><input value={form.shortName || ""} onChange={(event) => set("shortName", event.target.value)} /></label>
          <label><span>Credit Days</span><input value={form.creditDays || ""} onChange={(event) => set("creditDays", event.target.value)} /></label>
          <label><span>Credit Limit</span><input value={form.creditLimit || ""} onChange={(event) => set("creditLimit", event.target.value)} /></label>
        </div>
        {open === "More" && (
          <div className="account-form">
            <h3>Opening Balance</h3>
            <label><span>Amount</span><input value={form.amount || ""} onChange={(event) => set("amount", event.target.value)} /></label>
            <label><span>Type</span><select value={form.amountType || "Credit"} onChange={(event) => set("amountType", event.target.value)}><option>Credit</option><option>Debit</option></select></label>
          </div>
        )}
        {open === "Others" && (
          <div className="account-form">
            <label><span>Local</span><input value={form.local || ""} onChange={(event) => set("local", event.target.value)} /></label>
            <label><span>Central</span><input value={form.central || ""} onChange={(event) => set("central", event.target.value)} /></label>
            <label><span>T.I.N</span><input value={form.tin || ""} onChange={(event) => set("tin", event.target.value)} /></label>
            <label><span>PAN</span><input value={form.pan || ""} onChange={(event) => set("pan", event.target.value)} /></label>
          </div>
        )}
        {open === "Address" && (
          <div className="account-form">
            <label><span>Person</span><input value={form.person || ""} onChange={(event) => set("person", event.target.value)} /></label>
            <label><span>Area</span><input value={form.area || ""} onChange={(event) => set("area", event.target.value)} /></label>
            <label><span>Address</span><input value={form.address || ""} onChange={(event) => set("address", event.target.value)} /></label>
            <label><span>City</span><input value={form.city || ""} onChange={(event) => set("city", event.target.value)} /></label>
            <label><span>Pin</span><input value={form.pin || ""} onChange={(event) => set("pin", event.target.value)} /></label>
          </div>
        )}
        {finding && (
          <div className="account-find">
            <h3>Find Account</h3>
            <label><span>Enter Account Code</span><input value={findCode} onChange={(event) => setFindCode(event.target.value)} /></label>
            <button type="button" className="btn" onClick={() => {
              const found = records.findIndex((row) => row.code === findCode.trim());
              if (found >= 0) show(found);
              setFinding(false);
            }}>Find</button>
          </div>
        )}
      </div>
    </section>
  );
}

function VoucherDesk({ data, send }) {
  const [form, setForm] = useState({ branch: data.branches[0]?.value || "", date: "2026-12-08", account: "Select", bank: "Select", amount: "", narration: "", chequeNo: "", chequeDate: "", clearDate: "" });
  const [finding, setFinding] = useState(false);
  const [findNo, setFindNo] = useState("");
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  function press(label) {
    if (label === "New" || label === "Reset") setForm({ branch: data.branches[0]?.value || "", date: "2026-12-08", account: "Select", bank: "Select", amount: "", narration: "", chequeNo: "", chequeDate: "", clearDate: "" });
    if (label === "Find") setFinding(true);
    if (label === "Print") window.print();
    if (label === "Save") {
      const branch = data.branches.find((row) => row.value === form.branch);
      send({ action: "save", date: form.date, branchId: branch?.label || "", bookId: form.bank && form.bank !== "Select" ? form.bank : "101", accountId: form.account, amount: form.amount, narration: form.narration, chequeNo: form.chequeNo, chequeDate: form.chequeDate, clearDate: form.clearDate });
    }
  }
  return (
    <section className="panel account-page">
      <div className="pad">
        <Bar buttons={["New", "Find", "Delete", "First", "Previous", "Next", "Last", "Save", "Reset", "Print"]} onClick={press} />
        <h2>{data.title}</h2>
        <div className="account-form">
          <label><span>Voucher No</span><input value="" disabled /></label>
          <label><span>Branch</span><select value={form.branch} onChange={(event) => set("branch", event.target.value)}>{data.branches.map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</select></label>
          <label><span>Date *</span><input value={legacyDate(form.date)} onChange={(event) => set("date", isoDate(event.target.value) || form.date)} /></label>
          {data.banks && <label><span>Bank Name</span><select value={form.bank} onChange={(event) => set("bank", event.target.value)}><option value="Select">Select</option>{data.banks.map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</select></label>}
          <label><span>Account Code</span><input value={form.account === "Select" ? "" : form.account} onChange={(event) => set("account", event.target.value)} /></label>
          <label><span>A/C Name</span><select value={form.account} onChange={(event) => set("account", event.target.value)}><option value="Select">Select</option>{data.accounts.map((row) => <option key={row.value} value={row.label}>{row.label}</option>)}</select></label>
          {data.note && <p className="account-note">{data.note}</p>}
          <label><span>Narration</span><input value={form.narration} onChange={(event) => set("narration", event.target.value)} /></label>
          <label><span>Amount</span><input value={form.amount} onChange={(event) => set("amount", event.target.value.replace(/[^\d.]/g, ""))} /></label>
          {data.banks && <label><span>Cheque No.</span><input value={form.chequeNo} onChange={(event) => set("chequeNo", event.target.value)} /></label>}
          {data.banks && <label><span>Cheque Date</span><input value={legacyDate(form.chequeDate)} onChange={(event) => set("chequeDate", isoDate(event.target.value))} /></label>}
          {data.banks && <label><span>Clear Date</span><input value={legacyDate(form.clearDate)} onChange={(event) => set("clearDate", isoDate(event.target.value))} /></label>}
          <label><span>Balance Amount(Cr.)</span><input value={data.balance || ""} readOnly /></label>
        </div>
        <h2>{data.todayTitle}</h2>
        {finding && (
          <div className="account-find">
            <h3>Find Voucher</h3>
            <label><span>Enter Voucher No.</span><input value={findNo} onChange={(event) => setFindNo(event.target.value)} /></label>
            <button type="button" className="btn" onClick={() => setFinding(false)}>Find</button>
          </div>
        )}
      </div>
    </section>
  );
}

function ContraDesk({ data, send }) {
  const [form, setForm] = useState({ branch: data.branches[0]?.value || "", date: "2026-12-08", credit: "Select", debit: "Select", amount: "", narration: "" });
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  return (
    <section className="panel account-page">
      <div className="pad">
        <Bar buttons={["New", "Find", "Delete", "First", "Previous", "Next", "Last", "Save", "Reset", "Print"]} onClick={(label) => {
          if (label === "Print") window.print();
          if (label === "New" || label === "Reset") setForm({ branch: data.branches[0]?.value || "", date: "2026-12-08", credit: "Select", debit: "Select", amount: "", narration: "" });
          if (label === "Save") send({ action: "save", date: form.date, branchId: form.branch, fromId: form.credit, toId: form.debit, amount: form.amount, narration: form.narration });
        }} />
        <h2>{data.title}</h2>
        <div className="account-form">
          <label><span>Voucher No</span><input disabled value="" /></label>
          <label><span>Date *</span><input value={legacyDate(form.date)} onChange={(event) => set("date", isoDate(event.target.value) || form.date)} /></label>
          <label><span>Branch</span><select value={form.branch} onChange={(event) => set("branch", event.target.value)}>{data.branches.map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</select></label>
        </div>
        <h3>Credit Details</h3>
        <div className="account-form">
          <label><span>A/C Name</span><select value={form.credit} onChange={(event) => set("credit", event.target.value)}><option value="Select">Select</option>{data.accounts.map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</select></label>
          <label><span>Narration</span><input value={form.narration} onChange={(event) => set("narration", event.target.value)} /></label>
          <label><span>Amount</span><input value={form.amount} onChange={(event) => set("amount", event.target.value.replace(/[^\d.]/g, ""))} /></label>
          <label><span>Balance Amount(Cr.)</span><input readOnly value="" /></label>
        </div>
        <h3>Debit Details</h3>
        <div className="account-form">
          <label><span>A/C Name</span><select value={form.debit} onChange={(event) => set("debit", event.target.value)}><option value="Select">Select</option>{data.accounts.map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</select></label>
          <label><span>Amount</span><input value={form.amount} readOnly /></label>
          <label><span>Balance Amount(Dr.)</span><input readOnly value="" /></label>
        </div>
        <h2>{data.todayTitle}</h2>
      </div>
    </section>
  );
}

function TransferDesk({ data, send }) {
  const [form, setForm] = useState({ date: "2026-12-08", from: data.branches[0]?.value || "", to: data.branches[1]?.value || "", credit: "Select", debit: "Select", amount: "", narration: "" });
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  return (
    <section className="panel account-page">
      <div className="pad">
        <Bar buttons={["Save", "Reset", "Print", "Find"]} onClick={(label) => {
          if (label === "Print") window.print();
          if (label === "Reset") setForm({ date: "2026-12-08", from: data.branches[0]?.value || "", to: data.branches[1]?.value || "", credit: "Select", debit: "Select", amount: "", narration: "" });
          if (label === "Save") send({ action: "save", date: form.date, fromBranch: form.from, toBranch: form.to, bookId: form.credit, amount: form.amount, narration: form.narration });
        }} />
        <h2>Voucher Details</h2>
        <div className="account-form">
          <label><span>Voucher No</span><input disabled value="" /></label>
          <label><span>Date *</span><input value={legacyDate(form.date)} onChange={(event) => set("date", isoDate(event.target.value) || form.date)} /></label>
          <label><span>Credit Branch</span><select value={form.from} onChange={(event) => set("from", event.target.value)}>{data.branches.map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</select></label>
          <label><span>Transfer In Debit Branch</span><select value={form.to} onChange={(event) => set("to", event.target.value)}>{data.branches.map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</select></label>
        </div>
        <h3>Credit Details</h3>
        <div className="account-form">
          <label><span>A/C Name</span><select value={form.credit} onChange={(event) => set("credit", event.target.value)}><option value="Select">Select</option>{data.accounts.map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</select></label>
          <label><span>Narration</span><input value={form.narration} onChange={(event) => set("narration", event.target.value)} /></label>
          <label><span>Amount</span><input value={form.amount} onChange={(event) => set("amount", event.target.value.replace(/[^\d.]/g, ""))} /></label>
          <label><span>Balance Amount(Cr.)</span><input readOnly value="" /></label>
        </div>
        <h3>Debit Details</h3>
        <div className="account-form">
          <label><span>A/C Name</span><select value={form.debit} onChange={(event) => set("debit", event.target.value)}><option value="Select">Select</option>{data.accounts.map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</select></label>
          <label><span>Amount</span><input value={form.amount} readOnly /></label>
          <label><span>Balance Amount(Cr.)</span><input readOnly value="" /></label>
        </div>
        <h2>PENDING FUND FOR APPROVAL</h2>
        <Grid headers={["SNo.", "Voucher No.", "From Branch", "A/C Name & A/C Code", "Dr. Amount", "Date", "Narration", "To Branch", "Account Code", "Cr. Amount", "Approval Action"]} rows={(data.pending || []).map((row) => [row.sno, row.no, row.from, row.account, row.debit, row.date, row.narration, row.to, row.creditAccount, row.credit, row.status])} />
        <h2>Today's Transfer Voucher Details</h2>
      </div>
    </section>
  );
}

function SheetDesk({ data, setQuery }) {
  const [group, setGroup] = useState(data.group || "All");
  const [branch, setBranch] = useState(data.branch || "001");
  return (
    <section className="panel account-page">
      <div className="pad">
        <h2>{data.panel || data.title}</h2>
        {data.filters?.includes("group") && (
          <div className="account-form">
            <label><span>Filter Criteria</span><select value={group} onChange={(event) => setGroup(event.target.value)}>{(data.groups || []).map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</select></label>
            <label><span>Branch</span><select value={branch} onChange={(event) => setBranch(event.target.value)}>{(data.branches || []).map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</select></label>
            <button type="button" className="btn" onClick={() => setQuery({ group, branch, searched: "1" })}>Search</button>
          </div>
        )}
        <h3>Report Preview</h3>
        <Grid headers={(data.columns || []).map((column) => column.label)} rows={(data.rows || []).map((row) => data.columns.map((column) => row[column.key] ?? ""))} />
      </div>
    </section>
  );
}

function CheckDesk({ data, setQuery }) {
  const [form, setForm] = useState({ from: data.from, to: data.to, branch: "Select", party: "All", bank: "All", cashier: "All" });
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  return (
    <section className="panel account-page">
      <div className="pad">
        <h2>{data.panel}</h2>
        <div className="account-form">
          <Dates from={form.from} to={form.to} onFrom={(from) => set("from", from)} onTo={(to) => set("to", to)} />
          <label><span>Branch</span><select value={form.branch} onChange={(event) => set("branch", event.target.value)}>{data.branches.map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</select></label>
          <label><span>Party Name</span><select value={form.party} onChange={(event) => set("party", event.target.value)}>{data.parties.map((row) => <option key={row.value} value={row.label}>{row.label}</option>)}</select></label>
          {data.banks && <label><span>Bank Name</span><select value={form.bank} onChange={(event) => set("bank", event.target.value)}>{data.banks.map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</select></label>}
          {data.user && <label><span>User</span><input value={form.cashier === "All" ? "" : form.cashier} onChange={(event) => set("cashier", event.target.value || "All")} /></label>}
          <button type="button" className="btn" onClick={() => setQuery({ ...form, party: form.party, searched: "1" })}>Search</button>
        </div>
        <h3>Report Preview</h3>
        <Grid headers={data.headers} rows={data.rows} />
      </div>
    </section>
  );
}

function CashBankDesk({ data, setQuery }) {
  const [form, setForm] = useState({ from: data.from, to: data.to, branch: data.branch, account: data.account });
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  return (
    <section className="panel account-page">
      <div className="pad">
        <h2>{data.panel}</h2>
        <div className="account-form">
          <Dates from={form.from} to={form.to} onFrom={(from) => set("from", from)} onTo={(to) => set("to", to)} />
          <label><span>Branch</span><select value={form.branch} onChange={(event) => set("branch", event.target.value)}>{data.branches.map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</select></label>
          <label><span>Account</span><select value={form.account} onChange={(event) => set("account", event.target.value)}>{data.accounts.map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</select></label>
          <button type="button" className="btn" onClick={() => setQuery(form)}>Search</button>
        </div>
        <h2>{data.section}</h2>
        <div className="account-split">
          <table className="account-grid"><thead><tr><th>Receipt</th><th>Amount</th></tr></thead><tbody>{data.receipts.map((row, index) => <tr key={index} className={row[0] === "Total" ? "total" : ""}><td>{row[0]}</td><td className="num">{row[1]}</td></tr>)}</tbody></table>
          <table className="account-grid"><thead><tr><th>Payment</th><th>Amount</th></tr></thead><tbody>{data.payments.map((row, index) => <tr key={index} className={row[0] === "Total" ? "total" : ""}><td>{row[0]}</td><td className="num">{row[1]}</td></tr>)}</tbody></table>
        </div>
      </div>
    </section>
  );
}

function StatementDesk({ data, setQuery }) {
  const [form, setForm] = useState({ from: data.from, to: data.to, branch: data.branches[0]?.value || "", group: "All", party: "All" });
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  return (
    <section className="panel account-page">
      <div className="pad">
        <h2>{data.title}</h2>
        <div className="account-form">
          <label><span>Date From</span><input value={legacyDate(form.from)} onChange={(event) => set("from", isoDate(event.target.value) || form.from)} /></label>
          <label><span>Date To</span><input value={legacyDate(form.to)} onChange={(event) => set("to", isoDate(event.target.value) || form.to)} /></label>
          <label><span>Branch</span><select value={form.branch} onChange={(event) => set("branch", event.target.value)}>{data.branches.map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</select></label>
          {data.groups && <label><span>Group</span><select value={form.group} onChange={(event) => set("group", event.target.value)}>{data.groups.map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}</select></label>}
          {data.parties && <label><span>Account</span><select value={form.party} onChange={(event) => set("party", event.target.value)}>{data.parties.map((row) => <option key={row.value} value={row.label}>{row.label}</option>)}</select></label>}
          <button type="button" className="btn" onClick={() => setQuery({ ...form, searched: "1" })}>Search</button>
          {data.print && <button type="button" className="btn ghost" onClick={() => window.print()}>Print</button>}
        </div>
      </div>
    </section>
  );
}
