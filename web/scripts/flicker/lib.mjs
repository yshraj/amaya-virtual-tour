// Shared harness for the walkthrough flicker tests: opens the live apartment, then renders deterministic camera poses and
// measures TEMPORAL POPS: pixels where frame t differs from BOTH t-1 and t+1 while t-1 and t+1 agree with each other.
// Legitimate camera motion changes consecutive frames monotonically (t+1 differs from t-1 as well), a pop does not.
import { chromium } from "@playwright/test";
import fs from "node:fs";
export const W = 720, H = 450, GX = 12, GY = 8;
let closing = false;
/** Call before closing the browser on purpose, so the disconnect watchdog stays quiet. */
export function closingOnPurpose() { closing = true; }
/**
 * Survey checkpoint: one JSON line per finished view in <out>/<name>.jsonl. done(key) tells whether a view is already there, so a rerun after a
 * crash continues where it stopped instead of starting over.
 */
export function checkpoint(out, name) {
  const file = `${out}/${name}.jsonl`, seen = new Map();
  if (fs.existsSync(file)) for (const l of fs.readFileSync(file, "utf8").split("\n")) if (l.trim()) { try { const r = JSON.parse(l); seen.set(r.key, r); } catch { /* a line cut by the crash */ } }
  return { file, rows: () => [...seen.values()], done: (k) => seen.has(k), add: (row) => { seen.set(row.key, row); fs.appendFileSync(file, JSON.stringify(row) + "\n"); } };
}
export async function open({ base = process.env.BASE ?? "http://127.0.0.1:4310", video = null, query = "?tower=A&floor=15&unit=A-1503&walk=live&lift=0", dpr = 1, fx = process.env.FX ?? "" } = {}) {
  const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--ignore-gpu-blocklist"] });
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: dpr, ...(video ? { recordVideo: { dir: video, size: { width: 1440, height: 900 } } } : {}) });
  const p = await ctx.newPage();
  const logs = [];
  p.on("console", m => { if (["error", "warning"].includes(m.type()) || /context lost|CONTEXT_LOST/i.test(m.text())) logs.push(m.type() + ": " + m.text()); });
  p.on("pageerror", e => logs.push("pageerror: " + e.message));
  p.on("response", r => { if (r.status() >= 400) logs.push("HTTP " + r.status() + " " + r.url()); });
  p.on("requestfailed", r => logs.push("REQFAIL " + r.url()));
  // a crashed GPU process or a closed browser must stop a long survey at once (the views done so far are already on disk, see checkpoint())
  const die = (why) => { console.error(`BROWSER LOST: ${why} at ${new Date().toISOString()}`); console.error("last page messages:", logs.slice(-8)); process.exit(3); };
  const close0 = b.close.bind(b); b.close = async () => { closing = true; return close0(); };   // a deliberate close is not a crash
  b.on("disconnected", () => { if (!closing) die("browser disconnected"); });
  p.on("crash", () => die("page crashed"));
  p.on("close", () => { if (!closing) die("page closed"); });
  // the app's store rewrites the address and drops developer flags; ?fx= (viewer bisect flags, read from location.search) is kept on every rewrite
  if (fx) await p.addInitScript((fx) => { for (const k of ["replaceState", "pushState"]) { const f = history[k].bind(history); history[k] = (st, t, url) => { const u = new URL(url ?? location.href, location.href); u.searchParams.set("fx", fx); return f(st, t, u.pathname + u.search + u.hash); }; } }, fx);
  await p.goto(base + "/" + query);
  await p.waitForSelector('main.app[data-opening="done"]', { timeout: 60000 });
  await p.locator(".walk-cta-btn").click();
  await p.waitForSelector("[data-testid=live-walk][data-phase=live]", { timeout: 90000 });
  await p.waitForFunction(() => window.__liveWalk.stats().loadState === "done", null, { timeout: 90000 });
  await p.waitForFunction(() => window.__liveWalk.lightState() === "final", null, { timeout: 60000 }).catch(() => {});
  await p.evaluate(installRecorder, { W, H, GX, GY });
  return { b, ctx, p, logs };
}
function installRecorder({ W, H, GX, GY }) {
  const OFF = []; for (const r of [1, 2, 3]) for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1],[1,-1],[-1,1]]) OFF.push(dy * r * W + dx * r);
  const cv = document.querySelector("canvas");
  const c2 = document.createElement("canvas"); c2.width = W; c2.height = H;
  const x2 = c2.getContext("2d", { willReadFrequently: true }); x2.imageSmoothingQuality = "high";
  const lum = () => { x2.drawImage(cv, 0, 0, W, H); const d = x2.getImageData(0, 0, W, H).data; const L = new Float32Array(W * H); for (let i = 0, j = 0; j < L.length; i += 4, j++) L[j] = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; return { L, d }; };
  const png = (d) => { const t = document.createElement("canvas"); t.width = W; t.height = H; t.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(d), W, H), 0, 0); return t.toDataURL("image/png"); };
  /** run: poseAt(i) -> {x,y,yaw,pitch} or null; action(i) optional; frames N. T = luminance threshold. */
  window.__fl = async function run(o) {
    const T = o.T ?? 10, keep = o.keep ?? 4, N = o.frames;
    const V = window.__liveWalk;
    let f0 = null, f1 = null; // previous two lum frames (with rgb)
    const cell = new Float64Array(GX * GY), brightT = [], popsPer = [], events = [], meanL = [];
    let frame = 0;
    const px = new Uint32Array(W * H); // pixels that popped at least once
    return await new Promise((resolve) => {
      const step = () => {
        const cur = lum();
        // evaluate frame t = f1 using f0 (t-1) and cur (t+1)
        if (f0 && f1) {
          let n = 0; const loc = new Float64Array(GX * GY);
          const A = f0.L, B = f1.L, C = cur.L;
          for (let i = 0; i < B.length; i++) {
            const d1 = Math.abs(B[i] - A[i]), d2 = Math.abs(B[i] - C[i]);
            if (d1 > T && d2 > T && Math.abs(C[i] - A[i]) < Math.min(d1, d2) * 0.5) {
            const x0 = i % W, y0 = (i / W) | 0; let near = false; if (o.noNear) { near = false; } else
            if (x0 > 3 && x0 < W - 4 && y0 > 3 && y0 < H - 4) for (const o2 of OFF) { if (Math.abs(B[i] - A[i + o2]) <= T || Math.abs(B[i] - C[i + o2]) <= T) { near = true; break; } } else near = true;
            if (near) continue; n++; const x = i % W, y = (i / W) | 0; loc[((y * GY / H) | 0) * GX + ((x * GX / W) | 0)]++; px[i]++; }
          }
          popsPer.push(n);
          for (let k = 0; k < cell.length; k++) cell[k] += loc[k];
          if (n > (o.eventMin ?? 150)) events.push({ i: frame - 1, n, loc: Array.from(loc), A: f0.d.slice(), B: f1.d.slice(), C: cur.d.slice() });
          if (events.length > 40) { events.sort((a, b) => b.n - a.n); events.length = keep * 2; }
        }
        let s = 0; for (let i = 0; i < cur.L.length; i += 7) s += cur.L[i]; meanL.push(s / (cur.L.length / 7));
        f0 = f1; f1 = cur;
        if (frame >= N) {
          events.sort((a, b) => b.n - a.n);
          const attrib = {};
          if (o.attrib && events.length) {
            for (const e of events.slice(0, o.attrib)) {
              const Lf = (d, i) => 0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2];
              const pts = [];
              for (let i = 0; i < W * H; i++) { const a = Lf(e.A, i), b = Lf(e.B, i), c = Lf(e.C, i); if (Math.abs(b - a) > T && Math.abs(b - c) > T && Math.abs(c - a) < Math.min(Math.abs(b - a), Math.abs(b - c)) * 0.5) pts.push(i); }
              const pz = o.poseAt(e.i); V.teleport([pz.x, pz.y], pz.yaw); if (pz.pitch !== undefined) V.setYaw(pz.yaw, pz.pitch);
              const stp = Math.max(1, Math.floor(pts.length / 300));
              for (let k = 0; k < pts.length; k += stp) { const i = pts[k]; const r = V.pick(((i % W) + 0.5) / W, (((i / W) | 0) + 0.5) / H); const key = r ? r.mesh + " / " + r.mat : "none"; attrib[key] = (attrib[key] ?? 0) + 1; }
            }
          }
          const top = events.slice(0, keep).map(e => ({ i: e.i, n: e.n, loc: e.loc, img: [png(e.A), png(e.B), png(e.C)] }));
          const total = popsPer.reduce((a, b) => a + b, 0);
          const stable = []; // pixels that popped >=3 times (persistent flicker sites)
          const px3 = []; for (let i = 0; i < px.length; i++) if (px[i] >= 3) px3.push(i);
          const g = new Float64Array(GX * GY); for (const i of px3) { const x = i % W, y = (i / W) | 0; g[((y * GY / H) | 0) * GX + ((x * GX / W) | 0)]++; }
          return resolve({ attrib, frames: popsPer.length, total, perFrameMean: total / Math.max(1, popsPer.length), p99: [...popsPer].sort((a, b) => a - b)[Math.floor(popsPer.length * 0.99)] ?? 0, max: Math.max(0, ...popsPer), popsPer, cell: Array.from(cell), repeatCell: Array.from(g), repeatPixels: px3.length, meanL, top, final: png(cur.d) });
        }
        if (o.action) o.action(frame, V);
        const pz = o.poseAt ? o.poseAt(frame) : null;
        if (pz) { V.teleport([pz.x, pz.y], pz.yaw); if (pz.pitch !== undefined) V.setYaw(pz.yaw, pz.pitch); }
        frame++;
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  };
}
export async function run(p, spec) {
  // spec functions are serialised: poseAt / action as source strings
  return await p.evaluate(({ spec }) => { const o = { ...spec }; if (spec.poseSrc) o.poseAt = new Function("i", "return (" + spec.poseSrc + ")(i)"); if (spec.actionSrc) o.action = new Function("i", "V", "return (" + spec.actionSrc + ")(i,V)"); return window.__fl(o); }, { spec });
}
export function saveEvents(res, dir, tag) {
  fs.mkdirSync(dir, { recursive: true });
  res.top.forEach((e, k) => e.img.forEach((u, j) => fs.writeFileSync(`${dir}/${tag}_ev${k}_f${e.i}_${"ABC"[j]}.png`, Buffer.from(u.split(",")[1], "base64"))));
  if (res.final) fs.writeFileSync(`${dir}/${tag}_last.png`, Buffer.from(res.final.split(",")[1], "base64"));
}
