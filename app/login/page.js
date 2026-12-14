"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "../../components/api";
import AppLoader from "../../components/AppLoader";

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/api/auth/login", { method: "POST", body: JSON.stringify({ username, password }) });
      router.replace("/");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      {busy && <AppLoader label="Signing in" cover="view" />}
      <form className="login-card" onSubmit={submit}>
        <div className="lockup">
          <svg className="mark" viewBox="0 0 64 64" aria-hidden="true">
            <rect width="64" height="64" rx="16" fill="#08786e" />
            <text x="32" y="42" textAnchor="middle" fontFamily="Segoe UI, Arial" fontSize="24" fontWeight="700" fill="#ffffff">SB</text>
          </svg>
          <strong>SUPER BOND</strong>
          <span>MICRO SERVICES FOUNDATION</span>
          <em>Staff sign in</em>
        </div>
        {error && <div className="banner bad">{error}</div>}
        <label className="field">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.2" fill="none" stroke="currentColor" strokeWidth="1.7" /><path d="M5 19c1.4-3 3.8-4.5 7-4.5S17.6 16 19 19" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg>
          <input aria-label="Enter Username" placeholder="Enter Username" value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" required />
        </label>
        <label className="field">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="10" width="12" height="9" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.7" /><path d="M8.5 10V8a3.5 3.5 0 0 1 7 0v2" fill="none" stroke="currentColor" strokeWidth="1.7" /></svg>
          <input aria-label="Enter Password" placeholder="Enter Password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" required />
        </label>
        <button className="btn" disabled={busy} aria-busy={busy}>Sign In</button>
      </form>
    </div>
  );
}
