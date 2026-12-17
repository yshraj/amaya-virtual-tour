/*
 * Audio engine for the live 3D walk. One module-level AudioContext (the viewer is destroyed and recreated by the presenter loop, the sound is not).
 *
 *  - Silent by default. Nothing is fetched, no context exists and no node is built until the visitor presses Sound (setSoundEnabled, inside the click).
 *  - Buses: footsteps, doors and ambience go to one master gain and a compressor used as a safety limiter. Footsteps are not positional (they come from the
 *    walker); doors are positional at the hinge; the room send feeds two convolvers that cross-fade between three algorithmic impulse responses.
 *  - Sources: recorded banks listed in public/live3d/audio/manifest.json (decoded with decodeAudioData, outside three's Cache). When that manifest is absent
 *    (none has been approved yet) the PROVISIONAL generated sounds in provisional.ts play instead, and `soundState().source` says "provisional".
 *  - The viewer talks to this module only through `sink` (no-ops until Sound is on), so the viewer never imports or builds an AudioContext.
 *  - Autoplay: the context is created or resumed only inside the Sound press. A hidden tab suspends it. Muting ramps the master down and suspends it.
 */
import { createStepper, pickSlice, stepVariation, surfaceAt, type RugRect, type Surface } from "./steps";
import { CLASS_PARAMS, createRoomTracker, dbToGain, makeImpulse, outdoorness, roomClass, type RoomClass } from "./acoustics";
import * as prov from "./provisional";
import { PROVISIONAL_OK, SOUND_UI } from "./soundFlag";
import { LIVE3D_BASE } from "./base";

export interface FrameInfo { moved: number; dt: number; x: number; y: number; yaw: number; room: string | null; running: boolean }
export interface DoorEvent { id: string; at: [number, number]; kind: "open" | "close" | "latch" }
export interface AudioSink { frame(f: FrameInfo): void; door(e: DoorEvent): void; reset(): void }
export interface SoundState { enabled: boolean; volume: number; source: "none" | "recorded" | "provisional"; ready: boolean }

interface Slice { s: number; d: number }
interface BankDef { files: string[]; slices?: [number, number][]; loop?: boolean; gainDb?: number }
interface Manifest { version: number; banks: Record<string, BankDef> }
interface Bank { buf: AudioBuffer; slices: Slice[]; gain: number }

const BASE = `${LIVE3D_BASE}audio/`;
const MAX_STEP_VOICES = 8, MAX_DOOR_VOICES = 3;
type Cvx = { a: ConvolverNode; b: ConvolverNode; ga: GainNode; gb: GainNode; active: "a" | "b"; cls: RoomClass | null };
interface G {
  ctx: AudioContext; master: GainNode; limiter: DynamicsCompressorNode; steps: GainNode; doors: GainNode; amb: GainNode; send: GainNode; cv: Cvx;
  inGain: GainNode; exGain: GainNode; exLp: BiquadFilterNode; beds: AudioBufferSourceNode[];
}

let g: G | null = null, userMuted = false, enabled = false, volume = 0.8, source: SoundState["source"] = "none", ready = false, attached = false;
let banks: Record<string, Bank> = {}, rugs: RugRect[] = [], loading: Promise<void> | null = null, suspendT: ReturnType<typeof setTimeout> | undefined;
const stepper = createStepper(), tracker = createRoomTracker(0.25), recent: Record<string, number[]> = {};
const listeners = new Set<() => void>();
let nSteps = 0, nDoors = 0, stepVoices = 0, doorVoices = 0, lastOut = -1, lastCls: RoomClass | null = null, wasHidden = false, lastSurface: Surface = "stone";
const emit = () => listeners.forEach((f) => f());

