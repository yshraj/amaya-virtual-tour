"use client";

import { useEffect } from "react";

/**
 * Application error boundary (route level). A render error anywhere in the experience lands here instead of a blank page. It says what happened in
 * plain words, offers one retry and one way out, and reports nothing anywhere (the site sends no telemetry). The details go to the browser console only.
 */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error("AMAYA: the page stopped:", error.message); }, [error]);
  return (
    <main role="alert" style={{ minHeight: "100dvh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
      gap: 16, padding: "24px 16px", textAlign: "center", color: "var(--paper)", background: "var(--ink)" }}>
      <p style={{ margin: 0, fontFamily: "var(--serif)", fontSize: 28 }}>Something went wrong on this page.</p>
      <p style={{ margin: 0, color: "var(--stone-2)", fontSize: 15, maxWidth: "40ch" }}>Your choices are kept in the address. Try again, or start from the towers.</p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, justifyContent: "center", marginTop: 8 }}>
        <button type="button" onClick={reset} style={{ minHeight: 44, padding: "0 18px", border: "1px solid var(--line)", borderRadius: 4, background: "transparent", color: "var(--paper)", font: "inherit", fontSize: 15, cursor: "pointer" }}>Try again</button>
        <a href="/" style={{ minHeight: 44, display: "inline-flex", alignItems: "center", padding: "0 18px", border: "1px solid var(--line)", borderRadius: 4, color: "var(--paper)", textDecoration: "none", fontSize: 15 }}>Start from the towers</a>
      </div>
    </main>
  );
}
