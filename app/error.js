"use client";

export default function Error({ error, reset }) {
  return (
    <main className="login-page">
      <section className="login-card">
        <h1>Something went wrong</h1>
        <p className="muted">{error?.message || "The page could not be loaded."}</p>
        <div className="actions">
          <button type="button" className="btn" onClick={() => reset()}>
            Try again
          </button>
          <a className="btn ghost" href="/">
            Home
          </a>
        </div>
      </section>
    </main>
  );
}