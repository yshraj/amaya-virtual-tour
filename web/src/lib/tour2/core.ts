/* The walkthrough engine's state and camera (P7-A1: split out of engine.ts). Field declarations appear here once; the layers above add behaviour. */
import * as THREE from "three";
import { localDir, toThree, type V3 } from "./geometry";
import { baseOf, evKey } from "./graph";
import type { Shell } from "./shell";
import type { Tour, TourNode } from "./model";
import { Lru, type Level } from "./tiles";
import { type EngineOptions, type EngineState, type Light, type Slot, type NodeAssets, type TileEntry, type Walk, type TurnAnim, type Pending, type WalkOpts,  BACKSTOP_R, PREVIEW_H, PREVIEW_W } from "./engine-types";

/** Direction (three.js) of a longitude and latitude, degrees (camera look). */
const dir3 = (lon: number, lat: number): V3 => toThree(localDir(lon, lat));

export abstract class EngineCore {
  protected tour!: Tour;
  protected opts!: EngineOptions;
  /** The state of the view, provided by the engine (the walk layer). */
  protected abstract state(): EngineState;

  protected renderer!: THREE.WebGLRenderer;
  protected scene = new THREE.Scene();
  protected cam = new THREE.PerspectiveCamera(70, 1, 0.02, 100);
  protected placeholder!: THREE.DataTexture;
  protected baseGroup = new THREE.Group();
  protected baseMat!: THREE.ShaderMaterial;
  protected tilesGroup = new THREE.Group();
  protected proxyGroup = new THREE.Group();
  protected proxyMat!: THREE.ShaderMaterial;
  protected nodes = new Map<string, TourNode>();
  protected nodeLru!: Lru<string, NodeAssets>;
  protected tileLru!: Lru<string, TileEntry>;
  protected tileGeoms = new Map<string, THREE.BufferGeometry>();
  protected tileQueue: { key: string; url: string; repeat: boolean; nodeId: string; r: number; c: number }[] = [];
  protected tileLoading = new Set<string>();
  protected tileInflight = 0;
  // uploads: a texture is uploaded to the GPU once (initTexture). Urgent ones (a walk's target) at the moment they are needed; the rest one
  // per idle callback, never during a landing window or a walk, so a landing never pays for a texture upload.
  protected idleQueue: THREE.Texture[] = [];
  protected uploaded = new WeakSet<THREE.Texture>();
  protected idleScheduled = false;
  protected landingUntil = 0;
  protected view = { lon: 0, lat: 0, fov: 70, vlon: 0, vlat: 0 };
  protected host!: HTMLElement;
  protected canvas!: HTMLCanvasElement;
  protected w = 1; protected h = 1;
  protected dpr = 1;
  protected raf = 0;
  protected dirty = true;
  protected curId: string | null = null;
  protected curSlot: Slot | null = null;     // the static panorama (for refinement and the base sphere)
  protected walk: Walk | null = null;
  protected pending: Pending | null = null;
  protected token = 0;
  /** the post-arrival look move (null when none) */
  protected turnAnim: TurnAnim | null = null;
  /** a room requested during a clip: applied at the film's end */
  protected queued: { id: string; opts: WalkOpts } | null = null;
  /** a light switch requested during a walk: applied at landing */
  protected lightQueued = false;
  protected waiting = false;
  protected unavailable: string | null = null;
  protected refine: { from: Slot; to: Slot; start: number } | null = null;
  protected lastState = "";
  protected levelNow: Level | null = null;
  protected previewCanvas: HTMLCanvasElement | null = null;
  protected previewCtx: CanvasRenderingContext2D | null = null;
  protected disposed = false;
  protected lastGlide: ImageData | null = null;
  protected landing: ImageData | null = null;
  protected glideFrameMs: number[] = [];
  protected stamps: number[] = [];
  protected lastWalkKind: string | null = null;
  protected clipUrl: string | null = null;
  protected clipPosterUrl: string | null = null;
  protected clipDone = false;
  protected landingTimes: number[] = [];
  protected frames = 0;
  protected lostCtx = false;
  protected shell: Shell | null = null;
  protected roomsLevel0 = true;
  protected light: Light = "day";
  protected dropAfterLand: string | null = null;
  protected clipFailed = false;
  /** Debug only (WP-01): why a walk fell back to a cross-fade or a static landing; cleared when a walk starts. */
  protected fallback: string | null = null;
  /** Re-render now: markers and the minimap call this after each frame through `onFrame`. */
  onFrame: (() => void) | null = null;
  protected lastSlots: Slot[] = [];
  protected pendingDispose = new Set<THREE.Texture>();
  protected warmup: Promise<void> | null = null;
  protected onLost = (e: Event) => { e.preventDefault(); this.lostCtx = true; this.emit(); };
  get ready() { return this.curSlot !== null; }
  /** The node shown (a base id, as in the data). */
  current() { return this.curId ? baseOf(this.curId) : null; }
  /** The engine key for a base id in the current light (the evening key when the light is evening and the node has a variant). */
  keyFor(id: string): string {
    const base = baseOf(id);
    return this.light === "evening" && this.nodes.has(evKey(base)) ? evKey(base) : base;
  }
  gliding() { return this.walk !== null || this.pending !== null; }
  camera() { return this.cam; }
  size() { return { w: this.w, h: this.h }; }
  viewState() { return { lon: this.view.lon, lat: this.view.lat, fov: this.view.fov }; }

