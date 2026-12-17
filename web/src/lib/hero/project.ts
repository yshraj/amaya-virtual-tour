/*
 * Pinhole projection of site points into a rendered still, from the camera sidecar (no three.js needed).
 * Frames: site metres (x east of the site axis, y along the row of towers, z up; tower B core at the origin) = Blender world;
 * three.js / sidecar frame = (x, z, -y). Image: mask pixels of the sidecar `size`, origin top left.
 * Checked against the TOPB pick mask: the projected floor plate of level 29 lies 93 % on the tower's pixels, and the site's
 * +y axis comes out 13.64 degrees clockwise from image up (the site's offset from true north).
 */

export interface ProjCam {
  size: [number, number];
  position: [number, number, number];
  quaternion: [number, number, number, number];
  lensMm: number;
  sensorWidthMm: number;
  shiftX: number;
  shiftY: number;
}

/** Ground floor 7.5 m, floor to floor 3.445 m (siteframe): the floor level of a storey. */
export const levelZ = (level: number) => 7.5 + (level - 1) * 3.445;
/** Tower offsets along site y (register `_meta.coords`). */
export const TOWER_Y: Record<string, number> = { A: -56.1, B: 0, C: 56.1 };

export function projector(cam: ProjCam) {
  const [W, H] = cam.size;
  const [px, py, pz] = cam.position;
  const [qx, qy, qz, qw] = cam.quaternion;
  const f = (cam.lensMm / cam.sensorWidthMm) * W;
  // rotate by the conjugate quaternion (world -> camera)
  const cx = -qx, cy = -qy, cz = -qz, cw = qw;
  const toCam = (x: number, y: number, z: number): [number, number, number] => {
    const tx = 2 * (cy * z - cz * y), ty = 2 * (cz * x - cx * z), tz = 2 * (cx * y - cy * x);
    return [x + cw * tx + (cy * tz - cz * ty), y + cw * ty + (cz * tx - cx * tz), z + cw * tz + (cx * ty - cy * tx)];
  };
  /** Site point -> [u, v, depth] in mask pixels (depth in metres along the view axis). */
  const project = (x: number, y: number, z: number): [number, number, number] => {
    const [vx, vy, vz] = toCam(x - px, z - py, -y - pz);
    const d = -vz;
    return [W / 2 + (f * vx) / d + cam.shiftX * W, H / 2 - (f * vy) / d - cam.shiftY * W, d];
  };
  /** Pixels per metre of a horizontal plane at height z seen straight down (top views). */
  const scaleAt = (z: number) => f / Math.abs(py - z);
  return { project, scaleAt, focal: f };
}

/** A home's register outline at a level, in site metres. */
export const toSite = (tower: string, poly: [number, number][]): [number, number][] => poly.map(([x, y]) => [x, y + (TOWER_Y[tower] ?? 0)]);
