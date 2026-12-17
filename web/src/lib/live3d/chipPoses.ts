/*
 * Live 3D walk: the "settled pose" each room chip ends in (audit D-3 / B-05), as pure data plus a validator. No three.js, no DOM: tested in node.
 *
 * Why: a chip walk ends with the arrival turn (viewer.ts arrivalYaw: longest clear sight line to a wall-height obstacle), which at Bedroom 1 faces the wardrobe
 * wall / the open door with the black TV unit 0.6 m to the right, and at the Dining and Living nodes sits within 0.2-0.4 m of furniture. These poses are chosen
 * from nav.json: each faces into its room, keeps its distance from tall furniture, walls and door leaves, and keeps a black TV out of frame.
 *
 * Frame and units: plan metres in the Blender frame (x east, y north), yaw in the viewer's own degrees (raw yaw: forward = (-sin yaw, cos yaw), so 0 faces north,
 * 90 west, 180 south, -90 east), pitch in degrees (negative looks down). Same conventions as LiveWalk's CURATED_VIEW.
 *
 * With the corrected geometry (B2 + G1/G2, 2026-12-10: Bedroom 2 door in the vestibule bay, inward main door) the Arrival court (S0), Vestibule (S1) and Bedroom 2 (S7)
 * have settled poses too, validated against the new nav.json. Toilet 2 (S8) has one since 2026-12-13.
 */
import { WALK_R, FACE_STANDOFF, buildWorld, clearance, faceDistance, type Nav, type Pt, type World } from "./collision";
import { DOORS, hullDistance, leafHull, openHull, sightDistance } from "./doors";

export interface PoseWaiver { rule: "tall" | "wall" | "nose"; /** the smallest value that is accepted for this pose */ min: number; why: string }
export interface ChipPose {
  node: string; label: string;
  x: number; y: number; yaw: number; pitch?: number; fov?: number;
  /** the nav.json room ids the pose belongs to (obstacles in other rooms do not count as "furniture" for it; walls and leaves always count) */
  rooms: string[];
  /** a rule the plan cannot meet here, with the lowest accepted value and the reason */
  waive?: PoseWaiver[];
  note: string;
}

