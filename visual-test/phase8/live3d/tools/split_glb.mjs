// Split the export into a SHELL (architecture, built-ins, marble, props with lightmap UVs) that the walker needs to enter, and FURNITURE
// (heavy furniture / plants: primitives without a lightmap UV, lit by run-time probes) that can stream in afterwards.
// Usage: node split_glb.mjs in.glb shell.glb furniture.glb
import { NodeIO } from "/Users/yashdarji/finley-re/web/node_modules/@gltf-transform/core/dist/index.js";
import { ALL_EXTENSIONS } from "/Users/yashdarji/finley-re/web/node_modules/@gltf-transform/extensions/dist/index.js";
import { cloneDocument, prune } from "/Users/yashdarji/finley-re/web/node_modules/@gltf-transform/functions/dist/index.js";
const [inp, shellOut, furnOut] = process.argv.slice(2); const io = new NodeIO().registerExtensions(ALL_EXTENSIONS); const doc = await io.read(inp);
const isFurn = (p) => !p.getAttribute("TEXCOORD_1");
const furn = cloneDocument(doc);
const strip = async (d, keepFurn) => { let removed = 0, kept = 0;
  for (const mesh of d.getRoot().listMeshes()) { for (const p of mesh.listPrimitives()) { if (isFurn(p) === keepFurn) kept++; else { mesh.removePrimitive(p); p.dispose(); removed++; } } }
  for (const n of d.getRoot().listNodes()) { const m = n.getMesh(); if (m && m.listPrimitives().length === 0) n.setMesh(null); }
  await d.transform(prune({ keepAttributes: true })); return { removed, kept }; };
const a = await strip(doc, false), b = await strip(furn, true);
await io.write(shellOut, doc); await io.write(furnOut, furn);
console.log("shell prims", a.kept, "furniture prims", b.kept);
