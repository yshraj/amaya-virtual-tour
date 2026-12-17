"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";

/*
 * A small 360-degree viewer on the three.js already in the project (N-I2: our own viewer instead of installing Photo Sphere Viewer).
 * Equirectangular image as the scene background; drag (mouse or touch) to look around, wheel or pinch to zoom, arrow keys too.
 * Loads the small image first and swaps in the full one when it has decoded (never a blank frame). Reduced motion: no inertia.
 * `yawRange` limits looking round (the window views are taken just outside the facade: behind the camera is the tower's own wall).
 */

export interface Hotspot { id: string; lon: number; lat: number; label: string; sub?: string }
export interface PanoProps {
  small: string;
  full: string;
  /** Initial heading relative to the image centre, degrees (positive = to the right). */
  yaw?: number;
  /** Half-width of the allowed yaw range around the image centre, degrees (180 = all round). */
  yawRange?: number;
  /** Starting tilt in degrees (negative looks down). Portrait screens use `pitchPortrait` instead, if given. */
  pitch?: number;
  pitchPortrait?: number;
  /** Called with the heading relative to the image centre whenever it changes (for a compass). */
  onHeading?: (deg: number) => void;
  label: string;
  /** Points in the panorama (degrees from the image centre: lon to the right, lat up) drawn as buttons that follow the view. */
  hotspots?: Hotspot[];
  onHotspot?: (id: string) => void;
}