export const CHIP_POSES: Record<string, ChipPose> = {
  S0: { node: "S0", label: "Arrival court", x: -4.6, y: 7.6, yaw: -150, rooms: ["arrival-court"], note: "Stands in the middle of the court, 1.9 m south of the lift hand-off pose (-4.3, 9.5), and looks south-south-east across the court to the main door (the lift walk-out faces the same door, so the buyer can walk straight on). Clear of everything (1.35 m), nothing waived." },
  S1: { node: "S1", label: "Vestibule", x: -0.9, y: 3.6, yaw: -90, rooms: ["vestibule"], note: "2026-12-10 (recorded walkthrough review): the pose now looks EAST into the home from the vestibule (the closed Bedroom 2 door dead ahead filled the view with a flat oak leaf). Previously: looks west-south-west along the vestibule: the shoe cabinet on the left, the console and mirror on the right, the Bedroom 2 door dead ahead 1.8 m away (open, the bay and the room beyond), the main door at the right edge. The pose between the shoe cabinet and the console has 1.5 m between them, so the 0.9 m furniture rule is waived to 0.70. The alternative (-0.4, 3.3, yaw -90) needs no waiver but stands on the living opening and faces the living room, not the vestibule.",
    waive: [{ rule: "tall", min: 0.70, why: "1.5 m between the shoe cabinet and the console" }] },
  S3: { node: "S3", label: "Living", x: 1.0, y: 3.4, yaw: 215, rooms: ["living-dining"], note: "Stands inside the room (the old node sat 0.2 m from the side table) and looks south-east across the seating to the balcony glazing, with the slat-wall TV 59 degrees off to the right, out of frame." },
  S4: { node: "S4", label: "Dining", x: 3.65, y: 5.0, yaw: 60, rooms: ["living-dining"], note: "East end of the table looking west along it to the sideboard. The table, chairs and glazing leave 0.58 m here at best (the gap between the table and the sliding glass is 1.16 m), so two rules are waived.",
    waive: [{ rule: "tall", min: 0.55, why: "dining table top 0.77 m high, 0.58 m away: the widest gap the room has" }, { rule: "wall", min: 0.55, why: "the sliding glass is 0.58 m from the only free strip" }, { rule: "nose", min: 0.65, why: "chair backs (0.94 m high) 0.7 m ahead along the table" }] },
  S5: { node: "S5", label: "Kitchen", x: 2.6, y: 8.5, yaw: -68, rooms: ["kitchen"], note: "Looks east-north-east along the counter run: the base and upper units fill the frame (the east wall is 1.7 m away, so the upper cabinets at 2.4 m are inside the frame, not cropped), the window above the counter 7 degrees left of centre, the tall units behind the left shoulder. The old pose (2.9, 8.3, -50) looked 45 degrees toward the north wall and its doors: a blank third on the left, and the upper units cropped." },
  S6: { node: "S6", label: "Balcony", x: 4.95, y: 1.4, yaw: 215, pitch: -8, rooms: ["balcony-east"], note: "2026-12-13: turned 20 degrees from due-south-along-the-deck (yaw 195), which put the planter drum in the middle of the frame. Looks south-south-east over the rail: the skyline is centred, the next tower frames the left and the drum sits in the right third; tilted down 8 degrees so the ground and rail take the lower part of the frame. 2026-12-14: the planter moved to the south-west end and the column drawn on the sheet stands about where it was, full height." },
  S8: { node: "S8", label: "Toilet 2", x: -7.3, y: 4.7, yaw: 72, pitch: -8, rooms: ["toilet-2"], note: "2026-12-13: without a pose the arrival turn looked back out of the door into Bedroom 2. Stands just east of the node and looks west: rain head and niche behind the shower screen, basin, vanity and the whole mirror under its cove. No WC in frame or in the mirror (checked in the viewer: keep the yaw at 60 or more).",
    waive: [{ rule: "tall", min: 0.35, why: "the room is 2 m wide: the fittings leave little room at the only standing strip" }] },
  S9: { node: "S9", label: "Bedroom 1", x: -1.0, y: 1.1, yaw: 100, pitch: -4, rooms: ["bedroom-1"], note: "Where the buyer stands just inside the door, turned to look west along the bed: the bed fills the lower centre and the headboard wall (with its two bedside tables) is 2.8 m ahead; the window and its curtain are the left quarter of the frame (bearings 127 to 150 of a 55 to 155 frame), the wardrobe wall a slim right edge, 2 to 3.8 m away. The black TV unit is 110 degrees behind the right shoulder. Pitched 4 degrees down to read the bed.",
    waive: [{ rule: "tall", min: 0.7, why: "bed edge and TV unit are each 0.73 m away: the strip between them is 1.3 m wide" }, { rule: "nose", min: 0.7, why: "the bed's foot is 0.74 m ahead: the hull's 1.045 m is the headboard, the mattress edge is about 0.5 m, and it fills the lower third on purpose" }] },
  S7: { node: "S7", label: "Bedroom 2", x: -7.4, y: 1.9, yaw: -125, pitch: -8, rooms: ["bedroom-2"], note: "Stands at the foot of the bed and looks south-east along it: the bed and headboard wall ahead, the window and the city on the right. The black TV is behind the shoulder, out of frame. (Until 2026-12-13 yaw -60, back towards the bay: mostly blank wall and doorway.)" },
  S10: { node: "S10", label: "Bedroom 3", x: 0.25, y: 10.0, yaw: 40, rooms: ["bedroom-3"], note: "Looks north-west across the room to the chairs and the curtain wall; the black TV unit is 60 degrees off to the right, out of frame.",
    waive: [{ rule: "tall", min: 0.75, why: "the wardrobe door is 0.78 m away, behind the camera" }] },
};

