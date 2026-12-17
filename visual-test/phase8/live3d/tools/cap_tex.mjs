// Cap every texture except the baked marble atlas (alb_*) to MAX px with sharp, keeping the atlas at full size. Usage: node cap_tex.mjs in.glb out.glb MAX
import { NodeIO } from "/Users/yashdarji/finley-re/web/node_modules/@gltf-transform/core/dist/index.js";
import { ALL_EXTENSIONS } from "/Users/yashdarji/finley-re/web/node_modules/@gltf-transform/extensions/dist/index.js";
import { textureCompress } from "/Users/yashdarji/finley-re/web/node_modules/@gltf-transform/functions/dist/index.js";
import sharp from "/Users/yashdarji/finley-re/web/node_modules/sharp/dist/index.mjs";
const [inp, out, max] = process.argv.slice(2); const io = new NodeIO().registerExtensions(ALL_EXTENSIONS); const doc = await io.read(inp);
// textureCompress skips a texture only when BOTH its name and its URI fail the pattern; GLB textures have no URI, so give the atlas one
for (const t of doc.getRoot().listTextures()) if (/^alb_/.test(t.getName())) t.setURI(t.getName() + ".png");
await doc.transform(textureCompress({ encoder: sharp, resize: [+max, +max], pattern: /^(?!alb_)/ }));
await io.write(out, doc); console.log("capped");
