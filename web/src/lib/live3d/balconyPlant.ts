/*
 * Live 3D walk: the south balcony planter. Its plant in the model (home "planter", a sorrel sprig) came out about 8 cm wide, so the planter reads as an empty
 * grey drum. A copy of the living room's calathea (same geometry and materials, no new asset) stands in it, and the two planters' soil, which read as a pale
 * metal lid, is darkened. Removed once the scene script does both.
 */
import * as THREE from "three";

/** plan metres of the planter's centre and the top of its soil, from the scene script: cyl("planter_soil", ..., 0.30, -1.08, 0.5, 0.56, 0.4). */
export const PLANTER = { x: 0.3, y: -1.08, top: 0.56, scale: 2 };
export const SOIL_SHADE = 0.35;

/** Call on the loaded shell, before its materials are set up. */
export function darkenSoil(shell: THREE.Object3D): void {
  const done = new Set<THREE.Material>();
  shell.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (m && !Array.isArray(m) && m.name === "soil" && !done.has(m)) { done.add(m); m.color.multiplyScalar(SOIL_SHADE); }
  });
}

/** Call on the loaded furniture before its materials are set up, so the copy is lit like the original. Returns false when the calathea is not there. */
export function plantBalcony(furniture: THREE.Object3D): boolean {
  furniture.updateMatrixWorld(true);
  const parts: THREE.Mesh[] = [];
  furniture.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !Array.isArray(m.material) && /calathea/i.test(m.material.name)) parts.push(m); });
  if (!parts.length) return false;
  const box = new THREE.Box3(); for (const m of parts) box.expandByObject(m);
  const centre = box.getCenter(new THREE.Vector3()), s = PLANTER.scale;
  const group = new THREE.Group(); group.name = "sheetfix_planter";
  for (const m of parts) {
    // the copy keeps the original's world placement, expressed around the plant's own foot
    const c = new THREE.Mesh(m.geometry, m.material); c.name = "sheetfix_planter_plant";
    new THREE.Matrix4().makeTranslation(-centre.x, -box.min.y, -centre.z).multiply(m.matrixWorld).decompose(c.position, c.quaternion, c.scale);
    group.add(c);
  }
  group.scale.setScalar(s); group.position.set(PLANTER.x, PLANTER.top - 0.02, -PLANTER.y);
  furniture.add(group); furniture.updateMatrixWorld(true);
  return true;
}
