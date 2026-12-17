/*
 * Test aid (flicker work, 2026-12): finds z-fighting in the current view. Every visible opaque mesh (each material group separately) is drawn in a flat
 * ID colour twice, in opposite draw orders, with the scene's own depth test (LessEqual) and the same 24-bit depth precision as the screen. Where two surfaces
 * resolve to the same depth value the later one wins, so the two renders disagree exactly at the pixels that can flip between surfaces as the camera moves.
 * The same two orders are then drawn with the real materials: `seen` counts the tie pixels whose colour differs too, which is the flicker a visitor can see.
 * Nothing on screen changes: the pass renders off screen and every material, order and the background are restored before it returns.
 */
import * as THREE from "three";
/** ties: pixels where the two draw orders pick different surfaces; seen: of those, pixels whose shaded colour also differs (a tie between two surfaces that look the same cannot be seen). */
export interface DepthTieResult { w: number; h: number; ties: number; seen: number; intra: number; intraMeshes: { mesh: string; px: number; at: [number, number] }[]; pairs: { a: string; b: string; px: number; seen: number; at: [number, number]; tris?: number[] }[] }
/** `image`: also return the view (first order, real materials, linear) with tie pixels marked: red where seen, blue where hidden. */
/**
 * `perTri`: every triangle gets its own ID (meshes are drawn from non-indexed copies carrying a triangle number), so two overlapping copies of a face inside ONE
 * mesh are found too. Labels then read "mesh|material#triangle"; pairs are still grouped by mesh|material, with `intra` set when both lie in the same mesh.
 */
