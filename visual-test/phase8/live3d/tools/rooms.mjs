// Capture the live 3D view at every route node, looking where the panorama stills look (walk-simplex.json look_lon; compass = 90 + lon).
import { chromium } from "/Users/yashdarji/finley-re/web/node_modules/playwright-core/index.mjs";
import fs from "node:fs";
const OUT = process.argv[2] ?? "/Users/yashdarji/finley-re/visual-test/phase8/live3d/shots/rooms"; fs.mkdirSync(OUT, { recursive: true });
const URL = process.argv[3] ?? "http://127.0.0.1:3100/dev/live3d/?stats=1";
const LOOK = { S0: -90, S1: 1.4, S3: 121.1, S4: -170, S5: 5.2, S10: -138.5, S9: -152.5, S7: 15.3, S8: -155, S6: -90 };
const b = await chromium.launch({ channel: "chrome", headless: false, args: ["--ignore-gpu-blocklist"] });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }); const p = await ctx.newPage();
await p.goto(URL); await p.waitForFunction(() => window.__live3d, null, { timeout: 120000 }); await p.evaluate(() => window.__live3d.ready); await p.waitForTimeout(500);
for (const [id, lon] of Object.entries(LOOK)) {
  await p.evaluate(([id, lon]) => { const v = window.__live3d; const n = v.nav.nodes.find((q) => q.id === id); v.teleport(n.xy, -(90 + lon)); }, [id, lon]);
  await p.waitForTimeout(700); await p.screenshot({ path: `${OUT}/live_${id}.png` });
}
console.log("done", Object.keys(LOOK).length); await b.close();
