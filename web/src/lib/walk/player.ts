// P7-D4: DOM-bound walk player. One <video> element is the decoder (at most one attached at a time; the next segment
// is only fetched as a blob while at a stop). Frame access is one of: native seek, bitmap ring, swipe (play forward at
// normal speed, rAF-stepped seeks backward), dissolve (parked at the first/last frame, crossfade by the caller).
//
// P7-SF seek contract: the frame on screen is the frame the video PRESENTED last (requestVideoFrameCallback mediaTime,
// or the seeked time without rVFC). A target is converged when the presented frame is the frame for that time
// (within one frame). A seek completes only on a presented frame that is converged to its own target; a newer target
// arriving meanwhile is kept as pending and issued right after. If a seek does not converge within 500 ms (last resort)
// it is re-issued to the latest target: the player never treats currentTime as proof that the picture has moved.
import { BlobCache } from "./loader";
import { degradeFor, startMode, thresholdsFor, type Degradation, type FrameMode, type HealthSnapshot, type HealthThresholds, SampleWindow } from "./modes";
import { FrameTracker, formatMetrics, heapMB, type MetricsState, type Probe } from "./metrics";
import { ScrubController, type ScrubTick } from "./scrub";
import { FrameRing, DecoderBudget } from "./resources";
import { pickClip, type Gop, type Tier, type WalkSegment } from "./schema";

export interface PlayerOptions {
  video: HTMLVideoElement;
  canvas?: HTMLCanvasElement | null;
  segments: WalkSegment[];
  segmentIndex: number;
  mode: FrameMode;
  tier: Tier;
  gop: Gop;
  probe: Probe;
  /** Scroll progress source (0..1). The player reads it each frame; the dev page drives it from scroll. */
  progress: () => number;
  fetchFn?: typeof fetch;
  /** false: the health ladder never steps the mode down (dev page ladder=0; tests that must stay in one mode). */
  ladder?: boolean;
  onTick?: (t: ScrubTick, mode: FrameMode) => void;
  onBeat?: (index: number, label: string) => void;
  onStop?: (time: number) => void;
  onDegrade?: (d: Degradation) => void;
  onHealth?: (m: MetricsState) => void;
  onError?: (message: string) => void;
}

export const RING_CAP = 12;
/** A seek that has not converged after this long is re-issued (last resort, never the normal path). */
export const SEEK_GUARD_MS = 500;

/** Dev trace (P7-SF): when a page sets window.__walkTrace to an array, seek and frame events are appended. No-op otherwise. */
export function walkTrace(ev: string, d: Record<string, unknown> = {}): void {
  const w = globalThis as { __walkTrace?: Record<string, unknown>[] };
  w.__walkTrace?.push({ ms: Math.round(performance.now()), ev, ...d });
}

let seekSeq = 0;

export class WalkPlayer {
  private o: PlayerOptions;
  private mode: FrameMode;
  private seg!: WalkSegment;
  private index: number;
  private blobs: BlobCache;
  private ring = new FrameRing<ImageBitmap>(RING_CAP);
  private budget = new DecoderBudget(2);
  private scrub: ScrubController;
  private frames = new FrameTracker();
  private seekWin = new SampleWindow(300);
  private degradations: string[] = [];
  private reverse = "not run";
  private raf = 0;
  private disposed = false;
  private hidden = false;
  // seek state (see the contract at the top of this file)
  private seeking = false;
  private seekSeqCur = 0;
  private seekTarget = 0;
  private seekStarted = 0;
  private seekTimer: number | null = null;
  private pendingTime: number | null = null;
  // what the video presented last (mediaTime of the frame on screen), -1 when unknown (no frame since attach)
  private presented = -1;
  private rvfcHandle = 0;
  private wantKey = -1;
  private drawnKey = -1;
  private clipUrl: string | null = null;
  private lastStop: number | null = null;
  private healthTimer: number | null = null;
  private loadToken = 0;
  private readonly thresholds: HealthThresholds;
  private dissolvePhase: "start" | "end" | null = null;
  private onMetadataPending = false;
  private traced = -1;
  // catch-up episode (P7-SF): from the moment the displayed time falls more than 1.5 frames behind the scroll target
  // until it is within one frame of it. Reported in the metrics overlay (owner can check on a phone).
  private catchStart: number | null = null;
  private catchLag = 0;
  private lastCatchMs: number | null = null;
  private lastCatchLag: number | null = null;
  private readonly onVis = () => this.handleVisibility();
  // Element listeners are kept so dispose() can remove them: the <video> outlives this player (ScrubLayer rebuilds the
  // player on the same element), so an unremoved listener would drive a disposed player against the new one (Q2).
  private readonly onLoadedMeta = () => this.onMetadata();
  private readonly onSeekedFallback = () => { this.presented = this.o.video.currentTime; this.onPresented(); };

