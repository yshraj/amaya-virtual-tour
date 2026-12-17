// P7-B3 evidence: screenshots of the selection highlight v2 (flag p7hl) against the legacy path, plus hover-sweep counters.
// Usage: node visual-test/phase7/highlight/shots.mjs <baseUrl> <outDir>
// Local only: talks to the local static server (127.0.0.1). No network beyond it. Labels: desktop = 1440x900, phone = Pixel 7 emulation.
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const WEB = "/Users/yashdarji/finley-re/work/p7-b3/web";
const require = createRequire(path.join(WEB, "package.json"));
const { chromium, devices } = require("@playwright/test");

const base = process.argv[2] ?? "http://127.0.0.1:4197";
const outDir = process.argv[3] ?? "/Users/yashdarji/finley-re/docs/amaya-exec-p7/B3";
fs.mkdirSync(outDir, { recursive: true });

const STATES = [
  { name: "tower-hover", q: "p7hl=1", act: { tower: "A" }, hover: true },
  { name: "tower-selected", q: "p7hl=1&tower=B" },
  { name: "floor-selected", q: "p7hl=1&tower=B&floor=12" },
  { name: "home-hover", q: "p7hl=1&tower=B&floor=12", act: { homes: ["B-1202", "B-1203", "B-1204", "B-1201"] }, hover: true },
  { name: "home-selected", q: "p7hl=1&tower=B&floor=12&unit=B-1201" },
  { name: "excluded-floor-18", q: "p7hl=1&tower=A&floor=18" },
];
const LEGACY = [{ name: "home-selected-LEGACY", q: "tower=B&floor=12&unit=B-1201" }];
const KILL = [{ name: "home-selected-p7-0", q: "p7hl=1&p7=0&tower=B&floor=12&unit=B-1201" }];
const VIEWPORTS = [
  { tag: "desktop", opts: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 } },
  { tag: "phone-emu", opts: { ...devices["Pixel 7"] } },
];

const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=metal", "--enable-precise-memory-info"] });
const report = [];
for (const vp of VIEWPORTS) {
  const ctx = await browser.newContext(vp.opts);
  const page = await ctx.newPage();
  // count putImageData calls (the legacy path rebuilds with it; the WebGL path must not)
  await page.addInitScript(() => {
    const w = window; w.__putCount = 0;
    const orig = CanvasRenderingContext2D.prototype.putImageData;
    CanvasRenderingContext2D.prototype.putImageData = function (...a) { w.__putCount++; return orig.apply(this, a); };
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  for (const st of [...STATES, ...LEGACY, ...KILL]) {
    await page.goto(`${base}/?${st.q}`);
    await page.waitForSelector('[data-testid="still"][data-ready="1"]', { timeout: 60_000 });
    await page.waitForTimeout(1200);
    let hoverOk = null;
    if (st.act && st.hover) {
      const cands = st.act.homes ?? [st.act.home];
      for (const h of cands) {
        const pt = await page.evaluate((w) => (window.__amayaStill ? window.__amayaStill.pointFor(w) : null), { home: h });
        if (pt) { await page.mouse.move(pt.x, pt.y); await page.waitForTimeout(700); hoverOk = h; break; }
      }
    }
    const info = await page.evaluate(() => ({ gl: !!document.querySelector("canvas.still-hl"), stats: window.__p7hlStats ?? null }));
    const file = path.join(outDir, `${vp.tag}_${st.name}.jpg`);
    await page.screenshot({ path: file, type: "jpeg", quality: 78 });
    report.push({ viewport: vp.tag, state: st.name, glCanvas: info.gl, stats: info.stats, file, hoverHome: hoverOk });
  }
  // hover sweep over tower B (desktop only): count putImageData and time the style updates
  if (vp.tag === "desktop") {
    await page.goto(`${base}/?p7hl=1&tower=B`);
    await page.waitForSelector('[data-testid="still"][data-ready="1"]', { timeout: 60_000 });
    await page.waitForTimeout(1000);
    const before = await page.evaluate(() => ({ put: window.__putCount, st: window.__p7hlStats?.updates ?? 0 }));
    const homes = ["B-1201", "B-1202", "B-1203", "B-1204", "B-1205", "B-1206", "B-1207", "B-1208"];
    for (const h of homes) {
      const pt = await page.evaluate((w) => (window.__amayaStill ? window.__amayaStill.pointFor(w) : null), { home: h });
      if (pt) { await page.mouse.move(pt.x, pt.y); await page.waitForTimeout(120); }
    }
    for (let i = 0; i < 6; i++) { await page.mouse.move(300 + i * 60, 400); await page.waitForTimeout(60); }
    const after = await page.evaluate(() => ({ put: window.__putCount, st: window.__p7hlStats ?? null }));
    report.push({ viewport: vp.tag, sweep: true, putImageDataDuringSweep: after.put - before.put, styleUpdatesDuringSweep: (after.st?.updates ?? 0) - before.st, stats: after.st });
  }
  report.push({ viewport: vp.tag, pageErrors: errors });
  await ctx.close();
}
// close crop at DPR 2 (desktop): selected home, legacy vs p7hl
{
  const c2 = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const p2 = await c2.newPage();
  for (const st of [{ name: "crop-selected-p7hl", q: "p7hl=1&tower=B&floor=12&unit=B-1201" }, { name: "crop-selected-LEGACY", q: "tower=B&floor=12&unit=B-1201" }]) {
    await p2.goto(`${base}/?${st.q}`);
    await p2.waitForSelector('[data-testid="still"][data-ready="1"]', { timeout: 60_000 });
    await p2.waitForTimeout(1500);
    const pt = await p2.evaluate(() => (window.__amayaStill ? window.__amayaStill.pointFor({ home: "B-1201" }) : null));
    const clip = pt ? { x: Math.max(0, pt.x - 200), y: Math.max(0, pt.y - 140), width: 400, height: 280 } : undefined;
    const file = path.join(outDir, `dpr2_${st.name}.jpg`);
    await p2.screenshot({ path: file, type: "jpeg", quality: 85, clip });
    report.push({ viewport: "desktop-dpr2", state: st.name, file, clipCssPx: clip ?? "full page (home not found)" });
  }
  await c2.close();
}
await browser.close();
fs.writeFileSync(path.join(outDir, "shots-report.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
