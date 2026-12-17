import * as THREE from "three";
import type { CameraSidecar, ImageFit } from "@/types/camera";

/*
 * Registered camera: a three.js camera that exactly matches a Blender render, so live 3D overlays
 * (pick masks, highlights) line up pixel-for-pixel with a pre-rendered still shown with CSS object-fit.
 *
 * TypeScript port of spike/web/src/registeredCamera.js (proven in the spike's registration tests,
 * spike/web/scripts/test-registration.mjs). The maths is intentionally IDENTICAL to the spike:
 *   - lens shift is applied by offsetting an asymmetric frustum (not setViewOffset);
 *   - the visible part of the image for object-fit cover/contain is cropped out of that frustum and
 *     written straight into projectionMatrix via makePerspective(left, right, top, bottom, near, far).
 * Do not "simplify" this without re-running a registration test against a real Blender render.
 */

export interface Frustum {
  left: number;
  right: number;
  bottom: number;
  top: number;
}

export interface VisibleRect {
  x: number;
  y: number;
  w: number;
  h: number;
  scale: number;
}

/**
 * Near-plane frustum of the full rendered image, including Blender lens shift.
 * Blender: with sensor_fit HORIZONTAL the shift unit is the image width (BKE_camera_params_compute_viewplane).
 */
export function imageFrustum(cam: CameraSidecar, near: number): Frustum {
  const [W, H] = cam.size;
  if (cam.sensorFit !== "HORIZONTAL" && !(cam.sensorFit === "AUTO" && W >= H)) {
    throw new Error(`sensorFit ${cam.sensorFit} not supported (HORIZONTAL, or AUTO with a landscape image)`);
  }
  const k = near / cam.lensMm;
  const sx = cam.sensorWidthMm;
  const sy = sx * (H / W);
  const dx = cam.shiftX * sx * k;
  const dy = cam.shiftY * sx * k;
  return {
    left: -(sx / 2) * k + dx,
    right: (sx / 2) * k + dx,
    bottom: -(sy / 2) * k + dy,
    top: (sy / 2) * k + dy,
  };
}

/** Visible part of the image, in image pixels, for object-fit: cover (centred) or contain. */
export function visibleRect(imgW: number, imgH: number, vw: number, vh: number, fit: ImageFit = "cover"): VisibleRect {
  const s = fit === "cover" ? Math.max(vw / imgW, vh / imgH) : Math.min(vw / imgW, vh / imgH);
  const w = vw / s;
  const h = vh / s;
  return { x: (imgW - w) / 2, y: (imgH - h) / 2, w, h, scale: s };
}

export interface RegisteredCameraOptions {
  /** Debug only: drop lens shift to show the mis-registration it causes. */
  ignoreShift?: boolean;
}

export class RegisteredCamera extends THREE.PerspectiveCamera {
  // Declared optional because THREE.PerspectiveCamera's constructor calls updateProjectionMatrix()
  // before these fields are assigned (same guard as the spike's `if (!this.cam)`).
  cam?: CameraSidecar;
  viewportSize: [number, number] = [1, 1];
  fit: ImageFit = "cover";

  constructor(cam: CameraSidecar, { ignoreShift = false }: RegisteredCameraOptions = {}) {
    super(30, 16 / 9, cam.clipStart, cam.clipEnd);
    this.cam = ignoreShift ? { ...cam, shiftX: 0, shiftY: 0 } : cam;
    this.position.fromArray(cam.position);
    this.quaternion.fromArray(cam.quaternion);
    this.viewportSize = [cam.size[0], cam.size[1]];
    this.fit = "cover";
    this.updateMatrixWorld(true);
    this.updateProjectionMatrix();
  }

  /** Call on every viewport resize (CSS pixels), with the same fit the <img> uses. */
  setViewport(vw: number, vh: number, fit: ImageFit = "cover"): void {
    this.viewportSize = [vw, vh];
    this.fit = fit;
    this.aspect = vw / vh;
    this.updateProjectionMatrix();
  }

  override updateProjectionMatrix(): void {
    if (!this.cam) return super.updateProjectionMatrix();
    const [W, H] = this.cam.size;
    const [vw, vh] = this.viewportSize;
    const f = imageFrustum(this.cam, this.near);
    const r = visibleRect(W, H, vw, vh, this.fit);
    const fx = (px: number) => f.left + (f.right - f.left) * (px / W);
    const fy = (py: number) => f.top - (f.top - f.bottom) * (py / H);
    this.projectionMatrix.makePerspective(fx(r.x), fx(r.x + r.w), fy(r.y), fy(r.y + r.h), this.near, this.far);
    this.projectionMatrixInverse.copy(this.projectionMatrix).invert();
  }
}
