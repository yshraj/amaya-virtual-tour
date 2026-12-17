// P7-D4: walk-<tour>.json schema (segments of the scroll walkthrough). Pure TypeScript, no DOM.
// Written against docs/amaya-exec-p7/INT/WALK_SCHEMA.md as far as it exists (the interior lane is still finalising it):
// required fields below are the minimum the player needs. Extra fields are ignored, never rejected.
// Beats may be given as plain numbers (seconds into the segment) or as { t, label? } objects.

export type Tier = 720 | 1080;
export type Gop = "g6" | "g12" | "intra";
export type DissolvePolicy = "dissolve" | "cut" | "none";

export interface ClipRef {
  url: string;
  bytes?: number;
}

/** Dev-only: where the frame index is written into the picture (synthetic clips). Ignored by the product path. */
export interface CodeLayout {
  x0: number;
  y0: number;
  pitch: number;
  w: number;
  h: number;
  bits: number;
}

export interface WalkBeat {
  t: number;
  label: string;
}

export interface WalkSegment {
  id: string;
  from: string;
  to: string;
  frames: number;
  fps: number;
  duration: number;
  length_m?: number;
  clips: Partial<Record<`${Tier}`, Partial<Record<Gop, ClipRef>>>>;
  beats: WalkBeat[];
  dissolve: DissolvePolicy;
  headings?: number[];
  bounds?: { min: [number, number]; max: [number, number] };
  stills?: { start?: string; end?: string };
  code?: CodeLayout;
}

export interface WalkManifest {
  tour: string;
  segments: WalkSegment[];
}

export class WalkSchemaError extends Error {
  constructor(public readonly path: string, message: string) {
    super(`walk manifest: ${path}: ${message}`);
    this.name = "WalkSchemaError";
  }
}

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);

function need(v: Rec, key: string, path: string): unknown {
  if (!(key in v) || v[key] === undefined) throw new WalkSchemaError(`${path}.${key}`, "missing");
  return v[key];
}
function str(v: unknown, path: string): string {
  if (typeof v !== "string" || v.length === 0) throw new WalkSchemaError(path, "expected a non-empty string");
  return v;
}
function num(v: unknown, path: string, min = -Infinity): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v < min) throw new WalkSchemaError(path, `expected a number >= ${min}`);
  return v;
}

function parseClips(v: unknown, path: string): WalkSegment["clips"] {
  if (!isRec(v)) throw new WalkSchemaError(path, "expected an object keyed by tier (720, 1080)");
  const out: WalkSegment["clips"] = {};
  for (const tier of Object.keys(v)) {
    if (tier !== "720" && tier !== "1080") throw new WalkSchemaError(`${path}.${tier}`, "tier must be 720 or 1080");
    const byGop = v[tier];
    if (!isRec(byGop)) throw new WalkSchemaError(`${path}.${tier}`, "expected an object keyed by gop (g6, g12, intra)");
    const row: Partial<Record<Gop, ClipRef>> = {};
    for (const gop of Object.keys(byGop)) {
      if (gop !== "g6" && gop !== "g12" && gop !== "intra") throw new WalkSchemaError(`${path}.${tier}.${gop}`, "gop must be g6, g12 or intra");
      const c = byGop[gop];
      const cp = `${path}.${tier}.${gop}`;
      if (typeof c === "string") row[gop] = { url: str(c, cp) };
      else if (isRec(c)) {
        row[gop] = { url: str(need(c, "url", cp), `${cp}.url`), ...(typeof c.bytes === "number" ? { bytes: c.bytes } : {}) };
      } else throw new WalkSchemaError(cp, "expected a url string or { url, bytes? }");
    }
    out[tier as `${Tier}`] = row;
  }
  return out;
}

