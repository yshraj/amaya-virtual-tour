"use client";

/**
 * Last-resort boundary for an error in the root layout itself. It replaces the whole document, so it cannot rely on the app's CSS or fonts:
 * everything it needs is inline.
 */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100dvh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16,
        padding: "24px 16px", textAlign: "center", background: "#15171b", color: "#ece6db", fontFamily: "system-ui, sans-serif" }}>
        <p role="alert" style={{ margin: 0, fontSize: 26 }}>Something went wrong.</p>
        <p style={{ margin: 0, color: "#b8b3a8", fontSize: 15 }}>Reload the page to start again. Nothing was sent or saved.</p>
        <button type="button" onClick={reset} style={{ minHeight: 44, padding: "0 18px", border: "1px solid #5a5d63", borderRadius: 4, background: "transparent", color: "#ece6db", font: "inherit", cursor: "pointer" }}>Try again</button>
      </body>
    </html>
  );
}