  constructor(options: PlayerOptions) {
    this.o = options;
    this.index = options.segmentIndex;
    this.blobs = new BlobCache(options.fetchFn);
    const start = startMode(options.mode, { rvfc: options.probe.rvfc, imageBitmap: options.probe.imageBitmap });
    this.mode = start.mode;
    if (start.note) this.degradations.push(start.note);
    this.thresholds = thresholdsFor(options.probe.phone);
    this.seg = options.segments[this.index]!;
    this.scrub = new ScrubController({ duration: this.seg.duration, beats: this.seg.beats.map((b) => b.t), reduced: options.probe.reducedMotion });
    options.video.muted = true;
    options.video.playsInline = true;
    options.video.preload = "auto";
    options.video.addEventListener("loadedmetadata", this.onLoadedMeta);
    this.trackPresented();
    document.addEventListener("visibilitychange", this.onVis);
    this.loadSegment(this.index);
    this.healthTimer = window.setInterval(() => this.evaluateHealth(), 500);
    this.raf = requestAnimationFrame((t) => this.loop(t));
  }

  get currentMode(): FrameMode { return this.mode; }
  get decoders(): number { return this.budget.count; }

  /** Switches to another segment in the list. The old decoder is detached and its frames are released first. */
  setSegment(index: number): void {
    if (index < 0 || index >= this.o.segments.length || index === this.index) return;
    this.index = index;
    this.seg = this.o.segments[index]!;
    this.releaseFrames();
    this.resetSeek();
    this.lastStop = null;
    this.scrub.reset({ duration: this.seg.duration, beats: this.seg.beats.map((b) => b.t), reduced: this.o.probe.reducedMotion });
    this.loadSegment(index);
  }

  /** Dev and test hook: steps the mode down (or sideways) as the ladder would, through the same path. */
  forceDegrade(to: FrameMode, reason = "forced (dev)"): void {
    if (to === this.mode) return;
    this.setMode(to, reason);
  }

  /** Record the result of the reverse check (set by the caller that compares frames). */
  setReverseResult(text: string): void { this.reverse = text; }

  snapshot(): MetricsState {
    const probe = this.o.probe;
    return {
      mode: this.mode,
      tier: this.o.tier,
      gop: this.o.gop,
      clip: this.clipUrl ? this.clipUrl.split("/").pop() ?? "" : "none",
      segment: this.seg.id,
      decoders: this.budget.count,
      maxDecoders: this.budget.max,
      ringSize: this.ring.size,
      ringPeak: this.ring.peakSize,
      seekP50: this.seekWin.p(50),
      seekP95: this.seekWin.p(95),
      seekSamples: this.seekWin.count,
      frameP95: this.frames.intervals.p(95),
      frames: { ...this.frames.stats },
      heapMB: heapMB(),
      catchUpMs: this.lastCatchMs,
      catchUpLag: this.lastCatchLag,
      degradations: [...this.degradations],
      reverse: this.reverse,
      probe,
    };
  }

