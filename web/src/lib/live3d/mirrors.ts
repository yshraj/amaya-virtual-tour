/*
 * Live 3D walk: real reflections in the three wall mirrors. Their exported material is the brushed "steel" of the fittings (roughness 0.5), so they read as
 * flat tan boards. A thin planar reflector sits 2 mm in front of each glass. It renders the scene a second time, only while its mirror is near, faced and on
 * screen; far away (or ?fx=nomirror) the old surface shows. No asset changes.
 */
import * as THREE from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";

/** Plan metres. at: centre of the glass face; up: height of the centre; out: the direction the glass faces (+x east, +y north). From nav.json obstacles. In the court and vestibule the bronze "frame" slab covers the glass, so the face is the slab's and the reflector keeps the glass size, leaving a bronze edge. */
export const MIRRORS = [
  { id: "court", at: [-2.8, 6.8] as const, up: 1.65, w: 1.32, h: 1.22, out: [-1, 0] as const },
  { id: "toilet2", at: [-8.2, 5.74] as const, up: 1.685, w: 1.44, h: 1.07, out: [0, -1] as const },
  { id: "vestibule", at: [-0.82, 4.665] as const, up: 1.525, w: 0.83, h: 1.01, out: [0, -1] as const },
];
export const MIRROR_RANGE = 4.5;      // m: farther than this the second render is not worth it
const LIFT_OFF = 0.006;               // m in front of the glass

/** Whether the camera (plan x, y) is in front of the mirror and near enough to be given a reflection. */
export function mirrorNear(m: (typeof MIRRORS)[number], x: number, y: number): boolean {
  const dx = x - m.at[0], dy = y - m.at[1];
  return dx * m.out[0] + dy * m.out[1] > 0.05 && Math.hypot(dx, dy) < MIRROR_RANGE;
}

export function createMirrors(scene: THREE.Scene, maxWidth: number) {
  const list = MIRRORS.map((m) => {
    const r = new Reflector(new THREE.PlaneGeometry(m.w, m.h), { textureWidth: maxWidth, textureHeight: Math.round(maxWidth * 0.625), multisample: 2, clipBias: 0, color: new THREE.Color().setRGB(0.47, 0.47, 0.46) });   // overlay at 0.5 = unchanged; a touch under it so the glass reads as glass
    r.position.set(m.at[0] + m.out[0] * LIFT_OFF, m.up, -(m.at[1] + m.out[1] * LIFT_OFF));
    r.rotation.y = Math.atan2(m.out[0], -m.out[1]);                       // the plane faces +z (plan south) until turned
    r.name = `mirror_${m.id}`; r.visible = false;
    // the ambient-occlusion pass draws the scene again with one override material: a second reflection made then would be thrown away
    const render = r.onBeforeRender;
    r.onBeforeRender = function (...a: Parameters<typeof render>) { if (!a[1].overrideMaterial) render.apply(this, a); };
    scene.add(r);
    return { m, r };
  });
  return {
    update(camera: THREE.Camera) { for (const { m, r } of list) r.visible = mirrorNear(m, camera.position.x, -camera.position.z); },
    /** Draws each mirror once off screen, while the loader or the lift still covers the view: the first sight of one otherwise stalled a walk by up to 0.4 s (shader and buffer made then). */
    warm(renderer: THREE.WebGLRenderer) {
      const cam = new THREE.PerspectiveCamera(68, 1.6, 0.05, 100), rt = new THREE.WebGLRenderTarget(64, 40, { type: THREE.HalfFloatType }), prev = renderer.getRenderTarget();
      for (const { m, r } of list) {
        cam.position.set(m.at[0] + m.out[0] * 1.2, m.up, -(m.at[1] + m.out[1] * 1.2)); cam.lookAt(m.at[0], m.up, -m.at[1]); cam.updateMatrixWorld();
        r.visible = true; renderer.setRenderTarget(rt); renderer.render(scene, cam); r.visible = false;
      }
      renderer.setRenderTarget(prev); rt.dispose();
    },
    hide() { for (const { r } of list) r.visible = false; },
    dispose() { for (const { r } of list) { r.dispose(); r.geometry.dispose(); r.removeFromParent(); } },
  };
}
