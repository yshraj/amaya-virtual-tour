// Production-build check: KTX2 transcoder + model load from the static export, console errors, compressed texture bytes, a screenshot.
import { chromium } from "/Users/yashdarji/finley-re/web/node_modules/playwright-core/index.mjs";
const URL = process.argv[2] ?? "http://127.0.0.1:4173/dev/live3d/?m=v1&t=ktx2";
const b = await chromium.launch({ channel: "chrome", headless: false, args: ["--ignore-gpu-blocklist"] });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } }); const p = await ctx.newPage();
const errs = [], reqs = []; p.on("console", (m) => { if (["error", "warning"].includes(m.type())) errs.push(m.type() + ": " + m.text().slice(0, 200)); }); p.on("pageerror", (e) => errs.push("pageerror: " + e.message.slice(0, 200)));
p.on("response", (r) => { const u = r.url(); if (/basis|\.ktx2|\.glb/.test(u)) reqs.push(r.status() + " " + u.split("/").slice(-2).join("/")); });
await p.goto(URL); await p.waitForFunction(() => window.__live3d, null, { timeout: 120000 }); await p.waitForTimeout(1500);
const st = await p.evaluate(() => window.__live3d.stats()); await p.screenshot({ path: "shots/prod_ktx2.png" });
console.log(JSON.stringify({ url: URL, stats: st, requests: reqs, consoleIssues: errs }, null, 1)); await b.close();
