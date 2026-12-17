"use client";
// P7-D4 dev page. A sticky stage over a tall scroll track; the native scroll position is the only input.
// URL params: mode=native|bitmap|swipe|dissolve, tier=1080|720, gop=g6|g12|intra, clip=<segment id or index>,
// portrait=1 (centre crop to phone aspect), metrics=1 (overlay), reduced=1 (prefers-reduced-motion path),
// code=1 (read the frame index written into the synthetic clip; used by the reverse check and the spec),
// device=<label> (default "emulation"; every number in this page is emulation unless a device label is given).
import { useEffect, useRef, useState, type CSSProperties } from "react";
import ScrubLayer from "@/components/walk/ScrubLayer";
import { fetchManifest } from "@/lib/walk/loader";
import { progressFromScroll } from "@/lib/walk/motion";
import { chooseTier, type FrameMode } from "@/lib/walk/modes";
import { probeEnv, formatMetrics, type MetricsState, type Probe } from "@/lib/walk/metrics";
import { pickClip, type Gop, type Tier, type WalkManifest, type WalkSegment } from "@/lib/walk/schema";
import type { WalkPlayer } from "@/lib/walk/player";

interface Cfg {
  mode: FrameMode;
  tier: Tier;
  gop: Gop;
  seg: number;
  portrait: boolean;
  metrics: boolean;
  reduced: boolean;
  code: boolean;
  device: string;
  saveData: boolean;
  ladder: boolean;
}

const MANIFESTS = ["/media/walk_p7/pilot/walk-pilot.json", "/media/walk_p7/dev/walk-dev.json"];

function readCfg(): Cfg {
  const q = new URLSearchParams(window.location.search);
  const mode = (["native", "bitmap", "swipe", "dissolve"].includes(q.get("mode") ?? "") ? q.get("mode") : "native") as FrameMode;
  const gopQ = q.get("gop");
  const gop: Gop = gopQ === "g12" || gopQ === "intra" ? gopQ : "g6";
  const tierQ = q.get("tier");
  const probe = probeEnv();
  const tier = chooseTier(tierQ === "720" ? 720 : tierQ === "1080" ? 1080 : null, probe.saveData);
  return {
    mode, tier, gop, seg: 0,
    portrait: q.get("portrait") === "1",
    metrics: q.get("metrics") === "1",
    reduced: q.get("reduced") === "1",
    code: q.get("code") === "1",
    device: q.get("device") ?? "emulation",
    saveData: probe.saveData,
    ladder: q.get("ladder") !== "0",
  };
}

