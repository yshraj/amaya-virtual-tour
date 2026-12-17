#!/usr/bin/env node
/*
 * P7-A3: builds web/public/data/media-manifest.json from the media on disk (read-only over web/public/media).
 *
 * - Every clip (mp4/webm) is listed with its bytes (fs.stat), its kind, its priority and, when ffprobe is installed, its size and duration.
 * - Stills (webp/jpg/png) are summed per folder (tile sets), because listing ~3,900 tiles one by one would bloat the file.
 * - Priority says when a file may be fetched: `arrival` (first-visit descent, not on landing under ?p7media), `intent` (only after a
 *   buyer action or a hover on the control that uses it), `walkthrough` (only when the walkthrough is opened).
 * Local only: no network. Run with `node scripts/make-media-manifest.mjs` from web/. The output is deterministic (no timestamp).
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MEDIA = join(WEB, "public", "media");
const OUT = join(WEB, "public", "data", "media-manifest.json");
const CLIP = /\.(mp4|webm)$/i;
const STILL = /\.(webp|jpe?g|png|avif)$/i;

function walk(dir) {
  return readdirSync(dir).sort().flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** Kind and priority by path, the same rule the runtime uses (lib/media/manifest.ts clipKind). */
function clipKind(rel) {
  const name = rel.split("/").pop();
  if (rel.startsWith("arrive/")) return { kind: "arrival", priority: "arrival" };
  if (rel.startsWith("orbit/")) return { kind: "turn", priority: "intent" };
  if (rel.startsWith("fly/") && name.includes("_loc")) return { kind: "location", priority: "intent" };
  if (rel.startsWith("fly/")) return { kind: "gallery", priority: "intent" };
  if (rel.startsWith("aerial/")) return { kind: "aerial", priority: "intent" };
  if (rel.startsWith("tour2/") || rel.startsWith("tours/") || rel.startsWith("walk")) return { kind: "walkthrough", priority: "walkthrough" };
  return { kind: "other", priority: "intent" };
}

function probe(file) {
  try {
    const out = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height:format=duration", "-of", "json", file], { encoding: "utf8" });
    const j = JSON.parse(out);
    const s = j.streams?.[0] ?? {};
    return { width: s.width ?? null, height: s.height ?? null, durationS: j.format?.duration ? Number(Number(j.format.duration).toFixed(2)) : null };
  } catch {
    return { width: null, height: null, durationS: null };
  }
}

/** Tier from the measured height; `_m` names are the 720p mobile variant (12 §5). */
function tierOf(rel, height) {
  const mobile = /_m\.(mp4|webm)$/i.test(rel);
  const base = height == null ? "unknown" : height >= 1440 ? "1440p" : height >= 1080 ? "1080p" : height >= 720 ? "720p" : `${height}p`;
  return { tier: base, variant: mobile ? "mobile" : "desktop" };
}

const files = walk(MEDIA).filter((f) => CLIP.test(f) || STILL.test(f));
const clips = [];
const stillFolders = new Map();
for (const abs of files) {
  const rel = relative(MEDIA, abs).split("\\").join("/");
  const bytes = statSync(abs).size;
  if (CLIP.test(rel)) {
    const { kind, priority } = clipKind(rel);
    const p = probe(abs);
    clips.push({ path: `/media/${rel}`, bytes, kind, priority, ...tierOf(rel, p.height), width: p.width, height: p.height, durationS: p.durationS });
  } else {
    const folder = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "(root)";
    const f = stillFolders.get(folder) ?? { folder: `/media/${folder}`, files: 0, bytes: 0 };
    f.files += 1;
    f.bytes += bytes;
    stillFolders.set(folder, f);
  }
}
clips.sort((a, b) => a.path.localeCompare(b.path));
const stills = [...stillFolders.values()].sort((a, b) => a.folder.localeCompare(b.folder));

const sum = (xs, pick) => xs.reduce((n, x) => n + pick(x), 0);
const byPriority = {};
for (const c of clips) {
  byPriority[c.priority] ??= { clips: 0, bytes: 0 };
  byPriority[c.priority].clips += 1;
  byPriority[c.priority].bytes += c.bytes;
}
const manifest = {
  schema: 1,
  source: "web/public/media (read from disk)",
  method: "clip bytes: fs.stat; width, height, duration: ffprobe when installed; stills summed per folder",
  priorities: {
    arrival: "first-visit descent; not fetched on landing under ?p7media (DR-X1 fallback: fade)",
    intent: "fetched only after a buyer action, or a hover on the control that uses it",
    walkthrough: "fetched only when the walkthrough is open",
  },
  clips,
  stills,
  totals: {
    clips: { count: clips.length, bytes: sum(clips, (c) => c.bytes) },
    stills: { files: sum(stills, (s) => s.files), bytes: sum(stills, (s) => s.bytes) },
    byPriority,
  },
};

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`wrote ${relative(WEB, OUT)}: ${clips.length} clips (${manifest.totals.clips.bytes} bytes), ${manifest.totals.stills.files} stills in ${stills.length} folders (${manifest.totals.stills.bytes} bytes)`);
