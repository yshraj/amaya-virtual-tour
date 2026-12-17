/*
 * Live 3D interior walk-through (proof of concept, simplex only). Plain three.js; the model is the optimised export of the Blender source
 * scene (public/live3d/simplex_v0.glb) and the plan for collision comes from the same scene (public/live3d/nav.json).
 * Calm, controlled movement: eye height 1.5 m, damped speed (~1.3 m/s), damped turning, no head bob, no sprint cursor tricks.
 * World mapping (glTF is Y-up): three (x, y, z) = blender (x, z, -y), so the plan frame (x east, y north) is (x, -z).
 */
import { devSearch } from "@/lib/devMode";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { LightProbeGenerator } from "three/examples/jsm/lights/LightProbeGenerator.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { DOORS, doorNear, hullDistance, leafHull, openHull, arrivalYaw, planDoorUse, leafSweepStep, type DoorDef, type DoorUseResult } from "./doors";
import { CHIP_POSES, chipVia, composeRoute } from "./chipPoses";
import { advanceLift, liftCamera, newLift, pressLift, setLiftReady, skipLift, snapLift, type LiftSnap, type LiftState } from "./liftTimeline";
import { cutLiftDoors, LIFT_GEOM, type LiftDoors } from "./liftLeaves";
import { buildCab, CAB_POSE, type Cab } from "./liftCab";
import { doorFeedbackFor } from "./liftUse";
import { ENSUITE_SPOT, FLICKER_SPOTS, dropCoveredTriangles, trimCoveredByLater } from "./dedupe";
import { cutLeaf } from "./leaves";
import { addContactShadow } from "./contactShadow";
import { openShowerNiche } from "./showerNiche";
import { closeWallGap, relightSill, relightStrip } from "./sheetFix";
import { hangArtwork } from "./artwork";
import { clipStrayBoard, relightTray } from "./ceilingFix";
import { openEnsuiteDoor } from "./ensuiteDoor";
import { darkenSoil, plantBalcony } from "./balconyPlant";
import { createMirrors } from "./mirrors";
import { depthTies, type DepthTieResult } from "./depthTies";
import { createStall } from "./stall";
import { advanceWaypoint } from "./pathFollow";
import { LIVE3D_BASE } from "./base";
import { createReleaser, registerTextureOwner, textureHasData } from "./w1_texShare";
import type { AudioSink } from "./audio";
import { buildGrid, buildWorld, faceDistance, faceStandoff, FACE_STANDOFF, findPath, moveCircle, roomAt, snapFree, WALK_R, type Grid, type Nav, type Pt, type World } from "./collision";

export interface ViewerOpts { container: HTMLElement; base?: string; ao?: boolean; dpr?: number; onProgress?: (p: number) => void; onRoom?: (id: string | null) => void; onDoorPrompt?: (p: { id: string; label: string; open: boolean; held?: boolean } | null) => void;
  /** Sprint 1 (A): a small plate beside the main door on the court side, naming the home (its real tower, floor, unit, type and facing). */
  plate?: { title: string; sub: string };
  /** Next phase (S1, S2): the sound engine's sink. The viewer only reports what happened (distance walked, doors, room); it never builds audio itself. */
  audio?: AudioSink;
  /** Real loading work, for the loader: which stage is running and the bytes fetched so far against the bytes in all three files (shell, furniture, light map). */
  onLoad?: (s: LoadInfo) => void;
  /** W1: cancels a load that is still running (the page left, or a development double mount): createViewer then rejects with an AbortError and frees what it made. */
  signal?: AbortSignal;
  /** W1: the light map changed state (see LightState). */
  onLightmap?: (s: LightState) => void;
  /** W1: immediate feedback for a door action (E or the prompt), and the reason when the leaf did not move within 300 ms or E was pressed out of reach. */
  onDoorFeedback?: (f: DoorFeedback) => void;
  /** W3: the lift ride reached the live walk's start pose (hand-off): the page turns its controls on. */
  onLiftEnd?: () => void;
  /** W3: E (or the prompt) at the lift door in the arrival court: the buyer asked to take the lift back to the building. */
  onLiftBack?: () => void;
  /** Audit 2026-12-17: the browser took the GL context (GPU reset, memory pressure, another tab). The scene and the probe environments cannot be restored in place, so the page builds a new viewer. Never called after dispose(). */
  onContextLost?: () => void }
export interface LoadInfo { stage: "prepare" | "rooms" | "furniture" | "lighting" | "ready"; loaded: number; total: number; /** W1: 0 on the first try of the final light map, 1 and 2 on the retries */ retry?: number }
/** provisional: the small light map is showing | loading: the final one is downloading | final: the final one is in | failed: it could not be loaded, the provisional stays */
export type LightState = "provisional" | "loading" | "final" | "failed";
/** W3: "far" = too far from the door, "aside" = closing would put the leaf on the walker (step aside), "nodoor" = the thing pressed is not a door that opens. */
/** W3: the private-lift ride (see liftTimeline.ts / liftCab.ts / liftLeaves.ts). */
export interface LiftApi {
  /** start (or replay) the ride; false when it cannot be built here (the caller goes straight to the walk) */
  start(o: { floor: number | null; levels?: number[]; title?: string; reduced?: boolean; from?: number }): boolean;
  press(): void; skip(): void;
  /** the scene is finished (final light map in, or given up): the doors may open */
  setReady(ready: boolean): void;
  active(): boolean; snapshot(): LiftSnap | null;
  /** the on-screen press target for the live button: the viewer moves it over the 3D button every frame */
  attachButton(el: HTMLElement | null): void;
}
export interface DoorFeedback { id: string; label: string; kind: "opening" | "closing" | "held" | "stuck" | "far" | "aside" | "nodoor" }
export interface Viewer {
  dispose(): void;
  walkTo(target: string | Pt): boolean;                       // a node id ("S4") or a plan point; walks through the real doors
  teleport(xy: Pt, yawDeg?: number): void;                    // test / start pose only
  setYaw(deg: number, pitchDeg?: number): void;
  state(): { x: number; y: number; yawDeg: number; pitchDeg: number; room: string | null; walking: boolean; blocked: number; fps: number };
  stats(): { loadState: string; timing: Record<string, number>; textures: number; texMB: number; compressedMB: number; triangles: number; calls: number; geometries: number; programs: number; fps: number; frameMs: number; dpr: number };
  toggleDoor(id?: string): boolean;                           // open or close a door (the one in front when no id); false when none is in reach
  useDoor(id?: string): DoorUseResult;                        // W2/W3: the same, with the reason when nothing happened (opening | closing | too_far | blocked_by_walker | no_door); answers the page at once
  doorStates(): { id: string; label: string; open: number; found: boolean; clear: number; rotDeg: number }[];   // clear = metres from the walker to the leaf at its current angle
  pick(nx: number, ny: number): { mesh: string; mat: string; dist: number; uv: number[] | null; p: number[]; face: number } | null;   // test aid: what is under a screen point (0..1, 0..1); p = hit point in plan metres [x, y, height]
  texDebug(): Record<string, unknown>[];   // test aid: per-material texture facts (mips, filter, anisotropy)
  depthTies(scale?: number, image?: boolean, perTri?: boolean): DepthTieResult & { image?: { w: number; h: number; rgba: Uint8Array } };   // test aid: pixels of the current view where two surfaces tie in depth (z-fighting), by surface pair (depthTies.ts)
  pathDebug(): { path: Pt[] | null; pathI: number; goal: Pt | null; replans: number; arriveTurn: boolean; arriving: number };   // test aid: the route being followed
  probeDebug(): { b0: number; b1: number; w1: number; flips: number; metals: string[] };   // test aid: which two probes light the walker now
  arrivalHeading(x: number, y: number): number;               // raw yaw (deg) that faces the longest clear sight line from a point
  lift: LiftApi;                                              // W3
  lightState(): LightState;                                   // W1: the state of the final light map
  retryLightmap(): Promise<boolean>;                          // W1: try the final light map again (after a failure); true when it is in
  nav: Nav; ready: Promise<void>;
}

export const NODE_LABEL: Record<string, string> = { S0: "Arrival court", S1: "Vestibule", S3: "Living and dining", S5: "Kitchen", S10: "Bedroom 3", S9: "Bedroom 1", S7: "Bedroom 2", S8: "Toilet 2", S6: "Balcony" };

