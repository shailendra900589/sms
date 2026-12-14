"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { api } from "./api";
import { PageVisit } from "./pageVisit";
import { clearScreenCache, warmScreen } from "./screenStore";

export default function Shell({ initial, children }) {
  const [open, setOpen] = useState("");
  const [drawer, setDrawer] = useState(false);
  const [userOpen, setUserOpen] = useState(false);
  const [navigating, setNavigating] = useState(false);
  const [visit, setVisit] = useState(0);
  const [reopen, setReopen] = useState(false);
  const path = usePathname();
  const router = useRouter();
  const boot = initial;
  const timer = useRef(0);
  const hold = useRef(false);
  const bar = useRef(null);

  useEffect(() => () => clearTimeout(timer.current), []);

  useEffect(() => {
    clearTimeout(timer.current);
    hold.current = false;
    setOpen("");
    setDrawer(false);
    setUserOpen(false);
    setNavigating(false);
  }, [path]);

  useEffect(() => {
    if (!navigating) return undefined;
    const id = setTimeout(() => setNavigating(false), 8000);
    return () => clearTimeout(id);
  }, [navigating]);

  useEffect(() => {
    if (!open && !userOpen) return undefined;
    function away(event) {
      if (!bar.current?.contains(event.target)) {
        hold.current = false;
        setOpen("");
        setUserOpen(false);
      }
    }
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open, userOpen]);

  function show(label) {
    clearTimeout(timer.current);
    hold.current = false;
    setUserOpen(false);
    setOpen(label);
  }

  function hide() {
    if (hold.current) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(""), 120);
  }

  function toggle(label) {
    clearTimeout(timer.current);
    const next = open === label ? "" : label;
    hold.current = Boolean(next);
    setUserOpen(false);
    setOpen(next);
  }

  function showUser() {
    clearTimeout(timer.current);
    hold.current = false;
    setOpen("");
    setUserOpen(true);
  }

  function hideUser() {
    if (hold.current) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setUserOpen(false), 120);
  }

  function warm(href) {
    warmScreen(href);
    if (href && href !== path) router.prefetch(href);
  }

  function go(href) {
    warm(href);
    setDrawer(false);
    setOpen("");
    setUserOpen(false);
    hold.current = false;
    if (href && href === path) {
      setNavigating(false);
      setReopen(true);
      setVisit((value) => value + 1);
      if (typeof window !== "undefined") window.scrollTo(0, 0);
      return;
    }
    setReopen(false);
    setNavigating(true);
  }

  if (!boot?.menu) return null;

  async function logout() {
    clearScreenCache();
    await api("/api/auth/logout", { method: "POST", body: "{}" });
    router.replace("/login");
  }

  return (
    <PageVisit.Provider value={{ visit, reopen, go }}>
    <div className={`app${navigating ? " is-navigating" : ""}`}>
      <header className="topbar" ref={bar}>
        <div className="toprow">
          <button className="icon-btn" type="button" aria-label="Menu" onClick={() => setDrawer((value) => !value)}><span /><span /><span /></button>
          <Link href="/" className="brand" onPointerEnter={() => warm("/")} onFocus={() => warm("/")} onClick={() => go("/")}>{boot.company?.name || "Super Bond Micro Services Foundation"}</Link>
          <span className="nav-progress" aria-hidden="true" />
          <div className="userbox" onMouseEnter={showUser} onMouseLeave={hideUser}>
            <button type="button" onClick={() => { clearTimeout(timer.current); hold.current = !userOpen; setOpen(""); setUserOpen((value) => !value); }}>{String(boot.user.username || "").toUpperCase()}</button>
            {userOpen && (
              <div className="menu right">
                <Link href="/m/change-password" onPointerEnter={() => warm("/m/change-password")} onFocus={() => warm("/m/change-password")} onClick={() => go("/m/change-password")}>Change Password</Link>
                <button type="button" onClick={logout}>Log Out</button>
              </div>
            )}
          </div>
        </div>
        <nav className="nav">
          {boot.menu.map((item) => item.href ? (
            <Link key={item.slug} href={item.href} className={path === item.href ? "on" : ""} onPointerEnter={() => warm(item.href)} onFocus={() => warm(item.href)} onClick={() => go(item.href)}>{item.label}</Link>
          ) : (
            <div key={item.label} className="drop" onMouseEnter={() => show(item.label)} onMouseLeave={hide}>
              <button type="button" aria-expanded={open === item.label} className={item.children.some((child) => path === child.href) ? "on" : ""} onClick={() => toggle(item.label)}>{item.label}</button>
              {open === item.label && (
                <div className="menu">
                  {item.children.map((child) => <Link key={child.slug} href={child.href} onPointerEnter={() => warm(child.href)} onFocus={() => warm(child.href)} onClick={() => go(child.href)}>{child.label}</Link>)}
                </div>
              )}
            </div>
          ))}
        </nav>
      </header>
      {drawer && (
        <div className="drawer">
          {boot.menu.map((item) => item.href ? <Link key={item.slug} href={item.href} onPointerEnter={() => warm(item.href)} onFocus={() => warm(item.href)} onClick={() => go(item.href)}>{item.label}</Link> : (
            <div key={item.label}>
              <strong>{item.label}</strong>
              {item.children.map((child) => <Link key={child.slug} href={child.href} onPointerEnter={() => warm(child.href)} onFocus={() => warm(child.href)} onClick={() => go(child.href)}>{child.label}</Link>)}
            </div>
          ))}
        </div>
      )}
      <main key={`${path}:${visit}`}>{children}</main>
      <footer>
        <span>© {new Date().getFullYear()} Super Bond Micro Services Foundation</span>
        <span className="demo-tag">Demo environment</span>
      </footer>
    </div>
    </PageVisit.Provider>
  );
}
