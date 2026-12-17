import { SPEC_SCHEMA, type CameraSpec, type ClipDir, type EdgeKind, type EdgeStatus, type SpecEdge, type SpecNode } from "./types";

/** Thrown by parseCameraSpec. `problems` lists every violation found (not only the first). */
export class CameraSpecError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`camera-spec: ${problems.length} problem(s):\n  - ${problems.join("\n  - ")}`);
    this.name = "CameraSpecError";
    this.problems = problems;
  }
}

const KINDS: EdgeKind[] = ["turn", "spur", "pullup", "topsky", "spoke-new", "turn-retime"];
const STATUSES: EdgeStatus[] = ["shipped", "to-render", "disabled"];
const DIRS: ClipDir[] = ["orbit", "fly"];
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === "string" && v.length > 0;

/**
 * Structural and cross-reference validation of the spec. Pure (no file access). Throws CameraSpecError listing every problem:
 * a missing node, an edge into an unknown node, an edge without a clip, a bad frame count, and so on.
 */
export function parseCameraSpec(raw: unknown): CameraSpec {
  const p: string[] = [];
  if (!isObj(raw)) throw new CameraSpecError(["root is not an object"]);
  if (raw.schema !== SPEC_SCHEMA) p.push(`schema is ${JSON.stringify(raw.schema)}, expected ${SPEC_SCHEMA}`);
  if (raw.fps !== 24) p.push(`fps must be 24 (the renders are 24 fps), got ${JSON.stringify(raw.fps)}`);

  // nodes
  const nodes: SpecNode[] = Array.isArray(raw.nodes) ? (raw.nodes as SpecNode[]) : [];
  if (!Array.isArray(raw.nodes)) p.push("nodes must be an array");
  const byId = new Map<string, SpecNode>();
  for (const [i, n] of nodes.entries()) {
    if (!isObj(n) || !isStr(n.id)) { p.push(`nodes[${i}] has no id`); continue; }
    if (byId.has(n.id)) p.push(`node ${n.id} is listed twice`);
    byId.set(n.id, n);
    if (!["L", "P", "*"].includes(n.set as string)) p.push(`node ${n.id}: set must be L, P or *`);
    if (n.kind === "side" && !isInt(n.stop)) p.push(`node ${n.id}: a side needs an integer stop`);
    if (n.kind === "gallery" && !isInt(n.hub)) p.push(`node ${n.id}: a gallery needs an integer hub`);
    if (!["side", "gallery", "sky"].includes(n.kind as string)) p.push(`node ${n.id}: kind must be side, gallery or sky`);
    if (!isStr(n.camera)) p.push(`node ${n.id}: missing registry camera id`);
  }
  const LOC = nodes.find((n) => n.kind === "sky");
  if (!LOC) p.push("no sky node (location) in nodes");

  // orientations: the stops must be the side nodes of that set, in stop order
  const ori = isObj(raw.orientations) ? raw.orientations : {};
  for (const set of ["L", "P"] as const) {
    const o = ori[set] as { stops?: unknown; aspect?: unknown; outRes?: unknown } | undefined;
    if (!isObj(o)) { p.push(`orientations.${set} is missing`); continue; }
    if (!Array.isArray(o.stops) || o.stops.length !== 4) { p.push(`orientations.${set}.stops must list 4 side ids`); continue; }
    o.stops.forEach((id, k) => {
      const n = byId.get(id as string);
      if (!n) p.push(`orientations.${set}.stops[${k}] = ${String(id)} is not a node (missing node)`);
      else if (n.kind !== "side" || n.set !== set || n.stop !== k) p.push(`orientations.${set}.stops[${k}] = ${String(id)} must be the side with set ${set} and stop ${k}`);
    });
    if (!isStr(o.aspect) || !Array.isArray(o.outRes) || o.outRes.length !== 2) p.push(`orientations.${set}: aspect and outRes [w, h] are required`);
  }

  // motion styles
  const ms = isObj(raw.motionStyles) ? raw.motionStyles : {};
  if (!isObj(raw.motionStyles)) p.push("motionStyles is missing");
  for (const [name, s] of Object.entries(ms)) {
    if (!isObj(s) || !isStr(s.path) || !isInt(s.frames) || (s.frames as number) < 2) p.push(`motionStyles.${name}: path and frames (integer >= 2) are required`);
  }

  // clip naming
  const cn = isObj(raw.clipNaming) ? raw.clipNaming : undefined;
  if (!cn || !isStr(cn.template)) p.push("clipNaming.template is missing");
  else for (const tok of ["{folder}", "{clip}", "{dir}"]) if (!(cn.template as string).includes(tok)) p.push(`clipNaming.template lacks ${tok}`);

  // tokens
  const tk = isObj(raw.tokens) ? raw.tokens : undefined;
  const tm = tk && isObj(tk.timingMs) ? tk.timingMs : undefined;
  if (!tm) p.push("tokens.timingMs is missing");
  else for (const k of ["label", "cue", "skip", "clipFallback", "dissolveFallback", "brake", "mapFade", "preloadSettled"]) {
    if (!isNum(tm[k]) || (tm[k] as number) <= 0) p.push(`tokens.timingMs.${k} must be a positive number`);
  }
  if (!tk || !isObj(tk.clipInOut) || !isStr(tk.clipInOut.baked)) p.push("tokens.clipInOut.baked is missing");

  // defaults
  const df = isObj(raw.defaults) ? raw.defaults : undefined;
  if (!df) p.push("defaults is missing");
  else for (const k of ["flySeconds", "flyL", "pullupSeconds", "ringL"]) if (!isNum(df[k]) || (df[k] as number) <= 0) p.push(`defaults.${k} must be a positive number`);

  // edges
  const edges: SpecEdge[] = Array.isArray(raw.edges) ? (raw.edges as SpecEdge[]) : [];
  if (!Array.isArray(raw.edges)) p.push("edges must be an array");
  const keys = new Set<string>();
  const clipSeen = new Map<string, string>();
  for (const [i, e] of edges.entries()) {
    const where = `edges[${i}]${isStr(e?.key) ? ` (${e.key})` : ""}`;
    if (!isObj(e) || !isStr(e.key)) { p.push(`${where}: key is missing`); continue; }
    if (keys.has(e.key)) p.push(`${where}: duplicate key`);
    keys.add(e.key);
    if (!["L", "P"].includes(e.set as string)) p.push(`${where}: set must be L or P`);
    if (!KINDS.includes(e.kind as EdgeKind)) p.push(`${where}: unknown kind ${String(e.kind)}`);
    if (!STATUSES.includes(e.status as EdgeStatus)) p.push(`${where}: status must be shipped, to-render or disabled`);
    if (!DIRS.includes(e.dir as ClipDir)) p.push(`${where}: dir must be orbit or fly`);
    if (!isStr(e.motion) || !(e.motion in ms)) p.push(`${where}: motion ${String(e.motion)} is not in motionStyles`);
    for (const end of [e.a, e.b]) {
      if (!isStr(end) || !byId.has(end)) p.push(`${where}: endpoint ${String(end)} is not a node (missing node)`);
    }
    const A = byId.get(e.a), B = byId.get(e.b);
    if (A && A.set !== "*" && A.set !== e.set) p.push(`${where}: endpoint ${e.a} belongs to set ${A.set}`);
    if (B && B.set !== "*" && B.set !== e.set) p.push(`${where}: endpoint ${e.b} belongs to set ${B.set}`);
    if (e.kind === "spur" && A && B) {
      if (B.kind !== "gallery" || A.kind !== "side" || B.hub !== A.stop) p.push(`${where}: a spur runs from the hub side (stop = hub) to a gallery`);
    }
    if (e.kind === "pullup" && B && B.kind !== "sky") p.push(`${where}: a pull-up ends at the sky (location) node`);
    if ((e.kind === "turn" || e.kind === "turn-retime") && A && B) {
      if (A.kind !== "side" || B.kind !== "side") p.push(`${where}: a ring leg joins two sides`);
      else if (!isInt(e.stop) || A.stop !== e.stop) p.push(`${where}: stop must be the stop of a`);
    }
    if (!isStr(e.clip) || !/^[A-Za-z0-9_]+$/.test(e.clip)) p.push(`${where}: clip name is missing or has characters outside [A-Za-z0-9_]`);
    else {
      const id = `${e.dir}/${e.clip}`;
      if (clipSeen.has(id)) p.push(`${where}: clip ${id} is already used by ${clipSeen.get(id)}`);
      clipSeen.set(id, e.key);
    }
    if (!isInt(e.frames) || e.frames < 2) p.push(`${where}: frames must be an integer >= 2`);
    if (!isNum(e.L) || e.L <= 0) p.push(`${where}: L must be a positive number (perceptual length, degrees)`);
    if ((e.kind === "turn" || e.kind === "turn-retime") && typeof e.ring !== "boolean") p.push(`${where}: ring legs need ring: true|false`);
    if (e.replaces !== undefined && !keys.has(e.replaces) && !edges.some((x) => x.key === e.replaces)) p.push(`${where}: replaces ${e.replaces} is not an edge`);
  }

  if (p.length) throw new CameraSpecError(p);
  return raw as unknown as CameraSpec;
}

/** Blob of the clip URL for an edge in one direction (the same template the generator writes). */
export function clipUrlOf(spec: CameraSpec, e: Pick<SpecEdge, "dir" | "clip">, dir: "fwd" | "rev"): string {
  return spec.clipNaming.template
    .replace("{folder}", spec.clipNaming.folders[e.dir])
    .replace("{clip}", e.clip)
    .replace("{dir}", dir === "fwd" ? spec.clipNaming.dirFwd : spec.clipNaming.dirRev);
}
