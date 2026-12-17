/*
 * The persistent walkthrough engine (three.js, browser only). One WebGLRenderer for the whole tour (P7-A1: the implementation is split into
 * core.ts (state, camera), textures.ts, tileview.ts and walk.ts; this class is the public facade with the same API).
 *
 * - Static view: a sphere centred on the node, shaded by direction from the node (one shader for everything: sphere, proxy, cross-fades),
 *   and the 512-px tiles of the 8K master as patches on top where the screen needs them (see tiles.ts).
 * - Walk: the proxy room shells (shell.ts) are drawn with the blend of the panoramas under the camera. The camera follows a straight, eased
 *   path with the heading held; the incoming panorama fades in from 0.35 to 0.75 of the walk; the last walk frame equals the static
 *   landing frame because the proxy samples each panorama from its own node position.
 * - Textures: no mipmaps (LinearFilter), sRGB, flipY off (the shader does the equirect maths). Images are decoded off-thread (ImageBitmap)
 *   and uploaded one per frame. Anything still bound to a material is never disposed (see Lru.inUse).
 */
import * as THREE from "three";
import type { Tour } from "./model";
import type { Shell } from "./shell";
import { WalkLayer } from "./walk";
import { linksTo, retargetMode } from "./glide";
import { Lru, tileBudget } from "./tiles";
import { panoMaterial } from "./materials";
import { SPHERE_R, type NodeAssets, type TileEntry } from "./engine-types";
import {} from "./model";
import { dbgEvent } from "@/lib/debug/transitions";
import { baseOf, evKey } from "./graph";
import type { EngineOptions, Light, WalkOpts } from "./engine-types";
import { evKey as _ek } from "./graph";
export { baseOf, evKey } from "./graph";
export type { EngineOptions, EngineState, Light, WalkOpts } from "./engine-types";

export class Tour2Engine extends WalkLayer {

  constructor(host: HTMLElement, tour: Tour, shell: Shell | null, opts: EngineOptions) {
    super();
    this.tour = tour; this.opts = opts;
    this.host = host;
    // phones render at 1.5x at most: the proxy shader samples three panoramas per pixel, and the pixel count dominates a phone's frame time
    this.dpr = Math.min(window.devicePixelRatio || 1, opts.mobile ? 1.5 : 2);
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.canvas = this.renderer.domElement;
    this.canvas.className = "tour2-canvas";
    this.canvas.setAttribute("aria-hidden", "true");
    host.appendChild(this.canvas);
    this.canvas.addEventListener("webglcontextlost", this.onLost, false);
    this.placeholder = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    this.placeholder.needsUpdate = true;
    for (const n of tour.nodes) this.nodes.set(n.id, n);
    // the evening variants: a node with `variants.evening` is also a node under its evening key, with the variant's tiles and size
    for (const n of tour.nodes) {
      const ev = n.variants?.evening;
      if (ev) this.nodes.set(evKey(n.id), { ...n, id: evKey(n.id), tiles: ev.tiles, w: ev.w, h: ev.h, tile: ev.tile, variants: undefined });
    }
    this.baseMat = panoMaterial(this.placeholder, THREE.BackSide);
    this.baseGroup.add(new THREE.Mesh(new THREE.SphereGeometry(SPHERE_R, 64, 32), this.baseMat));
    this.scene.add(this.baseGroup, this.tilesGroup, this.proxyGroup);
    this.proxyMat = panoMaterial(this.placeholder, THREE.DoubleSide);
    this.shell = shell;
    if (shell) this.buildProxy(shell);
    // without the shell every link is a cross-fade (no proxy): logged once, so a failed shell.json is visible in the debug events
    else dbgEvent("tour2.no-shell", { links: tour.nodes.reduce((k, n) => k + (n.links ?? []).length, 0) });
    this.nodeLru = new Lru<string, NodeAssets>(opts.mobile ? 3 : 6, (a) => this.disposeAssets(a), (a) => this.nodeInUse(a.id));
    this.tileLru = new Lru<string, TileEntry>(tileBudget(opts.mobile), (e) => this.disposeTile(e), (e) => Boolean(e.mesh));
    this.resize();
    this.warm();
    this.frameLoop = this.frameLoop.bind(this);
    this.raf = requestAnimationFrame(this.frameLoop);
    this.opts.onState(this.state());
  }
  /** Day or evening. A change cross-fades (400 ms) the current node to its other variant; a node without a variant stays on the day tiles. */
  /** A switch during a walk (or a request waiting for its panorama) is queued and applied at landing, never mid-walk (spec 10). */
  setLight(light: Light) {
    this.light = light;
    if (!this.curId) return;
    if (this.walk || this.pending) { this.lightQueued = true; this.emit(); return; }
    this.applyLight();
  }
  /** Instant move to a node (entry from the plan, the dollhouse or a URL). The heading is the node's look heading unless given. */
  jump(id: string, lon?: number, source = "unknown") {
    id = this.keyFor(id);
    const n = this.nodes.get(id);
    dbgEvent("tour2.jump", { id, source, known: !!n });
    if (!n) return;
    this.cancelWalk();
    this.turnAnim = null;
    this.view.lon = lon ?? n.look_lon;
    // a little down: the floor markers sit about 32 degrees below the horizon (more on a portrait screen, where the block is at the bottom)
    this.view.lat = this.w < this.h ? -20 : -8;
    this.view.vlon = this.view.vlat = 0;
    this.setStatic(n.id, () => this.afterStatic());
  }

