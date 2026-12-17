// Full walkthrough recording (2026-12-15): a visitor's route through the whole home with real walking (walkTo through the doors), door use, slow look-arounds
// in every room and the balcony, recorded as video. Each frame is also checked for temporal pops (lib.mjs __fl): a pixel that changes in one frame and
// changes back in the next, which is what flicker looks like. Usage (test-hooks build served):
//   BASE=http://127.0.0.1:4310 OUT=/tmp/fl/walk-after [FX=notrim] node scripts/flicker/walkvideo.mjs
import { closingOnPurpose, open, run, saveEvents } from "./lib.mjs";
import fs from "node:fs";
const out = process.env.OUT ?? "/tmp/fl/walk"; fs.mkdirSync(out, { recursive: true });
const { b, ctx, p, logs } = await open({ video: out, fx: process.env.FX ?? "" });
const route = ["S1", "S3", "S4", "S6", "S4", "S5", "S10", "S5", "S3", "S1", "S9", "S1", "S7", "S8", "S7", "S1", "S0"];
const nodes = await p.evaluate(() => window.__liveWalk.nav.nodes);
const at = Object.fromEntries(nodes.map((n) => [n.id, n.xy]));
const rows = [];
const t0 = Date.now();
for (const id of route) {
  // walk there: the camera moves as a visitor's does (path following, door opening on the way)
  const ok = await p.evaluate((id) => window.__liveWalk.walkTo(id), id);
  const walk = await run(p, { frames: 360, keep: 2, eventMin: 300, actionSrc: "(i,V)=>{}" });
  const st = await p.evaluate(() => window.__liveWalk.state());
  // a slow look round at the arrival point: full turn, eye level, then a sweep up to the ceiling and down to the floor
  const [x, y] = [st.x, st.y], y0 = st.yawDeg;
  const look = await run(p, { frames: 300, keep: 2, eventMin: 300, poseSrc: `(i)=>({x:${x},y:${y},yaw:${y0}+i*1.2,pitch:i<150?0:(i<225?(i-150)*0.4:30-(i-225)*0.8)})` });
  const row = { id, ok, room: st.room, walk: { mean: +walk.perFrameMean.toFixed(1), p99: walk.p99, max: walk.max }, look: { mean: +look.perFrameMean.toFixed(1), p99: look.p99, max: look.max } };
  rows.push(row); console.log(JSON.stringify(row));
  saveEvents(walk, `${out}/events`, `${id}_walk`); saveEvents(look, `${out}/events`, `${id}_look`);
  fs.writeFileSync(`${out}/walk.json`, JSON.stringify({ rows, logs: [...new Set(logs)] }, null, 1));   // after every room: a crash keeps what was done
}
// a door: open and close the Bedroom 1 door from the vestibule while looking at it
await p.evaluate((xy) => { const V = window.__liveWalk; V.teleport(xy, 0); }, at.S1);
const doorRun = await run(p, { frames: 240, keep: 2, eventMin: 300, actionSrc: "(i,V)=>{ if (i===10||i===130) { const d = V.doorStates().find((q)=>/bed1/.test(q.id)); if (d) V.toggleDoor(d.id); } }" });
rows.push({ id: "door_bed1", door: { mean: +doorRun.perFrameMean.toFixed(1), p99: doorRun.p99, max: doorRun.max } });
const st = await p.evaluate(() => window.__liveWalk.stats());
fs.writeFileSync(`${out}/walk.json`, JSON.stringify({ rows, perf: { fps: st.fps, frameMs: st.frameMs, calls: st.calls, triangles: st.triangles }, minutes: (Date.now() - t0) / 60000, logs: [...new Set(logs)] }, null, 1));
console.log("door", JSON.stringify(rows.at(-1)), "perf", st.fps.toFixed(1), "fps", st.calls, "calls");
console.log("page messages:", [...new Set(logs)].filter((l) => !/\/media\/|\/renders\/|Failed to load resource/.test(l)));
closingOnPurpose(); await ctx.close(); await b.close();