export async function createViewer(o: ViewerOpts): Promise<Viewer> {
  const base = o.base ?? LIVE3D_BASE;
  const el = o.container;
  const abortErr = () => new DOMException("The walk was closed before it finished loading.", "AbortError");
  if (o.signal?.aborted) throw abortErr();
  const nav = (await (await fetch(`${base}nav.json`, { signal: o.signal })).json()) as Nav;
  if (o.signal?.aborted) throw abortErr();
  // Room detection comes from nav.json alone (B2 geometry, 2026-12-10): the bay behind Bedroom 2's door is a second `bedroom-2` rectangle, and the door pocket and the
  // dining-to-Bedroom 3 corridor are extra `vestibule` / `living-dining` rectangles, so roomAt never returns null on the floor. The old injected `passage` room is gone.
  const world: World = buildWorld(nav), grid: Grid = buildGrid(world);
  const EYE = nav.eye_m;

  // render variants (URL): m=v0 (baseline, realtime lights) | v1 (baked); t=ktx2|webp; lm=uastc|etc1s|png; aoi=0..1; tm=agx|aces; env=0..1; ex=exposure
  const q = new URLSearchParams(devSearch());   // buyer builds read no developer parameter at all (src/lib/devMode.ts)
  const MODEL = q.get("m") === "v0" ? "v0" : q.get("m") === "v1" ? "v1" : "v2", TEX = q.get("t") === "webp" ? "webp" : "ktx2", LMK = q.get("lm") ?? (TEX === "ktx2" ? "uastc" : "png");
  const FX = new Set((q.get("fx") ?? "").split(","));                // test aids to bisect a visual defect: noaa, near, nosh, nograde, noswitch
  const AOI = parseFloat(q.get("aoi") ?? "0"), BAKED = MODEL !== "v0", V2 = MODEL === "v2";
  const renderer = new THREE.WebGLRenderer({ antialias: !FX.has("noaa"), powerPreference: "high-performance" });
  const dpr = Math.min(window.devicePixelRatio || 1, o.dpr ?? 1.5);
  renderer.setPixelRatio(dpr);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  if (BAKED && q.get("tm") !== "aces") { const tm = q.get("tm"); renderer.toneMapping = tm === "neutral" ? THREE.NeutralToneMapping : tm === "linear" ? THREE.LinearToneMapping : THREE.AgXToneMapping; renderer.toneMappingExposure = parseFloat(q.get("ex") ?? (V2 ? "1.58" : "1.7")); }
  else { renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95; }
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;   // geometry and sun are static: one shadow pass
  renderer.domElement.style.cssText = "display:block;width:100%;height:100%;touch-action:none";   // the focus ring is drawn by glass.css (.lw-stage canvas:focus-visible), so a keyboard user can see that the walk has the keys
  renderer.domElement.tabIndex = 0; renderer.domElement.setAttribute("aria-label", "Live 3D walk-through of the simplex home. Arrow keys or W A S D to walk, drag to look.");
  el.appendChild(renderer.domElement);
  const onLost = (e: Event) => { if (dead) return; e.preventDefault(); o.onContextLost?.(); };   // `dead` is set before dispose() forces the loss on purpose
  renderer.domElement.addEventListener("webglcontextlost", onLost);

  const scene = new THREE.Scene();
  let dead = false;                                  // set by dispose(): background loading stops and nothing is added to a dead scene
  let ktx2: KTX2Loader | null = null;
  let lm: THREE.Texture | null = null, aoT: THREE.Texture | null = null, lmScale = 1;
  const lmMats = new Set<THREE.MeshStandardMaterial>();
  // W1: every texture this viewer holds, for the other viewers' dispose (a KTX2 texture can be the very same object in two viewers, see w1_texShare.ts)
  const holds = () => { const set = new Set<THREE.Texture>(); scene.traverse((ob) => { const m = (ob as THREE.Mesh).material; if (!m) return; for (const mt of Array.isArray(m) ? m : [m]) for (const k of Object.keys(mt)) { const t = (mt as unknown as Record<string, unknown>)[k]; if (t && (t as THREE.Texture).isTexture) set.add(t as THREE.Texture); } }); if (lm) set.add(lm); if (aoT) set.add(aoT); return set; };
  const unregisterTex = registerTextureOwner(holds);
  // W1: the page left (or a development double mount cancelled this load) while it was still loading: free what exists, then reject
  const bail = () => {
    if (!o.signal?.aborted) return;
    dead = true; unregisterTex(); renderer.domElement.removeEventListener("webglcontextlost", onLost);
    const free = createReleaser(); free(lm); free(aoT); free(scene.environment); free(scene.background);
    ktx2?.dispose(); renderer.dispose(); renderer.domElement.remove(); try { renderer.forceContextLoss(); } catch { /* already lost */ }
    throw abortErr();
  };
  const camera = new THREE.PerspectiveCamera(68, 1, FX.has("near") ? 0.1 : 0.05, 80);
  // The home's name plate: smoked glass, a thin brass rule, brass lettering. 0.38 x 0.148 m at eye height (1.5 m) on the court-side face of the wall
  // that carries the main door, 0.6 m beside the doorway (plan x -2.786: 6 mm on the court side of the plaster face at x -2.78, measured with pick() from the court; y 5.5; the door's hinge is at (-2.70, 4.88)). Unlit, a little under full
  // brightness so it reads as an engraved plate and not as a screen. Freed with the scene by dispose().
  if (o.plate) {
    const cv = document.createElement("canvas"); cv.width = 768; cv.height = 300;
    const g = cv.getContext("2d")!;
    g.fillStyle = "#17150f"; g.fillRect(0, 0, 768, 300);
    g.strokeStyle = "#b8935a"; g.lineWidth = 4; g.strokeRect(16, 16, 736, 268);
    g.textAlign = "center"; g.textBaseline = "alphabetic";
    g.fillStyle = "#e6cc98"; g.font = '600 124px Georgia, "Times New Roman", serif'; g.fillText(o.plate.title, 384, 160);
    g.fillStyle = "rgba(230,204,152,0.82)"; g.font = '500 44px "Helvetica Neue", Arial, sans-serif'; g.fillText(o.plate.sub.toUpperCase().split("").join("\u200A"), 384, 232);
    const ptex = new THREE.CanvasTexture(cv); ptex.colorSpace = THREE.SRGBColorSpace; ptex.anisotropy = 8;
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.148), new THREE.MeshBasicMaterial({ map: ptex, toneMapped: false, color: 0xe0e0e0 }));
    plate.position.set(-2.786, 1.5, -5.5); plate.rotation.y = -Math.PI / 2;   // the plane's normal points -x (towards the court)
    plate.name = "home_plate"; scene.add(plate);
  }
  // environment: the same east-mid sky the Blender stills used (window light and the view through the glazing)
  const envTex = await new THREE.TextureLoader().loadAsync(`${base}${BAKED ? "env_multi.jpg" : "env.jpg"}`);
  if (o.signal?.aborted) { envTex.dispose(); bail(); }
  envTex.mapping = THREE.EquirectangularReflectionMapping; envTex.colorSpace = THREE.SRGBColorSpace;
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromEquirectangular(envTex).texture; pm.dispose();
  scene.environmentIntensity = BAKED ? parseFloat(q.get("env") ?? "0.1") : 0.55;
  scene.background = envTex; scene.backgroundIntensity = BAKED ? parseFloat(q.get("bg") ?? "2.0") : 1;
  // the Blender frame's east (+x) is three +x; the stills put east at the image centre (u 0.5): rotate the sky so that holds
  scene.backgroundRotation.set(0, Math.PI / 2, 0); scene.environmentRotation.set(0, Math.PI / 2, 0);

  // lighting: sun from the east through the glazing (one static shadow map) + a soft warm ceiling light per route node
  if (!BAKED) {
    const sun = new THREE.DirectionalLight(0xfff1dc, 2.1);
    sun.position.set(14, 9, -4); sun.target.position.set(-2, 0, -6); sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096); const sc = sun.shadow.camera; sc.left = -14; sc.right = 14; sc.top = 14; sc.bottom = -14; sc.near = 1; sc.far = 40; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
    scene.add(sun, sun.target);
    scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x8a7a68, 0.35));
    for (const n of nav.nodes) { const p = new THREE.PointLight(0xffd9a8, 5.5, 7, 1.6); p.position.set(n.xy[0], 2.55, -n.xy[1]); scene.add(p); }
  }

  // model: v0 = baseline (real-time lights), v1 = first baked model (one file), v2 = baked model split into a SHELL (enter at once) and FURNITURE (streams in)
  const T0 = performance.now(); const timing: Record<string, number> = {};
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  if (BAKED && TEX === "ktx2") { ktx2 = new KTX2Loader().setTranscoderPath(`${base}basis/`).detectSupport(renderer); loader.setKTX2Loader(ktx2); }   // transcoder self-hosted (no CDN)
  const tl = new THREE.TextureLoader();
  const loadTex = async (name: string, srgb: boolean, onProg?: (e: ProgressEvent) => void) => { const t = name.endsWith(".ktx2") ? await ktx2!.loadAsync(`${base}${name}`, onProg) : await tl.loadAsync(`${base}${name}`); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.flipY = false; t.channel = 1; return t; };
  const P2 = V2 ? "lm2" : "lm";
  if (BAKED) {
    lmScale = (await (await fetch(`${base}${P2}.json`, { signal: o.signal }).catch((e) => { bail(); throw e; })).json()).scale; bail();
    // v2 starts with the small ETC1S lightmap and upgrades to the high-quality one in the background; v1 loads one file as before
    const first = V2 ? (TEX === "ktx2" ? "lm2_etc1s.ktx2" : "lm2.png") : LMK === "png" ? "lm.png" : `lm_${LMK}.ktx2`;
    lm = await loadTex(first, true); lm.anisotropy = 4; bail();
    if (AOI > 0) { aoT = await loadTex(TEX === "ktx2" ? "ao.ktx2" : "ao.png", false); bail(); }
  }
  const probeMats = new Set<THREE.MeshStandardMaterial>(), probeMeshes: THREE.Mesh[] = [], metals = new Set<THREE.MeshStandardMaterial>();
  const shU = { value: Array.from({ length: 9 }, () => new THREE.Vector3()) };
  const SHCHUNK = `uniform vec3 uSH[9];
      vec3 shIrr( const in vec3 n ) { float x = n.x, y = n.y, z = n.z; vec3 r = uSH[0] * 0.886227; r += uSH[1] * 2.0 * 0.511664 * y; r += uSH[2] * 2.0 * 0.511664 * z; r += uSH[3] * 2.0 * 0.511664 * x;
        r += uSH[4] * 2.0 * 0.429043 * x * y; r += uSH[5] * 2.0 * 0.429043 * y * z; r += uSH[6] * ( 0.743125 * z * z - 0.247708 ); r += uSH[7] * 2.0 * 0.429043 * x * z; r += uSH[8] * 0.429043 * ( x * x - y * y ); return max( r, vec3( 0.0 ) ); }`;
  // per-room colour balance on the indirect (baked / probe) light: the stills were graded per view to R/B ~1.20 (grade_master.py); gains come from grade.json
  const wbU = { value: new THREE.Vector3(1, 1, 1) }; let grade: Record<string, [number, number, number]> = {}; let gradeOn = false;
  if (V2 && q.get("grade") !== "0") { try { grade = await (await fetch(`${base}grade.json`)).json(); } catch { grade = {}; } }
  // reflections on brass, steel, mirrors and the metal-flagged furniture come from the nearest probe's cube map. Switching that map was a hard step (a mirror
  // flipped from cool to warm in one frame). The metals now always sample ONE texture (blendRT, the same PMREM layout as a probe's), and when the nearest probe
  // changes a small pass mixes the two probe maps into it over ~0.6 s: the sampling path of the materials is unchanged, only the texels move.
  let blendRT: THREE.WebGLRenderTarget | null = null; let blendQuad: THREE.Mesh | null = null;
  const blendCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), blendScene = new THREE.Scene();
  const blendInto = (a: THREE.Texture, b: THREE.Texture, t: number) => {
    const w = (a.image as { width: number }).width, h = (a.image as { height: number }).height;
    if (!blendRT) {
      blendRT = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: false, colorSpace: THREE.LinearSRGBColorSpace });
      blendRT.texture.mapping = THREE.CubeUVReflectionMapping;
      blendQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: { a: { value: null }, b: { value: null }, t: { value: 0 } }, vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }", fragmentShader: "uniform sampler2D a; uniform sampler2D b; uniform float t; varying vec2 vUv; void main(){ gl_FragColor = mix( texture2D( a, vUv ), texture2D( b, vUv ), t ); }", depthTest: false, depthWrite: false, toneMapped: false }));
      blendQuad.frustumCulled = false; blendScene.add(blendQuad);
    }
    const u = (blendQuad!.material as THREE.ShaderMaterial).uniforms; u.a!.value = a; u.b!.value = b; u.t!.value = t;
    const prev = renderer.getRenderTarget(); renderer.setRenderTarget(blendRT); renderer.render(blendScene, blendCam); renderer.setRenderTarget(prev);
  };
  // Passage fill (pass 4). KEPT after the Bedroom 2 door-wall bake of 2026-12-13 (that wall now has baked light; the fill still warms the floor, ceiling and jambs of the alcove). The baked light map holds almost no light in the short passage between the arrival court, Bedroom 2's door and the vestibule (the bake had no
  // source there), so its end wall renders near black and blue-grey from Bedroom 2. This adds a soft, warm indirect-light term to the light-mapped surfaces INSIDE that
  // passage only: a box in world space (plan x -4.0..-2.62, y 2.53..3.78, floor to ceiling) with a 0.12 m feather, so no neighbouring room receives it. It is added to the
  // light-map irradiance, so the wall keeps its own colour, texture and the existing grade; it is not a new light source and casts nothing.
  const PF = parseFloat(q.get("pfill") ?? "1.0");
  const pfU = { value: new THREE.Vector3(1.0, 0.82, 0.64).multiplyScalar(PF) };
  if (process.env.NEXT_PUBLIC_AMAYA_DEV_HOOKS === "1") (window as unknown as { __pfU?: unknown }).__pfU = pfU;
  const PFCHUNK = `uniform vec3 uPF;
    float pfW() { vec3 pw = transpose( mat3( viewMatrix ) ) * ( -vViewPosition - viewMatrix[3].xyz ); vec3 lo = vec3( -3.88, 0.0, -3.90 ), hi = vec3( -2.62, 3.1, -2.41 ); // glTF world: x east, y up, z = -plan y
      vec3 e = smoothstep( lo, lo + 0.12, pw ) * ( 1.0 - smoothstep( hi - 0.12, hi, pw ) ); return e.x * e.y * e.z; }`;
  const attachWB = (mt: THREE.MeshStandardMaterial) => {
    mt.onBeforeCompile = (sh) => { sh.uniforms.uWB = wbU; sh.uniforms.uPF = pfU; sh.fragmentShader = sh.fragmentShader.replace("#include <lights_pars_begin>", "#include <lights_pars_begin>\nuniform vec3 uWB;\n" + PFCHUNK).replace("#include <lights_fragment_maps>", THREE.ShaderChunk.lights_fragment_maps.replace("lightMapTexel.rgb * lightMapIntensity", "( lightMapTexel.rgb * lightMapIntensity * uWB + uPF * pfW() )")); };
    mt.customProgramCacheKey = () => "lmWBpf"; mt.needsUpdate = true;
  };
  // Sheer curtains (pass 4). The curtain mesh has real pleats, but a constant emissive and one flat alpha made it read as a translucent slab. Now the fabric takes the
  // probe's directional light (so each fold is lit by its own normal, like the probe-lit furniture), keeps only a small self-colour for daylight passing through, and its
  // opacity follows the fold: edge-on parts of a pleat are denser, faces turned to the viewer stay thin, so the pleats read and the window still shows through.
  const SHEERA = parseFloat(q.get("sha") ?? "0.75"), SHEERE = parseFloat(q.get("she") ?? "0.22");
  const shaU = { value: SHEERA };
  const attachSheer = (mt: THREE.MeshStandardMaterial) => {
    mt.emissive.copy(mt.color).multiplyScalar(SHEERE);
    if (process.env.NEXT_PUBLIC_AMAYA_DEV_HOOKS === "1") (window as unknown as { __sheer?: unknown }).__sheer = { u: shaU, mt };
    mt.onBeforeCompile = (sh) => { sh.uniforms.uSH = shU; sh.uniforms.uWB = wbU; sh.uniforms.uShA = shaU; sh.fragmentShader = sh.fragmentShader.replace("#include <lights_pars_begin>", "#include <lights_pars_begin>\nuniform vec3 uWB;\nuniform float uShA;\n" + SHCHUNK).replace("#include <lights_fragment_begin>", "#include <lights_fragment_begin>\n irradiance += shIrr( inverseTransformDirection( normal, viewMatrix ) ) * uWB;").replace("#include <opaque_fragment>", "float shF = pow( 1.0 - abs( dot( normalize( normal ), normalize( vViewPosition ) ) ), 1.6 );\n diffuseColor.a = clamp( diffuseColor.a * ( 0.7 + uShA * 3.0 * shF ), 0.0, 0.85 );\n#include <opaque_fragment>"); };
    mt.customProgramCacheKey = () => "sheerSH"; mt.needsUpdate = true;
  };
  const attachSH = (mt: THREE.MeshStandardMaterial) => {
    mt.onBeforeCompile = (sh) => { sh.uniforms.uSH = shU; sh.uniforms.uWB = wbU; sh.fragmentShader = sh.fragmentShader.replace("#include <lights_pars_begin>", "#include <lights_pars_begin>\nuniform vec3 uWB;\n" + SHCHUNK).replace("#include <lights_fragment_begin>", "#include <lights_fragment_begin>\n irradiance += shIrr( inverseTransformDirection( normal, viewMatrix ) ) * uWB * " + (q.get("shk") ?? "1.0") + ";"); };
    mt.customProgramCacheKey = () => "probeSH"; mt.needsUpdate = true;
  };
  const gapPatches: [THREE.Mesh, THREE.Mesh][] = [];   // added after the traverse, so a patch is not processed as a mesh of the scene
  const geoUsers = new Map<THREE.BufferGeometry, number>();   // a geometry shared by two meshes is never trimmed (the trim works in one mesh's world space)
  const processScene = (root: THREE.Object3D) => { root.traverse((ob) => { const m = ob as THREE.Mesh; if (m.isMesh) geoUsers.set(m.geometry, (geoUsers.get(m.geometry) ?? 0) + 1); }); processMeshes(root); };
  const processMeshes = (root: THREE.Object3D) => root.traverse((ob) => {
    const m = ob as THREE.Mesh; if (!m.isMesh) return;
    m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
    if (m.name === "shrub_sorrel_01_a") m.visible = false;   // 2026-12-12: an 8 cm sprig buried in the closed balcony vessel; only its tips show, and they read as an insect on the lid
    // 2026-12-13: two wall pieces on one plane in Bedroom 2 flickered through each other as blocky patches (dedupe.ts; ?fx=nodedupe to compare)
    if (!FX.has("nodedupe") && !Array.isArray(m.material) && /^(plaster|ceiling_paint)$/.test(m.material.name)) timing.covered = (timing.covered ?? 0) + dropCoveredTriangles(m, FLICKER_SPOTS);
    // 2026-12-13: soft dark marks left beside the Toilet 2 door once the flicker piece was dropped (sheetFix.ts; ?fx=nostrip to compare)
    if (!FX.has("nodedupe") && !FX.has("nostrip") && !Array.isArray(m.material) && m.material.name === "plaster") { const patch = relightStrip(m); if (patch) gapPatches.push([m, patch]); }
    // 2026-12-13: the Bedroom 3 en-suite wall has a gap the sales sheet does not (sheetFix.ts; ?fx=nogapfix to compare)
    if (!FX.has("nogapfix") && !Array.isArray(m.material) && m.material.name === "plaster") { const patch = closeWallGap(m); if (patch) gapPatches.push([m, patch]); }
    // 2026-12-13: the living-room ceiling board ran through the wall across the Bedroom 1 light tray (ceilingFix.ts; ?fx=noceil to compare)
    if (!FX.has("noceil") && !Array.isArray(m.material) && m.material.name === "ceiling_paint") { const rest = clipStrayBoard(m); if (rest) gapPatches.push([m, rest]); const tray = relightTray(m); if (tray) gapPatches.push([m, tray]); }
    // 2026-12-15: the rest of the walls, ceilings and stone (the arrival-court marble panel and floor): copies of one face on one plane, triangulated differently, flickered through each other as bands
    // and lines while the camera moved; each hidden copy is trimmed to what the copy that shows leaves uncovered (dedupe.ts; ?fx=notrim to compare). After the fixes above, which find their faces in the untrimmed mesh
    if (!FX.has("notrim") && !Array.isArray(m.material) && /^(plaster|ceiling_paint|travertine)$/.test(m.material.name) && (geoUsers.get(m.geometry) ?? 0) <= 1) { const t0 = performance.now(), r = trimCoveredByLater(m); timing.trimMs = (timing.trimMs ?? 0) + performance.now() - t0; timing.trimmed = (timing.trimmed ?? 0) + r.trimmed; timing.trimDropped = (timing.trimDropped ?? 0) + r.dropped; }
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mt of mats as THREE.MeshStandardMaterial[]) {
      // 2026-12-12: TV screens, hob and oven fronts were exported 35 % opaque, so the wall (and the fluted slats) showed through them
      // Made opaque; reflections scaled down (unscaled they mirror the sky and read navy) and a faint fixed glow keeps the near-black the screens had before.
      if (mt.name === "black_glass") { const g = mt as THREE.MeshPhysicalMaterial; g.opacity = 1; g.transparent = false; g.depthWrite = true; g.metalness = 0; g.roughness = Math.min(g.roughness, 0.3); g.specularIntensity = 0.35; g.clearcoat *= 0.35; g.emissive.setScalar(0.0065); continue; }
      if (mt.map) mt.map.anisotropy = Math.min(FX.has("aniso16") ? 16 : FX.has("aniso1") ? 1 : 8, renderer.capabilities.getMaxAnisotropy());
      if (mt.opacity < 0.99) { mt.transparent = true; mt.depthWrite = false; m.castShadow = false; }
      if (mt.side === THREE.FrontSide && /sheer|glass|pane/i.test(mt.name)) mt.side = THREE.DoubleSide;
      if (!BAKED) continue;
      if (V2 && /^lamp/.test(mt.name)) mt.emissiveIntensity = 4;                       // LED rings: the source emission is stronger than a glTF emissive factor can carry
      if (mt.transparent) {
        if (V2) { if (/^shade/i.test(mt.name)) { mt.emissive.set(1.0, 0.8, 0.55); mt.emissiveIntensity = 1.0; mt.opacity = 1; mt.transparent = false; mt.depthWrite = true; } else if (/sheer/i.test(mt.name)) attachSheer(mt); mt.metalness = 0; mt.roughness = Math.min(mt.roughness, 0.3); }   // curtains keep a self-colour; glass stays clear (it only reflects the room)
        else mt.emissive.copy(mt.color).multiplyScalar(0.85);
      } else if (q.get("dbg") === "albedo") { mt.emissive.set(0xffffff); mt.emissiveMap = mt.map; mt.color.set(0x000000); }
      else if (m.geometry.attributes.uv1) { mt.lightMap = lm; mt.lightMapIntensity = Math.PI * lmScale; lmMats.add(mt); if (V2) attachWB(mt); if (aoT) { mt.aoMap = aoT; mt.aoMapIntensity = AOI; } }
      else if (V2) { const c = mt.clone(); c.name = mt.name + "_probe"; m.material = Array.isArray(m.material) ? (m.material as THREE.Material[]).map((x) => (x === mt ? c : x)) : c; probeMats.add(c); probeMeshes.push(m); attachSH(c); if (c.metalness > 0.3) metals.add(c); continue; }   // no lightmap UV: smooth probe lighting
      if (mt.metalness > 0.3 && !mt.transparent) { if (V2) metals.add(mt); else { mt.envMap = scene.environment; mt.envMapIntensity = parseFloat(q.get("menv") ?? "1.2"); mt.envMapRotation.copy(scene.environmentRotation); } }
    }
  });
  const files = V2 ? [`simplex_v2_shell_${TEX}.glb`, `simplex_v2_furn_${TEX}.glb`] : [MODEL === "v0" ? "simplex_v0.glb" : `simplex_v1_${TEX}.glb`];
  // loader feedback: only real work is reported. Sizes are the files' own (the response's total when it has one, else the size on disk at the time of writing).
  const BYTES = { shell: 6484116, furn: 7066088, lm: 4448130 }, got = { shell: 0, furn: 0, lm: 0 }, fsize = { ...BYTES };
  let lmTry = 0;
  const report = (stage: LoadInfo["stage"]) => { const loaded = Math.min(got.shell, fsize.shell) + Math.min(got.furn, fsize.furn) + Math.min(got.lm, fsize.lm); o.onLoad?.({ stage, loaded, total: fsize.shell + fsize.furn + fsize.lm, ...(lmTry ? { retry: lmTry } : {}) }); };
  const prog = (k: keyof typeof got, stage: LoadInfo["stage"]) => (e: ProgressEvent) => { got[k] = e.loaded; if (e.total) fsize[k] = e.total; report(stage); };
  report("prepare");
  const artMap = new THREE.TextureLoader().loadAsync(`${base}art.webp`).catch(() => null);   // the dining canvas (artwork.ts); the walk works without it
  const gltf = await loader.loadAsync(`${base}${files[0]}`, (e) => { if (e.total) o.onProgress?.(e.loaded / e.total); prog("shell", "rooms")(e); });
  if (o.signal?.aborted) { const free = createReleaser(); gltf.scene.traverse((ob) => { const m = ob as THREE.Mesh; m.geometry?.dispose(); for (const mt of (Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) as THREE.Material[]) { for (const k of Object.keys(mt)) free((mt as unknown as Record<string, unknown>)[k]); mt.dispose(); } }); bail(); }
  got.shell = fsize.shell; report("furniture");
  // 2026-12-13: the Bedroom 3 en-suite door goes where the sales sheet draws it (ensuiteDoor.ts; ?fx=noensdoor to compare). Before processScene, so its parts get the baked light.
  if (!FX.has("nodedupe")) gltf.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !Array.isArray(m.material) && m.material.name === "plaster") timing.covered = (timing.covered ?? 0) + dropCoveredTriangles(m, ENSUITE_SPOT); });
  if (!FX.has("noensdoor")) timing.ensuiteDoor = openEnsuiteDoor(gltf.scene) ? 1 : 0;
  if (!FX.has("noplant")) darkenSoil(gltf.scene);
  // 2026-12-14: the Toilet 2 doorway floor strips sampled unlit light-map slivers and read as a dark bar (sheetFix.ts; ?fx=nosill to compare)
  if (!FX.has("nosill")) timing.sill = relightSill(gltf.scene);
  if (!FX.has("noniche")) timing.showerNiche = openShowerNiche(gltf.scene) ? 1 : 0;
  const art = await artMap; if (art) timing.artwork = hangArtwork(gltf.scene, art);
  processScene(gltf.scene);
  for (const [on, patch] of gapPatches.splice(0)) { patch.castShadow = patch.receiveShadow = true; patch.frustumCulled = false; on.add(patch); timing.gapPatches = (timing.gapPatches ?? 0) + 1; }
  scene.add(gltf.scene); renderer.shadowMap.needsUpdate = true; timing.shellMs = performance.now() - T0;

  // ---- doors: every leaf is cut out of its merged mesh (leaves.ts) and swings about its hinge; closed at the start, opened on approach or with E
  interface DoorRT { def: DoorDef; baked: Pt[]; group: THREE.Group | null; poly: World["polys"][number] | null; open: number; target: number; held: boolean; from: number; goal: number; t: number }
  const doors: DoorRT[] = DOORS.map((def) => ({ def, baked: openHull(nav, def.id) ?? [], group: null, poly: world.polys.find((p) => p.n === def.id) ?? null, open: 0, target: 0, held: false, from: 0, goal: 0, t: 1 }));
  const setDoor = (d: DoorRT, v: number) => {
    d.open = v; if (d.group) d.group.rotation.y = (-d.def.open * (1 - v) * Math.PI) / 180;
    if (d.poly && d.baked.length) { const h = leafHull(d.def, d.baked, v); d.poly.h = h; const xs = h.map((q) => q[0]), ys = h.map((q) => q[1]); d.poly.x0 = Math.min(...xs); d.poly.x1 = Math.max(...xs); d.poly.y0 = Math.min(...ys); d.poly.y1 = Math.max(...ys); }
  };
  // Leaf light (owner request 2026-12-05, evidence in refinement-r2/leaf-lighting): one light value per leaf face instead of the open-pose smear, on the four doors where the
  // comparison under walk lighting showed it more consistent. Toilet 2's leaf turned 26 % darker than its walls with it, so that door keeps the baked light.
  // ?fx=leafold restores the baked light everywhere; ?fx=leafflat forces the correction on all five.
  const LEAF_FLAT = new Set(["door_entry", "door_bed1", "door_bed2", "door_bed3_open"]);
  const cutDoors = (root: THREE.Object3D) => { for (const d of doors) { if (d.group || !d.baked.length) continue; const lf = cutLeaf(root, d.def, d.baked, { flatLight: FX.has("leafflat") || (!FX.has("leafold") && LEAF_FLAT.has(d.def.id)), edgeOwn: FX.has("noleafedge"), wallLight: FX.has("leafwall") }); if (lf) { d.group = lf.group; scene.add(lf.group); timing[`leaf_${d.def.id}`] = lf.triangles; if (!FX.has("nocontact")) addContactShadow(lf.group, (m) => /^(oak|walnut)/.test((m.material as THREE.Material).name)); setDoor(d, 0); } } };
  if (q.get("doors") !== "0") cutDoors(gltf.scene);

  const mirrors = FX.has("nomirror") ? null : createMirrors(scene, Math.min(1280, Math.round((el.clientWidth || 1280) * dpr * 0.5)));

  // ---- run-time probes (v2): one small cube capture per route node, taken once from the baked scene itself.
  //  * spherical harmonics -> smooth diffuse light for furniture and plants (they have no lightmap UVs: islands on curved cushions smudged)
  //  * filtered cube map -> reflections for brass, steel and the mirrors (they reflect the warm room, not just the sky)
  const probes: { id: string; x: number; z: number; sh: THREE.Vector3[]; env: THREE.Texture }[] = [];
  // W1 (audit E): a probe is a picture of the lit scene. Taken while a baked material's light map has no pixels (a shared texture that was wiped, a decode that is not in yet)
  // it records a dark room and keeps it for the whole session. So it never starts without them: it waits (up to LM_WAIT_MS) and, if they never come, it records nothing and
  // reports it, and the probes are taken again as soon as a light map is in (see rebuildProbesIfNeeded).
  const lmReady = () => { if (!lmMats.size) return !BAKED || textureHasData(lm); for (const mt of lmMats) if (!textureHasData(mt.lightMap)) return false; return true; };
  const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
  const LM_WAIT_MS = 8000;
  let probesOk = false, probesBusy: Promise<boolean> | null = null;
  async function buildProbes(): Promise<boolean> {
    if (!V2) return true;
    const cubeRT = new THREE.WebGLCubeRenderTarget(parseInt(q.get("pres") ?? "128"), { type: THREE.HalfFloatType, generateMipmaps: false });
    const cam = new THREE.CubeCamera(0.05, 60, cubeRT);   // W3: no tone-mapping toggle here: three (0.186) applies tone mapping only to the screen, never to a render target, so a probe is linear anyway, and with the lift ride on screen while the probes are taken a toggle held across frames would draw the cab untoned and recompile on restore
    const pm = new THREE.PMREMGenerator(renderer);
    const fresh: typeof probes = [];
    const done = (ok: boolean) => { pm.dispose(); cubeRT.dispose(); if (!ok) for (const f of fresh) f.env.dispose(); return ok; };
    for (const n of nav.nodes) {
      await nextFrame();                                                                 // one node per frame: the walker is usable while this runs
      if (dead) return done(false);
      const w0 = performance.now(); while (!dead && !lmReady() && performance.now() - w0 < LM_WAIT_MS) await nextFrame();
      if (dead) return done(false);
      if (!lmReady()) { console.warn("live 3D: light map has no image data, probes not recorded (they are taken again when it arrives)"); return done(false); }
      const ts = performance.now();
      mirrors?.hide(); cam.position.set(n.xy[0], 1.35, -n.xy[1]); cam.update(renderer, scene);
      const lp = await LightProbeGenerator.fromCubeRenderTarget(renderer, cubeRT);
      fresh.push({ id: n.id, x: n.xy[0], z: -n.xy[1], sh: lp.sh.coefficients.map((v) => v.clone()), env: pm.fromCubemap(cubeRT.texture).texture });
      timing.probeMaxStepMs = Math.max(timing.probeMaxStepMs ?? 0, performance.now() - ts);
    }
    const old = probes.splice(0, probes.length, ...fresh); for (const p of old) p.env.dispose();     // atomic: the walker never sees half a set
    return done(true);
  }
  const runProbes = () => (probesBusy ??= buildProbes().then((ok) => { probesOk = ok; if (ok) { timing.probesMs = performance.now() - T0; gradeOn = true; } return ok; }).finally(() => { probesBusy = null; }));
  const probesDone = runProbes();
  const rebuildProbesIfNeeded = async () => { if (!probesOk && !dead && lmReady()) await runProbes(); };
  let envCur = -1, envTgt = -1, envMix = 0; const dbgP = { b0: -1, b1: -1, w1: 0, flips: 0 };
  const updateProbes = (dt: number) => {
    if (probes.length < 2) return;
    const old = FX.has("old");                                                                   // old = the behaviour before the flicker fix (kept for the before/after evidence)
    const ds = probes.map((p) => Math.hypot(p.x - P.x, p.z + P.y));
    let b0 = 0; ds.forEach((d, i) => { if (d < ds[b0]!) b0 = i; });
    const d0 = ds[b0]!;
    // light: a weight per probe that falls smoothly to zero at (nearest distance + 1.0 m): continuous in position, so no probe ever pops in or out
    // (the old two-nearest blend changed its second probe at a distance of up to 47 % weight: walls and furniture shifted tone in one frame)
    const R = d0 + 1.0, w = ds.map((d) => (old ? 0 : Math.pow(Math.max(0, 1 - d / R), 2)));
    if (old) { let b1 = -1, d1 = 1e9; ds.forEach((d, i) => { if (i !== b0 && d < d1) { d1 = d; b1 = i; } }); const w1 = Math.min(0.5, d0 / (d0 + d1 + 1e-6)); w[b0] = 1 - w1; w[b1] = w1; }
    const tot = w.reduce((a, x) => a + x, 0) || 1;
    if (!FX.has("nosh")) for (let k = 0; k < 9; k++) { const v = shU.value[k]!.set(0, 0, 0); probes.forEach((p, i) => { if (w[i]) v.addScaledVector(p.sh[k]!, w[i]! / tot); }); }
    if (gradeOn && !FX.has("nograde")) { let r = 0, g = 0, bl = 0; probes.forEach((p, i) => { if (!w[i]) return; const gg = grade[p.id] ?? [1, 1, 1], f = w[i]! / tot; r += gg[0] * f; g += gg[1] * f; bl += gg[2] * f; }); wbU.value.set(r, g, bl); }
    const menv = parseFloat(q.get("menv") ?? "1.0");
    const setEnv = (tex: THREE.Texture) => { for (const mt of metals) { const first = !mt.envMap; mt.envMap = tex; mt.envMapIntensity = menv; if (first) mt.needsUpdate = true; } };
    dbgP.b0 = b0; dbgP.b1 = envTgt; dbgP.w1 = envMix;
    if (old) { if (b0 !== envCur) { envCur = b0; dbgP.flips++; for (const mt of metals) { mt.envMap = probes[b0]!.env; mt.envMapIntensity = menv; mt.needsUpdate = true; } } return; }
    if (envCur < 0) { envCur = b0; blendInto(probes[b0]!.env, probes[b0]!.env, 0); setEnv(blendRT!.texture); return; }
    for (const mt of metals) if (mt.envMap !== blendRT!.texture) { mt.envMap = blendRT!.texture; mt.envMapIntensity = menv; mt.needsUpdate = true; }     // metals that joined after the first assignment (the furniture streams in later)
    // reflections: change only when another probe is clearly nearer (0.35 m of hysteresis, so standing at a midpoint cannot make it alternate), then dissolve
    if (envTgt < 0 && b0 !== envCur && d0 < ds[envCur]! - 0.35) { envTgt = b0; envMix = 0; dbgP.flips++; }
    if (envTgt >= 0) { envMix = Math.min(1, envMix + dt / 0.6); blendInto(probes[envCur]!.env, probes[envTgt]!.env, envMix); if (envMix >= 1 && !FX.has("hold")) { envCur = envTgt; envTgt = -1; envMix = 0; } }
  };

  // ---- background: furniture, then the high-quality lightmap; the walker is already usable
  let loadState = V2 ? "furniture" : "done";
  // W1 (audit C-02..C-04): the final light map. The small provisional one stays on every material until the final one is decoded AND uploaded to the GPU, then all materials
  // switch in one synchronous step (no frame with a missing or half-uploaded map). A failure is retried (3 tries, 1.5 s and 4 s apart), never swallowed: the state is
  // reported ("failed" after the last try) and the buyer can ask again with retryLightmap().
  let lightState: LightState = V2 && TEX === "ktx2" && LMK !== "etc1s" ? "provisional" : "final";
  const setLight = (st: LightState) => { lightState = st; o.onLightmap?.(st); };
  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  let upgrading: Promise<boolean> | null = null;
  const upgradeLightmap = (): Promise<boolean> => (upgrading ??= (async () => {
    const wait = [0, 1500, 4000];
    for (let i = 0; i < wait.length; i++) {
      if (wait[i]) await sleep(wait[i]!);
      if (dead) return false;
      lmTry = i; got.lm = 0; setLight("loading"); loadState = "lightmap"; report("lighting");
      let hi: THREE.Texture | null = null;
      try {
        hi = await loadTex("lm2_uastc.ktx2", true, prog("lm", "lighting"));
        if (dead) { hi.dispose(); return false; }
        hi.anisotropy = 4;
        renderer.initTexture(hi);                                                         // decoded and uploaded now, not on the first frame that uses it
        const old = lm; for (const mt of lmMats) mt.lightMap = hi; lm = hi;                // one synchronous step: every material changes together
        if (old && old !== hi) createReleaser()(old);
        got.lm = fsize.lm; lmTry = 0; timing.lmHiMs = performance.now() - T0; ktx2?.dispose(); ktx2 = null;
        setLight("final"); return true;
      } catch (e) {
        hi?.dispose();
        console.warn(`live 3D: the final light map did not load (try ${i + 1} of ${wait.length}):`, e instanceof Error ? e.message : e);
      }
    }
    lmTry = 0; setLight("failed"); return false;
  })().finally(() => { upgrading = null; }));
  const bgDone = (async () => {
    if (!V2) { ktx2?.dispose(); return; }
    // Audit 2026-12-17: a furniture download that fails (dropped link, 5xx, truncated file) is tried once more, then reported. It used to be swallowed below, and the buyer walked an empty home with a "soft lighting" notice.
    let fg: Awaited<ReturnType<typeof loader.loadAsync>> | undefined;
    for (let a = 0; !fg; a++) { try { got.furn = 0; fg = await loader.loadAsync(`${base}${files[1]}`, prog("furn", "furniture")); } catch (e) { if (dead || a >= 1) throw e; await sleep(1500); } }
    got.furn = fsize.furn; report("lighting"); await probesDone; if (dead) return; if (!FX.has("noplant")) timing.balconyPlant = plantBalcony(fg.scene) ? 1 : 0; processScene(fg.scene); if (q.get("doors") !== "0") cutDoors(fg.scene); scene.add(fg.scene); timing.furnMs = performance.now() - T0;
    if (lightState === "provisional") await upgradeLightmap();
    if (dead) return;
    await rebuildProbesIfNeeded();                                                         // probes that could not be recorded earlier are taken now that a light map is in
    if (!dead) mirrors?.warm(renderer);
    const ls = lightState as LightState; loadState = ls === "failed" ? "lightmap-failed" : "done"; timing.allMs = performance.now() - T0; if (ls !== "failed") { ktx2?.dispose(); ktx2 = null; } report("ready");
  })().catch((e) => { loadState = "error: " + String(e); if (dead) return; console.warn("live 3D background load failed:", e); throw e; });   // `ready` rejects, so the page can leave the half-built scene (see LiveWalk)

  // optional ambient occlusion (the nearest thing to the baked contact shadows the Blender renders have)
  let composer: EffectComposer | null = null;
  const size = () => { const w = el.clientWidth || 1, h = el.clientHeight || 1; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); composer?.setSize(w, h); };
  if (o.ao) {
    composer = new EffectComposer(renderer); composer.addPass(new RenderPass(scene, camera));
    const ao = new GTAOPass(scene, camera, el.clientWidth || 1, el.clientHeight || 1); ao.output = GTAOPass.OUTPUT.Default; ao.updateGtaoMaterial({ radius: 0.5, distanceExponent: 1.4, thickness: 1.5, scale: 1.0, samples: 12 });
    composer.addPass(ao); composer.addPass(new OutputPass());
  }
  size();
  const ro = new ResizeObserver(size); ro.observe(el);

  // GPU texture memory estimate: compressed (KTX2 transcoded) textures count their mip payload, everything else RGBA8 + mips
  const texBytes = () => {
    const seen = new Set<THREE.Texture>(); let bytes = 0, comp = 0;
    scene.traverse((ob) => { const m = (ob as THREE.Mesh).material; if (!m) return; for (const mt of (Array.isArray(m) ? m : [m]) as any[]) for (const k of Object.keys(mt)) { const t = mt[k]; if (t && t.isTexture && !seen.has(t)) seen.add(t); } });
    if (scene.background && (scene.background as THREE.Texture).isTexture) seen.add(scene.background as THREE.Texture);
    for (const t of seen) {
      const mm = (t as THREE.CompressedTexture).mipmaps as { data?: ArrayBufferView; width: number; height: number }[] | undefined;
      if ((t as any).isCompressedTexture && mm?.length) { const b = mm.reduce((a, l) => a + (l.data?.byteLength ?? 0), 0); bytes += b; comp += b; }
      else { const im = t.image as { width?: number; height?: number } | undefined; if (im?.width && im?.height) bytes += im.width * im.height * 4 * (t.generateMipmaps ? 1.333 : 1); }
    }
    return { textures: seen.size, texMB: +(bytes / 1048576).toFixed(1), compressedMB: +(comp / 1048576).toFixed(1) };
  };

  // -------------------------------------------------------------- walker
  const s0 = nav.nodes.find((n) => n.id === "S0")!.xy;
  // start: just out of the private lift, in the lobby, facing the main door (decision L1: a correct, usable first view)
  const start: Pt = snapFree(grid, s0[0], 9.5, 0.6) ?? s0;
  const P = { x: start[0], y: start[1], yaw: -Math.PI / 2 * 0 + Math.PI / 2, pitch: 0, vf: 0, vs: 0, yawT: 0, pitchT: 0 };
  P.yawT = P.yaw;
  const keys = new Set<string>();
  // W3: the private-lift ride state (the timeline is pure, liftTimeline.ts); the camera is driven by it, never the walker (the lift block is solid for collision)
  let liftS: LiftState | null = null, liftDoors: LiftDoors | null | undefined, cab: Cab | null = null, cabKey = "", liftBtn: HTMLElement | null = null, liftReady = false, introOn = false;
  let liftClose: { wait: number; t: number } | null = null, liftVeil = -1;
  const LIFT_AT: Pt = [LIFT_GEOM.xm, LIFT_GEOM.wallY];

  const stall = createStall();
  let path: Pt[] | null = null, pathI = 0, goalPt: Pt | null = null, replans = 0, blocked = 0, lastRoom: string | null = null, arriveTurn = false, arriving = 0, yawV = 0;
  const z1map = new Map(nav.obstacles.map((ob) => [ob.n, ob.z1]));
  const camSet = () => { camera.position.set(P.x, EYE, -P.y); camera.rotation.set(P.pitch, P.yaw, 0, "YXZ"); };
  const setYaw = (deg: number, pitchDeg = 0) => { P.yaw = P.yawT = (deg * Math.PI) / 180; P.pitch = P.pitchT = (pitchDeg * Math.PI) / 180; camSet(); };
  const teleport = (xy: Pt, yawDeg?: number) => { P.x = xy[0]; P.y = xy[1]; path = null; arriveTurn = false; o.audio?.reset(); if (yawDeg !== undefined) setYaw(yawDeg); camSet(); };
  // yaw 0 faces three -z = plan +y (north); +90 deg turns left (west)... the state() API reports compass-style degrees: 0 N, 90 E, 180 S, 270 W
  const compass = () => (((-P.yaw * 180) / Math.PI) % 360 + 360) % 360;
  { const dd = DOORS[0]!.sides[0]; setYaw((-Math.atan2(dd[0] - start[0], dd[1] - start[1]) * 180) / Math.PI); teleport(start); }     // faces the main door
  const startYaw = P.yaw;

  const rmq = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
  let rdc = !!rmq?.matches;       // reduced motion: doors jump instead of swinging
  const live = DOORS.filter((d) => openHull(nav, d.id));
  const nearest = () => { const n = doorNear(live, P.x, P.y, P.yaw); return n ? doors.find((d) => d.def.id === n.def.id)! : null; };
  // W1 (audit D-9): a door action answers at once (onDoorFeedback: "opening" / "closing"), and when the leaf has not moved 300 ms later it says why ("held": it would swing onto the walker;
  // "stuck": no reason found). Only the public API of doors.ts is used.
  // W2/W3: one decision function (doors.ts planDoorUse). It answers at once: "opening" / "closing" immediately; "too_far" -> "far"; "blocked_by_walker" -> "aside"; "no_door" -> "nodoor" (only when a door
  // was named: E with nothing in front is also the turn key and stays silent). When the leaf has not moved 300 ms later it says why ("held": it would swing onto the walker; "stuck": no reason found).
  const nearLift = () => !liftS && Math.hypot(P.x - LIFT_AT[0], P.y - LIFT_AT[1]) < 1.9 && Math.cos(P.yaw) > 0.5;   // in the court, within reach of the lift doors, facing them (north)
  const useDoorQ = (id: string | undefined, quiet: boolean): DoorUseResult => {
    if (id === "lift_door") { o.onLiftBack?.(); return { ok: true, reason: "opening", doorId: id, target: 1 }; }   // W3: the lift door offers the way back to the building (never "no door")
    const r = planDoorUse(live, doors.map((d) => ({ id: d.def.id, open: d.open, target: d.target, baked: d.baked })), P.x, P.y, P.yaw, id);
    const d = r.doorId ? doors.find((x) => x.def.id === r.doorId) : undefined;
    if (r.ok && d) {
      const was = d.open; d.target = r.target!;
      o.onDoorFeedback?.({ id: d.def.id, label: d.def.label, kind: r.reason === "opening" ? "opening" : "closing" });
      setTimeout(() => { if (dead || d.open !== was || d.open === d.target) return; o.onDoorFeedback?.({ id: d.def.id, label: d.def.label, kind: d.held ? "held" : "stuck" }); }, 300);
    } else if (!quiet) {
      const front = !id && !!doorNear(live, P.x, P.y, P.yaw, 4.5, 1.2);                 // E with no door in front is also the turn key: only a door in front is worth a word
      const k = doorFeedbackFor(r, { named: !!id, inFront: front });
      if (k) o.onDoorFeedback?.({ id: r.doorId ?? "", label: d?.def.label ?? (id ?? "door"), kind: k });
    }
    return r;
  };
  const useDoor = (id?: string): DoorUseResult => useDoorQ(id, false);
  const toggleDoor = (id?: string) => useDoorQ(id, true).ok;   // the old boolean contract (no feedback of its own for a refusal)
  let promptId = "", promptOpen = false, promptHeld = false;
  // Owner decision 2026-12-08 (live 3D is the desktop default): the keys walk only when the buyer is not typing, no dialog is open and no
  // browser shortcut is held (Ctrl/Cmd/Alt). A key released anywhere always stops; a hidden tab or a lost focus drops every held key.
  const typing = (e: KeyboardEvent) => { const t = e.target as HTMLElement | null; return !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)); };
  const down = (e: KeyboardEvent) => { if (liftS) { keys.clear(); return; } if (e.ctrlKey || e.metaKey || e.altKey || typing(e) || document.querySelector("[role=dialog]")) { keys.clear(); return; } const k = e.key.toLowerCase(); if (k === "e" && !e.ctrlKey && !e.metaKey && !e.altKey) { if (!nearest() && nearLift()) { e.preventDefault(); if (!e.repeat) o.onLiftBack?.(); return; } const r = useDoorQ(undefined, e.repeat); if (r.ok || r.reason === "blocked_by_walker") { e.preventDefault(); return; } } if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "shift", "q", "e"].includes(k) && !(k === "e" && nearest())) { keys.add(k); path = null; if (k.startsWith("arrow")) e.preventDefault(); } if (k === "escape") path = null; };
  const up = (e: KeyboardEvent) => keys.delete(e.key.toLowerCase());
  const blur = () => keys.clear();
  const hide = () => { if (document.visibilityState !== "visible") keys.clear(); };
  window.addEventListener("keydown", down); window.addEventListener("keyup", up); window.addEventListener("blur", blur); document.addEventListener("visibilitychange", hide);

  // drag to look; a click without a drag walks to that spot on the floor
  let drag: { id: number; x: number; y: number; moved: number } | null = null;
  const dom = renderer.domElement;
  const ac = new AbortController();                  // one switch for every canvas listener, so a disposed viewer is not kept alive by its canvas
  dom.addEventListener("pointerdown", (e) => { if (liftS) return; dom.setPointerCapture(e.pointerId); dom.focus({ preventScroll: true }); drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 }; }, { signal: ac.signal });
  dom.addEventListener("pointermove", (e) => {
    if (liftS || !drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
    const k = (camera.fov * Math.PI) / 180 / Math.max(1, el.clientHeight);
    arriving = 0; P.yawT += dx * k * 1.0; P.pitchT = Math.max(-1.0, Math.min(1.0, P.pitchT + dy * k * 1.0)); path = drag.moved > 6 ? null : path;
  }, { signal: ac.signal });
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
  dom.addEventListener("pointerup", (e) => {
    const was = drag; drag = null; if (liftS || !was || was.moved > 6) return;
    const r = dom.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera); if (ray.ray.intersectPlane(floorPlane, hit)) walkTo([hit.x, -hit.z]);
  }, { signal: ac.signal });

  // W2: the settled pose a room chip ends in (chipPoses.ts), the walker's current node for the waypoint table, and the pose of the walk in progress
  let endPose: { yaw: number; pitch?: number } | null = null;
  const nearestNode = (): string | null => { let b: string | null = null, bd = 1e9; for (const n of nav.nodes) { const d = Math.hypot(n.xy[0] - P.x, n.xy[1] - P.y); if (d < bd) { bd = d; b = n.id; } } return b; };
  function walkTo(target: string | Pt): boolean {
    const node = typeof target === "string" ? nav.nodes.find((n) => n.id === target || n.id === nav.aliases[target]) : undefined;
    const pose = node ? CHIP_POSES[node.id] : undefined;
    const xy = typeof target === "string" ? node?.xy : target; if (!xy) return false;
    const goal = pose ? snapFree(grid, pose.x, pose.y, 0.3) ?? snapFree(grid, xy[0], xy[1], 0.8) : snapFree(grid, xy[0], xy[1], 0.8); if (!goal) return false;
    const via = pose && node ? chipVia(nearestNode(), node.id) : null;
    const p = (via && via.length ? composeRoute((a, b) => findPath(grid, a, b), [P.x, P.y], via, goal) : null) ?? findPath(grid, [P.x, P.y], goal); if (!p) return false;
    endPose = pose ? { yaw: pose.yaw, pitch: pose.pitch } : null;
    if (p.length < 2) { path = null; return true; }   // already there (audit AUD-04): a one-point route never ended and left state().walking true
    path = p; pathI = 1; goalPt = p[p.length - 1]!; stall.reset(P.x, P.y); replans = 0; P.yawT = P.yaw; yawV = 0; arriving = 0; arriveTurn = typeof target === "string"; return true;   // a new walk starts from where the camera points now: a half-finished arrival turn must not be applied on top, which showed as a 5 degree jump in one frame      // a room chosen by name ends with a turn towards the room's view; a spot clicked on the floor does not
  }

  // -------------------------------------------------------------- W3: the private-lift ride
  // The shell's lift doors are cut (once, when a ride first starts) into two sliding leaves and the opening is cleared (liftLeaves.ts); the car is built from primitives (liftCab.ts) on layer 1
  // (the probe cube camera never records it); the pure timeline (liftTimeline.ts) drives the doors, the display and the camera. P never moves: the lift block is solid for collision.
  const freeObj = (root: THREE.Object3D) => {
    const free = createReleaser();
    root.traverse((ob) => { const m = ob as THREE.Mesh; m.geometry?.dispose(); for (const mt of (Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) as THREE.Material[]) { for (const k of Object.keys(mt)) free((mt as unknown as Record<string, unknown>)[k]); mt.dispose(); } });
  };
  const rootEl = () => (el.closest(".lw") as HTMLElement | null) ?? el;
  const clearIntro = () => { if (introOn) { dom.style.opacity = ""; dom.style.transform = ""; dom.style.filter = ""; introOn = false; } };
  const setVeil = (v: number) => { const r = Math.round(v * 1000); if (r !== liftVeil) { liftVeil = r; rootEl().style.setProperty("--lw-veil", (r / 1000).toString()); } };
  const btnV = new THREE.Vector3();
  const liftStart = (a: { floor: number | null; levels?: number[]; title?: string; reduced?: boolean; from?: number }): boolean => {
    if (dead) return false;
    if (liftDoors === undefined) { liftDoors = cutLiftDoors(gltf.scene); if (liftDoors) scene.add(liftDoors.group); }
    if (!liftDoors) return false;
    const key = `${a.floor}|${(a.levels ?? []).join(",")}|${a.title ?? ""}`;
    if (cab && cabKey !== key) { scene.remove(cab.group); freeObj(cab.group); cab = null; }
    if (!cab) { cab = buildCab({ floor: a.floor, levels: a.levels, title: a.title, gain: parseFloat(q.get("cabx") ?? "1") }); cabKey = key; scene.add(cab.group); }
    camera.layers.enable(1);
    path = null; arriveTurn = false; arriving = 0; P.vf = 0; P.vs = 0; keys.clear(); liftClose = null; liftVeil = -1;
    P.x = start[0]; P.y = start[1]; P.yaw = P.yawT = startYaw; P.pitch = P.pitchT = 0;      // a replay ends at the same pose as the first ride, wherever the walker stood
    liftS = newLift({ floor: a.floor, reduced: a.reduced ?? rdc, from: a.from, ready: liftReady });
    introOn = !!liftS && !liftS.reduced; if (introOn) { dom.style.opacity = "0"; dom.style.transform = "scale(1.5)"; }   // the court the viewer was showing never flashes before the cab
    return true;
  };
  const liftFrame = (dt: number) => {
    const c = cab!, d = liftDoors!;
    liftS = advanceLift(setLiftReady(liftS!, liftReady), dt);
    const sn = snapLift(liftS);
    c.setDisplay(sn.display, sn.arrow); c.setPanel(sn.lit); c.setDoors(sn.door); c.setSpill(sn.door); d.setOpen(sn.door);
    const pose = liftCamera(sn, CAB_POSE, { x: start[0], y: start[1], yaw: startYaw, pitch: 0, fov: 68 });
    const t = performance.now() / 1000, vx = sn.vib * (Math.sin(t * 31.7) * 0.6 + Math.sin(t * 12.3) * 0.4), vy = sn.vib * (Math.sin(t * 38.1) * 0.7 + Math.sin(t * 17.9) * 0.3);
    camera.position.set(pose.x + vx, EYE + vy, -pose.y); camera.rotation.set(pose.pitch, pose.yaw, 0, "YXZ"); if (Math.abs(camera.fov - pose.fov) > 0.01) { camera.fov = pose.fov; camera.updateProjectionMatrix(); } camera.updateMatrixWorld();
    // the zoom-in of beat 0: the cab comes up inside the building push (scale and blur settle together, no fade to black), CSS on the canvas only
    if (introOn) {
      if (sn.intro >= 1) clearIntro();
      else { const e = 1 - Math.pow(1 - sn.intro, 3); dom.style.opacity = Math.min(1, sn.intro * 2).toFixed(3); dom.style.transform = `scale(${(1 + 0.5 * (1 - e)).toFixed(4)})`; dom.style.filter = `blur(${(14 * (1 - e)).toFixed(2)}px)`; }
    }
    setVeil(sn.veil);
    if (liftBtn) {
      const w = c.buttonWorld(btnV);
      if (w && sn.canPress && sn.intro > 0.6) { btnV.project(camera); const x = (btnV.x * 0.5 + 0.5) * (el.clientWidth || 1), y = (-btnV.y * 0.5 + 0.5) * (el.clientHeight || 1), on = btnV.z < 1 && btnV.x > -1 && btnV.x < 1 && btnV.y > -1 && btnV.y < 1; liftBtn.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`; liftBtn.dataset.on = on ? "1" : "0"; }
      else liftBtn.dataset.on = "0";
    }
    updateProbes(dt);
    if (liftS.stage === "done") {                                                      // hand-off: the last frame is the start pose, so the live walk continues from exactly here
      liftS = null; clearIntro(); setVeil(0); camera.fov = 68; camera.updateProjectionMatrix(); liftClose = { wait: 1.2, t: 0 }; lastRoom = null; o.audio?.reset(); camSet();
      if (liftBtn) liftBtn.dataset.on = "0";
      o.onLiftEnd?.();
    }
  };
  const liftTail = (dt: number) => {                                                   // after the hand-off the car doors close again behind the walker
    const lc = liftClose!; if (lc.wait > 0) { lc.wait -= dt; return; }
    lc.t += dt / 1.6; const p = 1 - Math.min(1, lc.t); const e = p * p * (3 - 2 * p);
    liftDoors?.setOpen(e); cab?.setDoors(e); cab?.setSpill(e);
    if (lc.t >= 1) liftClose = null;
  };

  // -------------------------------------------------------------- loop
  let raf = 0, last = performance.now(), fpsAcc = 0, fpsN = 0, fps = 0, frameMs = 0;
  const MAX_REPLANS = 3;      // F-1: no progress for 0.7 s while trying to walk: plan again (3 times), then stop
  let reducedMotion = !!rmq?.matches;
  const onRm = () => { rdc = !!rmq?.matches; reducedMotion = rdc; };    // S6: the setting can change while the walk is open
  rmq?.addEventListener?.("change", onRm);
  const WALK = 1.3, RUN = 2.2, lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const angDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
  const tick = (now: number) => {
    raf = requestAnimationFrame(tick);
    const dt = FX.has("fixed") ? 1 / 60 : Math.min(0.05, (now - last) / 1000); last = now;   // ?fx=fixed: test-only fixed step, so a replay is pose-identical frame for frame
    if (liftS && cab && liftDoors) {                                                     // W3: the lift ride drives the camera; no walking, doors, room or sound work while it runs
      liftFrame(dt);
      if (liftS) { mirrors?.update(camera); const t0 = performance.now(); composer ? composer.render() : renderer.render(scene, camera); frameMs = lerp(frameMs || (performance.now() - t0), performance.now() - t0, 0.1); fpsAcc += dt; fpsN++; if (fpsAcc >= 0.5) { fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; } return; }
    }
    if (liftClose) liftTail(dt);
    // turning (keys) and look smoothing
    const turn = (keys.has("arrowleft") || keys.has("q") ? 1 : 0) - (keys.has("arrowright") || keys.has("e") ? 1 : 0);
    if (turn) arriving = 0;
    P.yawT += turn * 1.25 * dt; if (arriving > 0) arriving -= dt;
    if (!path && arriving > 0 && !FX.has("oldturn")) {
      // the turn to the room's view after a guided walk: a speed-limited ease (92 deg/s at most, eased in and out). The old exponential smoothing started a 150 degree turn at about 390 deg/s in one frame.
      const want = Math.max(-1.6, Math.min(1.6, angDiff(P.yaw, P.yawT) * 2.0)); yawV += (want - yawV) * (1 - Math.exp(-dt * 6)); P.yaw += yawV * dt;
    } else { yawV = 0; P.yaw += angDiff(P.yaw, P.yawT) * (1 - Math.exp(-dt * (path ? 6 : arriving > 0 ? 2.6 : 14))); } P.pitch = lerp(P.pitch, P.pitchT, 1 - Math.exp(-dt * 14));
    // desired plan velocity
    let wantF = (keys.has("w") || keys.has("arrowup") ? 1 : 0) - (keys.has("s") || keys.has("arrowdown") ? 1 : 0), wantS = (keys.has("d") ? 1 : 0) - (keys.has("a") ? 1 : 0);
    const spd = keys.has("shift") ? RUN : WALK;
    if (path && pathI < path.length) {                                  // auto-walk: steer at a point ~1 m ahead on the route (smooth curves), capped turn rate, ease out at the end
      pathI = advanceWaypoint(path, pathI, P.x, P.y);   // pathFollow.ts: also drops a waypoint the walker has already passed (a cut corner used to leave the look-ahead on the walker: the camera spun for ever, Bedroom 3 -> Bedroom 1)
      let cx = path[pathI]![0], cy = path[pathI]![1], rem = Math.hypot(cx - P.x, cy - P.y), j = pathI;
      let look = 1.0 - Math.min(1.0, rem);                                   // walk on to later corners while the nearest is closer than the look-ahead
      while (look > 0 && j < path.length - 1) { const nx = path[j + 1]!, seg = Math.hypot(nx[0] - cx, nx[1] - cy); const take = Math.min(look, seg); cx += ((nx[0] - cx) / (seg || 1)) * take; cy += ((nx[1] - cy) / (seg || 1)) * take; look -= take; if (take >= seg) j++; else break; }
      let left = Math.hypot(path[path.length - 1]![0] - P.x, path[path.length - 1]![1] - P.y);
      const dx = cx - P.x, dy = cy - P.y;
      const yawGoal = dx * dx + dy * dy < 1e-4 ? P.yaw : -Math.atan2(dx, dy), diff = angDiff(P.yaw, yawGoal), MAXT = 1.15;     // 66 deg/s at most, easing in and out
      P.yaw += Math.sign(diff) * Math.min(Math.abs(diff), MAXT * (0.2 + 0.8 * Math.min(1, Math.abs(diff) / 0.6)) * dt); P.yawT = P.yaw;
      const ahead = Math.abs(angDiff(P.yaw, yawGoal));
      wantF = ahead < 0.8 ? (1 - ahead / 0.8) * Math.min(1, 0.35 + left / 1.2) : 0; wantS = 0;
      if (left < 0.12) {
        path = null;
        if (arriveTurn) {
          arriveTurn = false; arriving = 3.2;
          if (endPose) { P.yawT = P.yaw + angDiff(P.yaw, (endPose.yaw * Math.PI) / 180); P.pitchT = ((endPose.pitch ?? 0) * Math.PI) / 180; }   // W2: a room chip ends in its settled pose
          else { const ay = arrivalYaw(world, z1map, P.x, P.y, P.yaw, 2.2).yaw, lv = doors.map((d) => d.poly?.h).filter((h): h is Pt[] => !!h); if (!(faceDistance(lv, P.x, P.y, -Math.sin(ay), Math.cos(ay)) < FACE_STANDOFF)) P.yawT = P.yaw + angDiff(P.yaw, ay); }   // W2: and never turns to face a door leaf closer than the stand-off
        }
      }
    }
    const ox = P.x, oy = P.y;                                            // the position before this frame's movement and collision: footsteps follow the distance actually moved
    P.vf = lerp(P.vf, wantF * spd, 1 - Math.exp(-dt * 5)); P.vs = lerp(P.vs, wantS * spd * 0.8, 1 - Math.exp(-dt * 5));
    if (Math.abs(P.vf) > 1e-3 || Math.abs(P.vs) > 1e-3) {
      const fx = -Math.sin(P.yaw), fy = Math.cos(P.yaw);                 // forward in the plan (x east, y north)
      const rx = fy, ry = -fx;                                           // right of forward
      const nx = P.x + (fx * P.vf + rx * P.vs) * dt, ny = P.y + (fy * P.vf + ry * P.vs) * dt;
      const [mx, my] = moveCircle(world, P.x, P.y, nx, ny);
      if (Math.hypot(mx - nx, my - ny) > 1e-4) blocked++;
      P.x = mx; P.y = my;
      // W2: never end nose-to-face with a door leaf in view (a leaf is looked at, not walked into): step back along the view by the shortfall
      if (P.vf > 0.05 && !path) { const lv = doors.map((d) => d.poly?.h).filter((h): h is Pt[] => !!h); const [sx, sy] = faceStandoff(world, lv, P.x, P.y, -Math.sin(P.yaw), Math.cos(P.yaw), undefined, undefined, [0]); P.x = sx; P.y = sy; }   // W3: only for a walker on the keys, and only for a leaf dead ahead: an automatic walk through a doorway (planner keeps its own clearance) is never held against the leaf it is passing
    }
    // F-1 (2026-12-07): a route is planned once, at the start. A leaf that swings onto a walker standing inside its arc pushes them to the far side of the open leaf,
    // and the old route then led straight back through it: the walker pressed into the leaf for ever. When a walk makes no progress while it is trying to move,
    // plan again from where the walker actually is (up to MAX_REPLANS times), then stop rather than push on.
    if (path && goalPt && stall.step(P.x, P.y, wantF, dt)) {
      const np = replans < MAX_REPLANS ? findPath(grid, [P.x, P.y], goalPt) : null; replans++;
      if (np && np.length >= 2) { path = np; pathI = 1; } else { path = null; arriveTurn = false; arriving = 0; }
    }
    // polish: the home plate stays a detail: it fades out when the walker is closer than 1.0 m (full at 1.6 m) so walking into the wall beside the door never fills the view with it
    { const hp = scene.getObjectByName("home_plate") as THREE.Mesh | null;
      if (hp) { const dd = Math.hypot(P.x - hp.position.x, P.y + hp.position.z); const k = Math.max(0, Math.min(1, (dd - 1.0) / 0.6)); const m = hp.material as THREE.MeshBasicMaterial; if (m.opacity !== k) { m.transparent = k < 1; m.opacity = k; m.needsUpdate = true; } hp.visible = k > 0.02; } }
    // doors: open on approach while walking toward one, swing, keep the collision hull in step, tell the page which one is in front
    { const nd = nearest(), moving = !!path || Math.abs(P.vf) > 0.15;
      // open early (the leaf swings out over the approach, so it must be open before the walker is in its sweep); the leaf never moves onto the walker
      const ap = moving ? doorNear(live, P.x, P.y, P.yaw, 2.6, 1.25) : null; if (ap) { const a = doors.find((d) => d.def.id === ap.def.id)!; if (a.target < 0.5) a.target = 1; }
      for (const d of doors) if (d.open !== d.target) {
        // Sprint 1 (A): a leaf has weight: it starts slowly, swings, and settles (smoothstep over 1 s), where it used to start fast and creep to a stop
        if (d.goal !== d.target) { d.goal = d.target; d.from = d.open; d.t = 0; o.audio?.door({ id: d.def.id, at: d.def.hinge, kind: rdc ? "latch" : d.target > 0.5 ? "open" : "close" }); }
        const t1 = Math.min(1, d.t + dt / 1.0), e = 0.7 * (t1 * t1 * (3 - 2 * t1)) + 0.3 * (1 - (1 - t1) * (1 - t1));   // W1: mostly the weighted smoothstep, with a little ease-out so the leaf is visibly moving in the first frames (pure smoothstep moved 0.07 degrees in the first frame)
        const nv = rdc || t1 >= 1 || Math.abs(d.target - d.open) < 0.01 ? d.target : d.from + (d.target - d.from) * e;
        // W2: a leaf that sweeps onto the walker pushes them out along the shortest way (never into a wall); only when there is no room does it wait. Every swing frame, not only while moving.
        if (d.baked.length) {
          const others = { ...world, polys: world.polys.filter((p) => p !== d.poly) };
          const r = leafSweepStep(others, d.def, d.baked, d.open, nv, [P.x, P.y]);
          if (r.held) { d.held = true; continue; }
          if (r.pushed) { P.x = r.pos[0]; P.y = r.pos[1]; }
        }
        d.t = t1; d.held = false; setDoor(d, nv);
        if (!rdc && t1 >= 1 && d.target < 0.5) o.audio?.door({ id: d.def.id, at: d.def.hinge, kind: "latch" });   // a door shutting settles with its latch
      }
      for (const d of doors) if (d.open === d.target) d.held = false;
      const nl = !nd && nearLift(), pid = nd?.def.id ?? (nl ? "lift_door" : ""), po = !!nd && nd.target > 0.5, ph = !!nd && nd.held; if (pid !== promptId || po !== promptOpen || ph !== promptHeld) { promptId = pid; promptOpen = po; promptHeld = ph; o.onDoorPrompt?.(nd ? { id: nd.def.id, label: nd.def.label, open: po, held: ph } : nl ? { id: "lift_door", label: "Lift", open: false } : null); } }
    // Sprint 2 (2.4): running widens the lens a little (68 -> 72 degrees) and it eases back when the key is released; not under reduced motion
    const fovT = !reducedMotion && keys.has("shift") && Math.abs(P.vf) + Math.abs(P.vs) > 0.5 ? 72 : 68, nf = camera.fov + (fovT - camera.fov) * (1 - Math.exp(-dt * 5));
    if (Math.abs(nf - camera.fov) > 0.005) { camera.fov = nf; camera.updateProjectionMatrix(); }
    camSet(); updateProbes(dt);
    const rm = roomAt(world, P.x, P.y); if (rm !== lastRoom) { lastRoom = rm; o.onRoom?.(rm); }
    o.audio?.frame({ moved: Math.hypot(P.x - ox, P.y - oy), dt, x: P.x, y: P.y, yaw: P.yaw, room: rm, running: keys.has("shift") });
    if (FX.has("slow")) { const e = performance.now() + 45; while (performance.now() < e) { /* ?fx=slow: test-only busy wait, a real frame-time signal for the slow-device check */ } }
    mirrors?.update(camera);
    const t0 = performance.now(); composer ? composer.render() : renderer.render(scene, camera); frameMs = lerp(frameMs || (performance.now() - t0), performance.now() - t0, 0.1);
    fpsAcc += dt; fpsN++; if (fpsAcc >= 0.5) { fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; }
  };
  raf = requestAnimationFrame(tick);

  return {
    nav, ready: bgDone,
    lift: {
      start: liftStart,
      press: () => { if (liftS) liftS = pressLift(liftS); },
      skip: () => { if (liftS) liftS = skipLift(liftS); },
      setReady: (r) => { liftReady = r; },
      active: () => !!liftS,
      snapshot: () => (liftS ? snapLift(liftS) : null),
      attachButton: (b) => { liftBtn = b; },
    },
    lightState: () => lightState,
    retryLightmap: () => (lightState === "failed" && !dead ? upgradeLightmap().then(async (ok) => { if (ok) { await rebuildProbesIfNeeded(); loadState = "done"; } return ok; }) : Promise.resolve(lightState === "final")),
    walkTo, teleport, setYaw, toggleDoor, useDoor,
    doorStates: () => doors.map((d) => ({ id: d.def.id, label: d.def.label, open: d.open, found: !!d.group, clear: d.baked.length ? hullDistance(leafHull(d.def, d.baked, d.open), P.x, P.y) : 9, rotDeg: d.group ? (d.group.rotation.y * 180) / Math.PI : 0 })),
    pathDebug: () => ({ path: path ? path.map((q) => [q[0], q[1]] as Pt) : null, pathI, goal: goalPt, replans, arriveTurn, arriving }),
    probeDebug: () => ({ ...dbgP, metals: [...metals].map((m) => `${m.name}|m${m.metalness.toFixed(2)}|r${m.roughness.toFixed(2)}|${m.customProgramCacheKey()}|lm${m.lightMap ? 1 : 0}`) }),
    pick: (nx, ny) => { const r2 = new THREE.Raycaster(); r2.setFromCamera(new THREE.Vector2(nx * 2 - 1, -(ny * 2 - 1)), camera); const h = r2.intersectObjects(scene.children, true).find((q) => (q.object as THREE.Mesh).isMesh); if (!h) return null; const m = h.object as THREE.Mesh, mt = Array.isArray(m.material) ? m.material[0]! : m.material; return { mesh: m.name, mat: mt.name, dist: +h.distance.toFixed(2), uv: h.uv ? [+h.uv.x.toFixed(3), +h.uv.y.toFixed(3)] : null, p: [+h.point.x.toFixed(4), +(-h.point.z).toFixed(4), +h.point.y.toFixed(4)], face: h.faceIndex ?? -1 }; },
    texDebug: () => { const out: Record<string, unknown>[] = []; const seen = new Set<THREE.Material>(); scene.traverse((ob) => { const m = ob as THREE.Mesh; const ms = Array.isArray(m.material) ? m.material : m.material ? [m.material] : []; for (const mt of ms as THREE.MeshStandardMaterial[]) { if (seen.has(mt)) continue; seen.add(mt); const t = mt.map as (THREE.CompressedTexture & { mipmaps?: unknown[] }) | null; out.push({ name: mt.name, mesh: m.name, map: !!t, w: t?.image?.width ?? null, h: t?.image?.height ?? null, mips: t?.mipmaps?.length ?? 0, gen: t?.generateMipmaps ?? null, minFilter: t?.minFilter ?? null, aniso: t?.anisotropy ?? null, compressed: !!(t as unknown as { isCompressedTexture?: boolean })?.isCompressedTexture, rep: t ? [t.repeat.x, t.repeat.y] : null, rough: mt.roughness, metal: mt.metalness, hasLm: !!mt.lightMap }); } }); return out; },
    depthTies: (scale = 1, image = false, perTri = false) => { camSet(); camera.updateMatrixWorld(); return depthTies(renderer, scene, camera, scale, image, perTri); },
    arrivalHeading: (x, y) => (arrivalYaw(world, new Map(nav.obstacles.map((ob) => [ob.n, ob.z1])), x, y, null).yaw * 180) / Math.PI,
    state: () => ({ x: P.x, y: P.y, yawDeg: compass(), pitchDeg: (P.pitch * 180) / Math.PI, room: roomAt(world, P.x, P.y), walking: !!path, blocked, fps }),
    stats: () => ({ ...texBytes(), loadState, timing: { ...timing }, triangles: renderer.info.render.triangles, calls: renderer.info.render.calls, geometries: renderer.info.memory.geometries, programs: renderer.info.programs?.length ?? 0, fps, frameMs, dpr }),
    dispose: () => {
      dead = true; cancelAnimationFrame(raf); ro.disconnect(); ac.abort(); dom.removeEventListener("webglcontextlost", onLost); ktx2?.dispose(); ktx2 = null; liftS = null; liftBtn = null; liftClose = null; clearIntro();
      // free what this viewer created: geometry, every texture a material holds, the probe environments.
      // W1 (audit E): leave this viewer's registry first, then free through the releaser: a texture another live viewer still holds (a KTX2 texture is one shared object) is left alone,
      // and a compressed texture's CPU data is never wiped (see w1_texShare.ts).
      unregisterTex();
      const freeTex = createReleaser();
      scene.traverse((ob) => { const m = ob as THREE.Mesh; if (m.geometry) m.geometry.dispose(); const ms = Array.isArray(m.material) ? m.material : m.material ? [m.material] : []; for (const mt of ms) { for (const k of Object.keys(mt)) freeTex((mt as unknown as Record<string, unknown>)[k]); mt.dispose(); } });
      for (const pr of probes) freeTex(pr.env);
      freeTex(scene.environment); freeTex(scene.background); scene.environment = null; scene.background = null; scene.clear();
      // the canvas listeners and a shared texture can keep this closure reachable: release everything big it points to
      mirrors?.dispose(); blendRT?.dispose(); blendRT = null; lmMats.clear(); metals.clear(); probeMats.clear(); probeMeshes.length = 0; probes.length = 0; freeTex(lm); freeTex(aoT); lm = null; aoT = null; window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); window.removeEventListener("blur", blur); document.removeEventListener("visibilitychange", hide); rmq?.removeEventListener?.("change", onRm); renderer.dispose(); composer?.dispose(); dom.remove(); try { renderer.forceContextLoss(); } catch { /* already lost */ } },
  };
}
export { WALK_R };
