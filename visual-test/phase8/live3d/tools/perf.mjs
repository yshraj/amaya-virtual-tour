// Performance matrix in real Chrome (headed, Apple GPU): cold load (cache off), network bytes, then 20 s of continuous auto-walk with fps / frame-time sampling.
import { chromium } from "/Users/yashdarji/finley-re/web/node_modules/playwright-core/index.mjs";
import fs from "node:fs";
const BASE = "http://127.0.0.1:4173/dev/live3d/";
const CFG = [ [1440, 900, "dpr=1&m=v0"], [1440, 900, "dpr=1&m=v1&t=ktx2"], [1440, 900, "dpr=1&m=v2&t=webp"], [1440, 900, "dpr=1&m=v2&t=ktx2"], [1440, 900, "dpr=1.5&m=v2&t=ktx2"], [1366, 768, "dpr=1&m=v0"], [1366, 768, "dpr=1&m=v1&t=ktx2"], [1366, 768, "dpr=1&m=v2&t=webp"], [1366, 768, "dpr=1&m=v2&t=ktx2"], [1366, 768, "dpr=1.5&m=v2&t=ktx2"] ];
const rows = [];
const b = await chromium.launch({ channel: "chrome", headless: false, args: ["--ignore-gpu-blocklist", "--disable-gpu-vsync", "--disable-frame-rate-limit"] });
for (const [W, H, q] of CFG) {
  const ctx = await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2 }); const p = await ctx.newPage();
  const cdp = await ctx.newCDPSession(p); await cdp.send("Network.enable"); await cdp.send("Network.setCacheDisabled", { cacheDisabled: true }); await cdp.send("Performance.enable");
  let bytes = 0; const files = {}; cdp.on("Network.loadingFinished", (e) => { bytes += e.encodedDataLength; }); p.on("response", async (r) => { const u = r.url(); if (/live3d\/(simplex|nav|env|lm|ao|basis)/.test(u)) { try { files[u.split("/").pop()] = (await r.body()).length; } catch {} } });
  const t0 = Date.now(); await p.goto(BASE + "?" + q, { waitUntil: "load" }); await p.waitForFunction(() => window.__live3d, null, { timeout: 120000 }); await p.evaluate(() => window.__live3d.ready); const loadMs = Date.now() - t0;
  await p.waitForTimeout(1200);
  const fps = [], ms = [];
  const run = (async () => { for (const id of ["S1", "S3", "S5", "S10", "S9"]) { await p.evaluate((id) => window.__live3d.walkTo(id), id); const t = Date.now(); while (Date.now() - t < 4500) await p.waitForTimeout(100); } })();
  const t1 = Date.now(); while (Date.now() - t1 < 20000) { const s = await p.evaluate(() => window.__live3d.stats()); fps.push(s.fps); ms.push(s.frameMs); await p.waitForTimeout(250); }
  await run.catch(() => {});
  const st = await p.evaluate(() => ({ ...window.__live3d.stats(), heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(0) : null }));
  const m = Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((x) => [x.name, x.value]));
  const q5 = (a, f) => [...a].sort((x, y) => x - y)[Math.floor(a.length * f)];
  rows.push({ viewport: `${W}x${H}`, q, loadMs, transferMB: +(bytes / 1048576).toFixed(1), files, fps_avg: +(fps.reduce((a, c) => a + c, 0) / fps.length).toFixed(0), fps_p5: +q5(fps, 0.05).toFixed(0), fps_min: +Math.min(...fps).toFixed(0), cpu_ms_p95: +q5(ms, 0.95).toFixed(2), tris: st.triangles, calls: st.calls, textures: st.textures, texMB: st.texMB, compressedMB: st.compressedMB, geometries: st.geometries, heapMB: st.heapMB, jsHeapMB: +((m.JSHeapUsedSize ?? 0) / 1048576).toFixed(0), nodes: m.Nodes });
  console.log(JSON.stringify(rows.at(-1))); await ctx.close();
}
fs.writeFileSync("/Users/yashdarji/finley-re/visual-test/phase8/live3d/video/perf_final.json", JSON.stringify(rows, null, 1)); await b.close();
