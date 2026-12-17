// Flicker survey by micro-jitter (2026-12-15): at every nav node, 12 headings x 3 pitches, the camera is moved by amounts too small to move the picture
// (0.0005 deg turns, 0.1 mm steps). Real content cannot change under such a move; a pixel that does change by more than T levels is a surface whose depth
// ties with another (z-fighting: within one mesh or between meshes) or an unstable shading term. Each flicker cluster is put down to the surface under it (pick).
// Usage (test-hooks build served): BASE=http://127.0.0.1:4310 OUT=/tmp/fl/micro [FX=...] [NODES=S1,S9] node scripts/flicker/micro.mjs
import { checkpoint, closingOnPurpose, open } from "./lib.mjs";
import fs from "node:fs";
const out = process.env.OUT ?? "/tmp/fl/micro"; fs.mkdirSync(out, { recursive: true });
const T = parseInt(process.env.T ?? "6", 10);
const { b, p, logs } = await open({ fx: process.env.FX ?? "" });
const nodes = await p.evaluate(() => window.__liveWalk.nav.nodes);
const only = process.env.NODES?.split(",");
const pts = [...nodes.filter((n) => !only || only.includes(n.id)).map((n) => [n.xy[0], n.xy[1], n.id]), ...JSON.parse(process.env.POSES ?? "[]")];
const yaws = (process.env.YAWS ?? "0,30,60,90,120,150,180,210,240,270,300,330").split(",").map(Number), pitches = (process.env.PITCHES ?? "0,-30,30").split(",").map(Number);
const cp = checkpoint(out, "micro"), agg = new Map(); let n = 0;
const total = pts.length * yaws.length * pitches.length;
for (const [x, y, id] of pts) for (const yaw of yaws) for (const pitch of pitches) {
  const key = `${id}|${yaw}|${pitch}`; n++;
  if (cp.done(key)) continue;
  const r = await p.evaluate(async ({ x, y, yaw, pitch, T, img }) => {
    const V = window.__liveWalk, cv = document.querySelector("canvas"), W = cv.width, H = cv.height;
    const c2 = document.createElement("canvas"); c2.width = W; c2.height = H; const g = c2.getContext("2d", { willReadFrequently: true });
    const raf = () => new Promise((r) => requestAnimationFrame(r));
    const shot = async (dx, dy, dyaw) => { V.teleport([x + dx, y + dy], yaw + dyaw); V.setYaw(yaw + dyaw, pitch); await raf(); await raf(); g.drawImage(cv, 0, 0); return g.getImageData(0, 0, W, H).data; };
    // a teleport starts the 0.6 s reflection dissolve to the nearest probe (viewer.ts updateProbes): measure only once it has settled
    V.teleport([x, y], yaw); V.setYaw(yaw, pitch); await raf(); await raf(); for (let k = 0; k < 120 && V.probeDebug().b1 >= 0; k++) await raf();
    const base = await shot(0, 0, 0), cnt = new Uint8Array(W * H);
    for (const [dx, dy, dyaw] of [[0, 0, 0.0005], [0, 0, -0.0005], [0.0001, 0, 0], [0, 0.0001, 0], [-0.0001, 0.0001, 0.0003], [0.0001, -0.0001, -0.0003]]) {
      const d = await shot(dx, dy, dyaw);
      for (let i = 0; i < W * H; i++) { const j = i * 4; if (Math.max(Math.abs(d[j] - base[j]), Math.abs(d[j + 1] - base[j + 1]), Math.abs(d[j + 2] - base[j + 2])) > T) cnt[i]++; }
    }
    V.teleport([x, y], yaw); V.setYaw(yaw, pitch);
    // edge or interior: a flicker pixel next to a step in the still picture (> 12 levels to a neighbour within 1 px) is a silhouette or crease whose
    // coverage changes by a sample (anti-aliasing); one inside a smooth area cannot be explained that way (z-fighting, unstable shading)
    const lum = (i) => 0.2126 * base[i * 4] + 0.7152 * base[i * 4 + 1] + 0.0722 * base[i * 4 + 2];
    const edge = (i) => { const x0 = i % W, y0 = (i / W) | 0, l = lum(i); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x0 + dx, yy = y0 + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; if (Math.abs(lum(yy * W + xx) - l) > 12) return true; } return false; };
    // clusters on a 24 px grid: count, and the surface under the cell's first flicker pixel
    const G = 24, cells = new Map(); let px = 0, inner = 0;
    for (let i = 0; i < W * H; i++) if (cnt[i]) { px++; const ins = !edge(i); if (ins) inner++; const k = ((i / W / G) | 0) * 1000 + (((i % W) / G) | 0); const e = cells.get(k); if (e) { e.n++; e.inner += ins ? 1 : 0; } else cells.set(k, { n: 1, inner: ins ? 1 : 0, i }); }
    const hits = {};
    for (const e of cells.values()) { if (e.n < 3) continue; const q = V.pick(((e.i % W) + 0.5) / W, (((e.i / W) | 0) + 0.5) / H); const key = q ? `${q.mesh}|${q.mat}` : "none"; const h = hits[key] ?? (hits[key] = { px: 0, inner: 0, at: [(e.i % W) / W, ((e.i / W) | 0) / H], p: q?.p ?? null }); h.px += e.n; h.inner += e.inner; }
    let image = null;
    if (img && px) { const o = new Uint8ClampedArray(base); for (let i = 0; i < W * H; i++) if (cnt[i]) { const ins = !edge(i); o[i * 4] = 255; o[i * 4 + 1] = ins ? 255 : 0; o[i * 4 + 2] = ins ? 0 : 255; }   /* magenta: edge, yellow: interior */ const t = document.createElement("canvas"); t.width = W; t.height = H; t.getContext("2d").putImageData(new ImageData(o, W, H), 0, 0); image = t.toDataURL("image/png"); }
    return { px, inner, hits, image };
  }, { x, y, yaw, pitch, T, img: !!process.env.IMG });
  if (r.image) fs.writeFileSync(`${out}/${id}_${yaw}_${pitch}.png`, Buffer.from(r.image.split(",")[1], "base64"));
  cp.add({ key, id, x, y, yaw, pitch, px: r.px, inner: r.inner, hits: r.hits });
  if (n % 12 === 0) console.log(`progress ${n}/${total} ${new Date().toISOString().slice(11, 19)}`);
}
const rows = cp.rows();
for (const { id, x, y, yaw, pitch, hits } of rows) for (const [k, h] of Object.entries(hits)) { const e = agg.get(k) ?? { px: 0, inner: 0, views: 0, maxPx: 0, maxInner: 0, worst: null }; e.px += h.px; e.inner += h.inner ?? 0; if ((h.inner ?? 0) > e.maxInner) { e.maxInner = h.inner; e.worstInner = { id, x, y, yaw, pitch, at: h.at, p: h.p }; } e.views++; if (h.px > e.maxPx) { e.maxPx = h.px; e.worst = { id, x, y, yaw, pitch, at: h.at, p: h.p }; } agg.set(k, e); }
const list = [...agg.entries()].map(([k, e]) => ({ surface: k, ...e })).sort((a, b) => b.px - a.px);
fs.writeFileSync(`${out}/micro.json`, JSON.stringify({ rows, list, logs: [...new Set(logs)] }, null, 1));
console.log("views", rows.length, "flicker px", rows.reduce((s, r) => s + r.px, 0), "interior px", rows.reduce((s, r) => s + (r.inner ?? 0), 0), "views with >=50 px", rows.filter((r) => r.px >= 50).length, "max", Math.max(...rows.map((r) => r.px)));
console.log("     px  interior views maxPx maxInterior surface  worst-interior-view");
for (const e of list.slice(0, parseInt(process.env.TOP ?? "30", 10))) console.log(String(e.px).padStart(8), String(e.inner).padStart(8), String(e.views).padStart(4), String(e.maxPx).padStart(6), String(e.maxInner).padStart(6), e.surface, JSON.stringify(e.worstInner ?? e.worst));
closingOnPurpose(); await b.close();
