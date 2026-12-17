// Byte budget of a GLB by category. Usage: node glb_budget.mjs file.glb
import { NodeIO } from "/Users/yashdarji/finley-re/web/node_modules/@gltf-transform/core/dist/index.js";
import { ALL_EXTENSIONS } from "/Users/yashdarji/finley-re/web/node_modules/@gltf-transform/extensions/dist/index.js";
import fs from "node:fs"; import { createRequire } from "node:module"; const req = createRequire("/Users/yashdarji/finley-re/web/package.json"); const { MeshoptDecoder } = req("meshoptimizer"); await MeshoptDecoder.ready;
const f = process.argv[2]; const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder }); const doc = await io.read(f);
const slot = {}; for (const m of doc.getRoot().listMaterials()) for (const [k, g] of [["base", m.getBaseColorTexture()], ["normal", m.getNormalTexture()], ["orm", m.getMetallicRoughnessTexture()], ["occlusion", m.getOcclusionTexture()], ["emissive", m.getEmissiveTexture()]]) if (g) slot[g.getName()] = (slot[g.getName()] ?? new Set()).add(k);
const cat = {}; let tex = 0;
for (const t of doc.getRoot().listTextures()) { const n = t.getImage()?.byteLength ?? 0; tex += n; const k = [...(slot[t.getName()] ?? ["?"])].sort().join("+"); cat[k] = (cat[k] ?? 0) + n; }
console.log(f, "file", (fs.statSync(f).size / 1048576).toFixed(2), "MB; textures", (tex / 1048576).toFixed(2), "MB; geometry+other", ((fs.statSync(f).size - tex) / 1048576).toFixed(2), "MB");
for (const [k, v] of Object.entries(cat).sort((a, b) => b[1] - a[1])) console.log("  ", k.padEnd(18), (v / 1048576).toFixed(2), "MB");