export function depthTies(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, scale = 1, image = false, perTri = false): DepthTieResult & { image?: { w: number; h: number; rgba: Uint8Array } } {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const w = Math.max(1, Math.round(size.x * scale)), h = Math.max(1, Math.round(size.y * scale));
  const rt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: true, samples: 0 });
  const labels: string[] = [""];
  const saved: { m: THREE.Mesh; mat: THREE.Material | THREE.Material[]; ro: number }[] = [];
  const hidden: THREE.Object3D[] = [];
  const mats: THREE.Material[] = [];
  const triMat = (base: number, side: THREE.Side) => { const m = new THREE.ShaderMaterial({ uniforms: { b: { value: base } }, vertexShader: "attribute float tid; flat varying float vT; uniform float b;\n#include <common>\nvoid main(){ vT = b + tid;\n#include <begin_vertex>\n#include <project_vertex>\n}", fragmentShader: "flat varying float vT; void main(){ float v = vT; float r = mod(v, 256.0); v = floor(v / 256.0); float g = mod(v, 256.0); v = floor(v / 256.0); gl_FragColor = vec4(r / 255.0, g / 255.0, mod(v, 256.0) / 255.0, 1.0); }", side, toneMapped: false }); mats.push(m); return m; };
  const geoms: { m: THREE.Mesh; g: THREE.BufferGeometry }[] = [];
  const triOwner: { start: number; label: string }[] = [];
  let nextTri = 1;
  const idMat = (id: number, side: THREE.Side) => { const m = new THREE.ShaderMaterial({ uniforms: { c: { value: new THREE.Vector3((id & 255) / 255, ((id >> 8) & 255) / 255, ((id >> 16) & 255) / 255) } }, vertexShader: "#include <common>\n#include <morphtarget_pars_vertex>\n#include <skinning_pars_vertex>\nvoid main(){\n#include <begin_vertex>\n#include <skinning_vertex>\n#include <project_vertex>\n}", fragmentShader: "uniform vec3 c; void main(){ gl_FragColor = vec4(c, 1.0); }", side, toneMapped: false }); mats.push(m); return m; };
  scene.traverseVisible((ob) => {
    const m = ob as THREE.Mesh;
    if (!m.isMesh) return;
    const list = (Array.isArray(m.material) ? m.material : [m.material]) as THREE.Material[];
    // transparent surfaces (glass, sheers) never write depth, the mirror planes draw their own pass: neither can z-fight
    if ((m as unknown as { isReflector?: boolean }).isReflector || m.name.startsWith("mirror_") || list.every((t) => t.transparent || !t.depthWrite || !t.visible)) { if (m.visible) { m.visible = false; hidden.push(m); } return; }
    saved.push({ m, mat: m.material, ro: m.renderOrder });
    if (perTri) {
      // non-indexed copy with a triangle number; one material per group, each with the ID offset of its first triangle
      const src = m.geometry, ng = new THREE.BufferGeometry(), p = src.attributes.position as THREE.BufferAttribute, idx = src.index, n = idx ? idx.count : p.count;
      const P = new Float32Array(n * 3), tid = new Float32Array(n);
      for (let i = 0; i < n; i++) { const v = idx ? idx.getX(i) : i; P[i * 3] = p.getX(v); P[i * 3 + 1] = p.getY(v); P[i * 3 + 2] = p.getZ(v); tid[i] = Math.floor(i / 3); }
      ng.setAttribute("position", new THREE.BufferAttribute(P, 3)); ng.setAttribute("tid", new THREE.BufferAttribute(tid, 1));
      const groups = src.groups.length ? src.groups : [{ start: 0, count: n, materialIndex: 0 }];
      const base = nextTri; nextTri += n / 3;
      for (const gr of groups) { ng.addGroup(gr.start, gr.count, gr.materialIndex ?? 0); triOwner.push({ start: base + gr.start / 3, label: `${m.name || m.parent?.name || "?"}|${list[gr.materialIndex ?? 0]?.name ?? "?"}` }); }
      geoms.push({ m, g: src }); m.geometry = ng;
      const ms = list.map((t) => triMat(base, t.side));
      m.material = Array.isArray(m.material) ? ms : ms[0]!;
      return;
    }
    const ids = list.map((t) => { labels.push(`${m.name || m.parent?.name || "?"}|${t.name}`); return idMat(labels.length - 1, t.side); });
    m.material = Array.isArray(m.material) ? ids : ids[0]!;
  });
  const bg = scene.background, prevRt = renderer.getRenderTarget(), prevTm = renderer.toneMapping, prevSort = renderer.sortObjects, prevAuto = renderer.shadowMap.autoUpdate, prevNeeds = renderer.shadowMap.needsUpdate;
  scene.background = null; renderer.toneMapping = THREE.NoToneMapping; renderer.sortObjects = true; renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = false;
  const read = (dir: number) => {
    saved.forEach((s, i) => { s.m.renderOrder = dir > 0 ? i : saved.length - i; });
    renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(scene, camera);
    const px = new Uint8Array(w * h * 4); renderer.readRenderTargetPixels(rt, 0, 0, w, h, px); return px;
  };
  let a: Uint8Array, b: Uint8Array, ca: Uint8Array, cb: Uint8Array, cr: Uint8Array;
  try {
    a = read(1); b = read(-1);
    saved.forEach((s, i) => { s.m.material = s.mat; void i; });
    for (const q of geoms) { q.m.geometry.dispose(); q.m.geometry = q.g; } geoms.length = 0;
    ca = read(1); cb = read(-1);
    // ties inside one mesh (two faces of the same object on one plane) cannot show in the ID pass: draw every mesh with its triangles in reverse order
    // and compare with the normal order. Each mesh is drawn alone in an ID colour too, so a differing pixel can be put down to its mesh.
    const flip = (g: THREE.BufferGeometry) => { const idx = g.index; if (!idx) return null; const old = idx; const arr = old.array as ArrayLike<number>, n = old.count, out = new Uint32Array(n);
      const ranges = g.groups.length ? g.groups.map((r) => [r.start, Math.min(n, r.start + r.count)] as const) : [[0, n] as const];
      out.set(Array.from(arr as ArrayLike<number>)); for (const [s0, s1] of ranges) { const T = Math.floor((s1 - s0) / 3); for (let t = 0; t < T; t++) for (let k = 0; k < 3; k++) out[s0 + t * 3 + k] = arr[s0 + (T - 1 - t) * 3 + k]!; }
      g.setIndex(new THREE.BufferAttribute(out, 1)); return old; };
    const olds: [THREE.BufferGeometry, THREE.BufferAttribute][] = [];
    try {
      for (const s of saved) { const o = flip(s.m.geometry); if (o) olds.push([s.m.geometry, o]); }
      saved.forEach((s, i) => { s.m.renderOrder = i; });
      renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(scene, camera);
      cr = new Uint8Array(w * h * 4); renderer.readRenderTargetPixels(rt, 0, 0, w, h, cr);
    } finally { for (const [g, o] of olds) g.setIndex(o); }
  }
  finally {
    for (const q of geoms) { q.m.geometry.dispose(); q.m.geometry = q.g; }
    for (const s of saved) { s.m.material = s.mat; s.m.renderOrder = s.ro; }
    for (const o of hidden) o.visible = true;
    scene.background = bg; renderer.toneMapping = prevTm; renderer.sortObjects = prevSort; renderer.shadowMap.autoUpdate = prevAuto; renderer.shadowMap.needsUpdate = prevNeeds;
    renderer.setRenderTarget(prevRt); renderer.setClearColor(0x000000, 0); rt.dispose(); for (const m of mats) m.dispose();
  }
  const id = (p: Uint8Array, i: number) => p[i * 4]! | (p[i * 4 + 1]! << 8) | (p[i * 4 + 2]! << 16);
  const ownerOf = (id: number) => { let lo = 0, hi = triOwner.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (triOwner[mid]!.start <= id) lo = mid; else hi = mid - 1; } return triOwner[lo] ?? { start: 0, label: "?" }; };
  const lab = (id: number) => (perTri ? ownerOf(id).label : labels[id] ?? `#${id}`);
  const pairs = new Map<string, { a: string; b: string; px: number; seen: number; at: [number, number]; tris?: number[] }>();
  let ties = 0, seen = 0;
  for (let i = 0; i < w * h; i++) {
    const ia = id(a, i), ib = id(b, i);
    if (ia === ib) continue;
    ties++;
    const k4 = i * 4, vis = Math.max(Math.abs(ca[k4]! - cb[k4]!), Math.abs(ca[k4 + 1]! - cb[k4 + 1]!), Math.abs(ca[k4 + 2]! - cb[k4 + 2]!)) > 2 ? 1 : 0; seen += vis;
    const la = lab(ia), lb = lab(ib), k = la < lb ? `${la}~${lb}` : `${lb}~${la}`;
    const e = pairs.get(k); if (e) { e.px++; e.seen += vis; } else pairs.set(k, { a: la < lb ? la : lb, b: la < lb ? lb : la, px: 1, seen: vis, at: [(i % w) / w, 1 - Math.floor(i / w) / h], ...(perTri ? { tris: [ia - ownerOf(ia).start, ib - ownerOf(ib).start] } : {}) });
  }
  // intra: pixels where the reversed triangle order changes the shaded colour while the ID pass agrees (so the surface is the same mesh)
  let intra = 0; const im = new Map<string, { mesh: string; px: number; at: [number, number] }>();
  for (let i = 0; i < w * h; i++) {
    const k4 = i * 4; if (Math.max(Math.abs(ca[k4]! - cr[k4]!), Math.abs(ca[k4 + 1]! - cr[k4 + 1]!), Math.abs(ca[k4 + 2]! - cr[k4 + 2]!)) <= 2) continue;
    const ia = id(a, i); if (ia !== id(b, i)) continue;
    intra++; const l = labels[ia] ?? `#${ia}`, e = im.get(l); if (e) e.px++; else im.set(l, { mesh: l, px: 1, at: [(i % w) / w, 1 - Math.floor(i / w) / h] });
  }
  let img: { w: number; h: number; rgba: Uint8Array } | undefined;
  if (image) {
    const o = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (h - 1 - y) * w + x, j = (y * w + x) * 4, k = i * 4, tie = id(a, i) !== id(b, i);
      const vis = tie && Math.max(Math.abs(ca[k]! - cb[k]!), Math.abs(ca[k + 1]! - cb[k + 1]!), Math.abs(ca[k + 2]! - cb[k + 2]!)) > 2;
      // linear to display: a rough gamma so the picture reads
      o[j] = vis ? 255 : tie ? 0 : Math.round(255 * Math.pow(ca[k]! / 255, 1 / 2.2)); o[j + 1] = tie ? 0 : Math.round(255 * Math.pow(ca[k + 1]! / 255, 1 / 2.2)); o[j + 2] = tie && !vis ? 255 : tie ? 0 : Math.round(255 * Math.pow(ca[k + 2]! / 255, 1 / 2.2)); o[j + 3] = 255;
    }
    img = { w, h, rgba: o };
  }
  return { image: img, w, h, ties, seen, intra, intraMeshes: [...im.values()].sort((p, q) => q.px - p.px), pairs: [...pairs.values()].sort((p, q) => q.px - p.px) };
}