  /** Projects a three.js point to CSS pixels of the host (x, y) and whether it is in front of the camera and on screen. */
  project(p: THREE.Vector3) {
    const fwd = this.forward();   // updates the camera's world matrices first
    const v = p.clone().project(this.cam);
    const front = p.clone().sub(this.cam.position).dot(fwd) > 0.05;
    let x = (v.x + 1) / 2 * this.w, y = (1 - v.y) / 2 * this.h;
    // behind the camera the projection is mirrored through the centre: flip it, so the direction to the point is right
    if (!front) { x = this.w - x; y = this.h - y; }
    return { x, y, front, visible: front && x > 0 && x < this.w && y > 0 && y < this.h };
  }
  look(dLon: number, dLat: number) { this.turnAnim = null; this.view.lon += dLon; this.view.lat = Math.max(-80, Math.min(80, this.view.lat + dLat)); this.kick(); }
  setView(lon: number, lat: number) { this.turnAnim = null; this.view.lon = lon; this.view.lat = Math.max(-80, Math.min(80, lat)); this.kick(); }
  zoom(factor: number) { this.view.fov = Math.max(40, Math.min(95, this.view.fov * factor)); this.kick(); }
  protected upload(t: THREE.Texture) {
    if (this.uploaded.has(t) || this.disposed) return;
    this.renderer.initTexture(t);
    this.uploaded.add(t);
  }

  /** One queued upload per idle callback; none while a walk runs or in the 250 ms after a landing. */
  protected scheduleIdle() {
    if (this.idleScheduled || this.idleQueue.length === 0 || this.disposed) return;
    this.idleScheduled = true;
    const run = () => {
      this.idleScheduled = false;
      if (this.disposed) return;
      if (this.walk || performance.now() < this.landingUntil) { this.idleScheduled = true; window.setTimeout(run, 120); return; }
      const t = this.idleQueue.shift();
      if (t) this.upload(t);
      this.scheduleIdle();
    };
    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    if (ric) ric(run, { timeout: 1500 }); else window.setTimeout(run, 50);
  }
  /** Applies the current view to the camera without scheduling a frame (for hit tests between frames). */
  syncCamera() {
    const dir = dir3(this.view.lon, this.view.lat);
    this.cam.fov = this.view.fov * (this.w < this.h ? 1.25 : 1);
    this.cam.aspect = this.w / this.h;
    this.cam.updateProjectionMatrix();
    const p = this.cam.position;
    this.cam.lookAt(p.x + dir[0], p.y + dir[1], p.z + dir[2]);
  }

  protected aim() {
    const dir = dir3(this.view.lon, this.view.lat);
    this.cam.fov = this.view.fov * (this.w < this.h ? 1.25 : 1);
    this.cam.aspect = this.w / this.h;
    this.cam.updateProjectionMatrix();
    const p = this.cam.position;
    this.cam.lookAt(p.x + dir[0], p.y + dir[1], p.z + dir[2]);
    this.dirty = true;
  }

  protected forward() {
    const d = new THREE.Vector3();
    this.cam.getWorldDirection(d);
    return d;
  }

  protected curPos() { return this.curSlot?.pos ?? new THREE.Vector3(); }
  // ------------------------------------------------------------------ proxy shell
  protected buildProxy(shell: Shell) {
    const positions: number[] = [];
    const add = (quads: [V3, V3, V3, V3][]) => {
      for (const q of quads) {
        const [a, b, c, d] = q;
        for (const p of [a, b, c, a, c, d]) positions.push(p[0], p[1], p[2]);
      }
    };
    add(shell.floors); add(shell.ceilings); add(shell.walls); add(shell.lintels);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    this.proxyGroup.add(new THREE.Mesh(g, this.proxyMat));
    this.proxyGroup.add(new THREE.Mesh(new THREE.SphereGeometry(BACKSTOP_R, 32, 16), this.proxyMat));
    this.proxyGroup.visible = false;
  }
  // ------------------------------------------------------------------ rendering helpers
  protected renderNow() {
    this.renderer.render(this.scene, this.cam);
  }

  protected kick() { this.dirty = true; this.aim(); }

  protected snapshot(): ImageData | null {
    if (!this.previewCtx) {
      this.previewCanvas = document.createElement("canvas");
      this.previewCanvas.width = PREVIEW_W; this.previewCanvas.height = PREVIEW_H;
      this.previewCtx = this.previewCanvas.getContext("2d", { willReadFrequently: true });
    }
    if (!this.previewCtx) return null;
    this.previewCtx.drawImage(this.canvas, 0, 0, PREVIEW_W, PREVIEW_H);
    return this.previewCtx.getImageData(0, 0, PREVIEW_W, PREVIEW_H);
  }
  /** Call when the host changes size (ResizeObserver). */
  resize() {
    if (this.disposed) return;
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.w = w; this.h = h;
    this.renderer.setSize(w, h, false);
    this.aim();
    this.renderNow();
  }
  protected emit() {
    const s = this.state();
    const key = JSON.stringify(s);
    if (key === this.lastState) return;
    this.lastState = key;
    this.opts.onState(s);
  }
}
