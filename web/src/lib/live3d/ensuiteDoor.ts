/*
 * Live 3D walk: the Bedroom 3 en-suite door where the official sales sheet draws it, in the en-suite's EAST wall (hinge north, swing into the en-suite).
 *
 * The baked model put the doorway in the north wall (closed by sheetFix.ts) and left its leaf standing open, flat against the inside of the east wall,
 * which is exactly the sheet's door position. So: the east wall's passage face is cut around that leaf and the leaf reads as the closed door, with
 * reveals, floor in the wall thickness and a handle on the free (south) end. The asset files are not changed. The en-suite itself is not built
 * (and is 1.05 m deep in the model against the printed 5'0"), so the door does not open.
 *
 * Light: everything added takes its light-map texels from the wall face or floor beside it (the leaf's own texels were baked inside the dark en-suite).
 * A future re-bake should model this door in rooms2.py and remove this file.
 */
import * as THREE from "three";
import { cutOpening } from "./cutOpening";

/** Plan metres (x east, y north, z up). face = passage side of the east wall; leaf = the standing leaf's east face; y1 = just short of the north wall's inner face (9.0). */
export const ENSUITE_DOOR = { face: -0.1, leaf: -0.228, y0: 8.275, y1: 8.99, leafY1: 9.075, top: 2.4, gap: 0.003 } as const;
const D = ENSUITE_DOOR;

type Tri = { mesh: THREE.Mesh; at: number; v: THREE.Vector3[] };
const matName = (m: THREE.Mesh) => (Array.isArray(m.material) ? "" : m.material.name);

function triangles(mesh: THREE.Mesh, keep: (v: THREE.Vector3[]) => boolean): Tri[] {
  const g = mesh.geometry, pos = g.attributes.position as THREE.BufferAttribute | undefined, idx = g.index, out: Tri[] = [];
  if (!pos || !idx) return out;
  for (let t = 0; t + 2 < idx.count; t += 3) {
    const v = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(pos, idx.getX(t + k)).applyMatrix4(mesh.matrixWorld));
    if (keep(v)) out.push({ mesh, at: t, v });
  }
  return out;
}

/** The attribute values of the flat surface `tris` at (a, b) in world axes `ax`; null where the surface does not reach. */
function sampler(tris: Tri[], ax: [0 | 1 | 2, 0 | 1 | 2]) {
  return (a: number, b: number): Record<string, number[]> | null => {
    for (const t of tris) {
      const [p, q, r] = t.v.map((v) => [v.getComponent(ax[0]), v.getComponent(ax[1])]) as [number[], number[], number[]];
      const d = (q[1]! - r[1]!) * (p[0]! - r[0]!) + (r[0]! - q[0]!) * (p[1]! - r[1]!); if (Math.abs(d) < 1e-7) continue;
      const u = ((q[1]! - r[1]!) * (a - r[0]!) + (r[0]! - q[0]!) * (b - r[1]!)) / d, v = ((r[1]! - p[1]!) * (a - r[0]!) + (p[0]! - r[0]!) * (b - r[1]!)) / d, w = 1 - u - v;
      if (u < -0.02 || v < -0.02 || w < -0.02) continue;
      const g = t.mesh.geometry, ids = [0, 1, 2].map((k) => g.index!.getX(t.at + k));
      return Object.fromEntries(Object.entries(g.attributes).filter(([n]) => n !== "position" && n !== "normal").map(([n, at]) => {
        const A = at as THREE.BufferAttribute;
        return [n, Array.from({ length: A.itemSize }, (_, k) => ids.reduce((s, i, j) => s + A.getComponent(i, k) * [u, v, w][j]!, 0))];
      }));
    }
    return null;
  };
}

