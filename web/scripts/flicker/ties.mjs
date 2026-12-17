// Z-fighting survey: viewer.depthTies() (draw-order swap ID test) at every nav node and extra poses, 12 headings x 3 pitches.
// Usage (needs a test-hooks build served): BASE=http://127.0.0.1:4310 OUT=/tmp/fl/ties node scripts/flicker/ties.mjs
// Env: NODES=S1,S2 (subset), POSES='[[x,y,"label"]]', YAWS, PITCHES, MIN (pair pixels to report, default 20)
import { checkpoint, closingOnPurpose, open } from "./lib.mjs";
import fs from "node:fs";
const out = process.env.OUT ?? "/tmp/fl/ties"; fs.mkdirSync(out, { recursive: true });
const MIN = parseInt(process.env.MIN ?? "20", 10);
const { b, p, logs } = await open({ query: process.env.QUERY, fx: process.env.FX ?? "" });
const nodes = await p.evaluate(() => window.__liveWalk.nav.nodes);
const only = process.env.NODES?.split(",");
const pts = [...(process.env.NOEXTRA ? [] : nodes.filter((n) => !only || only.includes(n.id)).map((n) => [n.xy[0], n.xy[1], n.id])), ...JSON.parse(process.env.POSES ?? "[]")];
const yaws = (process.env.YAWS ?? "0,30,60,90,120,150,180,210,240,270,300,330").split(",").map(Number), pitches = (process.env.PITCHES ?? "0,-30,30").split(",").map(Number);
const agg = new Map(), intraAgg = new Map(), cp = checkpoint(out, "ties"); let n = 0; const nViews = pts.length * yaws.length * pitches.length;
for (const [x, y, id] of pts) for (const yaw of yaws) for (const pitch of pitches) {
  const key = `${id}|${yaw}|${pitch}`; n++;
  if (cp.done(key)) continue;
  const r = await p.evaluate(({ x, y, yaw, pitch, PT }) => { const V = window.__liveWalk; V.teleport([x, y], yaw); V.setYaw(yaw, pitch); const r = V.depthTies(1, false, PT); return { ties: r.ties, seen: r.seen, intra: r.intra, intraMeshes: r.intraMeshes, pairs: r.pairs }; }, { x, y, yaw, pitch, PT: !!process.env.PERTRI });
  cp.add({ key, id, x, y, yaw, pitch, ...r });   // on disk at once: a crash loses at most this view, and a rerun continues from here
  if (n % 12 === 0) console.log(`progress ${n}/${nViews} ${new Date().toISOString().slice(11, 19)}`);
}
const rowsAll = cp.rows().map((r) => ({ ...r, all: r.pairs, pairs: r.pairs.filter((q) => q.px >= MIN) }));
for (const { id, x, y, yaw, pitch, ...r } of rowsAll) {
  for (const q of r.intraMeshes) { const e = intraAgg.get(q.mesh) ?? { px: 0, views: 0, maxPx: 0, worst: null }; e.px += q.px; if (q.px >= MIN) e.views++; if (q.px > e.maxPx) { e.maxPx = q.px; e.worst = { id, x, y, yaw, pitch, at: q.at }; } intraAgg.set(q.mesh, e); }
  for (const q of r.all) { const k = q.a + " ~ " + q.b; const e = agg.get(k) ?? { px: 0, seen: 0, views: 0, maxPx: 0, worst: null, tris: null }; e.px += q.px; e.seen += q.seen; if (q.tris) { e.tris ??= {}; const tk = q.tris.join(","); e.tris[tk] = (e.tris[tk] ?? 0) + q.seen; } if (q.px >= MIN) e.views++; if (q.px > e.maxPx) { e.maxPx = q.px; e.worst = { id, x, y, yaw, pitch, at: q.at }; } agg.set(k, e); }
}
const list = [...agg.entries()].map(([k, e]) => ({ pair: k, ...e })).sort((a, b) => b.px - a.px);
const intraList = [...intraAgg.entries()].map(([mesh, e]) => ({ mesh, ...e })).sort((a, b) => b.px - a.px);
const rows = rowsAll.map(({ all, ...r }) => r);
fs.writeFileSync(`${out}/ties.json`, JSON.stringify({ rows, list, intraList, logs: [...new Set(logs)] }, null, 1));
const total = rows.reduce((s, r) => s + r.ties, 0), seen = rows.reduce((s, r) => s + r.seen, 0);
console.log("views", rows.length, "total tie px", total, "visible tie px", seen, "intra-mesh px", rows.reduce((s, r) => s + r.intra, 0), "views with >=" + MIN + "px", rows.filter((r) => r.pairs.length).length);
for (const e of list.slice(0, parseInt(process.env.TOP ?? "40", 10))) console.log(String(e.px).padStart(8), String(e.seen).padStart(8), String(e.views).padStart(4), String(e.maxPx).padStart(6), e.pair, JSON.stringify(e.worst));
console.log("-- intra-mesh (ties inside one mesh)");
for (const e of intraList.slice(0, 25)) console.log(String(e.px).padStart(8), String(e.views).padStart(4), String(e.maxPx).padStart(6), e.mesh, JSON.stringify(e.worst));
closingOnPurpose(); await b.close();
