"use client";

import { useEffect } from "react";
import * as THREE from "three";
import { RegisteredCamera, visibleRect } from "@/lib/rendering/registeredCamera";
import { archIdMaterial, idMaterial, loadProxies } from "@/lib/rendering/proxies";
import type { CameraSidecar } from "@/types/camera";

/*
 * Port of spike/web/src/regtest.js. Renders the home proxies + tower architecture with the registered camera at the current
 * viewport (object-fit: cover, scale 1) and compares pixel by pixel with Blender's ID pass. Result on window.__result.
 *   /dev/regtest/?cam=SGHWY[&noshift=1][&noocc=1]
 */
declare global { interface Window { __result?: unknown } }

export default function RegTest() {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const camName = params.get("cam") ?? "SGHWY";
    let renderer: THREE.WebGLRenderer | null = null;
    (async () => {
      const cam = (await fetch(`/data/cameras/${camName}.json`).then((r) => r.json())) as CameraSidecar & { image: { id: string } };
      const idIndex = (await fetch("/data/id_index.json").then((r) => r.json())) as { towerCodes: Record<string, number> };
      const [W, H] = cam.size;
      const vw = window.innerWidth, vh = window.innerHeight;
      const rect = visibleRect(W, H, vw, vh, "cover");
      if (Math.abs(rect.scale - 1) > 1e-6 || rect.x % 1 || rect.y % 1) {
        window.__result = { error: `viewport ${vw}x${vh} must crop the ${W}x${H} image at scale 1 on whole pixels` };
        return;
      }
      renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
      renderer.setPixelRatio(1);
      renderer.setSize(vw, vh);
      renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
      renderer.setClearColor(0x000000, 1);
      document.body.appendChild(renderer.domElement);
      const camera = new RegisteredCamera(cam, { ignoreShift: params.get("noshift") === "1" });
      // Depth precision only: Blender's 0.5 m .. 12 km clip range leaves too little depth resolution at 300-800 m, which
      // makes coplanar slab/home faces tie at floor joints. near/far do not change the x/y projection (frustum scales with near).
      camera.near = 5; camera.far = 3000;
      camera.setViewport(vw, vh, "cover");
      const proxies = await loadProxies(params.get("glb") === "raw" ? "/models/_raw_test.glb" : "/models/amaya_web.glb");
      const scene = new THREE.Scene();
      scene.add(new THREE.Mesh(proxies.units, idMaterial()));
      if (params.get("noocc") !== "1") {
        // Architecture is drawn first (renderOrder -1) so that on exact coplanar ties (slab edges flush with home faces) the
        // home wins under three's LessEqual depth test, as in Blender's ray-traced ID pass.
        for (const [t, g] of proxies.archByTower) { const m = new THREE.Mesh(g, archIdMaterial(idIndex.towerCodes[t] ?? 0)); m.renderOrder = -1; scene.add(m); }
      }
      renderer.render(scene, camera);
      const gl = renderer.getContext();
      const px = new Uint8Array(vw * vh * 4);
      gl.readPixels(0, 0, vw, vh, gl.RGBA, gl.UNSIGNED_BYTE, px);
      // key = home index (R + 256 G) for homes, 100000 + k for tower architecture, 0 background
      const key = (r: number, g: number, b: number) => (b ? 100000 + b : r + 256 * g);
      const got = new Uint32Array(vw * vh);
      for (let y = 0; y < vh; y++) for (let x = 0; x < vw; x++) {
        const s = ((vh - 1 - y) * vw + x) * 4;
        got[y * vw + x] = key(px[s] ?? 0, px[s + 1] ?? 0, px[s + 2] ?? 0);
      }
      const ref = await new Promise<Uint32Array>((resolve) => {
        const im = new Image();
        im.onload = () => {
          const c = document.createElement("canvas");
          c.width = vw; c.height = vh;
          const ctx = c.getContext("2d", { willReadFrequently: true, colorSpace: "srgb" })!;
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(im, rect.x, rect.y, vw, vh, 0, 0, vw, vh);
          const d = ctx.getImageData(0, 0, vw, vh).data;
          const out = new Uint32Array(vw * vh);
          for (let i = 0; i < vw * vh; i++) out[i] = key(d[i * 4] ?? 0, d[i * 4 + 1] ?? 0, d[i * 4 + 2] ?? 0);
          resolve(out);
        };
        im.src = "/" + cam.image.id;
      });
      const R = 8;
      let mismatch = 0;
      const hist = new Array<number>(R + 2).fill(0);
      const refUnits = new Map<number, number>(), gotUnits = new Map<number, number>();
      for (let y = 0; y < vh; y++) for (let x = 0; x < vw; x++) {
        const i = y * vw + x, g = got[i]!, r = ref[i]!;
        if (r && r < 100000) refUnits.set(r, (refUnits.get(r) ?? 0) + 1);
        if (g && g < 100000) gotUnits.set(g, (gotUnits.get(g) ?? 0) + 1);
        if (g === r) continue;
        mismatch++;
        let best = R + 1;
        for (let d = 1; d <= R && best > R; d++) for (let dy = -d; dy <= d && best > R; dy++) for (let dx = -d; dx <= d; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== d) continue;
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= vw || yy >= vh) continue;
          if (ref[yy * vw + xx] === g) { best = d; break; }
        }
        hist[best] = (hist[best] ?? 0) + 1;
      }
      const within = (k: number) => hist.slice(1, k + 1).reduce((a, b) => a + b, 0);
      // A home showing as a sliver of 1-2 px in one renderer and none in the other is a rasteriser edge case (every such pixel
      // is also within 2 px in the mismatch histogram); it is reported as a sliver, not as a missing home.
      const SLIVER = 3;
      let missing = 0, extra = 0, slivers = 0;
      for (const [id, n] of refUnits) if (!gotUnits.has(id)) { if (n >= SLIVER) missing++; else slivers++; }
      for (const [id, n] of gotUnits) if (!refUnits.has(id)) { if (n >= SLIVER) extra++; else slivers++; }
      window.__result = {
        cam: camName, viewport: [vw, vh], crop: [rect.x, rect.y],
        variant: { noshift: params.get("noshift") === "1", noocc: params.get("noocc") === "1" },
        totalPx: vw * vh, mismatchPx: mismatch, mismatchPct: +((100 * mismatch) / (vw * vh)).toFixed(4),
        mismatchBeyond2px: mismatch - within(2), mismatchBeyond8px: hist[R + 1],
        unitsVisibleInRef: refUnits.size, unitsMissingInBrowser: missing, unitsOnlyInBrowser: extra, sliverUnits: slivers,
      };
      document.title = "done";
    })().catch((e: unknown) => { window.__result = { error: String(e) }; });
    return () => { renderer?.dispose(); renderer?.forceContextLoss(); };
  }, []);
  return null;
}