  /**
   * Walks to a node. Retarget policy (RETARGET_POLICY.md): during a proxy glide the camera is never cross-faded out of the middle of the glide.
   * Back to the walk's origin is a reversal (brake, then travel back). Any other request is queued (only the latest one is kept) and played
   * when the glide lands: as the next glide if the destination links to it, otherwise as a cross-fade from the landing. During a clip the
   * request is queued and applied at the film's end. A request for the glide's own destination drops the queued one.
   * A panorama that fails or takes over 15 s is reported (`unavailable`) and the view stays put.
   */
  walkTo(id: string, opts: WalkOpts = {}) {
    id = this.keyFor(id);
    const n = this.nodes.get(id);
    if (!n || this.disposed) return;
    const src = opts.source ?? "user";
    if (this.walk?.kind === "clip") { this.queued = { id, opts }; dbgEvent("tour2.queued", { target: baseOf(id), mode: "clip", source: src }); this.emit(); return; }
    if (this.walk?.target === id) { if (this.queued) { this.queued = null; this.emit(); } return; }
    if (this.walk?.kind === "proxy") {
      const dest = this.walk.target;
      const mode = retargetMode("proxy", this.walk.origin, id, { reduced: this.opts.reducedMotion(), fade: opts.fade,
        destinationLinksTo: this.linkedFrom(dest, id) });
      if (mode === "queue-glide" || mode === "queue-fade") {
        this.clearPendingTimers();
        this.pending = null;
        this.queued = { id, opts };
        dbgEvent("tour2.queued", { target: baseOf(id), from: baseOf(dest), mode, source: src });
        this.emit();
        return;
      }
      if (mode === "reverse") this.queued = null;   // back to the origin: a request still waiting behind the glide is dropped
    }
    if (this.pending?.id === id) return;
    if (id === this.curId && !this.walk) return;
    const token = ++this.token;
    this.clearPendingTimers();
    const cue = window.setTimeout(() => {
      if (this.pending?.token !== token) return;
      this.waiting = true; dbgEvent("tour2.wait", { target: baseOf(id) }); this.emit();
    }, 300);
    const giveUp = window.setTimeout(() => { if (this.pending?.token === token) this.failPending(id, "pano-timeout", new Error("timeout")); }, 15_000);
    this.pending = { id, token, opts, cue, giveUp };
    this.emit();
    void this.ensurePano(id, "p2k", true).then(() => {
      if (this.disposed || !this.pending || this.pending.token !== token) return;
      this.clearPendingTimers();
      this.pending = null;
      this.startWalk(n, opts);
    }).catch((e: unknown) => { if (this.pending?.token === token) this.failPending(id, "pano-load", e); });
  }
  /** Whether the node `dest` has a walkable link to `id` (a glide or a link clip, not a forced cross-fade): the queue's label, see walkTo. */
  protected linkedFrom(dest: string, id: string): boolean {
    const d = this.nodes.get(dest);
    const to = baseOf(id);
    return linksTo(d?.links, to) && !this.opts.fadeLinks.has(`${baseOf(dest)}>${to}`);
  }
  /** Debug only (WP-01): camera position, walk and pending state, read-only. */
  debugInfo() {
    const w = this.walk;
    return { cam: [this.cam.position.x, this.cam.position.y, this.cam.position.z], walkKind: w?.kind ?? null, walkTarget: w?.target ?? null,
      walkStart: w ? w.start : null, walkDur: w ? w.dur : null, pendingId: this.pending?.id ?? null, pendingToken: this.pending?.token ?? null,
      fallback: this.fallback, clipFailed: this.clipFailed };
  }
  /** Loads the first panorama of a node (for the dollhouse fly-in). Resolves when it is on the GPU or already there. */
  preload(id: string): Promise<void> {
    return this.ensurePano(id, "p2k", true).then(() => undefined);
  }
  /** Pixels of the current frame, for the landing probe (renders first, same task). Null when no frame is drawn. */
  capture(): ImageData | null { this.renderNow(); return this.snapshot(); }
  /** Last proxy frame of a finished walk (at its end) and the static frame it landed on. */
  probeFrames() { return { glide: this.lastGlide, landing: this.landing }; }
  /** performance.now() at each walk landing (for the long-task window). */
  landingMs() { return this.landingTimes.slice(); }
  /** rAF timestamps (ms) of the frames drawn during walks (fps = intervals), and the CPU ms per walk frame. */
  frameTimes() { return this.stamps.slice(); }
  frameCpuMs() { return this.glideFrameMs.slice(); }

