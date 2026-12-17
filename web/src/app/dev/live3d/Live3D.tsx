"use client";

import { useEffect, useRef, useState } from "react";
import { createViewer, NODE_LABEL, type Viewer } from "@/lib/live3d/viewer";

/* Live 3D simplex walk-through: proof of concept (dev route only). The panorama tour and the scroll walk stay as the fallback. */
declare global { interface Window { __live3d?: Viewer } }
const ORDER = ["S0", "S1", "S3", "S5", "S10", "S9", "S7", "S8", "S6"];

export default function Live3D() {
  const box = useRef<HTMLDivElement>(null);
  const [v, setV] = useState<Viewer | null>(null);
  const [prog, setProg] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [room, setRoom] = useState<string | null>(null);
  const [stats, setStats] = useState<ReturnType<Viewer["stats"]> | null>(null);
  const q = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : new URLSearchParams();

  useEffect(() => {
    let dead = false, vv: Viewer | null = null;
    const el = box.current; if (!el) return;
    const p = new URLSearchParams(window.location.search);
    createViewer({ container: el, ao: p.get("ao") === "1", dpr: p.has("dpr") ? Number(p.get("dpr")) : undefined, onProgress: setProg, onRoom: setRoom })
      .then((x) => { if (dead) { x.dispose(); return; } vv = x; window.__live3d = x; setV(x); })
      .catch((e: unknown) => { if (!dead) setErr(e instanceof Error ? e.message : String(e)); });
    return () => { dead = true; vv?.dispose(); delete window.__live3d; };
  }, []);
  useEffect(() => { if (!v) return; const id = setInterval(() => setStats(v.stats()), 500); return () => clearInterval(id); }, [v]);

  // ?bench=1 : self-reporting benchmark for other machines. Waits for everything to load, auto-walks five legs (about 25 s), then shows a copyable JSON block.
  const [bench, setBench] = useState<string | null>(null);
  useEffect(() => {
    if (!v || !q.get("bench")) return; let dead = false;
    (async () => {
      const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
      await v.ready; await sleep(1500);
      const fps: number[] = [], ms: number[] = [];
      for (const id of ["S1", "S3", "S5", "S10", "S9"]) { v.walkTo(id); const t = performance.now(); while (performance.now() - t < 4500 && !dead) { await sleep(250); const s = v.stats(); if (s.fps > 0) { fps.push(s.fps); ms.push(s.frameMs); } } }
      const sorted = [...fps].sort((a, b) => a - b), pct = (f: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * f))] ?? 0;
      const gl = document.createElement("canvas").getContext("webgl2"); const dbg = gl?.getExtension("WEBGL_debug_renderer_info");
      const st = v.stats(); const nav2 = navigator as Navigator & { deviceMemory?: number };
      const r = { when: new Date().toISOString(), url: location.search, userAgent: navigator.userAgent, gpu: dbg && gl ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : "unknown", cores: navigator.hardwareConcurrency, deviceMemoryGB: nav2.deviceMemory ?? "n/a",
        screen: `${screen.width}x${screen.height}`, viewport: `${innerWidth}x${innerHeight}`, dpr: window.devicePixelRatio, renderDpr: st.dpr,
        fps: { avg: +(fps.reduce((a, c) => a + c, 0) / Math.max(1, fps.length)).toFixed(1), p5: +pct(0.05).toFixed(1), min: +(sorted[0] ?? 0).toFixed(1), samples: fps.length },
        cpuFrameMsAvg: +(ms.reduce((a, c) => a + c, 0) / Math.max(1, ms.length)).toFixed(2), gpuTexMB: st.texMB, draws: st.calls, triangles: st.triangles, timingMs: Object.fromEntries(Object.entries(st.timing).map(([k, x]) => [k, Math.round(x)])), loadState: st.loadState,
        note: "fps is capped by the display refresh rate (usually 60); a p5 above 30 means the walk held 30 fps or better." };
      if (!dead) setBench(JSON.stringify(r, null, 2));
    })();
    return () => { dead = true; };
  }, [v]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <main style={{ position: "fixed", inset: 0, background: "#0d1118", color: "#fff", fontFamily: "var(--sans)" }} data-testid="live3d">
      <div ref={box} style={{ position: "absolute", inset: 0 }} />
      <header style={{ position: "absolute", top: 14, left: 16, right: 16, display: "flex", justifyContent: "space-between", alignItems: "center", pointerEvents: "none" }}>
        <div className="glass" style={{ pointerEvents: "auto", padding: "8px 16px", borderRadius: 999, fontSize: 14 }}>
          <span style={{ letterSpacing: "0.3em", marginRight: 12 }}>AMAYA</span>3 BHK simplex · live 3D (proof of concept)
        </div>
        <a className="glass" href="/" style={{ pointerEvents: "auto", padding: "8px 18px", borderRadius: 999, fontSize: 14, color: "#fff", textDecoration: "none" }}>Exit to the images</a>
      </header>
      {bench && (
        <div className="glass" style={{ position: "absolute", right: 16, top: 70, width: 430, maxWidth: "calc(100vw - 32px)", padding: 12, borderRadius: 16, fontSize: 12 }} data-testid="bench-result">
          <strong>Benchmark result</strong> (copy and send)
          <textarea readOnly value={bench} rows={16} style={{ width: "100%", marginTop: 6, background: "rgba(0,0,0,.35)", color: "#fff", border: 0, borderRadius: 8, fontFamily: "monospace", fontSize: 11 }} onFocus={(e) => e.currentTarget.select()} />
        </div>
      )}
      {v && (
        <>
          <div className="glass" style={{ position: "absolute", left: "50%", bottom: 18, transform: "translateX(-50%)", padding: "8px 10px", borderRadius: 22, display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "center", maxWidth: "min(960px, calc(100vw - 32px))" }} role="group" aria-label="Go to a room">
            {ORDER.map((id) => (
              <button key={id} type="button" onClick={() => v.walkTo(id)} data-testid={`go-${id}`}
                style={{ background: "transparent", border: 0, color: "#fff", padding: "6px 12px", borderRadius: 999, fontSize: 13, cursor: "pointer", font: "inherit" }}>{NODE_LABEL[id]}</button>
            ))}
          </div>
          <p className="glass" style={{ position: "absolute", left: 16, bottom: 18, margin: 0, padding: "6px 12px", borderRadius: 14, fontSize: 12.5, maxWidth: 260 }}>
            W A S D or arrows to walk · drag to look · click the floor to walk there · Esc to stop
          </p>
          <p className="glass" data-testid="live3d-room" style={{ position: "absolute", top: 66, left: "50%", transform: "translateX(-50%)", margin: 0, padding: "4px 14px", borderRadius: 999, fontSize: 13 }}>{room ? room.replace(/-/g, " ") : "—"}</p>
          {q.get("stats") === "1" && stats && (
            <pre className="glass" style={{ position: "absolute", right: 16, bottom: 18, margin: 0, padding: "8px 12px", borderRadius: 12, fontSize: 11.5, lineHeight: 1.4 }} data-testid="live3d-stats">
              {`fps ${stats.fps.toFixed(0)}  frame ${stats.frameMs.toFixed(1)} ms\ntris ${stats.triangles.toLocaleString()}  calls ${stats.calls}\ngeom ${stats.geometries}  tex ${stats.textures}  dpr ${stats.dpr}`}
            </pre>
          )}
        </>
      )}
      {!v && !err && (
        <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", background: "#0d1118" }} role="status" aria-live="polite" data-testid="live3d-loading">
          <div style={{ textAlign: "center" }}>
            <p style={{ letterSpacing: "0.3em", margin: "0 0 10px" }}>AMAYA</p>
            <p style={{ margin: "0 0 14px", opacity: 0.85 }}>Preparing the home{prog > 0 ? ` · ${Math.round(prog * 100)}%` : "…"}</p>
            <div style={{ width: 220, height: 2, background: "rgba(255,255,255,.18)", margin: "0 auto" }}><div style={{ width: `${Math.round(prog * 100)}%`, height: 2, background: "#d8b46c" }} /></div>
          </div>
        </div>
      )}
      {err && (
        <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", background: "#0d1118" }} role="alert" data-testid="live3d-error">
          <div style={{ textAlign: "center", maxWidth: 420, padding: 24 }}>
            <p style={{ fontSize: 18, margin: "0 0 8px" }}>The live 3D view could not start</p>
            <p style={{ opacity: 0.8, margin: "0 0 18px" }}>{err}</p>
            <a href="/" style={{ color: "#fff", textDecoration: "underline" }}>Continue with the images instead</a>
          </div>
        </div>
      )}
    </main>
  );
}
