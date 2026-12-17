/*
 * Contact shadow under a swinging door leaf. The light map was baked with every leaf tucked open against a wall, and nothing moves in real time, so a leaf
 * standing on the floor had no contact darkening and seemed to float. This adds one small soft quad on the floor under each cut leaf: a child of the leaf's
 * hinge group, so it swings with the door. No shadow map, no post pass; one draw call per door.
 */
import * as THREE from "three";

export const CONTACT = { strength: 0.42, reach: 0.07, fall: 0.032, y: 0.006, raised: 0.05 };

/** Shadow opacity (0..strength) at distance d (metres) outside the leaf's footprint. */
export function contactAlpha(d: number): number {
  if (d >= CONTACT.reach) return 0;
  const edge = 1 - d / CONTACT.reach;                                   // reaches exactly zero at the quad's edge
  return CONTACT.strength * Math.exp(-((d / CONTACT.fall) ** 2)) * Math.min(1, edge * 3);
}

/** Add the quad to a leaf group. `isLeaf` picks the wooden meshes (the handle must not widen the footprint). Returns null when there is no leaf on the floor. */
export function addContactShadow(group: THREE.Group, isLeaf: (m: THREE.Mesh) => boolean): THREE.Mesh | null {
  const box = new THREE.Box3();
  for (const c of group.children) {
    const m = c as THREE.Mesh;
    if (!m.isMesh || !isLeaf(m)) continue;
    m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox!);
  }
  if (box.isEmpty() || box.min.y > CONTACT.raised) return null;
  const sx = box.max.x - box.min.x, sz = box.max.z - box.min.z, w = sx + 2 * CONTACT.reach, h = sz + 2 * CONTACT.reach;
  const nx = sx > sz ? 96 : 32, nz = sx > sz ? 32 : 96, data = new Uint8Array(nx * nz * 4);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    // texel centre, measured from the footprint rectangle; row 0 of the texture is the quad's +z edge after the plane is laid flat
    const x = ((i + 0.5) / nx) * w - w / 2, z = ((j + 0.5) / nz) * h - h / 2;
    const d = Math.hypot(Math.max(0, Math.abs(x) - sx / 2), Math.max(0, Math.abs(z) - sz / 2));
    data[(j * nx + i) * 4 + 3] = Math.round(contactAlpha(d) * 255);
  }
  const map = new THREE.DataTexture(data, nx, nz, THREE.RGBAFormat); map.magFilter = map.minFilter = THREE.LinearFilter; map.needsUpdate = true;
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000, map, transparent: true, depthWrite: false, toneMapped: false }));
  quad.name = "contact-shadow";
  quad.position.set((box.min.x + box.max.x) / 2, CONTACT.y, (box.min.z + box.max.z) / 2);
  quad.raycast = () => {};                                              // never the thing a click or a tap hits
  group.add(quad);
  return quad;
}
