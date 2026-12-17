// Per-texture size policy. Architecture textures (plaster, oak, walnut, travertine, marble atlas) keep their resolution; furniture/plant asset textures
// are reduced: base colour 1024, normal 512, occlusion/roughness/metal 256. Usage: node tex_policy.mjs in.glb out.glb [furnBase=1024] [furnNormal=512] [furnOrm=256]
import { NodeIO } from "/Users/yashdarji/finley-re/web/node_modules/@gltf-transform/core/dist/index.js";
import { ALL_EXTENSIONS } from "/Users/yashdarji/finley-re/web/node_modules/@gltf-transform/extensions/dist/index.js";
import { textureCompress } from "/Users/yashdarji/finley-re/web/node_modules/@gltf-transform/functions/dist/index.js";
import sharp from "/Users/yashdarji/finley-re/web/node_modules/sharp/dist/index.mjs";
const [inp, out, fb = "1024", fn = "512", fo = "256", an = "1024"] = process.argv.slice(2); const io = new NodeIO().registerExtensions(ALL_EXTENSIONS); const doc = await io.read(inp);
const ARCH = /^(plaster|oak_|walnut_|travertine|calacatta|floor_marble|ceiling_paint|oat|linen|taupe)/;
const use = new Map(); for (const m of doc.getRoot().listMaterials()) for (const [slot, t] of [["base", m.getBaseColorTexture()], ["normal", m.getNormalTexture()], ["orm", m.getMetallicRoughnessTexture()], ["orm", m.getOcclusionTexture()], ["base", m.getEmissiveTexture()]]) if (t) { const u = use.get(t) ?? { slots: new Set(), arch: false }; u.slots.add(slot); if (ARCH.test(m.getName())) u.arch = true; use.set(t, u); }
let i = 0; const log = [];
for (const t of doc.getRoot().listTextures()) { const u = use.get(t); if (!u || /^alb_/.test(t.getName())) { log.push(`${t.getName()} keep`); continue; }
  const size = u.arch ? (u.slots.has("normal") ? +an : 1024) : u.slots.has("orm") ? +fo : u.slots.has("normal") ? +fn : +fb; const key = `__t${i++}`; const old = t.getName(); t.setName(key); t.setURI(key + (t.getMimeType() === "image/jpeg" ? ".jpg" : t.getMimeType() === "image/webp" ? ".webp" : ".png"));   // B3 2026-12-10: the extension must match the data (a JPEG named .png made the size parser return 0)
  await doc.transform(textureCompress({ encoder: sharp, resize: [size, size], pattern: new RegExp("^" + key + "$") })); t.setName(old); log.push(`${old} -> ${size}`); }
await io.write(out, doc); console.log(log.join("\n"));
