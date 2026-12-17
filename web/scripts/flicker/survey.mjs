// Baseline/after survey: static hold + yaw sweeps (pitch 0, -30, +30) at every nav node. Output: JSON summary + top pop events.
import { open, run, saveEvents } from "./lib.mjs";
import fs from "node:fs";
const out = process.env.OUT ?? "/tmp/fl/survey"; fs.mkdirSync(out, { recursive: true });
const { b, p, logs } = await open();
const nodes = await p.evaluate(() => window.__liveWalk.nav.nodes);
const only = process.env.NODES?.split(",");
const sum = [];
for (const n of nodes) {
  if (only && !only.includes(n.id)) continue;
  const [x, y] = n.xy;
  const sc = [["static", { frames: 90, poseSrc: `(i)=>({x:${x},y:${y},yaw:${(n.id.length * 37) % 360},pitch:0})` }],
    ["sweep_p0", { frames: 2400, poseSrc: `(i)=>({x:${x},y:${y},yaw:i*0.15,pitch:0})` }],
    ["sweep_m30", { frames: 1200, poseSrc: `(i)=>({x:${x},y:${y},yaw:i*0.3,pitch:-30})` }],
    ["sweep_p30", { frames: 1200, poseSrc: `(i)=>({x:${x},y:${y},yaw:i*0.3,pitch:30})` }]];
  for (const [name, spec] of sc) {
    const r = await run(p, { ...spec, keep: 3 });
    saveEvents(r, `${out}/${n.id}`, name);
    const { popsPer, meanL, top, final, ...rest } = r;
    // brightness steps: frame-to-frame mean luminance jumps
    let maxStep = 0; for (let i = 1; i < meanL.length; i++) maxStep = Math.max(maxStep, Math.abs(meanL[i] - meanL[i - 1]));
    sum.push({ node: n.id, name, ...rest, maxMeanLStep: maxStep, topFrames: top.map(t => ({ i: t.i, n: t.n })) });
    console.log(n.id, name, "mean", r.perFrameMean.toFixed(1), "p99", r.p99, "max", r.max, "repeatPx", r.repeatPixels, "maxLstep", maxStep.toFixed(2));
  }
}
fs.writeFileSync(`${out}/summary.json`, JSON.stringify({ sum, logs: [...new Set(logs)] }, null, 1));
await b.close();
