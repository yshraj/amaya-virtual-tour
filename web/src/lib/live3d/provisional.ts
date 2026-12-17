/*
 * PROVISIONAL sounds, generated in the browser from code. They exist only so the audio engine can be heard and judged before real recordings are
 * approved: they are used ONLY when no recorded bank is available (public/live3d/audio/manifest.json is absent), they are never written to a file, and
 * they are not a quality choice. Recorded sound is the primary source (docs/amaya-next-phase-research-2026-12-10/AUDIO_RESEARCH.md); the owner has not yet
 * approved any recording, so this fallback is what plays today (docs/amaya-next-phase-impl-2026-12-10/DECISION_REQUESTS.md, DR-3).
 * Nothing here has been listened to by the author: every parameter is a starting value.
 */
import { mulberry32 } from "./acoustics";
import type { Surface } from "./steps";

type Buf = AudioBuffer;
const mk = (ctx: BaseAudioContext, sec: number, f: (i: number, n: number, sr: number) => number): Buf => {
  const sr = ctx.sampleRate, n = Math.floor(sec * sr), b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = f(i, n, sr);
  return b;
};

/** A footfall: a short filtered noise "tick" for the heel contact and a soft low body. Stone is brighter and shorter; the deck is grittier; a rug is dull and short. */
export function footstep(ctx: BaseAudioContext, surface: Surface, variant: number): Buf {
  const rnd = mulberry32(1000 + variant * 31 + (surface === "stone" ? 0 : surface === "deck" ? 500 : 900));
  const cfg = surface === "stone" ? { tick: 0.55, lp: 0.55, body: 105, bodyAmp: 0.5, len: 0.2, decay: 38 }
    : surface === "deck" ? { tick: 0.5, lp: 0.4, body: 92, bodyAmp: 0.55, len: 0.22, decay: 30 }
    : { tick: 0.12, lp: 0.12, body: 80, bodyAmp: 0.6, len: 0.16, decay: 34 };
  let lp = 0;
  const f0 = cfg.body * (0.92 + rnd() * 0.16);
  return mk(ctx, cfg.len, (i, _n, sr) => {
    const t = i / sr; lp += cfg.lp * ((rnd() * 2 - 1) - lp);
    const tick = lp * Math.exp(-t * (cfg.decay * 2.4)) * cfg.tick;
    const body = Math.sin(2 * Math.PI * f0 * t) * Math.exp(-t * cfg.decay) * cfg.bodyAmp;
    const att = Math.min(1, t / 0.002);
    return (tick + body) * att * 0.9;
  });
}

/** A door: handle click plus a soft air swish (open), the swish alone (close swing) and a latch (settle). */
export function door(ctx: BaseAudioContext, kind: "open" | "close" | "latch"): Buf {
  const rnd = mulberry32(kind === "open" ? 71 : kind === "close" ? 72 : 73);
  let lp = 0, lp2 = 0;
  if (kind === "latch") return mk(ctx, 0.22, (i, _n, sr) => { const t = i / sr; lp += 0.5 * ((rnd() * 2 - 1) - lp); return (lp * Math.exp(-t * 90) * 0.6 + Math.sin(2 * Math.PI * 160 * t) * Math.exp(-t * 40) * 0.5) * Math.min(1, t / 0.001); });
  const len = 0.9;
  return mk(ctx, len, (i, n, sr) => {
    const t = i / sr, k = i / n;
    lp += 0.06 * ((rnd() * 2 - 1) - lp); lp2 += 0.5 * ((rnd() * 2 - 1) - lp2);
    const swish = lp * Math.sin(Math.PI * k) ** 2 * 1.4;
    const click = kind === "open" ? lp2 * Math.exp(-t * 120) * 0.5 : 0;
    return swish * 0.55 + click;
  });
}

/** A room-tone bed: very quiet low air (brown-ish noise through a lowpass), looped with a baked crossfade so the seam is inaudible. */
export function interiorBed(ctx: BaseAudioContext): Buf { return bed(ctx, 12, 0.012, 0.09, 11); }
/** A city bed: filtered noise with a slow swell; louder than the interior bed and brighter, meant to be muffled with a lowpass inside. */
export function exteriorBed(ctx: BaseAudioContext): Buf { return bed(ctx, 14, 0.07, 0.16, 23); }

function bed(ctx: BaseAudioContext, sec: number, lpA: number, amp: number, seed: number): Buf {
  const rnd = mulberry32(seed), sr = ctx.sampleRate, n = Math.floor(sec * sr), XF = Math.floor(1.5 * sr);
  const raw = new Float32Array(n + XF); let lp = 0, lp2 = 0;
  for (let i = 0; i < raw.length; i++) { lp += lpA * ((rnd() * 2 - 1) - lp); lp2 += lpA * 0.4 * (lp - lp2); raw[i] = lp2 * 6 + lp * 0.6; }
  const b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = raw[i]!;
  for (let i = 0; i < XF; i++) { const a = i / XF, w1 = Math.sin(a * Math.PI / 2), w0 = Math.cos(a * Math.PI / 2); d[i] = raw[i]! * w1 + raw[n + i]! * w0; }   // equal-power crossfade of the tail into the head
  let peak = 0; for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(d[i]!));
  const g = peak ? amp / peak : 1; for (let i = 0; i < n; i++) d[i] = d[i]! * g;
  return b;
}
