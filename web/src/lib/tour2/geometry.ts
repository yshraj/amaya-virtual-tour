/*
 * Frame maths (pure). Local data frame: metres, +x east, +y north, +z up. Heading contract (from the data): an equirect panorama's
 * centre (u = 0.5) faces east for every node; u grows to the right, which is south (-y). lon = atan2(-dy, dx) in degrees, lat = atan2(dz, hypot(dx, dy)).
 * Three.js frame used by the viewer: X = east, Y = up (local z), Z = south (= -local y). Then u = atan2(d.z, d.x)/2pi + 0.5 and v = 0.5 - asin(d.y)/pi
 * (v measured from the top row of the image), which is the same convention as lon/lat.
 */
export type V3 = [number, number, number];

export const DEG = Math.PI / 180;
export const wrapDeg = (a: number) => { const r = ((a + 180) % 360 + 360) % 360 - 180; return r === -180 ? 180 : r; };
export const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

/** Unit direction in the local frame for a lon/lat in degrees. */
export function localDir(lon: number, lat: number): V3 {
  const cl = Math.cos(lat * DEG);
  return [cl * Math.cos(lon * DEG), -cl * Math.sin(lon * DEG), Math.sin(lat * DEG)];
}
/** lon/lat (degrees) of a local-frame direction, same convention as the data's link.lon. */
export function lonLatOf(d: V3): { lon: number; lat: number } {
  return { lon: (Math.atan2(-d[1], d[0]) / DEG), lat: Math.atan2(d[2], Math.hypot(d[0], d[1])) / DEG };
}
/** Local frame -> three.js frame (X east, Y up, Z south). */
export const toThree = (p: V3): V3 => [p[0], p[2], -p[1]];

/** Hotspot latitude toward a linked node: a floor marker, seen from eye height, at distance min(dist, 2.4) m (data rule). */
export const hotspotLat = (eye: number, dist: number) => -Math.atan2(eye, Math.min(dist, 2.4)) / DEG;

/** Where the floor marker sits in the local frame: on the floor, `r` metres from the node in the link's direction. */
export function floorMarkerLocal(node: { xy: [number, number] }, lon: number, dist: number): V3 {
  const r = Math.min(dist, 2.4);
  const d = localDir(lon, 0);
  return [node.xy[0] + d[0] * r, node.xy[1] + d[1] * r, 0];
}

/** Equirect uv (v from the top row) of a three.js direction: the shader and the tile geometry both use this. */
export function equirectUv(d: V3): [number, number] {
  const len = Math.hypot(d[0], d[1], d[2]) || 1;
  const x = d[0] / len, y = d[1] / len, z = d[2] / len;
  return [Math.atan2(z, x) / (2 * Math.PI) + 0.5, 0.5 - Math.asin(Math.max(-1, Math.min(1, y))) / Math.PI];
}
/** Three.js direction for an equirect (u, v) with v from the top row. Inverse of equirectUv. */
export function threeDirOfUv(u: number, v: number): V3 {
  const lon = (u - 0.5) * 2 * Math.PI, lat = (0.5 - v) * Math.PI;
  return [Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)];
}

/** Keyboard and screen-reader order of a node's walk markers: left to right as seen from the node's starting heading. */
export function markerOrder<T extends { lon: number }>(links: T[], lookLon: number): T[] {
  return [...links].sort((a, b) => wrapDeg(a.lon - lookLon) - wrapDeg(b.lon - lookLon));
}

/** Minimap view cone: the image centre faces east; heading turns it clockwise on the plan (svg y goes down = south). */
export function viewCone(x: number, y: number, headingDeg: number, halfAngleDeg = 14, length = 2.2) {
  const a = headingDeg * DEG, f = halfAngleDeg * DEG;
  const p = (t: number) => `${x + length * Math.cos(a + t)},${y + length * Math.sin(a + t)}`;
  return `M${x},${y} L${p(-f)} A${length},${length} 0 0 1 ${p(f)} Z`;
}

/** Minimap position of a node: its local xy shifted into the plan frame (tour.to_site), with svg y = -y. */
export function planDot(xy: [number, number], toSite: { dx: number; dy: number }): [number, number] {
  return [xy[0] + toSite.dx, -(xy[1] + toSite.dy)];
}
