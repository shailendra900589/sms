"use client";

export default function GlobalError({ error, reset }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: "Segoe UI, sans-serif", background: "#f4f4f4" }}>
        <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24 }}>
          <section style={{ background: "#fff", border: "1px solid #ccc", borderRadius: 6, padding: 24, maxWidth: 480 }}>
            <h1 style={{ marginTop: 0 }}>Application error</h1>
            <p style={{ color: "#555" }}>{error?.message || "Please refresh or restart the dev server."}</p>
            <button type="button" onClick={() => reset()} style={{ marginRight: 8, padding: "8px 16px", cursor: "pointer" }}>
              Try again
            </button>
            <a href="/login" style={{ padding: "8px 16px" }}>
              Login
            </a>
          </section>
        </main>
      </body>
    </html>
  );
}