  metricsText(label: string): string { return formatMetrics(this.snapshot(), label); }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    if (this.healthTimer !== null) window.clearInterval(this.healthTimer);
    if (this.rvfcHandle && typeof this.o.video.cancelVideoFrameCallback === "function") this.o.video.cancelVideoFrameCallback(this.rvfcHandle);
    this.clearSeekTimer();
    document.removeEventListener("visibilitychange", this.onVis);
    this.o.video.removeEventListener("loadedmetadata", this.onLoadedMeta);
    this.o.video.removeEventListener("seeked", this.onSeekedFallback);
    this.onMetadataPending = false;
    this.releaseFrames();
    this.detach();
    this.blobs.releaseAll();
  }

  // ---- segment loading -------------------------------------------------------------

  private loadSegment(index: number): void {
    const token = ++this.loadToken;
    const clip = pickClip(this.seg, this.o.tier, this.o.gop);
    if (!clip) { this.degradeSession(`segment ${this.seg.id} has no ${this.o.tier}/${this.o.gop} clip`); return; }
    this.clipUrl = clip.url;
    this.blobs.load(clip.url).then((blobUrl) => {
      if (this.disposed || token !== this.loadToken || index !== this.index) return;
      this.attach(blobUrl);
    }).catch((e: unknown) => {
      if (this.disposed || token !== this.loadToken) return;
      this.degradeSession(`segment ${this.seg.id} failed to load (${e instanceof Error ? e.message : "error"})`);
    });
  }

  /** Prefetch the next segment's blob while the buyer is at a stop (no decoder is attached). */
  private prefetchNext(): void {
    const next = this.o.segments[this.index + 1];
    const clip = next ? pickClip(next, this.o.tier, this.o.gop) : null;
    if (clip) this.blobs.load(clip.url).catch(() => undefined);
  }

  private attach(blobUrl: string): void {
    if (this.hidden) return;
    // one decoder per segment: the previous segment's decoder is released before the new one is attached
    this.budget.releaseAll();
    if (!this.budget.acquire(`seg-${this.index}`)) return;
    const v = this.o.video;
    this.resetSeek();
    if (v.src !== blobUrl) { v.src = blobUrl; v.load(); }
    this.onMetadataPending = true;
    if (v.readyState >= 1) this.onMetadata();
  }

  private onMetadata(): void {
    if (!this.onMetadataPending) return;
    this.onMetadataPending = false;
    if (this.mode === "dissolve") { this.parkDissolve(); return; }
    this.requestSeek(this.scrub.step(performance.now()).time);
  }

  private detach(): void {
    const v = this.o.video;
    v.pause();
    v.removeAttribute("src");
    v.load();
    this.budget.releaseAll();
    this.resetSeek();
  }

  // ---- presented frame and seeks (contract at the top of this file) ----------------

  /** Frame a presented mediaTime belongs to (its pts is k / fps for frame k; rounding absorbs timebase noise). */
  private presentedKey(mt: number): number { return Math.round(mt * this.seg.fps); }

  /** Frame the decoder must show at time t: floor(t * fps), clamped to the last frame of the segment. */
  private frameKey(t: number): number {
    const last = Math.max(0, Math.round(this.seg.duration * this.seg.fps) - 1);
    return Math.min(last, Math.max(0, Math.floor(t * this.seg.fps + 1e-6)));
  }

  /** True when the presented frame is the frame for time t. Exact frame, not "within a frame": the nearest-frame rule
   *  let a seek settle one frame above or below depending on the approach, so two visits to the same stop differed (P7-SF). */
  private converged(t: number): boolean {
    return this.presented >= 0 && this.presentedKey(this.presented) === this.frameKey(t);
  }

  private trackPresented(): void {
    const v = this.o.video;
    if (typeof v.requestVideoFrameCallback === "function") {
      const cb = (_now: number, meta: VideoFrameCallbackMetadata) => {
        if (this.disposed) return;
        this.presented = meta.mediaTime;
        this.rvfcHandle = v.requestVideoFrameCallback(cb);
        this.onPresented();
      };
      this.rvfcHandle = v.requestVideoFrameCallback(cb);
    } else {
      // no rVFC (old browsers): the seeked event marks the frame at currentTime as presented
      v.addEventListener("seeked", this.onSeekedFallback);
    }
  }

  private resetSeek(): void {
    this.clearSeekTimer();
    this.seeking = false;
    this.pendingTime = null;
    this.presented = -1;
    this.wantKey = -1;
    this.drawnKey = -1;
  }

  private clearSeekTimer(): void {
    if (this.seekTimer !== null) { window.clearTimeout(this.seekTimer); this.seekTimer = null; }
  }

  /** Asks for the frame at time t. While a seek is in flight the target is only recorded (the newest one wins). */
  private requestSeek(t: number): void {
    if (this.disposed || !Number.isFinite(t)) return;
    if (this.seeking) { this.pendingTime = t; return; }
    if (this.converged(t)) return; // the presented frame already is the frame for t
    this.startSeek(t);
  }

  private startSeek(t: number): void {
    const v = this.o.video;
    this.seeking = true;
    this.seekTarget = t;
    this.seekSeqCur = ++seekSeq;
    this.seekStarted = performance.now();
    walkTrace("seek", { seq: this.seekSeqCur, target: t, presented: this.presented, mode: this.mode });
    const seq = this.seekSeqCur;
    this.clearSeekTimer();
    this.seekTimer = window.setTimeout(() => this.onSeekGuard(seq), SEEK_GUARD_MS);
    v.currentTime = t;
  }

  /** Called for every presented frame: completes the seek when the frame on screen is the seek's own target. */
  private onPresented(): void {
    if (!this.seeking || !this.converged(this.seekTarget)) return;
    this.finishSeek("presented");
  }

  private finishSeek(why: string): void {
    this.clearSeekTimer();
    this.seeking = false;
    this.seekWin.push(performance.now() - this.seekStarted);
    walkTrace("finish", { seq: this.seekSeqCur, why, presented: this.presented, target: this.seekTarget });
    if (this.mode === "bitmap") this.captureFrame();
    const p = this.pendingTime;
    this.pendingTime = null;
    if (p !== null) this.requestSeek(p);
  }

  /** Last resort: the seek did not present its target in time. Accept a frame within two frames of the latest target,
   *  otherwise re-issue the seek to the latest target. The picture is never left on a frame nobody asked for. */
  private onSeekGuard(seq: number): void {
    if (this.disposed || !this.seeking || seq !== this.seekSeqCur) return;
    this.seekTimer = null;
    const latest = this.pendingTime ?? this.seekTarget;
    this.pendingTime = null;
    walkTrace("guard", { seq, presented: this.presented, target: this.seekTarget, latest });
    if (this.presented >= 0 && Math.abs(this.presented - latest) < 2 / this.seg.fps && Math.abs(this.presentedKey(this.presented) - this.frameKey(latest)) <= 1) {
      this.seekTarget = latest;
      this.finishSeek("guard-near");
      return;
    }
    this.seeking = false;
    this.requestSeek(latest);
  }

  // ---- frame access ----------------------------------------------------------------

  private loop(now: number): void {
    if (this.disposed) return;
    this.raf = requestAnimationFrame((t) => this.loop(t));
    if (this.hidden) return;
    this.frames.tick(now);
    this.scrub.setProgress(this.o.progress());
    const tick = this.scrub.step(now);
    if (Math.abs(tick.time - this.traced) > 0.02) { this.traced = tick.time; walkTrace("tick", { time: tick.time, p: tick.progress, presented: this.presented }); }
    this.trackCatchUp(tick.time, now);
    this.o.onTick?.(tick, this.mode);
    if (tick.atStop !== null && tick.atStop !== this.lastStop) {
      this.lastStop = tick.atStop;
      this.prefetchNext();
      const beat = this.seg.beats.find((b) => Math.abs(b.t - tick.atStop!) < 1e-3);
      if (beat) this.o.onBeat?.(this.seg.beats.indexOf(beat), beat.label);
      this.o.onStop?.(tick.atStop);
    }
    if (tick.atStop === null) this.lastStop = null;
    if (this.mode === "dissolve") { this.applyDissolve(tick.progress); return; }
    if (!this.budget.count || this.o.video.readyState < 1) return;
    this.apply(tick);
  }

  private trackCatchUp(time: number, now: number): void {
    const fps = this.seg.fps;
    const lag = this.presented >= 0 ? Math.abs(time - this.presented) : 0;
    if (this.catchStart === null) {
      if (lag > 1.5 / fps && this.presented >= 0) { this.catchStart = now; this.catchLag = lag; }
      return;
    }
    this.catchLag = Math.max(this.catchLag, lag);
    if (lag <= 1 / fps) {
      this.lastCatchMs = now - this.catchStart;
      this.lastCatchLag = this.catchLag;
      this.catchStart = null;
    }
  }

  private apply(tick: ScrubTick): void {
    if (this.mode === "native") { this.requestSeek(tick.time); return; }
    if (this.mode === "bitmap") { this.applyBitmap(tick.time); return; }
    this.applySwipe(tick);
  }

  private applyBitmap(t: number): void {
    const settled = !this.seeking && this.converged(t);
    // a settled picture is keyed by what the video presented; otherwise by the frame that time falls in
    const key = settled ? this.presentedKey(this.presented) : this.frameKey(t);
    this.wantKey = key;
    if (key === this.drawnKey) return;
    const hit = this.ring.get(key);
    if (hit) { this.draw(hit, key); return; }
    if (settled) { this.captureFrame(); return; }
    this.requestSeek(t);
  }

  /** Stores the frame the video presents now (keyed by its own mediaTime, never by the requested time) and shows it. */
  private captureFrame(): void {
    const v = this.o.video;
    if (this.presented < 0) return;
    const key = this.presentedKey(this.presented);
    const token = this.loadToken;
    createImageBitmap(v).then((bmp) => {
      if (this.disposed || token !== this.loadToken || this.mode !== "bitmap") { bmp.close(); return; }
      this.ring.put(key, bmp, key);
      if (key === this.wantKey) this.draw(bmp, key);
    }).catch(() => undefined);
  }

  private draw(bmp: ImageBitmap, key: number): void {
    const c = this.o.canvas;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    if (c.width !== bmp.width || c.height !== bmp.height) { c.width = bmp.width; c.height = bmp.height; }
    ctx.drawImage(bmp, 0, 0);
    this.drawnKey = key;
  }

  /** Swipe: forward plays until the presented frame is the target frame, backward steps with requestSeek (no negative
   *  playbackRate). Frame-based, like native. A forward gap up to 0.5 s plays at up to 2x so the catch-up is bounded
   *  (playing at 1x took as long as the gap itself); a larger forward gap is sought, as native does. */
  private applySwipe(tick: ScrubTick): void {
    const v = this.o.video;
    const want = this.frameKey(tick.time);
    const have = this.presented >= 0 ? this.presentedKey(this.presented) : -1;
    if (have === want) { if (!v.paused) v.pause(); v.playbackRate = 1; return; }
    if (have < want) {
      const gapSec = tick.time - Math.max(0, this.presented);
      if (gapSec > 0.5) { if (!v.paused) v.pause(); v.playbackRate = 1; this.requestSeek(tick.time); return; }
      v.playbackRate = Math.min(2, Math.max(1, gapSec / 0.3));
      if (v.paused) void v.play().catch(() => this.requestSeek(tick.time));
      return;
    }
    if (!v.paused) v.pause();
    v.playbackRate = 1;
    this.requestSeek(tick.time);
  }

  // ---- dissolve (last resort) -----------------------------------------------------

  private parkDissolve(): void {
    const v = this.o.video;
    if (!this.budget.count) return;
    v.pause();
    this.dissolvePhase = null;
    this.applyDissolve(this.scrub.currentProgress);
  }

  /** Parks the video at the first or last frame; the caller crossfades (opacity) between phases. */
  private applyDissolve(progress: number): void {
    const phase: "start" | "end" = progress < 0.5 ? "start" : "end";
    if (phase === this.dissolvePhase) return;
    this.dissolvePhase = phase;
    const v = this.o.video;
    if (v.readyState < 1 || !this.budget.count) return;
    v.currentTime = phase === "start" ? 0 : Math.max(0, this.seg.duration - 1 / this.seg.fps);
  }

  get dissolveState(): "start" | "end" | null { return this.dissolvePhase; }

  // ---- health, degradation, visibility -------------------------------------------------

  private evaluateHealth(): void {
    const h: HealthSnapshot = {
      seekP95Ms: this.seekWin.p(95),
      frameP95Ms: this.frames.intervals.p(95),
      seekSamples: this.seekWin.count,
      frameSamples: this.frames.intervals.count,
      failures: 0,
    };
    const d = this.o.ladder === false ? null : degradeFor(this.mode, h, this.thresholds);
    if (d) this.setMode(d.to, d.reason);
    this.o.onHealth?.(this.snapshot());
  }

  private setMode(mode: FrameMode, reason: string): void {
    const d: Degradation = { from: this.mode, to: mode, reason };
    walkTrace("degrade", { from: d.from, to: d.to, reason });
    this.degradations.push(`${d.from}->${d.to}: ${reason}`);
    this.mode = mode;
    this.releaseFrames();
    this.seekWin.reset();
    this.frames.reset();
    this.o.onDegrade?.(d);
    if (mode === "dissolve") { this.dissolvePhase = null; this.parkDissolve(); }
  }

  /** Session-level dissolve for failures that make the walk impossible (missing clip, load error). */
  private degradeSession(reason: string): void {
    if (this.mode === "dissolve") return;
    this.o.onError?.(reason);
    this.setMode("dissolve", reason);
  }

  private releaseFrames(): void {
    this.ring.releaseAll();
    this.drawnKey = -1;
  }

  private handleVisibility(): void {
    if (document.visibilityState === "hidden") {
      this.hidden = true;
      this.o.video.pause();
      this.releaseFrames();
      this.detach();
    } else if (this.hidden) {
      this.hidden = false;
      this.loadSegment(this.index);
    }
  }
}