export const soundState = (): SoundState => ({ enabled, volume, source, ready });
export function subscribeSound(f: () => void): () => void { listeners.add(f); return () => listeners.delete(f); }
export const soundSupported = () => typeof window !== "undefined" && !!(window.AudioContext || (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext);

/** Master gain from the slider: a squared curve is closer to loudness than a straight line. */
const masterGain = (v: number) => (enabled ? v * v * 1.8 : 0);     // 1.8: the banks are normalised conservatively; the limiter (-3 dB) guards the top

function build(): G {
  const AC = (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext);
  const ctx = new AC({ latencyHint: "interactive" });
  const master = ctx.createGain(); master.gain.value = 0;
  const limiter = ctx.createDynamicsCompressor(); limiter.threshold.value = -3; limiter.knee.value = 3; limiter.ratio.value = 12; limiter.attack.value = 0.003; limiter.release.value = 0.25;
  master.connect(limiter); limiter.connect(ctx.destination);
  const steps = ctx.createGain(), doors = ctx.createGain(), amb = ctx.createGain(), send = ctx.createGain();
  steps.gain.value = 0.9; doors.gain.value = 1; amb.gain.value = 1; send.gain.value = 1;
  steps.connect(master); doors.connect(master); amb.connect(master);
  steps.connect(send); doors.connect(send);                                   // the room tone is its own air: only footsteps and doors feed the reverb
  const a = ctx.createConvolver(), b = ctx.createConvolver(), ga = ctx.createGain(), gb = ctx.createGain(); ga.gain.value = 0; gb.gain.value = 0;
  send.connect(a); send.connect(b); a.connect(ga); b.connect(gb); ga.connect(master); gb.connect(master);
  const inGain = ctx.createGain(), exGain = ctx.createGain(), exLp = ctx.createBiquadFilter(); inGain.gain.value = 0; exGain.gain.value = 0; exLp.type = "lowpass"; exLp.frequency.value = 700; exLp.Q.value = 0.5;
  inGain.connect(amb); exLp.connect(exGain); exGain.connect(amb);
  return { ctx, master, limiter, steps, doors, amb, send, cv: { a, b, ga, gb, active: "a", cls: null }, inGain, exGain, exLp, beds: [] };
}

async function decode(ctx: AudioContext, def: BankDef): Promise<AudioBuffer | null> {
  for (const f of def.files) {                                                  // first file the browser can decode (AAC/M4A first; Opus only as a later entry)
    try { const r = await fetch(BASE + f); if (!r.ok) continue; return await ctx.decodeAudioData(await r.arrayBuffer()); } catch { /* try the next format */ }
  }
  return null;
}

/** Recorded banks if the manifest exists; otherwise the provisional generated set. One buffer is decoded per idle slot so the render loop is not starved. */
async function loadBanks(): Promise<void> {
  if (!g || ready) return;
  const ctx = g.ctx;
  let man: Manifest | null = null;
  try { const r = await fetch(`${BASE}manifest.json`, { cache: "no-cache" }); if (r.ok && (r.headers.get("content-type") ?? "").includes("json")) man = (await r.json()) as Manifest; } catch { /* none approved yet */ }
  try { const r = await fetch(`${LIVE3D_BASE}rug.json`); if (r.ok) rugs = ((await r.json()) as { rugs: RugRect[] }).rugs; } catch { /* stone and deck only */ }
  const idle = () => new Promise<void>((res) => (typeof requestIdleCallback === "function" ? requestIdleCallback(() => res(), { timeout: 400 }) : setTimeout(res, 16)));
  const next: Record<string, Bank> = {};
  if (man && man.banks) {
    for (const [k, def] of Object.entries(man.banks)) { await idle(); const buf = await decode(ctx, def); if (buf) next[k] = { buf, slices: (def.slices ?? [[0, buf.duration]]).map(([s, d]) => ({ s, d })), gain: dbToGain(def.gainDb ?? 0) }; }
    source = Object.keys(next).length ? "recorded" : PROVISIONAL_OK ? "provisional" : "none";
  } else source = PROVISIONAL_OK ? "provisional" : "none";      // no recorded bank approved: stay silent unless a developer build asks for the placeholder
  if (source === "provisional") {
    for (const sf of ["stone", "deck", "rug"] as Surface[]) { const arr: AudioBuffer[] = []; for (let v = 0; v < 6; v++) arr.push(prov.footstep(ctx, sf, v)); next[`step_${sf}`] = { buf: concat(ctx, arr), slices: slicesOf(arr), gain: 1 }; }
    for (const k of ["open", "close", "latch"] as const) { const b = prov.door(ctx, k); next[k === "close" ? "door_close_swing" : `door_${k}`] = { buf: b, slices: [{ s: 0, d: b.duration }], gain: 1 }; }
    const ib = prov.interiorBed(ctx), eb = prov.exteriorBed(ctx);
    next.bed_interior = { buf: ib, slices: [{ s: 0, d: ib.duration }], gain: 1 }; next.bed_exterior = { buf: eb, slices: [{ s: 0, d: eb.duration }], gain: 1 };
  }
  banks = next; ready = true; emit();
  if (attached && enabled) startBeds();
}
const concat = (ctx: AudioContext, arr: AudioBuffer[]): AudioBuffer => { const n = arr.reduce((a, b) => a + b.length + 100, 0), o = ctx.createBuffer(1, n, ctx.sampleRate), d = o.getChannelData(0); let p = 0; for (const b of arr) { d.set(b.getChannelData(0), p); p += b.length + 100; } return o; };
const slicesOf = (arr: AudioBuffer[]): Slice[] => { let p = 0; return arr.map((b) => { const s = { s: p / b.sampleRate, d: b.duration }; p += b.length + 100; return s; }); };

function startBeds() {
  if (!g || !ready || g.beds.length) return;
  const mk = (key: string, dest: AudioNode) => { const b = banks[key]; if (!b) return; const s = g!.ctx.createBufferSource(), gn = g!.ctx.createGain(); gn.gain.value = b.gain; s.buffer = b.buf; s.loop = true; s.connect(gn); gn.connect(dest); s.start(); g!.beds.push(s); };
  mk("bed_interior", g.inGain); mk("bed_exterior", g.exLp);
  lastOut = -1;
}
function stopBeds() { if (!g) return; for (const s of g.beds) { try { s.stop(); } catch { /* already stopped */ } try { s.disconnect(); } catch { /* ok */ } } g.beds = []; }

function setRoomAcoustics(cls: RoomClass) {
  if (!g || g.cv.cls === cls) return;
  const { ctx, cv } = g, t = ctx.currentTime, use = cv.active === "a" ? "b" : "a";            // never swap the buffer of the convolver that is sounding: load the idle one and cross-fade
  const node = use === "a" ? cv.a : cv.b, gain = use === "a" ? cv.ga : cv.gb, old = use === "a" ? cv.gb : cv.ga;
  const [l, r] = makeImpulse(cls, ctx.sampleRate, 1 + ["small", "medium", "large"].indexOf(cls));
  const ir = ctx.createBuffer(2, l.length, ctx.sampleRate); ir.copyToChannel(l as Float32Array<ArrayBuffer>, 0); ir.copyToChannel(r as Float32Array<ArrayBuffer>, 1);
  node.buffer = ir;
  const wet = dbToGain(CLASS_PARAMS[cls].wetDb);
  gain.gain.cancelScheduledValues(t); gain.gain.setTargetAtTime(wet, t, 0.15);
  old.gain.cancelScheduledValues(t); old.gain.setTargetAtTime(0, t, 0.15);
  cv.active = use; cv.cls = cls;
}

function play(key: string, dest: AudioNode, opt: { rate?: number; gain?: number; pan?: PannerNode; voices?: "step" | "door" } = {}) {
  if (!g || !enabled) return;
  const b = banks[key]; if (!b) return;
  const { ctx } = g, avoidKey = key, rec = (recent[avoidKey] ??= []);
  const idx = pickSlice(b.slices.length, rec); rec.push(idx); if (rec.length > 6) rec.shift();
  const sl = b.slices[idx]!, src = ctx.createBufferSource(), gn = ctx.createGain();
  src.buffer = b.buf; src.playbackRate.value = opt.rate ?? 1; gn.gain.value = (opt.gain ?? 1) * b.gain;
  src.connect(gn); gn.connect(opt.pan ?? dest); if (opt.pan) opt.pan.connect(dest);
  src.onended = () => { try { src.disconnect(); gn.disconnect(); opt.pan?.disconnect(); } catch { /* ok */ } if (opt.voices === "step") stepVoices--; else if (opt.voices === "door") doorVoices--; };
  if (opt.voices === "step") stepVoices++; else if (opt.voices === "door") doorVoices++;
  src.start(ctx.currentTime, sl.s, sl.d);
}

const listenerSet = (ctx: AudioContext, x: number, y: number, yaw: number) => {
  const L = ctx.listener, fx = -Math.sin(yaw), fz = -Math.cos(yaw);                  // plan (x east, y north) to audio (x, up, z = -y); forward is the plan heading
  if (L.positionX) { L.positionX.value = x; L.positionY.value = 1.5; L.positionZ.value = -y; L.forwardX.value = fx; L.forwardY.value = 0; L.forwardZ.value = fz; L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0; }
  else { const l = L as unknown as { setPosition(x: number, y: number, z: number): void; setOrientation(a: number, b: number, c: number, d: number, e: number, f: number): void }; l.setPosition(x, 1.5, -y); l.setOrientation(fx, 0, fz, 0, 1, 0); }
};

export const sink: AudioSink = {
  frame(f) {
    if (!enabled || !g || !ready || g.ctx.state !== "running") { stepper.reset(); return; }
    const room = tracker.update(f.room, f.dt);
    listenerSet(g.ctx, f.x, f.y, f.yaw);
    const cls = roomClass(room); if (cls !== lastCls) { lastCls = cls; setRoomAcoustics(cls); }
    const o = outdoorness(room, f.x, f.y);
    if (Math.abs(o - lastOut) > 0.01) {                                              // interior bed fades out, city bed opens up and loses its muffling on the balcony
      lastOut = o; const t = g.ctx.currentTime;
      g.inGain.gain.setTargetAtTime(0.9 * (1 - o), t, 0.35); g.exGain.gain.setTargetAtTime(o, t, 0.35); g.exLp.frequency.setTargetAtTime(500 + 8500 * o * o, t, 0.35);
    }
    const ev = stepper.frame(f.moved, f.dt);
    if (ev && stepVoices < MAX_STEP_VOICES) {
      lastSurface = surfaceAt(room, f.x, f.y, rugs);
      const v = stepVariation(ev.speed);
      nSteps++;
      const own = banks[`step_${lastSurface}`] ? lastSurface : "stone";             // a surface without its own bank (no rug recording yet) borrows the stone steps, lower and duller
      play(`step_${own}`, g.steps, { rate: v.rate * (own === lastSurface ? 1 : 0.9), gain: v.gain * (f.running ? 1.1 : 1) * (own === lastSurface ? 1 : 0.45), voices: "step" });
    }
  },
  door(e) {
    if (!enabled || !g || !ready || g.ctx.state !== "running" || doorVoices >= MAX_DOOR_VOICES) return;
    const p = g.ctx.createPanner(); p.panningModel = "HRTF"; p.distanceModel = "inverse"; p.refDistance = 1.5; p.rolloffFactor = 1.2;
    if (p.positionX) { p.positionX.value = e.at[0]; p.positionY.value = 1.0; p.positionZ.value = -e.at[1]; } else (p as unknown as { setPosition(x: number, y: number, z: number): void }).setPosition(e.at[0], 1.0, -e.at[1]);
    nDoors++;
    const key = e.kind === "open" ? "door_open" : e.kind === "close" ? "door_close_swing" : banks.door_latch ? "door_latch" : "door_close";
    if (!banks[key]) { nDoors--; return; }    // no separate latch recording: the shut sound (with its click) plays when the leaf settles; a closing swing has no sound of its own then
    play(key, g.doors, { pan: p, voices: "door", gain: e.kind === "close" ? 0.8 : 1 });
  },
  reset() { stepper.reset(); },
};

/** Press on Sound. Must run inside the click handler: it creates or resumes the AudioContext. */
export async function setSoundEnabled(on: boolean): Promise<void> {
  if (!on) userMuted = true; else userMuted = false;     // a press (or the auto start) records the visitor's choice: once muted, nothing turns it back on by itself
  if (on === enabled || (on && !SOUND_UI)) return;      // no way to start audio in a build without the Sound control
  clearTimeout(suspendT);
  if (on) {
    if (!soundSupported()) return;
    if (!g) g = build();
    enabled = true;
    try { await g.ctx.resume(); } catch { enabled = false; emit(); return; }
    ramp(); emit();
    if (!loading) loading = loadBanks().catch(() => { source = "none"; });
    await loading;
    if (attached && enabled) startBeds();
  } else {
    enabled = false; ramp(); emit();
    suspendT = setTimeout(() => { if (!enabled && g) { stopBeds(); void g.ctx.suspend(); } }, 3000);
  }
}
export function setVolume(v: number) { volume = Math.max(0, Math.min(1, v)); ramp(); emit(); }
function ramp() { if (!g) return; const t = g.ctx.currentTime; g.master.gain.cancelScheduledValues(t); g.master.gain.setTargetAtTime(masterGain(volume), t, 0.04); }

/** The viewer is on screen / gone. The context and the decoded banks stay; the loops start and stop with the view. */
export function audioAttach() { attached = true; stepper.reset(); tracker.reset(null); lastCls = null; lastOut = -1; if (g && enabled && ready) startBeds(); document.addEventListener("visibilitychange", vis); }
export function audioDetach() { attached = false; document.removeEventListener("visibilitychange", vis); stopBeds(); stepper.reset(); }
function vis() {
  if (!g) return;
  if (document.visibilityState !== "visible") { wasHidden = true; void g.ctx.suspend(); }
  else if (wasHidden && enabled && attached) { wasHidden = false; stepper.reset(); void g.ctx.resume(); }
}

/** Test aid (dev hooks only): what the engine has done. */
export function audioDebug() { return { steps: nSteps, doors: nDoors, state: g?.ctx.state ?? "none", enabled, ready, source, beds: g?.beds.length ?? 0, stepVoices, doorVoices, cls: g?.cv.cls ?? null, surface: lastSurface, rugs: rugs.length, banks: Object.keys(banks) }; }

/**
 * Sound is ON by default: the walk starts its audio by itself. Browsers only start audio after the visitor has interacted with the page, so this runs when the walk
 * mounts (the click on "Walk in 3D" counts) and, if the browser still refuses, on the first key press or click inside the walk. A visitor who muted stays muted.
 */
let armed = false;
export function audioAuto() {
  if (userMuted || !SOUND_UI || !soundSupported()) return;
  const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
  const go = async (e?: Event) => {
    if (userMuted || (e?.target instanceof Element && e.target.closest("[data-testid=sound-control]"))) return;     // a press on the switch is the visitor's own choice
    if (!enabled) await setSoundEnabled(true);
    else if (g && g.ctx.state === "suspended" && document.visibilityState === "visible") { try { await g.ctx.resume(); } catch { /* try again on the next gesture */ } }
    if (g && g.ctx.state === "running") { armed = false; window.removeEventListener("pointerdown", go, true); window.removeEventListener("keydown", go, true); window.removeEventListener("touchend", go, true); }
  };
  if (!ua || ua.hasBeenActive) void go();
  if (!armed) { armed = true; window.addEventListener("pointerdown", go, true); window.addEventListener("keydown", go, true); window.addEventListener("touchend", go, true); }
}

/** Test aid (dev hooks only): a stream of the final mix (after the limiter), so a test can record what the visitor would hear and measure it. */
export function audioTap(): MediaStream | null { if (!g) return null; const d = g.ctx.createMediaStreamDestination(); g.limiter.connect(d); return d.stream; }
