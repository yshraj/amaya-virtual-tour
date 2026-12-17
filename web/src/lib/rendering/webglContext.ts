import type * as THREE from "three";

/*
 * Single-WebGL-context discipline.
 *
 * RULE: only ONE WebGL context may be live at a time. Mobile browsers (iOS Safari especially) cap the
 * number of live contexts and silently kill the oldest; two heavy contexts also double GPU memory.
 * Any view that needs its own context (a future map, a 360 viewer on a separate canvas, ...) must wait
 * until the previous one has been released: dispose GPU resources, forceContextLoss(), and await the
 * asynchronous `webglcontextlost` event before creating the next renderer.
 *
 * Adapted from spike/web/src/ctx.js (architecture §3.11), where the three.js renderer and the MapLibre
 * map took turns on one context and the spike measured peakLive = 1 and zero unexpected losses over
 * repeated view cycles.
 *
 * Note on R3F: <Canvas> already calls renderer.dispose() + forceContextLoss() when it unmounts. Use
 * `waitForRelease(canvas)` before mounting the next context-owning view, and `disposeObject3D` when
 * removing large subtrees (e.g. an interior GLB) from a scene that stays mounted.
 */

const live = new Set<HTMLCanvasElement>();
let peakLive = 0;
let forcedLosses = 0;
let unexpectedLosses = 0;
const forced = new WeakSet<HTMLCanvasElement>();

/** Register a canvas that owns a WebGL context so it can be counted and awaited. Idempotent. */
export function trackContext(canvas: HTMLCanvasElement): void {
  if (live.has(canvas)) return;
  live.add(canvas);
  peakLive = Math.max(peakLive, live.size);
  if (live.size > 1) {
    console.warn(`[webglContext] ${live.size} WebGL contexts live; only one is allowed at a time.`);
  }
  canvas.addEventListener(
    "webglcontextlost",
    () => {
      live.delete(canvas);
      if (forced.has(canvas)) forcedLosses++;
      else unexpectedLosses++;
    },
    { once: true },
  );
}

/** Resolve once the browser has actually released a canvas's context (the lost event is async). */
export function waitForRelease(canvas: HTMLCanvasElement, timeoutMs = 1000): Promise<void> {
  if (!live.has(canvas)) return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(resolve, timeoutMs);
    canvas.addEventListener(
      "webglcontextlost",
      () => {
        clearTimeout(t);
        resolve();
      },
      { once: true },
    );
  });
}

/**
 * Tear down a renderer we own directly (outside R3F): stop the loop, free GPU resources, force the
 * context loss and detach the canvas. Resolves when the context is really gone.
 */
export function releaseRenderer(renderer: THREE.WebGLRenderer): Promise<void> {
  const canvas = renderer.domElement;
  const done = waitForRelease(canvas);
  forced.add(canvas);
  renderer.setAnimationLoop(null);
  renderer.dispose();
  renderer.forceContextLoss();
  canvas.remove();
  return done;
}

/** Mark a canvas whose context is about to be lost on purpose (e.g. a library that calls loseContext itself). */
export function markForcedLoss(canvas: HTMLCanvasElement): void {
  forced.add(canvas);
}

/** Dispose geometries, materials and their textures under `root`, after removing it from its parent. */
export function disposeObject3D(root: THREE.Object3D): void {
  root.removeFromParent();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      for (const val of Object.values(m)) {
        if ((val as THREE.Texture | null)?.isTexture) (val as THREE.Texture).dispose();
      }
      m.dispose();
    }
  });
}

/** Diagnostics for a dev HUD / tests. */
export function contextStats() {
  return { live: live.size, peakLive, forcedLosses, unexpectedLosses };
}
