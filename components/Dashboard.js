"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { formatStamp, todayISO } from "../lib/format";
import { cachedJson, dashboardUrl, loadJson } from "./screenStore";
import { Select } from "./SearchSelect";
import { DASHBOARD_CARD_SPANS } from "../lib/dashboardSnapshot";

const SPANS = DASHBOARD_CARD_SPANS;
const CARD_SLOTS = DASHBOARD_CARD_SPANS.length;

function plain(value) {
  return String(Math.round(Number(value) || 0));
}

function fixed2(value) {
  return Number(value || 0).toFixed(2);
}

function grouped2(value) {
  return Number(value || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function slashDate(iso) {
  const [year, month, day] = String(iso || "").slice(0, 10).split("-");
  if (!year || !month || !day) return "";
  return `${day}-${month}-${year}`;
}

function isoDate(value) {
  const match = String(value || "").match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (!match) return "";
  return `${match[3]}-${match[2]}-${match[1]}`;
}

function Skel({ className = "" }) {
  return <span className={`skel ${className}`} />;
}

function SkeletonTable({ cols = 2, rows = 5 }) {
  return (
    <div className="table-wrap">
      <table className="dash-table">
        <tbody>
          {Array.from({ length: rows }, (_, row) => (
            <tr key={row}>
              {Array.from({ length: cols }, (__, col) => (
                <td key={col}><Skel className="skel-cell" /></td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function Dashboard({ initial }) {
  const [date, setDate] = useState(initial?.date || todayISO());
  const [dateText, setDateText] = useState(slashDate(initial?.date || todayISO()));
  const [branchId, setBranchId] = useState(initial?.branchId || "");
  const [branches, setBranches] = useState(initial?.branches || []);
  const [board, setBoard] = useState(initial?.dashboard || null);
  const [ready, setReady] = useState({
    shell: Boolean(initial?.branches),
    summary: Boolean(initial?.dashboard?.cards),
    balances: Boolean(initial?.dashboard?.cashRows),
    ops: Boolean(initial?.dashboard?.recovery),
  });
  const [error, setError] = useState("");
  const [stamp, setStamp] = useState("");

  useEffect(() => {
    const tick = () => setStamp(formatStamp(new Date()));
    tick();
    const id = setInterval(tick, 30000);
    return () => clearInterval(id);
  }, []);

  function applyPart(part, result) {
    if (part === "shell") {
      setBranches(result.branches || []);
      setReady((row) => ({ ...row, shell: true }));
      return;
    }
    setBoard((currentBoard) => ({ ...(currentBoard || {}), ...(result.dashboard || {}) }));
    setReady((row) => ({ ...row, [part]: true }));
  }

  useLayoutEffect(() => {
    for (const part of ["shell", "summary", "balances", "ops"]) {
      const hit = cachedJson(dashboardUrl(date, branchId, part));
      if (hit) applyPart(part, hit);
    }
  }, [date, branchId]);

  useEffect(() => {
    let current = true;
    setError("");
    const parts = ["shell", "summary", "balances", "ops"];
    for (const part of parts) {
      loadJson(dashboardUrl(date, branchId, part)).then((result) => {
        if (current) applyPart(part, result);
      }).catch((err) => {
        if (current) setError(err.message);
      });
    }
    return () => { current = false; };
  }, [date, branchId]);

  const cards = board?.cards || [];

  return (
    <div className="screen-shell">
      <div className="pagebar dashbar">
        <h1><span className="dash-ico" aria-hidden="true" />DASHBOARD</h1>
        <time>{stamp}</time>
      </div>
      {error && <div className="banner bad">{error}</div>}
      <div className="dash-split">
        <div className="dash-main">
          <section className="panel">
            <div className="pad filters dash-filters">
              <label>
                <span>SELECT BRANCH</span>
                <Select
                  value={branchId}
                  placeholder="All"
                  items={branches}
                  onChange={(event) => setBranchId(event.target.value)}
                />
              </label>
              <label>
                <span>DATE</span>
                <input value={dateText} onChange={(event) => {
                  const next = event.target.value;
                  setDateText(next);
                  const iso = isoDate(next);
                  if (iso) setDate(iso);
                }} />
              </label>
            </div>
          </section>
          <section className="panel">
            <h2>PORTFOLIO & BANK BALANCE SUMMARY</h2>
            <div className="pad dash-cards">
              {(ready.summary ? cards : Array.from({ length: CARD_SLOTS }, (_, index) => [`s${index}`, null])).map((card, index) => (
                <article className={`stat span-${SPANS[index] || 3}`} key={card[0] || index}>
                  {ready.summary ? (
                    <>
                      <i>{card[2] === "count" ? "" : "₹"}</i>
                      <small>{card[0]}</small>
                      <b>{card[1] == null ? <Skel className="skel-num" /> : plain(card[1])}</b>
                      <em>{card[0]}</em>
                    </>
                  ) : (
                    <>
                      <Skel className="skel-line" />
                      <Skel className="skel-num" />
                    </>
                  )}
                </article>
              ))}
            </div>
          </section>
        </div>
        <aside className="dash-side">
          {ready.balances ? (
            <>
              <MoneyTable title="CASH BALANCE SUMMARY" rows={board.cashRows} total={board.cashTotal} amountLabel="CASH IN HAND" />
              <MoneyTable title="BANK BALANCE SUMMARY" rows={board.bankRows} total={board.bankTotal} amountLabel="BANK BALANCE" />
            </>
          ) : (
            <>
              <section className="panel"><h2>CASH BALANCE SUMMARY</h2><SkeletonTable /></section>
              <section className="panel"><h2>BANK BALANCE SUMMARY</h2><SkeletonTable /></section>
            </>
          )}
        </aside>
      </div>
      <div className="dash-bottom">
        <section className="panel">
          <h2>BRANCH WISE RECOVERY SUMMARY</h2>
          {ready.ops ? (
            <div className="table-wrap">
              <table className="dash-table">
                <thead>
                  <tr><th>BRANCH</th><th className="num">TODAY RECOVERY RATIO</th><th className="num">TODAY RECOVERY</th><th className="num">TODAY RECOVERY DUE</th></tr>
                </thead>
                <tbody>
                  {board.recovery.map((row) => (
                    <tr key={row.branch}><td>{row.branch}</td><td className="num">{fixed2(row.demand)}</td><td className="num">{fixed2(row.recovered)}</td><td className="num">{fixed2(row.due)}</td></tr>
                  ))}
                  <tr className="total"><td>TOTAL</td><td className="num">{fixed2(board.recoveryTotal.demand)}</td><td className="num">{fixed2(board.recoveryTotal.recovered)}</td><td className="num">{fixed2(board.recoveryTotal.due)}</td></tr>
                </tbody>
              </table>
            </div>
          ) : <SkeletonTable cols={4} />}
        </section>
        <section className="panel">
          <h2>PENDING DISBURSEMENT BRANCH WISE</h2>
          {ready.ops ? (
            <div className="table-wrap">
              <table className="dash-table">
                <thead><tr><th>BRANCH</th><th className="num">PENDING APPLICATION</th></tr></thead>
                <tbody>
                  {board.pending.map((row) => <tr key={row.branch}><td>{row.branch}</td><td className="num">{row.count}</td></tr>)}
                  <tr className="total"><td>TOTAL</td><td className="num">{board.pendingTotal}</td></tr>
                </tbody>
              </table>
            </div>
          ) : <SkeletonTable />}
        </section>
      </div>
    </div>
  );
}

function MoneyTable({ title, rows, total, amountLabel }) {
  return (
    <section className="panel">
      <h2>{title}</h2>
      <div className="table-wrap">
        <table className="dash-table">
          <thead><tr><th>BRANCH</th><th className="num">{amountLabel}</th></tr></thead>
          <tbody>
            {rows.map((row) => <tr key={row.branch}><td>{row.branch}</td><td className="num">{fixed2(row.amount)}</td></tr>)}
            <tr className="total"><td>TOTAL</td><td className="num">{grouped2(total)}</td></tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
