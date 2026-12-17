/*
 * ViewPlayer (P8 exterior viewer): moves between the building's views on frame strips, driven by buttons.
 *
 * One owner of the camera: a click plans one continuous move from wherever the camera is (latest input wins, velocity carried).
 * At rest the full-resolution still of the view is shown when the view has one; a view without a still rests on its own frame.
 * During a move, frames come from the FrameStore. Every displayed frame is logged (key, blend, stall, fallback) so tests can check
 * what the viewer actually saw, not only the resting view.
 */
import { coverTexTransform } from "../proxy/idmap";
import { BLOB_BUDGET_DESKTOP, BLOB_BUDGET_LEAN, FrameStore } from "./FrameStore";
import { ViewGraph, displayKeys, type Loc, type Move, type ViewsManifest } from "./plan";

const VERT = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
out vec4 outColor;
uniform sampler2D uA;
uniform sampler2D uB;
uniform sampler2D uS;
uniform vec4 uOSf;   // frame cover transform (offset xy, scale zw)
uniform vec4 uOSs;   // still cover transform
uniform float uW;    // blend A -> B
uniform float uSw;   // still weight
uniform float uHasF; // 1 when frames are bound
uniform vec2 uVp;
void main() {
  vec2 p = vec2(gl_FragCoord.x / uVp.x, 1.0 - gl_FragCoord.y / uVp.y);
  vec3 c = vec3(0.086, 0.090, 0.106);
  if (uHasF > 0.5) {
    vec2 tf = uOSf.xy + p * uOSf.zw;
    c = mix(texture(uA, tf).rgb, texture(uB, tf).rgb, uW);
  }
  if (uSw > 0.0) {
    vec3 s = texture(uS, uOSs.xy + p * uOSs.zw).rgb;
    c = mix(c, s, uSw);
  }
  outColor = vec4(c, 1.0);
}`;

export interface LogRow {
  /** performance.now() of the animation frame */
  t: number;
  /** move clock (s), -1 at rest */
  mt: number;
  move: number;
  shown: string[];
  w: number;
  /** expected location (strip:x) from the move clock */
  x: number;
  strip: string;
  stillW: number;
  stall: boolean;
  fallback: boolean;
  uploads: number;
  /** Loader state at this frame (for diagnosing stalls). */
  ready: number;
  decoding: number;
  want?: string;
}

/** What the page should tell the buyer: a frame or a picture did not load (try again), the device lost its picture, or a move failed. */
export type Fault = "frame" | "still" | "context" | "route" | "error" | null;

export interface PlayerState {
  view: string | null;
  target: string | null;
  moving: boolean;
  loc: Loc;
  move: number;
  detour: boolean;
  route: string[];
  T: number;
  fault: Fault;
  stillsFailed: string[];
}

interface StillTex { tex: WebGLTexture; w: number; h: number }

export interface PlayerOptions {
  pool?: number;
  uploadBudget?: number;
  /** Seconds of still crossfade when a move ends. */
  settle?: number;
  /** Phones and small screens: a coarse download only (the rest is fetched when a move needs it). */
  lean?: boolean;
  onState?: (s: PlayerState) => void;
}

export class ViewPlayer {
  readonly g: ViewGraph;
  readonly store: FrameStore;
  private gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private u: Record<string, WebGLUniformLocation | null> = {};
  private stills = new Map<string, StillTex>();
  private stillPending = new Set<string>();
  private stillFailed = new Set<string>();
  private raf = 0;
  private lastT = 0;
  private lost = false;
  private fault: Fault = null;
  // camera
  private loc: Loc;
  private view: string | null;
  private move: Move | null = null;
  private moveId = 0;
  private mt = 0;
  private lastShown: string[] = [];
  private lastW = 0;
  private stillW = 1;
  private stillView: string | null;
  /** True once the view's own frame (the rest picture of a view without a still) is on screen. */
  private restDrawn = false;
  private loadsFor = -1;
  private loadsAt = 0;
  // test hooks
  log: LogRow[] = [];
  logging = false;
  /** When set, the clock does not run; renderAt() draws exact instants. */
  frozen = false;
  private reduced = false;
  private uploadBudget: number;
  private settle: number;

  constructor(private canvas: HTMLCanvasElement, manifest: ViewsManifest, startView: string, private opts: PlayerOptions = {}) {
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, preserveDrawingBuffer: false, powerPreference: opts.lean ? "default" : "high-performance" });
    if (!gl) throw new Error("WebGL2 is not available");
    this.gl = gl;
    canvas.addEventListener("webglcontextlost", this.onContextLost);
    this.g = new ViewGraph(manifest);
    const v = this.g.views.get(startView) ?? manifest.views[0]!;
    this.loc = { strip: v.strip, x: v.index };
    this.view = v.id;
    this.stillView = v.id;
    this.reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.uploadBudget = opts.uploadBudget ?? 5;
    this.settle = opts.settle ?? 0.35;
    this.prog = this.program();
    this.vao = this.quad();
    const [fw, fh] = manifest.frameSize;
    this.store = new FrameStore(gl, fw, fh, opts.pool ?? 64, (k) => this.g.url(k), 8, 24, opts.lean ? BLOB_BUDGET_LEAN : BLOB_BUDGET_DESKTOP);
  }

  private onContextLost = (e: Event) => {
    e.preventDefault();
    this.lost = true;
    cancelAnimationFrame(this.raf);
    this.setFault("context");
  };

  // ------------------------------------------------------------------ GL setup
  private program(): WebGLProgram {
    const gl = this.gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? "link");
    for (const n of ["uA", "uB", "uS", "uOSf", "uOSs", "uW", "uSw", "uHasF", "uVp"]) this.u[n] = gl.getUniformLocation(p, n);
    return p;
  }

  private quad(): WebGLVertexArrayObject {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(this.prog, "aPos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    return vao;
  }

  // ------------------------------------------------------------------ lifecycle
  /** Starts the picture. Throws only when the start view's own still cannot load (the page then shows the error). */
  async init(): Promise<void> {
    const first = this.g.views.get(this.view!)!;
    if (first.still) await this.loadStill(first.still);
    this.resize();
    this.start();
    this.predecodeFromRest();
    // staged download: coarse frames of every strip first (usable at once), then the rest strip by strip, nearest first.
    // A lean device stops after the coarse set; the frames of a move are fetched when the move needs them.
    const plan = this.g.prefetchPlan(first.strip);
    void this.store.prefetch(plan.coarse, 4).then(() => {
      if (!this.opts.lean) void this.store.prefetch(plan.rest, 2);
    });
  }

  /** Loads a view's still (once). Failures are recorded (the page offers "Try again"), never thrown into the loop. */
  private loadStill(url: string): Promise<void> {
    if (this.stills.has(url)) return Promise.resolve();
    return (async () => {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`${url}: ${r.status}`);
      const bmp = await createImageBitmap(await r.blob(), { imageOrientation: "none", premultiplyAlpha: "none", colorSpaceConversion: "none" });
      if (this.lost) { bmp.close(); return; }
      const gl = this.gl;
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
      this.stills.set(url, { tex, w: bmp.width, h: bmp.height });
      bmp.close();
    })();
  }

  private stillLoaded(viewId: string): boolean {
    const v = this.g.views.get(viewId);
    return !!v?.still && this.stills.has(v.still);
  }

  /** Lazy still: a view's still loads when the view is first targeted (or is the start). Until it is in, the view rests on its frame. */
  private ensureStill(viewId: string) {
    const v = this.g.views.get(viewId);
    const url = v?.still;
    if (!url || this.stills.has(url) || this.stillPending.has(url) || this.stillFailed.has(url)) return;
    this.stillPending.add(url);
    this.loadStill(url).then(
      () => {
        this.stillPending.delete(url);
        // the still arrived while the buyer rests on this view: show it (the fade runs in tick)
        if (!this.move && this.stillView === viewId) this.drawNow();
      },
      (e) => {
        this.stillPending.delete(url);
        this.stillFailed.add(url);
        this.setFault("still", e);
      },
    );
  }

  /** Fit the canvas to the window (the page calls this on resize). */
  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
    this.drawNow();
  }

  private start() {
    // D7: the next frame is requested before the work, so an exception in tick() is reported and the picture keeps running
    const loop = (t: number) => {
      this.raf = requestAnimationFrame(loop);
      try {
        this.tick(t);
      } catch (e) {
        this.setFault("error", e);
      }
    };
    this.raf = requestAnimationFrame(loop);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.canvas.removeEventListener("webglcontextlost", this.onContextLost);
    this.store.dispose();
    for (const s of this.stills.values()) this.gl.deleteTexture(s.tex);
    this.stills.clear();
  }

  private setFault(kind: Fault, e?: unknown) {
    if (e !== undefined) console.error(e);
    if (this.fault === kind) return;
    this.fault = kind;
    this.emit();
  }

  /** Try again after a frame or picture failed: the failed loads are tried afresh and a stalled move carries on. */
  retry() {
    if (this.lost) return;
    this.store.retry();
    for (const u of [...this.stillFailed]) this.stillFailed.delete(u);
    if (this.stillView) this.ensureStill(this.stillView);
    this.restDrawn = false;
    this.setFault(null);
    if (this.move) this.planLoads(); else this.predecodeFromRest();
  }

  // ------------------------------------------------------------------ input
  /** Go to a view. From rest or mid-move; the camera bends toward the new target from where it is. */
  go(viewId: string) {
    if (this.lost || !this.g.views.has(viewId)) return;
    if (!this.move && this.view === viewId) return;
    if (this.move && this.move.to === viewId) return; // already heading there: do not restart the timing
    this.ensureStill(viewId);
    if (this.reduced) {
      this.cut(viewId); // reduced motion: no travel, a straight cut to the view
      return;
    }
    try {
      let v0 = 0;
      let from: Loc = { ...this.loc };
      if (this.move) {
        const s = this.g.sample(this.move, this.mt);
        const here = this.g.locate(this.move, s.u);
        from = { strip: here.strip, x: here.x };
        // carry the speed if the new path leaves in the same direction, otherwise brake through it (negative start velocity)
        const probe = this.g.plan(from, viewId, 0);
        const dirOld = this.travelDir(this.move, s.u);
        const dirNew = this.travelDir(probe, Math.max(0, probe.u0) + 0.01);
        v0 = Math.abs(s.vel) * (dirOld.strip === dirNew.strip && dirOld.sign === dirNew.sign ? 1 : -1);
      }
      const m = this.g.plan(from, viewId, v0);
      this.move = m;
      this.moveId++;
      this.mt = 0;
      this.view = null;
      this.restDrawn = false;
      this.planLoads();
      if (this.fault === "route" || this.fault === "frame") this.setFault(null);
      this.emit();
    } catch (e) {
      this.setFault("route", e);
    }
  }

  /** Reduced motion: the view is shown at once. */
  private cut(viewId: string) {
    const t = this.g.views.get(viewId)!;
    this.move = null;
    this.loc = { strip: t.strip, x: t.index };
    this.view = t.id;
    this.stillView = t.id;
    this.stillW = 1;
    this.lastShown = [];
    this.restDrawn = false;
    this.drawNow();
    this.emit();
    this.predecodeFromRest();
  }

  /** Strip and index direction of travel at path coordinate u. */
  private travelDir(m: Move, u: number): { strip: string; sign: number } {
    const a = this.g.locate(m, u);
    const b = this.g.locate(m, u + 0.5);
    const d = b.strip === a.strip ? b.x - a.x : 0;
    const n = this.g.strips.get(a.strip)!.frames.length;
    const dd = Math.abs(d) > n / 2 ? -Math.sign(d) : Math.sign(d);
    return { strip: a.strip, sign: dd };
  }

  private planLoads() {
    if (!this.move) return;
    const sch = this.g.schedule(this.move, 60);
    const keys = sch.filter((s) => s.t >= this.mt - 0.02).map((s) => s.key);
    this.store.request(keys, new Set([...this.lastShown, ...keys.slice(0, 10)]));
  }

  /**
   * At rest: decode the first frames of every move that can start here, so a click starts at once. The rest picture of a view
   * without a still is decoded first. Floors are not pre-planned (there are 90): their moves are planned when clicked.
   */
  private predecodeFromRest() {
    if (this.move || !this.view) return;
    const keys: string[] = [];
    const rest = this.stillView && !this.stillLoaded(this.stillView) ? this.g.restKey(this.stillView) : null;
    if (rest) keys.push(rest);
    for (const v of this.g.views.keys()) {
      if (v === this.view || v.startsWith("FLOOR_")) continue;
      try {
        const sch = this.g.schedule(this.g.plan(this.loc, v, 0), 60);
        for (const s of sch.slice(0, 8)) keys.push(s.key);
      } catch {
        // a view with no route from here is reported when it is clicked (go)
      }
    }
    this.store.request([...new Set(keys)], new Set([...keys, ...this.lastShown]));
  }

  // ------------------------------------------------------------------ the frame
  private tick(t: number) {
    const dt = this.lastT ? Math.min(0.1, (t - this.lastT) / 1000) : 1 / 60;
    this.lastT = t;
    const uploads = this.store.upload(this.uploadBudget);
    if (!this.move) {
      const v = this.stillView;
      if (v && this.stillLoaded(v)) {
        if (this.stillW < 1) {
          this.stillW = Math.min(1, this.stillW + dt / this.settle);
          this.drawNow();
        }
      } else if (v && !this.restDrawn) {
        this.drawRest(v);
      }
      if (this.logging) this.pushLog(t, -1, false, false, uploads);
      return;
    }
    if (this.frozen) return;
    const m = this.move;
    // the move clock runs only when the frames it needs are on the GPU (a stall freezes the picture, it never shows a wrong one)
    const nextT = this.mt + dt;
    const s = this.g.sample(m, Math.min(nextT, m.T));
    const want = displayKeys(s, 1 / Math.max(dt, 1 / 240));
    this.lastWant = want.join(",");
    let shown = want.filter((k) => this.store.has(k));
    let stall = false, fallback = false;
    if (shown.length !== want.length) {
      // one of a blend pair is missing: show the other alone (still the right place within one frame)
      if (shown.length === 1) { fallback = true; this.store.ensure(want); }
      else {
        stall = true;
        shown = this.lastShown;
        this.store.ensure(want);
        if (this.store.failedAmong(want)) this.setFault("frame");
      }
    }
    if (!stall) this.mt = nextT;
    if (this.mt > 0.02 && this.stillW > 0 && !stall) { this.stillW = Math.max(0, this.stillW - dt / 0.12); }
    if (this.stillW <= 0) this.stillView = null;
    const w = shown.length === 2 ? s.w : 0;
    if (!stall) {
      const loc = this.g.locate(m, s.u);
      this.loc = { strip: loc.strip, x: loc.x };
    }
    this.lastShown = shown;
    this.lastW = w;
    this.drawFrames(shown, w);
    if (this.logging) this.pushLog(t, this.mt, stall, fallback, uploads);
    // keep the loader pointed at what comes next (cheap: the schedule is recomputed only a few times a second)
    if (this.moveId !== this.loadsFor || t - this.loadsAt > 120) { this.loadsFor = this.moveId; this.loadsAt = t; this.planLoads(); }
    if (s.done && !stall) this.arrive(m);
  }
  private lastWant = "";

  private arrive(m: Move) {
    const v = this.g.views.get(m.to)!;
    // arriving up a rise that ends at this view: rest on THAT rise, so the way back down is the way we came
    const lastLeg = m.legs[m.legs.length - 1];
    const lastIdx = lastLeg ? lastLeg.idx[lastLeg.idx.length - 1]! : 0;
    this.loc = lastLeg && this.g.nodeIsView(lastLeg.strip, lastIdx, v.id) ? { strip: lastLeg.strip, x: lastIdx } : { strip: v.strip, x: v.index };
    this.view = v.id;
    this.move = null;
    this.mt = 0;
    this.stillView = v.id;
    this.stillW = 0;
    this.restDrawn = false;
    this.ensureStill(v.id);
    this.emit();
    this.predecodeFromRest();
  }

  private pushLog(t: number, mt: number, stall: boolean, fallback: boolean, uploads: number) {
    this.log.push({ t, mt, move: this.moveId, shown: [...this.lastShown], w: this.lastW, x: this.loc.x, strip: this.loc.strip, stillW: this.stillW, stall, fallback, uploads, ready: this.store.readyCount(), decoding: this.store.decodingCount(), want: stall ? this.lastWant : undefined });
    if (this.log.length > 20000) this.log.splice(0, 5000);
  }

  // ------------------------------------------------------------------ drawing
  private drawNow() {
    if (!this.move && this.stillView && !this.stillLoaded(this.stillView)) { this.drawRest(this.stillView); return; }
    if (this.lastShown.length && this.stillW < 1) this.drawFrames(this.lastShown, this.lastW);
    else this.drawFrames([], 0);
  }

  /** The rest picture of a view without a loaded still: its own frame, once it is decoded (tick retries until then). */
  private drawRest(viewId: string) {
    const k = this.g.restKey(viewId);
    if (!k || !this.store.has(k)) return;
    this.restDrawn = true;
    this.drawFrames([k], 0);
  }

  private drawFrames(keys: string[], w: number) {
    const gl = this.gl;
    const W = this.canvas.width, H = this.canvas.height;
    gl.viewport(0, 0, W, H);
    gl.useProgram(this.prog);
    gl.bindVertexArray(this.vao);
    const ta = keys[0] ? this.store.texture(keys[0]) : null;
    const tb = keys[1] ? this.store.texture(keys[1]) : ta;
    const sv = this.stillView ? this.g.views.get(this.stillView) : undefined;
    const still = sv?.still ? this.stills.get(sv.still) : undefined;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, ta); gl.uniform1i(this.u.uA!, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tb); gl.uniform1i(this.u.uB!, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, still?.tex ?? null); gl.uniform1i(this.u.uS!, 2);
    const [fw, fh] = this.g.m.frameSize;
    const tf = coverTexTransform(fw, fh, W, H);
    const ts = still ? coverTexTransform(still.w, still.h, W, H) : tf;
    gl.uniform4f(this.u.uOSf!, tf.off[0], tf.off[1], tf.scl[0], tf.scl[1]);
    gl.uniform4f(this.u.uOSs!, ts.off[0], ts.off[1], ts.scl[0], ts.scl[1]);
    gl.uniform1f(this.u.uW!, w);
    const sw = still ? (ta ? this.stillW : 1) : 0;
    gl.uniform1f(this.u.uSw!, sw);
    gl.uniform1f(this.u.uHasF!, ta ? 1 : 0);
    gl.uniform2f(this.u.uVp!, W, H);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // ------------------------------------------------------------------ state and test hooks
  state(): PlayerState {
    return {
      view: this.view,
      target: this.move?.to ?? this.view,
      moving: !!this.move,
      loc: { ...this.loc },
      move: this.moveId,
      detour: this.move?.detour ?? false,
      route: this.move?.route ?? [],
      T: this.move?.T ?? 0,
      fault: this.fault,
      stillsFailed: [...this.stillFailed],
    };
  }

  private emit() { this.opts.onState?.(this.state()); }

  /**
   * Deterministic capture: plan a move from a view to a view and draw it exactly at fraction f of its duration, waiting until the
   * frames for that instant are resident. The live clock is frozen while this runs (screenshots stall rAF; they must not be timed).
   */
  async renderAt(fromView: string, toView: string, f: number): Promise<{ shown: string[]; w: number; mt: number }> {
    this.frozen = true;
    const v = this.g.views.get(fromView)!;
    const m = this.g.plan({ strip: v.strip, x: v.index }, toView, 0);
    const t = Math.min(m.T, Math.max(0, f * m.T));
    const s = this.g.sample(m, t);
    const want = displayKeys(s, 60);
    this.store.request(want, want);
    for (let k = 0; k < 400 && !want.every((x) => this.store.has(x)); k++) {
      this.store.upload(4);
      await new Promise((r) => setTimeout(r, 10));
    }
    this.stillView = null;
    this.stillW = 0;
    this.drawFrames(want, want.length === 2 ? s.w : 0);
    return { shown: want, w: want.length === 2 ? s.w : 0, mt: t };
  }

  /** Back to live after renderAt(): rest at a view. */
  unfreeze(view: string) {
    const v = this.g.views.get(view)!;
    this.move = null;
    this.loc = { strip: v.strip, x: v.index };
    this.view = v.id;
    this.stillView = v.id;
    this.stillW = 1;
    this.restDrawn = false;
    this.frozen = false;
    this.ensureStill(v.id);
    this.drawNow();
    this.emit();
    this.predecodeFromRest();
  }
}

