// Held-key collision test in the real browser: from clear spots, face a wall / glazing / furniture and hold W for 5 s. The walker must stop short of it.
import { chromium } from "/Users/yashdarji/finley-re/web/node_modules/playwright-core/index.mjs";
import fs from "node:fs";
const b = await chromium.launch({ channel: "chrome", headless: false, args: ["--ignore-gpu-blocklist"] });
const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
await p.goto((process.argv[2] ?? "http://127.0.0.1:4173/dev/live3d/?m=v2&t=ktx2")); await p.waitForFunction(() => window.__live3d, null, { timeout: 120000 });
const nav = JSON.parse(fs.readFileSync("/Users/yashdarji/finley-re/web/public/live3d/nav.json", "utf8"));
const dist = (h, px, py) => { let best = 1e9, inside = true; for (let i = 0; i < h.length; i++) { const a = h[i], c = h[(i + 1) % h.length], ex = c[0] - a[0], ey = c[1] - a[1]; if (ex * (py - a[1]) - ey * (px - a[0]) < 0) inside = false; const t = Math.max(0, Math.min(1, ((px - a[0]) * ex + (py - a[1]) * ey) / (ex * ex + ey * ey || 1))); best = Math.min(best, Math.hypot(px - (a[0] + t * ex), py - (a[1] + t * ey))); } return inside ? -best : best; };
const clear = (x, y) => Math.min(...nav.obstacles.map((o) => dist(o.hull, x, y)));
const tests = [["S4", "east (living glazing)", 90], ["S4", "west (dining wall side)", 270], ["S9", "south (bedroom 1 window wall)", 180], ["S9", "north (toward the bedroom 1 door)", 0], ["S10", "north (bedroom 3 wall)", 0], ["S10", "west (bedroom 3 wardrobe)", 270], ["S7", "west (bedroom 2 wall)", 270], ["S7", "east (bedroom 2 / bay wall)", 90], ["S5", "north (kitchen units)", 0], ["S8", "west (toilet 2 wall)", 270], ["S0", "east (court wall)", 90], ["S6", "east (balcony rail)", 90]];
const rows = [];
for (const [id, label, compass] of tests) {
  const r = await p.evaluate(([id, compass]) => { const v = window.__live3d; const n = v.nav.nodes.find((q) => q.id === id); v.teleport(n.xy, -compass); return v.state(); }, [id, compass]);
  await p.waitForTimeout(250); const before = await p.evaluate(() => window.__live3d.state());
  await p.keyboard.down("w"); await p.keyboard.down("Shift"); await p.waitForTimeout(5000); await p.keyboard.up("Shift"); await p.keyboard.up("w"); await p.waitForTimeout(300);
  const a = await p.evaluate(() => window.__live3d.state());
  rows.push({ from: id, push: label, moved_m: +Math.hypot(a.x - before.x, a.y - before.y).toFixed(2), final_clearance_m: +clear(a.x, a.y).toFixed(3), still_in: a.room, blocked_frames: a.blocked, stopped_by: nav.obstacles.map((o) => [o.n, dist(o.hull, a.x, a.y)]).sort((m, n) => m[1] - n[1])[0][0] });
}
console.log(JSON.stringify(rows, null, 1)); fs.writeFileSync("/Users/yashdarji/finley-re/visual-test/phase8/live3d/video/collide_v2.json", JSON.stringify(rows, null, 1)); await b.close();
