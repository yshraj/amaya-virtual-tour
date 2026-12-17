import Link from "next/link";

// WP-X1 (buyer polish): the unknown-address page was Next's unstyled default. This one keeps the drawing-set look and offers the way back.
export default function NotFound() {
  return (
    <main style={{ minHeight: "100dvh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
      gap: 16, padding: "24px 16px", textAlign: "center", color: "var(--paper)", background: "var(--ink)" }}>
      <p style={{ margin: 0, fontFamily: "var(--serif)", fontSize: 28 }}>This page is not part of the AMAYA preview.</p>
      <p style={{ margin: 0, color: "var(--stone-2)", fontSize: 15, maxWidth: "36ch" }}>The address may be mistyped, or the page has moved.</p>
      <Link href="/" style={{ marginTop: 8, minHeight: 44, display: "inline-flex", alignItems: "center", padding: "0 18px", border: "1px solid var(--line)",
        borderRadius: 4, color: "var(--paper)", textDecoration: "none", fontSize: 15 }}>Back to the preview</Link>
    </main>
  );
}
