// Post-export: the Blender glTF exporter wrote the curtain / glass materials with alpha < 1 but alphaMode OPAQUE (so gltf-transform later merged them
// into look-alike opaque materials). Set BLEND + double-sided on the materials export_report.json flags as translucent. Usage: node fix_alpha.mjs in.glb out.glb report.json
import { NodeIO } from "/Users/yashdarji/finley-re/web/node_modules/@gltf-transform/core/dist/index.js";
import { ALL_EXTENSIONS } from "/Users/yashdarji/finley-re/web/node_modules/@gltf-transform/extensions/dist/index.js";
import fs from "node:fs";
const [inp, out, rep] = process.argv.slice(2); const report = JSON.parse(fs.readFileSync(rep, "utf8"));
const flagged = new Set(Object.entries(report.mats).filter(([, v]) => v.translucent || v.glass_as_alpha || v.synthesised).map(([k]) => k));
const ALPHA = { sheer2: 0.30, glass: 0.10, rail_glass: 0.10, black_glass: 0.35, shade: 0.60 };   // v0 estimates of the source shaders
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS); const doc = await io.read(inp); let n = 0;
for (const m of doc.getRoot().listMaterials()) {
  const nm = m.getName(); const base = nm.replace(/\.\d+$/, "");
  if (flagged.has(nm) || flagged.has(base)) { const f = m.getBaseColorFactor(); const a = ALPHA[base] ?? 0.2; m.setBaseColorFactor([f[0], f[1], f[2], a]).setAlphaMode("BLEND").setDoubleSided(true); n++; console.log("blend", nm, f.map((x) => +x.toFixed(2)).join(",")); }
}
await io.write(out, doc); console.log("fixed", n);
