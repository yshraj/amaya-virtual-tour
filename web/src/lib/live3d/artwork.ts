/*
 * Live 3D walk: the dining-wall canvas. The approved panoramas show it (a procedural material in home_simplex.py, art_mat), but a glTF export
 * cannot carry a procedural, so the walk showed one flat colour. art.webp is that same material rendered flat in the same coordinates.
 */
import * as THREE from "three";

/** The canvas in plan metres: along the wall (y, south to north as seen) and in height. */
export const ART = { y0: 5.29, y1: 6.51, z0: 1.29, z1: 2.16 } as const;

/** Puts the picture on every mesh of the "art" material. The light map (uv1) is untouched. Returns the number of meshes changed. */
export function hangArtwork(root: THREE.Object3D, map: THREE.Texture): number {
  root.updateMatrixWorld(true);
  map.colorSpace = THREE.SRGBColorSpace;
  let n = 0; const p = new THREE.Vector3();
  root.traverse((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh || Array.isArray(m.material) || m.material.name !== "art") return;
    const pos = m.geometry.attributes.position as THREE.BufferAttribute, uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      uv[i * 2] = (-p.z - ART.y0) / (ART.y1 - ART.y0); uv[i * 2 + 1] = (p.y - ART.z0) / (ART.z1 - ART.z0);
    }
    m.geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    const mt = m.material as THREE.MeshStandardMaterial;
    mt.map = map; mt.color.set(0xffffff); mt.needsUpdate = true; n++;
  });
  return n;
}