export default function Panorama({ small, full, yaw = 0, yawRange = 180, pitch = 0, pitchPortrait, onHeading, label, hotspots = [], onHotspot }: PanoProps) {
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "small" | "full" | "error">("loading");
  const cbHeading = useRef(onHeading);
  cbHeading.current = onHeading;
  const spots = useRef<HTMLDivElement>(null);
  const redraw = useRef<(() => void) | null>(null);
  useEffect(() => { redraw.current?.(); }, [hotspots]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" }); }
    catch { setState("error"); return; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    el.appendChild(renderer.domElement);
    renderer.domElement.className = "pano-canvas";
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(70, 1, 0.1, 100);
    const portrait = (host.current?.clientWidth ?? 1) < (host.current?.clientHeight ?? 0);
    const view = { lon: yaw, lat: portrait && pitchPortrait !== undefined ? pitchPortrait : pitch, fov: 70, vlon: 0, vlat: 0 };
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const clamp = () => {
      view.lat = Math.max(-80, Math.min(80, view.lat));
      if (yawRange < 180) view.lon = Math.max(-yawRange, Math.min(yawRange, view.lon));
      view.fov = Math.max(30, Math.min(90, view.fov));
    };
    const size = () => {
      const w = el.clientWidth, h = el.clientHeight;
      renderer.setSize(w, h, false); cam.aspect = w / Math.max(1, h);
      // portrait screens: a wider vertical view so the horizon has room
      cam.fov = view.fov * (cam.aspect < 1 ? 1.25 : 1); cam.updateProjectionMatrix(); draw();
    };
    let lastHeading = NaN;
    const dir = (lon: number, lat: number) => {
      const phi = THREE.MathUtils.degToRad(90 - lat), th = THREE.MathUtils.degToRad(lon);
      return new THREE.Vector3(Math.sin(phi) * Math.cos(th), Math.cos(phi), Math.sin(phi) * Math.sin(th));
    };
    const draw = () => {
      clamp();
      cam.fov = view.fov * (cam.aspect < 1 ? 1.25 : 1); cam.updateProjectionMatrix();
      // three maps the equirectangular image centre to +x (u = atan2(z, x) / 2pi + 0.5); looking along +x with y up, +z is to the right
      cam.lookAt(dir(view.lon, view.lat));
      renderer.render(scene, cam);
      // hotspots follow the view (projected with the same camera); hidden behind the viewer
      const box = spots.current;
      if (box) {
        cam.updateMatrixWorld();
        for (const el of box.children as HTMLCollectionOf<HTMLElement>) {
          const v = dir(Number(el.dataset.lon), Number(el.dataset.lat)).project(cam);
          const vis = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
          el.style.transform = `translate(${((v.x + 1) / 2) * el.parentElement!.clientWidth}px, ${((1 - v.y) / 2) * el.parentElement!.clientHeight}px) translate(-50%, -50%)`;
          el.style.visibility = vis ? "visible" : "hidden";
        }
      }
      const hd = Math.round(view.lon);
      if (hd !== lastHeading) { lastHeading = hd; cbHeading.current?.(view.lon); }
    };
    redraw.current = () => draw();
    const loader = new THREE.TextureLoader();
    let alive = true;
    const use = (t: THREE.Texture) => {
      t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace;
      t.minFilter = THREE.LinearFilter; t.generateMipmaps = false;
      const old = scene.background as THREE.Texture | null; scene.background = t; draw(); old?.dispose?.();
    };
    loader.load(small, (t) => {
      if (!alive) { t.dispose(); return; }
      use(t); setState("small");
      // the full image only where the GPU can hold it
      if (renderer.capabilities.maxTextureSize >= 4096) loader.load(full, (f) => { if (alive) { use(f); setState("full"); } else f.dispose(); });
    }, undefined, () => alive && setState("error"));

    // ---- input
    let drag: { x: number; y: number; lon: number; lat: number; t: number } | null = null;
    const pts = new Map<number, { x: number; y: number }>();
    let pinch0 = 0, fov0 = 70, raf = 0;
    const perPx = () => view.fov / el.clientHeight;
    const down = (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a!.x - b!.x, a!.y - b!.y); fov0 = view.fov; drag = null; return; }
      drag = { x: e.clientX, y: e.clientY, lon: view.lon, lat: view.lat, t: performance.now() }; view.vlon = view.vlat = 0;
    };
    const move = (e: PointerEvent) => {
      if (!pts.has(e.pointerId)) return;
      const prev = pts.get(e.pointerId)!; pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2 && pinch0) { const [a, b] = [...pts.values()]; view.fov = fov0 * pinch0 / Math.max(1, Math.hypot(a!.x - b!.x, a!.y - b!.y)); draw(); return; }
      if (!drag) return;
      const k = perPx();
      view.lon = drag.lon - (e.clientX - drag.x) * k; view.lat = drag.lat + (e.clientY - drag.y) * k;
      view.vlon = -(e.clientX - prev.x) * k; view.vlat = (e.clientY - prev.y) * k;
      draw();
    };
    const coast = () => {
      if (Math.abs(view.vlon) + Math.abs(view.vlat) < 0.01) return;
      view.lon += view.vlon; view.lat += view.vlat; view.vlon *= 0.92; view.vlat *= 0.92; draw(); raf = requestAnimationFrame(coast);
    };
    const up = (e: PointerEvent) => {
      pts.delete(e.pointerId); if (pts.size < 2) pinch0 = 0;
      if (drag && !reduce) { cancelAnimationFrame(raf); raf = requestAnimationFrame(coast); }
      drag = null;
    };
    const wheel = (e: WheelEvent) => { e.preventDefault(); view.fov *= Math.exp(e.deltaY * 0.001); draw(); };
    const key = (e: KeyboardEvent) => {
      const s: Record<string, [number, number, number]> = { ArrowLeft: [-5, 0, 0], ArrowRight: [5, 0, 0], ArrowUp: [0, 4, 0], ArrowDown: [0, -4, 0], "+": [0, 0, -5], "=": [0, 0, -5], "-": [0, 0, 5] };
      const d = s[e.key]; if (!d) return;
      e.preventDefault(); e.stopPropagation(); view.lon += d[0]; view.lat += d[1]; view.fov += d[2]; draw();
    };
    el.addEventListener("pointerdown", down); el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
    el.addEventListener("wheel", wheel, { passive: false }); el.addEventListener("keydown", key);
    const ro = new ResizeObserver(size); ro.observe(el); size();
    return () => {
      alive = false; cancelAnimationFrame(raf); ro.disconnect(); redraw.current = null;
      el.removeEventListener("pointerdown", down); el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up);
      el.removeEventListener("wheel", wheel); el.removeEventListener("keydown", key);
      (scene.background as THREE.Texture | null)?.dispose?.(); renderer.dispose(); renderer.domElement.remove();
    };
  }, [small, full, yaw, yawRange]);

  return (
    <div ref={host} className="pano" data-state={state}>
      {/* the focus target is its own layer, beside the hotspot buttons (not around them): keys bubble to the host's handler */}
      <div className="pano-focus" tabIndex={0} role="img" aria-label={`${label}. Drag or use the arrow keys to look around.`} />
      <div ref={spots} className="pano-spots">
        {hotspots.map((h) => (
          <button key={h.id} className="pano-spot" data-lon={h.lon} data-lat={h.lat} onClick={(e) => { e.stopPropagation(); onHotspot?.(h.id); }}
            onPointerDown={(e) => e.stopPropagation()}>
            <i aria-hidden="true" /><span>{h.label}{h.sub && <small>{h.sub}</small>}</span>
          </button>
        ))}
      </div>
      {state === "loading" && <p className="pano-msg">Loading the view…</p>}
      {state === "error" && <p className="pano-msg">This view could not be shown on this device.</p>}
    </div>
  );
}
