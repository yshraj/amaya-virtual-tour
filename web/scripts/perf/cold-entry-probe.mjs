// Cold-entry probe: click an entry button in a fresh browser context and record when each stage shows up.
//   AMAYA_BASE=http://127.0.0.1:4190 node scripts/perf/cold-entry-probe.mjs [step|walk3d] [--warm] [--cpu=4] [--mbit=12]
// Serve the export first: PORT=4190 node scripts/serve-static.mjs out-release
import { chromium } from "@playwright/test";
const BASE = process.env.AMAYA_BASE ?? "http://127.0.0.1:4190";
const which = process.argv[2] ?? "step";
const warm = process.argv.includes("--warm");
const net = Number((process.argv.find((a) => a.startsWith("--mbit=")) ?? "--mbit=0").slice(7));   // simulated link speed, Mbit/s (0 = unthrottled)
const cpu = Number((process.argv.find((a) => a.startsWith("--cpu=")) ?? "--cpu=1").slice(6));
const URLQ = "/?tower=A&floor=15&unit=A-1503";
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=metal", "--enable-precise-memory-info"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const logs = [];
page.on("console", (m) => { if (["error", "warning"].includes(m.type())) logs.push(`${m.type()}: ${m.text()}`.slice(0, 200)); });
page.on("pageerror", (e) => logs.push("pageerror: " + e.message));
await page.addInitScript(() => {
  const w = window;
  w.__t = { marks: {}, long: [], frames: [] };
  const mark = (k) => { if (!(k in w.__t.marks)) w.__t.marks[k] = performance.now(); };
  w.__mark = mark;
  addEventListener("pointerdown", () => { w.__t.marks.pointerdown ??= performance.now(); }, true);
  addEventListener("click", () => { w.__t.marks.click ??= performance.now(); }, true);
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) w.__t.long.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: "longtask", buffered: true }); } catch {}
  const look = () => {
    if (!w.__t.marks.click) return;
    if (document.querySelector("[data-testid=live-walk-loading]")) mark("loader");
    if (document.querySelector("[data-testid=live-walk]")) mark("walkLayer");
    const ph = document.querySelector("[data-testid=live-walk]")?.getAttribute("data-phase"); if (ph) mark("phase:" + ph);
    if (document.querySelector("[data-testid=lift]")) mark("lift");
    if (document.querySelector(".lw-stage canvas")) mark("canvas");
    const st = document.querySelector("[data-testid=live-walk-loading]")?.getAttribute("data-stage"); if (st) mark("stage:" + st);
  };
  new MutationObserver(look).observe(document, { subtree: true, childList: true, attributes: true });
  let last = performance.now();
  const tick = (t) => { if (w.__t.marks.click) { w.__t.frames.push(Math.round(t - last)); look(); } last = t; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
});
const res = [];
page.on("request", (r) => { const u = r.url(); if (/live3d|\.glb|\.ktx2|\.mp4/.test(u)) res.push({ t: Date.now(), u: u.replace(BASE, "") }); });
await page.goto(BASE + URLQ, { waitUntil: "load" });
await page.waitForSelector('main.app[data-opening="done"]', { timeout: 60000 });
if (warm) { await page.waitForTimeout(500); }
await page.waitForTimeout(1500);
res.length = 0;
const cdp = await ctx.newCDPSession(page);
if (net > 0) await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 40, downloadThroughput: (net * 1e6) / 8, uploadThroughput: (net * 1e6) / 8 });
if (cpu > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
const btn = which === "step" ? page.locator(".walk-cta-btn") : page.getByTestId("live-walk-enter");
const label = await btn.first().innerText().catch(() => "(missing)");
const t0wall = Date.now();
await btn.first().click();
const shotAt = Number((process.argv.find((a) => a.startsWith("--shot=")) ?? "--shot=0").slice(7));
if (shotAt) { await page.waitForTimeout(shotAt); await page.screenshot({ path: `/tmp/during-${which}-${shotAt}.png` }); }
const deadline = Date.now() + 90000;
let t;
while (Date.now() < deadline) {
  t = await page.evaluate(() => window.__t);
  if (t.marks["phase:live"]) break;
  await page.waitForTimeout(250);
}
t = await page.evaluate(() => window.__t);
const c = t.marks.click ?? 0;
const rel = Object.fromEntries(Object.entries(t.marks).map(([k, v]) => [k, Math.round(v - c)]));
const long = t.long.filter(([s]) => s >= c - 50).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([s, d]) => ({ at: s - Math.round(c), ms: d }));
const worstFrames = [...t.frames].sort((a, b) => b - a).slice(0, 5);
console.log(JSON.stringify({ which, label, warm, cpu, net, marksMsAfterClick: rel, longestTasks: long, worstFrameGapsMs: worstFrames,
  firstRequestsMsAfterClick: res.slice(0, 5).map((r) => [r.t - t0wall, r.u]), requests: res.length, logs: logs.slice(0, 8) }, null, 1));
await page.screenshot({ path: `/tmp/cold-${which}-${warm ? "warm" : "cold"}.png` });
await browser.close();
