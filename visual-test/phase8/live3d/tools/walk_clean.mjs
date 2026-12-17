// Clean recorded walk in real Chrome (headed): every input is one a visitor has: room-button clicks, a real mouse drag to turn, held W and arrow keys, one floor click.
// No teleports, no scripted yaw. Samples the walker at 10 Hz so the clearance / speed / turn analysis can be done afterwards.
import { chromium } from "/Users/yashdarji/finley-re/web/node_modules/playwright-core/index.mjs";
import fs from "node:fs";
const OUT = "/Users/yashdarji/finley-re/visual-test/phase8/live3d/video"; const W = 1440, H = 900;
const b = await chromium.launch({ channel: "chrome", headless: false, args: ["--ignore-gpu-blocklist"] });
const ctx = await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, recordVideo: { dir: OUT, size: { width: W, height: H } } });
const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(String(e))); p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
await p.goto((process.argv[2] ?? "http://127.0.0.1:4173/dev/live3d/?m=v2&t=ktx2&stats=1")); await p.waitForFunction(() => window.__live3d, null, { timeout: 120000 });
const S = []; const t0 = Date.now(); const timer = setInterval(async () => { try { S.push({ t: Date.now() - t0, ...(await p.evaluate(() => window.__live3d.state())) }); } catch {} }, 100);
const idle = async (max = 60000) => { const t = Date.now(); await p.waitForTimeout(500); while (Date.now() - t < max) { if (!(await p.evaluate(() => window.__live3d.state().walking))) return; await p.waitForTimeout(150); } };
const legs = []; const chip = async (id) => { const a = Date.now(); await p.click(`[data-testid=go-${id}]`); await idle(); legs.push({ chip: id, secs: +((Date.now() - a) / 1000).toFixed(1), room: (await p.evaluate(() => window.__live3d.state())).room }); await p.waitForTimeout(900); };
const drag = async (dx, steps = 24) => { await p.mouse.move(W / 2, H / 2); await p.mouse.down(); for (let i = 1; i <= steps; i++) { await p.mouse.move(W / 2 + (dx * i) / steps, H / 2 + (i < steps / 2 ? 6 : 0)); await p.waitForTimeout(16); } await p.mouse.up(); await p.waitForTimeout(500); };
const hold = async (key, ms) => { await p.keyboard.down(key); await p.waitForTimeout(ms); await p.keyboard.up(key); await p.waitForTimeout(350); };
await p.waitForTimeout(2000);
await chip("S1"); await chip("S3");
// free movement in the living room: look right with a mouse drag, walk, turn with the arrow key, walk, then click the floor
await drag(-340); await hold("w", 3000); await hold("ArrowLeft", 1100); await hold("w", 2500); await drag(220); await hold("w", 1800);
await p.mouse.click(W * 0.5, H * 0.86); legs.push({ action: "floor click" }); await idle(20000); await p.waitForTimeout(900);
await chip("S5"); await chip("S10"); await chip("S9"); await chip("S7"); await chip("S8"); await chip("S6");
await drag(260); await hold("w", 2500); await p.waitForTimeout(800);
clearInterval(timer); const stats = await p.evaluate(() => window.__live3d.stats());
const vid = await p.video().path(); await ctx.close(); await b.close();
const fin = OUT + "/walk_clean_v2_1440x900.webm"; fs.renameSync(vid, fin); fs.writeFileSync(OUT + "/walk_clean_v2_1440x900.json", JSON.stringify({ legs, errs, stats, samples: S }));
console.log(JSON.stringify({ fin, legs, errs: errs.slice(0, 3), n: S.length }));
