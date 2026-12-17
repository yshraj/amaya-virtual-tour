// G1 (2026-12-10): run the project's own validatePose (web/src/lib/live3d/chipPoses.ts) against a STAGED nav.json, with the proposed door defs patched into a scratch copy of doors.ts.
// No web/ file is touched: the three modules (collision, doors, chipPoses) are transpiled with the repo's typescript into a scratch dir.
// Usage: node g1_validate_poses.mjs <nav.json> <scratchdir> [out.json]
import fs from "node:fs"; import path from "node:path"; import { createRequire } from "node:module";
const WEB = "/Users/yashdarji/finley-re/web"; const require = createRequire(WEB + "/package.json"); const ts = require("typescript");
const [navPath, scratch, outPath] = process.argv.slice(2); fs.mkdirSync(scratch, { recursive: true });
for (const f of ["collision", "doors", "chipPoses"]) {
  let src = fs.readFileSync(`${WEB}/src/lib/live3d/${f}.ts`, "utf8");
  if (f === "doors") {   // proposed door defs (staging/APP_DATA_DELTAS.md section 1)
    src = src.replace(/\{ id: "door_entry"[^\n]*\n/, '{ id: "door_entry", label: "Main door", hinge: [-2.70, 4.88], len: 1.13, t: 0.06, open: 90, mat: "walnut_vx", sides: [[-3.3, 4.3], [-2.0, 4.1]], room: "S1" },\n')
               .replace(/\{ id: "door_bed2"[^\n]*\n/, '{ id: "door_bed2", label: "Bedroom 2 door", hinge: [-2.70, 3.58], len: 0.88, t: 0.045, open: -90, mat: "oak_vy", sides: [[-2.0, 3.13], [-3.3, 3.13]], room: "S7" },\n');
    if (!src.includes("hinge: [-2.70, 3.58]") || !src.includes("open: 90, mat: \"walnut_vx\"")) throw new Error("door patch failed");
  }
  let js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  js = js.replace(/from "\.\/(collision|doors|chipPoses)"/g, 'from "./$1.mjs"');
  fs.writeFileSync(path.join(scratch, f + ".mjs"), js);
}
const CP = await import(path.join(scratch, "chipPoses.mjs")); const COL = await import(path.join(scratch, "collision.mjs"));
const nav = JSON.parse(fs.readFileSync(navPath, "utf8")); const w = COL.buildWorld(nav);
const node = (id) => nav.nodes.find((n) => n.id === id).xy;
const res = { existing: {}, proposed: {}, scans: {} };
for (const p of Object.values(CP.CHIP_POSES)) { const c = CP.validatePose(nav, p, undefined, w); res.existing[p.node] = { ok: c.ok, issues: c.issues, waived: c.waived.length, m: Object.fromEntries(Object.entries(c.metrics).map(([k, v]) => [k, +(+v).toFixed(2)])) }; }
const P = (node_, label, x, y, yaw, rooms, waive, pitch) => ({ node: node_, label, x, y, yaw, pitch, rooms, waive, note: "" });
const PROPOSED = [
  P("S0", "Arrival court (B2 proposal)", -4.6, 7.6, -150, ["arrival-court"]),
  P("S1", "Vestibule (B2 proposal, tall waived to 0.65)", -1.2, 3.7, -90, ["vestibule"], [{ rule: "tall", min: 0.65, why: "shoe cabinet / console" }]),
  P("S1", "Vestibule (G1 proposal: stand on the sheet's vestibule centre, face east)", -1.2, 3.7, -90, ["vestibule"]),
];
for (const p of PROPOSED) { const c = CP.validatePose(nav, p, undefined, w); (res.proposed[p.node + ":" + p.label] = { ok: c.ok, issues: c.issues, waived: c.waived, m: Object.fromEntries(Object.entries(c.metrics).map(([k, v]) => [k, +(+v).toFixed(2)])) }); }
// yaw scans for the four chips left unchanged (S0, S1, S7, S8) at the node position: every 15 degrees, issues listed
const ROOMS = { S0: ["arrival-court"], S1: ["vestibule"], S7: ["bedroom-2"], S8: ["toilet-2"] };
for (const id of Object.keys(ROOMS)) {
  const [x, y] = node(id); res.scans[id] = { xy: [x, y], yaws: [] };
  for (let yaw = -180; yaw < 180; yaw += 15) { const c = CP.validatePose(nav, P(id, "scan", x, y, yaw, ROOMS[id]), undefined, w); res.scans[id].yaws.push({ yaw, ok: c.ok, issues: c.issues.length, nose: +c.metrics.nose.toFixed(2), tall: +c.metrics.tall.toFixed(2), wall: +c.metrics.wall.toFixed(2), clear: +c.metrics.clear.toFixed(2), tv: Math.round(c.metrics.tvAngle) }); }
}
// position + yaw search for S0 and S1 (0.1 m grid, 15 degree yaws): all rules at default limits (S1 also with tall waived to 0.7), ranked by nose then tall
const SEARCH = { S0: { rooms: ["arrival-court"], x: [-7.0, -3.2], y: [4.4, 9.8], waive: undefined }, S1: { rooms: ["vestibule"], x: [-2.5, -0.3], y: [2.7, 4.5], waive: [{ rule: "tall", min: 0.7, why: "the vestibule is 1.5 m between the shoe cabinet and the console" }] } };
res.search = {};
for (const [id, cfg] of Object.entries(SEARCH)) {
  const out = [];
  for (let x = cfg.x[0]; x <= cfg.x[1]; x += 0.1) for (let y = cfg.y[0]; y <= cfg.y[1]; y += 0.1) for (let yaw = -180; yaw < 180; yaw += 15) {
    const c = CP.validatePose(nav, P(id, "s", +x.toFixed(2), +y.toFixed(2), yaw, cfg.rooms, cfg.waive), undefined, w);
    if (c.ok) out.push({ x: +x.toFixed(2), y: +y.toFixed(2), yaw, nose: +c.metrics.nose.toFixed(2), tall: +c.metrics.tall.toFixed(2), wall: +c.metrics.wall.toFixed(2), clear: +c.metrics.clear.toFixed(2), tv: Math.round(c.metrics.tvAngle), waived: c.waived.length });
  }
  out.sort((a, b) => b.tall - a.tall || b.nose - a.nose); res.search[id] = { n_ok: out.length, best_tall: out.slice(0, 6), east_facing_best: out.filter((q) => Math.abs(q.yaw + 90) <= 30).slice(0, 6), west_facing_best: out.filter((q) => Math.abs(q.yaw - 90) <= 30 && q.x <= -0.9).slice(0, 8), west_facing_best_by_nose: out.filter((q) => Math.abs(q.yaw - 90) <= 30 && q.x <= -0.9).sort((a, b) => b.nose - a.nose).slice(0, 5) };
}
if (outPath) fs.writeFileSync(outPath, JSON.stringify(res, null, 1));
console.log(JSON.stringify(res.existing)); console.log(JSON.stringify(res.proposed, null, 1));
for (const id of Object.keys(res.scans)) console.log(id, res.scans[id].xy, res.scans[id].yaws.filter((q) => q.ok).map((q) => `${q.yaw}(n${q.nose})`).join(" ") || "none ok", "| nearest-miss:", res.scans[id].yaws.filter((q) => !q.ok).sort((a, b) => a.issues - b.issues)[0]?.yaw);