/** Chips deliberately left alone (none: Toilet 2 got a pose on 2026-12-13). */
export const CHIP_UNCHANGED: Record<string, string> = {};

/**
 * Waypoints for walks that must not take the planner's shortest line. The shortest line from the Living side to Bedroom 1 cuts the corner of the slat wall at
 * (0, 2.3) and ran 0.46 m from the slat/TV wall (D-3 smear), then hugs the Bedroom 1 TV unit. The door of Bedroom 1 is pinched (0.55 m between the wardrobe end at
 * x -0.95 and the open leaf at x -0.37): the walker must pass it at x -0.66. Keys are "<from>><to>"; the "*" from applies to any other start.
 */
export const CHIP_ROUTES: Record<string, Pt[]> = {
  "*>S9": [[0.9, 3.5], [-0.35, 3.4], [-0.66, 2.8], [-0.66, 1.75]],
  "S2>S9": [[0.95, 3.4], [-0.35, 3.4], [-0.66, 2.8], [-0.66, 1.75]],
  "S1>S9": [[-0.66, 2.8], [-0.66, 1.75]],
};
/** Waypoints for a walk from `from` to `to`, or null for the planner's own route. S1 and S9 itself are not Living-side starts. */
export function chipVia(from: string | null, to: string): Pt[] | null {
  if (to !== "S9" || from === "S9") return null;
  return CHIP_ROUTES[`${from}>${to}`] ?? (from === "S0" || from === "S7" || from === "S8" ? null : CHIP_ROUTES["*>S9"]!);
}

/** Join the planner's route through each waypoint. `plan` is the viewer's findPath bound to its grid. Null when any leg fails (use the direct route then). */
export function composeRoute(plan: (a: Pt, b: Pt) => Pt[] | null, from: Pt, via: Pt[], to: Pt): Pt[] | null {
  const stops = [from, ...via, to], out: Pt[] = [];
  for (let i = 0; i < stops.length - 1; i++) {
    const leg = plan(stops[i]!, stops[i + 1]!); if (!leg) return null;
    for (const p of leg) { const q = out[out.length - 1]; if (!q || Math.hypot(q[0] - p[0], q[1] - p[1]) > 1e-6) out.push(p); }
  }
  return out;
}

// ------------------------------------------------------------------------------------------------------------- validator
const WALLISH = /^(wall|flute|mull|pane|slider|column|rail|bed\d_ext|door|lift_|court_clad|t2_wall|t2_south|k_splash|k_upper)/;
const TVISH = /(^|_)tv$/;
export interface PoseLimits { tall: number; wall: number; nose: number; face: number; tvHalfAngle: number }
export const POSE_LIMITS: PoseLimits = { tall: 0.9, wall: 0.6, nose: 1.0, face: FACE_STANDOFF, tvHalfAngle: 55 };
export interface PoseCheck { ok: boolean; issues: string[]; waived: string[]; metrics: { clear: number; wall: number; tall: number; leaf: number; face: number; nose: number; tvAngle: number } }

const fwd = (yawDeg: number): Pt => { const a = (yawDeg * Math.PI) / 180; return [-Math.sin(a), Math.cos(a)]; };