function parseBeats(v: unknown, path: string, duration: number): WalkBeat[] {
  if (v === undefined) return [];
  if (!Array.isArray(v)) throw new WalkSchemaError(path, "expected an array");
  return v.map((b, i) => {
    const bp = `${path}[${i}]`;
    const t = typeof b === "number" ? b : isRec(b) ? num(need(b, "t", bp), `${bp}.t`) : NaN;
    if (!Number.isFinite(t)) throw new WalkSchemaError(bp, "expected a number (seconds) or { t, label? }");
    if (t < 0 || t > duration + 1e-6) throw new WalkSchemaError(bp, `beat at ${t}s is outside 0..${duration}s`);
    const label = isRec(b) && typeof b.label === "string" ? b.label : `beat ${i + 1}`;
    return { t, label };
  }).sort((a, b) => a.t - b.t);
}

function parseSegment(v: unknown, path: string): WalkSegment {
  if (!isRec(v)) throw new WalkSchemaError(path, "expected an object");
  const id = str(need(v, "id", path), `${path}.id`);
  const fps = num(need(v, "fps", path), `${path}.fps`, 1e-9);
  const frames = num(need(v, "frames", path), `${path}.frames`, 1);
  if (!Number.isInteger(frames)) throw new WalkSchemaError(`${path}.frames`, "expected an integer");
  const duration = frames / fps;
  if (v.duration !== undefined && Math.abs(num(v.duration, `${path}.duration`) - duration) > 0.05) {
    throw new WalkSchemaError(`${path}.duration`, `does not match frames / fps (${duration.toFixed(3)} s)`);
  }
  const dissolve = v.dissolve ?? "dissolve";
  if (dissolve !== "dissolve" && dissolve !== "cut" && dissolve !== "none") throw new WalkSchemaError(`${path}.dissolve`, "expected dissolve, cut or none");
  const seg: WalkSegment = {
    id,
    from: str(need(v, "from", path), `${path}.from`),
    to: str(need(v, "to", path), `${path}.to`),
    frames,
    fps,
    duration,
    clips: parseClips(need(v, "clips", path), `${path}.clips`),
    beats: parseBeats(v.beats, `${path}.beats`, duration),
    dissolve,
  };
  if (typeof v.length_m === "number") seg.length_m = v.length_m;
  if (Array.isArray(v.headings)) seg.headings = v.headings.map((h, i) => num(h, `${path}.headings[${i}]`));
  if (isRec(v.stills)) seg.stills = { ...(typeof v.stills.start === "string" ? { start: v.stills.start } : {}), ...(typeof v.stills.end === "string" ? { end: v.stills.end } : {}) };
  if (isRec(v.code)) {
    const c = v.code;
    seg.code = { x0: num(c.x0, `${path}.code.x0`), y0: num(c.y0, `${path}.code.y0`), pitch: num(c.pitch, `${path}.code.pitch`, 1),
      w: num(c.w, `${path}.code.w`, 1), h: num(c.h, `${path}.code.h`, 1), bits: num(c.bits, `${path}.code.bits`, 1) };
  }
  return seg;
}

/** Validates an unknown JSON value and returns a typed manifest. Throws WalkSchemaError with the failing path. */
export function parseWalkManifest(input: unknown): WalkManifest {
  if (!isRec(input)) throw new WalkSchemaError("$", "expected an object");
  const tour = str(need(input, "tour", "$"), "$.tour");
  const list = need(input, "segments", "$");
  if (!Array.isArray(list) || list.length === 0) throw new WalkSchemaError("$.segments", "expected a non-empty array");
  const segments = list.map((s, i) => parseSegment(s, `$.segments[${i}]`));
  const ids = new Set<string>();
  for (const s of segments) {
    if (ids.has(s.id)) throw new WalkSchemaError("$.segments", `duplicate segment id "${s.id}"`);
    ids.add(s.id);
  }
  return { tour, segments };
}

/** Best clip for a tier and gop, or null when the segment has none (the caller then degrades, see modes.ts). */
export function pickClip(seg: WalkSegment, tier: Tier, gop: Gop): ClipRef | null {
  return seg.clips[`${tier}`]?.[gop] ?? null;
}