  /** Bytes of the decoded images still held (w * h * 4 per texture), a estimate of texture memory. */
  textureBytes() {
    let b = 0;
    const img = (t?: THREE.Texture) => { const i = t?.image as { width?: number; height?: number } | undefined; if (i?.width && i?.height) b += i.width * i.height * 4; };
    for (const k of this.nodeLru.keys()) { const a = this.nodeLru.peek(k); img(a?.p2k); img(a?.p4k); }
    for (const k of this.tileLru.keys()) img(this.tileLru.peek(k)?.tex);
    return b;
  }

  stats(): Record<string, number | string | null> {
    const info = this.renderer.info;
    return {
      walkKind: this.lastWalkKind,
      light: this.light,
      textureBytes: this.textureBytes(),
      textures: info.memory.textures, geometries: info.memory.geometries, calls: info.render.calls,
      nodes: this.nodeLru.size, tiles: this.tileLru.size, tilesVisible: this.tilesVisible(), level: this.levelNow,
      heap: (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? null,
      frames: this.frames,
    };
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.walk = null; this.pending = null;
    this.canvas.removeEventListener("webglcontextlost", this.onLost);
    this.nodeLru.clear();
    this.tileLru.clear();
    for (const g of this.tileGeoms.values()) g.dispose();
    this.tileGeoms.clear();
    this.proxyGroup.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); });
    this.baseMat.dispose(); this.proxyMat.dispose(); this.placeholder.dispose();
    this.baseGroup.traverse((o) => { (o as THREE.Mesh).geometry?.dispose?.(); });
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }
  /** Compiles the shaders of the pano, proxy and tile materials before the first walk (no compile stall on a walk or a landing). */
  protected warm() {
    const tile = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.placeholder, transparent: true }));
    tile.visible = true;
    this.scene.add(tile);
    const proxyWas = this.proxyGroup.visible;
    this.proxyGroup.visible = true;
    this.warmup = this.renderer.compileAsync(this.scene, this.cam).then(() => undefined, () => undefined).finally(() => {
      this.scene.remove(tile);
      tile.geometry.dispose();
      (tile.material as THREE.Material).dispose();
      this.proxyGroup.visible = proxyWas;
      this.dirty = true;
    });
  }
}