/** Check a pose against nav.json (obstacles, rooms, door leaves in both their baked-open and closed positions). */
export function validatePose(nav: Nav, pose: ChipPose, limits: PoseLimits = POSE_LIMITS, w: World = buildWorld(nav)): PoseCheck {
  const { x, y } = pose, [fx, fy] = fwd(pose.yaw), z1 = new Map(nav.obstacles.map((o) => [o.n, o.z1]));
  const rects = nav.rooms.filter((r) => pose.rooms.includes(r.id)).map((r) => r.rect);
  const inRoom = (cx: number, cy: number) => rects.some((r) => cx >= r[0] - 0.15 && cx <= r[2] + 0.15 && cy >= r[1] - 0.15 && cy <= r[3] + 0.15);
  const leafHulls: Pt[][] = [];
  for (const d of DOORS) { const b = openHull(nav, d.id); if (b) leafHulls.push(b, leafHull(d, b, 0)); }
  const doorIds = new Set(DOORS.map((d) => d.id));
  let wall = Infinity, tall = Infinity;
  for (const p of w.polys) {
    const d = hullDistance(p.h, x, y), zt = z1.get(p.n) ?? 0;
    if (WALLISH.test(p.n) && !doorIds.has(p.n)) wall = Math.min(wall, d);
    else if (!doorIds.has(p.n) && zt > 0.7 && inRoom((p.x0 + p.x1) / 2, (p.y0 + p.y1) / 2)) tall = Math.min(tall, d);
  }
  const leaf = Math.min(...leafHulls.map((h) => hullDistance(h, x, y)));
  const face = faceDistance(leafHulls, x, y, fx, fy);
  const nose = sightDistance(w, z1, x, y, (pose.yaw * Math.PI) / 180, 8, 0.7);
  let tvAngle = 999;
  for (const p of w.polys) {
    if (!TVISH.test(p.n)) continue;
    const dx = (p.x0 + p.x1) / 2 - x, dy = (p.y0 + p.y1) / 2 - y, d = Math.hypot(dx, dy);
    if (d > 6 || sightDistance(w, z1, x, y, Math.atan2(-dx, dy), 12, 1.2) < d - 0.4) continue;   // too far, or hidden behind a wall
    tvAngle = Math.min(tvAngle, (Math.acos(Math.max(-1, Math.min(1, (dx * fx + dy * fy) / d))) * 180) / Math.PI);
  }
  const m = { clear: clearance(w, x, y), wall, tall, leaf, face, nose, tvAngle };
  const issues: string[] = [], waived: string[] = [];
  const rule = (name: PoseWaiver["rule"], value: number, min: number, text: string) => {
    if (value >= min) return;
    const wv = pose.waive?.find((q) => q.rule === name);
    if (wv && value >= wv.min) waived.push(`${text} (waived to ${wv.min}: ${wv.why})`); else issues.push(text);
  };
  if (m.clear < WALK_R) issues.push(`inside geometry: clearance ${m.clear.toFixed(2)} < ${WALK_R}`);
  if (!rects.some((r) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3])) issues.push("outside its room rectangle");
  rule("wall", Math.min(wall, leaf), limits.wall, `wall or leaf ${Math.min(wall, leaf).toFixed(2)} m < ${limits.wall}`);
  rule("tall", tall, limits.tall, `furniture over 0.7 m high ${tall.toFixed(2)} m < ${limits.tall}`);
  rule("nose", nose, limits.nose, `facing an obstacle ${nose.toFixed(2)} m ahead < ${limits.nose}`);
  if (face < limits.face) issues.push(`looking at a door leaf face from ${face.toFixed(2)} m < ${limits.face}`);
  if (tvAngle < limits.tvHalfAngle) issues.push(`a black TV is ${Math.round(tvAngle)} degrees off the view line (< ${limits.tvHalfAngle}) and not hidden`);
  return { ok: issues.length === 0, issues, waived, metrics: m };
}

/** Closest approach (m) of a route to the named obstacles (prefix match on the obstacle name), sampled every 5 cm. */
export function routeClearance(w: World, route: Pt[], names: RegExp): number {
  const polys = w.polys.filter((p) => names.test(p.n)); let best = Infinity;
  for (let i = 0; i < route.length - 1; i++) {
    const a = route[i]!, b = route[i + 1]!, n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.05));
    for (let k = 0; k <= n; k++) { const px = a[0] + ((b[0] - a[0]) * k) / n, py = a[1] + ((b[1] - a[1]) * k) / n; for (const p of polys) best = Math.min(best, hullDistance(p.h, px, py)); }
  }
  return best;
}