export default function ScrubDev() {
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [manifest, setManifest] = useState<WalkManifest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [segIndex, setSegIndex] = useState(0);
  const [probe, setProbe] = useState<Probe | null>(null);
  const [live, setLive] = useState<{ text: string; m: MetricsState | null }>({ text: "", m: null });
  const [copyText, setCopyText] = useState("");
  const [degraded, setDegraded] = useState<string[]>([]);
  const trackRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<WalkPlayer | null>(null);
  const lastFrame = useRef<number | null>(null);
  const stopFrames = useRef(new Map<number, number>());
  const reverseLog = useRef({ ok: 0, fail: 0 });

  // The app shell clamps html/body to the viewport (base.css: height 100%, overflow hidden). A scroll walk needs the
  // document to scroll, so this page lifts the clamp while mounted and restores it on unmount.
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const prev = { hO: html.style.overflow, hH: html.style.height, bO: body.style.overflow, bH: body.style.height };
    html.style.overflow = "auto";
    html.style.height = "auto";
    body.style.overflow = "auto";
    body.style.height = "auto";
    return () => {
      html.style.overflow = prev.hO; html.style.height = prev.hH;
      body.style.overflow = prev.bO; body.style.height = prev.bH;
    };
  }, []);

  useEffect(() => {
    // master kill-switch (?p7=0, see lib/flags.ts): the dev page shows nothing
    if (new URLSearchParams(window.location.search).get("p7") === "0") { setError("off (p7=0)"); return; }
    const c = readCfg();
    setCfg(c);
    (async () => {
      let m: WalkManifest | null = null;
      let lastErr = "";
      for (const url of MANIFESTS) {
        try { m = await fetchManifest(url); break; } catch (e) { lastErr = e instanceof Error ? e.message : String(e); }
      }
      if (!m) { setError(`no walk manifest found (${lastErr})`); return; }
      const q = new URLSearchParams(window.location.search).get("clip");
      if (q) {
        const i = m.segments.findIndex((s) => s.id === q);
        const idx = i >= 0 ? i : Number.isFinite(Number(q)) ? Number(q) : 0;
        setSegIndex(Math.min(Math.max(0, idx), m.segments.length - 1));
      }
      setManifest(m);
    })();
  }, []);

  const segments: WalkSegment[] = manifest?.segments ?? [];
  const seg = segments[segIndex];
  const hasClip = !!(seg && cfg && pickClip(seg, cfg.tier, cfg.gop));

  // Progress from native scroll (no wheel or touch interception).
  const progress = () => {
    const el = trackRef.current;
    if (!el) return 0;
    const top = el.getBoundingClientRect().top + window.scrollY;
    return progressFromScroll(window.scrollY, top, el.offsetHeight, window.innerHeight);
  };

  // Frame index read from the synthetic clip's code strip (code=1 only). A 100 ms interval reads the picture and the
  // current segment through a ref, so the reader never holds a segment from an earlier render.
  const segRef = useRef<WalkSegment | undefined>(undefined);
  segRef.current = seg;
  useEffect(() => {
    if (!cfg?.code) return;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    // rAF-driven (not a 100 ms timer: timers were observed to run every ~600 ms in headless Chrome, which made the
    // on-screen reading lag the presented frame and let the spec's settle() read a stale value; P7-SF).
    let raf = 0;
    const read = () => {
      raf = requestAnimationFrame(read);
      const v = document.querySelector<HTMLVideoElement>('[data-walk="video"]');
      const lay = segRef.current?.code;
      if (!ctx || !v || !lay || v.readyState < 2 || !v.videoWidth) return;
      // bitmap mode shows the ring frame on the canvas; the hidden video is only the decoder, so read what is on screen
      const shown = document.querySelector<HTMLCanvasElement>('[data-walk="canvas"]');
      const bitmapOn = document.querySelector('[data-walk-mode]')?.getAttribute('data-walk-mode') === 'bitmap' && shown && shown.width > 0;
      const src: CanvasImageSource = bitmapOn ? shown! : v;
      const sw = bitmapOn ? shown!.width : v.videoWidth;
      const sh = bitmapOn ? shown!.height : v.videoHeight;
      if (canvas.width !== sw) { canvas.width = sw; canvas.height = sh; }
      ctx.drawImage(src, 0, 0);
      let n = 0;
      for (let i = 0; i < lay.bits; i++) {
        const x = Math.round(lay.x0 + lay.pitch * i + lay.w / 2);
        const y = Math.round(lay.y0 + lay.h / 2);
        const d = ctx.getImageData(x, y, 1, 1).data;
        if ((d[0]! + d[1]! + d[2]!) / 3 > 128) n |= 1 << i;
      }
      lastFrame.current = n;
      if (frameRef.current) frameRef.current.dataset.frame = String(n);
    };
    raf = requestAnimationFrame(read);
    return () => cancelAnimationFrame(raf);
  }, [cfg?.code]);

  // Metrics overlay refresh (every 500 ms; the text is on screen only).
  useEffect(() => {
    if (!cfg?.metrics) return;
    const id = window.setInterval(() => {
      const p = playerRef.current;
      if (!p || !cfg) return;
      const m = p.snapshot();
      setLive({ text: formatMetrics(m, `${cfg.device} | segment ${seg?.id ?? "-"}`), m });
    }, 500);
    return () => window.clearInterval(id);
  }, [cfg, seg]);

  // Reverse check: a stop revisited must show the same frame (+-1) as on the first visit.
  const onStop = (t: number) => {
    if (!cfg?.code) return;
    window.setTimeout(() => {
      const f = lastFrame.current;
      if (f === null) return;
      const key = Math.round(t * 1000);
      const first = stopFrames.current.get(key);
      if (first === undefined) { stopFrames.current.set(key, f); return; }
      if (Math.abs(first - f) <= 1) reverseLog.current.ok++; else reverseLog.current.fail++;
      playerRef.current?.setReverseResult(`ok ${reverseLog.current.ok} / fail ${reverseLog.current.fail}`);
    }, 400);
  };

  // Test hooks (dev page only): segment switching and the metrics snapshot, for the Playwright spec.
  useEffect(() => {
    const w = window as unknown as { __walkDev?: unknown };
    w.__walkDev = {
      setSegment: (i: number) => setSegIndex(i),
      segmentCount: () => segments.length,
      metrics: () => playerRef.current?.snapshot() ?? null,
      degrade: (to: FrameMode) => playerRef.current?.forceDegrade(to),
    };
    return () => { delete w.__walkDev; };
  }, [segments.length]);

  if (!cfg) return null;

  const stageStyle: CSSProperties =cfg.portrait
    ? { width: "min(100vw, 390px)", height: "100vh", margin: "0 auto" }
    : { width: "100%", height: "100vh" };

  return (
    <main data-testid="p7-scrub" data-mode={cfg.mode} data-tier={cfg.tier} data-gop={cfg.gop} data-portrait={cfg.portrait ? "1" : "0"}
      style={{ background: "#0d0d0c", color: "#e9e6df", fontFamily: "system-ui, sans-serif" }}>
      <div ref={trackRef} data-testid="walk-track" style={{ height: "400vh", position: "relative" }}>
        <div style={{ position: "sticky", top: 0, ...stageStyle, overflow: "hidden" }}>
          {error ? (
            <p style={{ padding: 16 }} data-testid="walk-error">{error}</p>
          ) : !hasClip ? (
            <p style={{ padding: 16 }} data-testid="walk-missing">No {cfg.tier}/{cfg.gop} clip for this segment; dissolve only.</p>
          ) : null}
          {seg && !error ? (
            <ScrubLayer
              segments={segments}
              segmentIndex={segIndex}
              progress={progress}
              mode={cfg.mode}
              tier={cfg.tier}
              gop={cfg.gop}
              active
              probeOverride={cfg.reduced ? { reducedMotion: true } : undefined}
              onProbe={setProbe}
              onStop={onStop}
              onHealth={(m) => setLive((l) => ({ ...l, m }))}
              onDegrade={(d) => setDegraded((x) => [...x, `${d.from}->${d.to}: ${d.reason}`])}
              onError={(e) => setDegraded((x) => [...x, `error: ${e}`])}
              playerRef={playerRef}
              ladder={cfg.ladder}
              className="walk-stage"
            />
          ) : null}
          <div ref={frameRef} data-testid="walk-frame" data-frame="" style={{ position: "absolute", left: 8, bottom: 8, fontSize: 12, opacity: 0.8 }} />
          {cfg.metrics ? (
            <div style={{ position: "absolute", left: 8, top: 8, maxWidth: "min(100%, 460px)", background: "rgba(0,0,0,0.7)", padding: 8, fontSize: 11, zIndex: 2 }}>
              <pre
                data-testid="walk-metrics"
                data-mode={live.m?.mode ?? cfg.mode}
                data-seek-p50={live.m?.seekP50 ?? ""}
                data-seek-p95={live.m?.seekP95 ?? ""}
                data-seek-samples={live.m?.seekSamples ?? 0}
                data-frame-p95={live.m?.frameP95 ?? ""}
                data-decoders={live.m?.decoders ?? 0}
                data-ring={live.m?.ringSize ?? 0}
                data-ring-peak={live.m?.ringPeak ?? 0}
                data-catchup-ms={live.m?.catchUpMs ?? ""}
                data-catchup-lag={live.m?.catchUpLag ?? ""}
                data-degraded={degraded.join(" | ")}
                style={{ whiteSpace: "pre-wrap", margin: 0 }}
              >
                {live.text || `${cfg.device} | loading`}
              </pre>
              <button type="button" onClick={() => setCopyText(live.text)} style={{ marginTop: 4, fontSize: 11 }}>copy numbers (on screen)</button>
              {copyText ? <textarea readOnly value={copyText} rows={6} style={{ width: "100%", marginTop: 4, fontSize: 10 }} /> : null}
            </div>
          ) : null}
        </div>
      </div>
      <p style={{ padding: 12, fontSize: 12, opacity: 0.7 }}>
        P7-D4 dev page. mode {cfg.mode}, tier {cfg.tier}, gop {cfg.gop}, probe {probe ? (probe.rvfc ? "rvfc" : "no-rvfc") : "-"}. Numbers are {cfg.device}.
      </p>
    </main>
  );
}