type Corner = { p: [number, number, number]; data: Record<string, number[]> };
/** A mesh of quads given as corners in plan metres (counter-clockwise seen from the side that must show). */
function quads(list: Corner[][], mat: THREE.Material, name: string): THREE.Mesh {
  const P: number[] = [], extra: Record<string, number[]> = {}, size: Record<string, number> = {};
  for (const q of list) for (const i of [0, 1, 2, 0, 2, 3]) {
    const c = q[i]!; P.push(c.p[0], c.p[2], -c.p[1]);
    for (const [n, val] of Object.entries(c.data)) { (extra[n] ??= []).push(...val); size[n] = val.length; }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  for (const n of Object.keys(extra)) g.setAttribute(n, new THREE.Float32BufferAttribute(extra[n]!, size[n]!));
  g.computeVertexNormals(); g.computeBoundingSphere();
  const m = new THREE.Mesh(g, mat); m.name = name;
  return m;
}

/**
 * Cuts the doorway and adds the closed door. Call once on the loaded shell, before its materials are set up. Nothing is changed (and false is
 * returned) unless the wall, the standing leaf and the passage floor are all where this file expects them.
 */
export function openEnsuiteDoor(root: THREE.Object3D): boolean {
  root.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = []; root.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
  const onX = (x: number, tol: number) => (v: THREE.Vector3[]) => v.every((q) => Math.abs(q.x - x) < tol) && v.some((q) => -q.z > D.y0 - 1.5) && v.every((q) => -q.z < D.y1 + 1.2 && -q.z > D.y0 - 1.2);
  const walls = meshes.filter((m) => matName(m) === "plaster").map((m) => ({ mesh: m, tris: triangles(m, onX(D.face, 0.006)) })).filter((w) => w.tris.length);
  const leaf = meshes.filter((m) => matName(m) === "oak_vx").flatMap((m) => triangles(m, (v) => v.every((q) => Math.abs(q.x - D.leaf) < 0.004 && -q.z > D.y0 - 0.01 && -q.z < D.leafY1 + 0.01)));
  const floor = meshes.flatMap((m) => triangles(m, (v) => v.every((q) => Math.abs(q.y) < 0.004) && v.some((q) => q.x > D.face) && Math.min(...v.map((q) => -q.z)) < D.y1 && Math.max(...v.map((q) => -q.z)) > D.y0 && matName(m) === "travertine"));
  if (!walls.length || !leaf.length || !floor.length) return false;

  // the flat passage face, sampled by (world z = -plan y, height)
  const faceTris = walls.flatMap((w) => w.tris.filter((t) => t.v.every((q) => Math.abs(q.x - D.face) < 0.0015)));
  const wallAt = sampler(faceTris, [2, 1]), leafAt = sampler(leaf, [2, 1]);
  const floorTri = floor.find((t) => sampler([t], [0, 2])(D.face + 0.14, -(D.y0 + D.y1) / 2));
  if (!floorTri) return false;
  const floorAt = sampler([floorTri], [0, 2]);

  const oak = leaf[0]!.mesh.material as THREE.Material, plaster = walls[0]!.mesh.material as THREE.MeshStandardMaterial;
  const byName = (re: RegExp) => meshes.find((m) => re.test(matName(m)))?.material as THREE.Material | undefined;
  const at = (s: Record<string, number[]> | null) => { if (!s) throw new Error("ensuite door: a sample point is off its surface"); return s; };
  const added: THREE.Mesh[] = [];
  try {
    // --- the leaf: its own wood coordinates, the wall's light
    const rows = 24, leafQ: Corner[][] = [];
    const lc = (py: number, z: number): Corner => {
      const wood = at(leafAt(-Math.min(Math.max(py, D.y0 + 0.006), D.y1 - 0.006), Math.min(Math.max(z, 0.006), D.top - 0.006))), light = at(wallAt(-py, Math.max(z, 0.006)));
      return { p: [D.leaf + 0.002, py, z], data: { ...wood, uv1: light.uv1! } };
    };
    const ya = D.y0 + D.gap, yb = D.y1 - D.gap;
    for (let r = 0; r < rows; r++) { const za = D.gap * 2 + ((D.top - D.gap * 3) * r) / rows, zb = D.gap * 2 + ((D.top - D.gap * 3) * (r + 1)) / rows; leafQ.push([lc(ya, za), lc(yb, za), lc(yb, zb), lc(ya, zb)]); }
    added.push(quads(leafQ, oak, "sheetfix_ens_leaf"));

    // --- the 3 mm shadow line round it
    const wc = (x: number, py: number, z: number, sy: number, sz: number): Corner => ({ p: [x, py, z], data: at(wallAt(-sy, sz)) });
    const slot = byName(/^pocket$/);
    if (slot) added.push(quads([[wc(D.leaf + 0.001, D.y0, 0, D.y0, 0.01), wc(D.leaf + 0.001, D.y1, 0, D.y1, 0.01), wc(D.leaf + 0.001, D.y1, D.top, D.y1, D.top), wc(D.leaf + 0.001, D.y0, D.top, D.y0, D.top)]], slot, "sheetfix_ens_gap"));

    // --- reveals: the wall thickness, a little darker than the face as a recess is
    const reveal = plaster.clone(); reveal.color.multiplyScalar(0.86);
    const jamb: Corner[][] = [], mid = (D.y0 + D.y1) / 2;   // light taken from the middle of the cut wall: near the corner its texels carry the north wall's seam
    for (let r = 0; r < rows; r++) {
      const za = (D.top * r) / rows, zb = (D.top * (r + 1)) / rows, sa = Math.max(za, 0.006), sb = Math.max(zb, 0.006);
      jamb.push([wc(D.face, D.y0, za, mid - 0.05, sa), wc(D.leaf, D.y0, za, mid - 0.15, sa), wc(D.leaf, D.y0, zb, mid - 0.15, sb), wc(D.face, D.y0, zb, mid - 0.05, sb)]);     // south jamb, faces north
      jamb.push([wc(D.leaf, D.y1, za, mid + 0.15, sa), wc(D.face, D.y1, za, mid + 0.05, sa), wc(D.face, D.y1, zb, mid + 0.05, sb), wc(D.leaf, D.y1, zb, mid + 0.15, sb)]);     // north jamb, faces south
    }
    jamb.push([wc(D.face, D.y0, D.top, mid - 0.1, D.top + 0.04), wc(D.face, D.y1, D.top, mid + 0.1, D.top + 0.04), wc(D.leaf, D.y1, D.top, mid + 0.1, D.top + 0.12), wc(D.leaf, D.y0, D.top, mid - 0.1, D.top + 0.12)]);   // head, faces down
    added.push(quads(jamb, reveal, "sheetfix_ens_reveal"));

    // --- floor through the wall thickness, continuing the passage floor
    const fc = (x: number, py: number): Corner => ({ p: [x, py, 0.004], data: at(floorAt(x + 0.14, -py)) });
    added.push(quads([[fc(D.leaf, D.y0), fc(D.face, D.y0), fc(D.face, D.y1), fc(D.leaf, D.y1)]], floorTri.mesh.material as THREE.Material, "sheetfix_ens_floor"));

    // --- handle on the free (south) end, matching the other doors' bronze bars
    const bronze = byName(/^bronze$/);
    if (bronze) {
      const data = at(wallAt(-(D.y0 + 0.09), 1.05));
      const box = new THREE.BoxGeometry(0.02, 0.2, 0.014).toNonIndexed();
      for (const [n, v] of Object.entries(data)) box.setAttribute(n, new THREE.Float32BufferAttribute(Array.from({ length: box.attributes.position!.count }, () => v).flat(), v.length));
      box.translate(D.leaf + 0.014, 1.05, -(D.y0 + 0.07));
      const h = new THREE.Mesh(box, bronze); h.name = "sheetfix_ens_handle"; added.push(h);
    }
  } catch { return false; }

  // --- cut the passage face: split its triangles at the opening's edges and drop what falls inside
  for (const { mesh, tris } of walls) cutOpening(mesh, tris.map((t) => t.at), [{ axis: 2, c: -D.y1 }, { axis: 2, c: -D.y0 }, { axis: 1, c: D.top }], (c) => -c[2]! > D.y0 && -c[2]! < D.y1 && c[1]! < D.top, "sheetfix_ens_wall");
  for (const m of added) root.add(m);
  root.updateMatrixWorld(true);
  return true;
}
