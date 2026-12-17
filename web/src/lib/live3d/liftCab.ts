/*
 * W3: the lift car, built at run time from about a dozen primitives inside the shell's lift_block volume (plan x -5.98..-2.64, y 10.25..12.5, z 0..3.05, which has
 * no interior of its own). The proportions, materials and the 8-beat look follow the approved mock-up (docs/amaya-audit-2026-12-10/B_walkthrough/lift_mockup).
 *
 * Lighting: the baked v2 scene has no real-time lights (environment intensity 0.1), so lit-material cab parts would render almost black, and adding a light would recompile every
 * material in the scene. The cab therefore uses unlit materials with the light PAINTED into small canvas textures (cove glow at the ceiling, darker corners, a warm floor pool),
 * which also keeps it free of the probe system and of shaders. It sits on layer 1: the main camera sees it, the probe cube camera (layer 0) never records it.
 * `gain` scales every colour (the dev parameter ?cabx= tunes it by eye next to the tone mapping).
 *
 * Frame: three world (x east, y up, z = -plan y). The buyer stands at plan (CX, CAB_STAND_Y) facing south (raw yaw pi, forward = +z) towards the doors.
 * Everything made here is parented to one group and disposed with the scene (geometry, materials, canvas textures).
 */
import * as THREE from "three";
import { layoutPanel, PANEL_H, PANEL_W, type PanelLayout } from "./liftPanel";
import { LIFT_GEOM } from "./liftLeaves";

export const CAB = {
  cx: -4.315, w: 2.3, d: 1.8, h: 2.5,
  /** plan y of the front wall's inner face and of the back wall; the buyer's standing point */
  front: 10.25, back: 12.05, standY: 11.75,
  /** the opening in the front wall */
  doorH: 2.3, panel: { w: 0.34, h: 0.68, cy: 1.25, fromFront: 0.2 },
} as const;
/** The camera pose in the cab (plan x, plan y, raw yaw radians): facing south, towards the doors. */
export const CAB_POSE = { x: CAB.cx, y: CAB.standY, yaw: Math.PI, pitch: (7 * Math.PI) / 180, fov: 74 } as const;
/** Where the floor display sits (plan y of its face, height). Pitched up 7 degrees with a 74 degree lens, it lands well below the site's header (see the projection test). */
export const CAB_DISPLAY = { y: 2.38, planY: CAB.front + 0.009, w: 0.46, h: 0.144 } as const;

export interface Cab {
  group: THREE.Group;
  /** car doors: 0 closed .. 1 open (the same fraction as the court-side leaves) */
  setDoors(p: number): void;
  setDisplay(text: string, arrow: 0 | 1): void;
  setPanel(lit: boolean): void;
  /** the warm court light that spills into the car when the doors open: 0..1 */
  setSpill(k: number): void;
  /** world position of the live button (for the on-screen press target), or null when there is none */
  buttonWorld(out: THREE.Vector3): THREE.Vector3 | null;
  layout: PanelLayout;
}

const rnd = (seed: number) => { let s = seed >>> 0; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; };
const mkCanvas = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] => { const c = document.createElement("canvas"); c.width = w; c.height = h; return [c, c.getContext("2d")!]; };
const tex = (c: HTMLCanvasElement, srgb = true) => { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };

/** A walnut wall, three panels with brass reveals, the light painted in: bright under the ceiling cove, falling towards the floor and the corners. */
function walnut(): HTMLCanvasElement {
  const [c, g] = mkCanvas(1024, 1024), r = rnd(7);
  g.fillStyle = "#6e4b33"; g.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 900; i++) { const x = r() * 1024, w = 1 + r() * 7, a = 0.04 + r() * 0.13; g.fillStyle = r() > 0.5 ? `rgba(30,16,8,${a})` : `rgba(196,146,100,${a})`; g.fillRect(x, 0, w, 1024); }
  for (let i = 0; i < 70; i++) { g.strokeStyle = "rgba(25,12,6,.16)"; g.beginPath(); g.ellipse(r() * 1024, r() * 1024, 3 + r() * 8, 40 + r() * 90, 0, 0, 6.3); g.stroke(); }
  for (const x of [0, 341, 683, 1023]) { g.fillStyle = "#b8935a"; g.fillRect(x - 3, 0, 6, 1024); g.fillStyle = "rgba(255,226,170,.35)"; g.fillRect(x - 1, 0, 1.5, 1024); }
  const v = g.createLinearGradient(0, 0, 0, 1024); v.addColorStop(0, "rgba(255,214,150,.26)"); v.addColorStop(0.22, "rgba(255,214,150,.05)"); v.addColorStop(0.7, "rgba(0,0,0,.18)"); v.addColorStop(1, "rgba(0,0,0,.46)");
  g.fillStyle = v; g.fillRect(0, 0, 1024, 1024);
  const hz = g.createLinearGradient(0, 0, 1024, 0); hz.addColorStop(0, "rgba(0,0,0,.34)"); hz.addColorStop(0.14, "rgba(0,0,0,0)"); hz.addColorStop(0.86, "rgba(0,0,0,0)"); hz.addColorStop(1, "rgba(0,0,0,.34)");
  g.fillStyle = hz; g.fillRect(0, 0, 1024, 1024);
  return c;
}
/** Brushed brass: fine horizontal streaks and a soft vertical highlight band, as a car door catches the cove light. */
function brass(): HTMLCanvasElement {
  const [c, g] = mkCanvas(256, 512), r = rnd(11);
  g.fillStyle = "#a98a52"; g.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 700; i++) { g.fillStyle = `rgba(255,236,190,${r() * 0.09})`; g.fillRect(0, r() * 512, 256, 1); g.fillStyle = `rgba(0,0,0,${r() * 0.08})`; g.fillRect(0, r() * 512, 256, 1); }
  const h = g.createLinearGradient(0, 0, 256, 0); h.addColorStop(0, "rgba(0,0,0,.18)"); h.addColorStop(0.35, "rgba(255,236,190,.16)"); h.addColorStop(0.6, "rgba(255,236,190,0)"); h.addColorStop(1, "rgba(0,0,0,.2)");
  g.fillStyle = h; g.fillRect(0, 0, 256, 512);
  const v = g.createLinearGradient(0, 0, 0, 512); v.addColorStop(0, "rgba(255,214,150,.18)"); v.addColorStop(1, "rgba(0,0,0,.3)"); g.fillStyle = v; g.fillRect(0, 0, 256, 512);
  return c;
}
/** Polished stone: pale, a few soft veins, a darker rim at the walls and a warm light pool on the doors' side. */
function marble(): HTMLCanvasElement {
  const [c, g] = mkCanvas(1024, 1024), r = rnd(3);
  g.fillStyle = "#cfc7bb"; g.fillRect(0, 0, 1024, 1024);
  for (let k = 0; k < 16; k++) { g.strokeStyle = `rgba(${90 + r() * 40},${85 + r() * 40},${78 + r() * 40},${0.05 + r() * 0.1})`; g.lineWidth = 1 + r() * 4; g.beginPath(); let x = r() * 1024, y = 0; g.moveTo(x, y); for (let j = 0; j < 14; j++) { x += (r() - 0.5) * 150; y += 80; g.lineTo(x, y); } g.stroke(); }
  g.strokeStyle = "rgba(70,60,50,.28)"; g.lineWidth = 3; g.strokeRect(0, 0, 1024, 1024);
  const rim = g.createRadialGradient(512, 512, 250, 512, 512, 760); rim.addColorStop(0, "rgba(0,0,0,0)"); rim.addColorStop(1, "rgba(30,20,10,.5)"); g.fillStyle = rim; g.fillRect(0, 0, 1024, 1024);
  const cove = g.createRadialGradient(512, 440, 20, 512, 440, 520); cove.addColorStop(0, "rgba(255,226,170,.28)"); cove.addColorStop(1, "rgba(255,226,170,0)"); g.fillStyle = cove; g.fillRect(0, 0, 1024, 1024);
  return c;
}
/** The ceiling with its light panel: a cream surface, a soft rectangular glow in an inset. */
function ceiling(): HTMLCanvasElement {
  const [c, g] = mkCanvas(512, 512);
  g.fillStyle = "#cdc4b4"; g.fillRect(0, 0, 512, 512);
  const glow = g.createRadialGradient(256, 256, 40, 256, 256, 330); glow.addColorStop(0, "rgba(255,238,200,.7)"); glow.addColorStop(1, "rgba(255,238,200,0)"); g.fillStyle = glow; g.fillRect(0, 0, 512, 512);
  g.fillStyle = "#fff2d4"; g.fillRect(70, 70, 372, 372); g.strokeStyle = "#b8935a"; g.lineWidth = 6; g.strokeRect(62, 62, 388, 388);
  return c;
}

export function buildCab(o: { floor: number | null; levels?: number[]; title?: string; gain?: number }): Cab {
  const gain = o.gain ?? 1, tint = new THREE.Color(gain, gain, gain);
  const group = new THREE.Group(); group.name = "lift_cab";
  const { cx, w: W, d: D, h: H } = CAB, XL = cx - W / 2, XR = cx + W / 2, ZF = -CAB.front, ZB = -CAB.back, DX0 = LIFT_GEOM.x0, DX1 = LIFT_GEOM.x1, DH = CAB.doorH;
  const unlit = (map: THREE.Texture | null, extra: Partial<THREE.MeshBasicMaterialParameters> = {}) => new THREE.MeshBasicMaterial({ map, color: tint, ...extra });
  const place = <T extends THREE.Object3D>(m: T, p: [number, number, number], r?: [number, number, number]) => { m.position.set(...p); if (r) m.rotation.set(...r); m.layers.set(1); m.frustumCulled = false; group.add(m); return m; };
  const plane = (pw: number, ph: number, mat: THREE.Material, p: [number, number, number], r: [number, number, number]) => place(new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), mat), p, r);
  const box = (bw: number, bh: number, bd: number, mat: THREE.Material, p: [number, number, number]) => place(new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), mat), p);

  const tWal = tex(walnut()), tBrass = tex(brass()), tMar = tex(marble()), tCeil = tex(ceiling());
  const mWal = unlit(tWal), mBrass = unlit(tBrass), mMar = unlit(tMar), mCeil = unlit(tCeil);
  const mBrassSolid = unlit(null, { color: new THREE.Color(0.72 * gain, 0.57 * gain, 0.33 * gain) });

  // floor, ceiling, side walls, back wall
  plane(W, D, mMar, [cx, 0.003, (ZF + ZB) / 2], [-Math.PI / 2, 0, 0]);
  plane(W, D, mCeil, [cx, H, (ZF + ZB) / 2], [Math.PI / 2, 0, 0]);
  plane(D, H, mWal, [XL, H / 2, (ZF + ZB) / 2], [0, Math.PI / 2, 0]);          // west wall (the buyer's right), faces east
  plane(D, H, mWal, [XR, H / 2, (ZF + ZB) / 2], [0, -Math.PI / 2, 0]);         // east wall (the left), faces west
  plane(W, H, mWal, [cx, H / 2, ZB], [0, 0, 0]);                                // back wall, faces the doors
  // the front wall: the two returns beside the opening and the header above it, faced with walnut; the reveal (13 cm, the wall's depth) is closed in brass
  const retW = DX0 - XL, retW2 = XR - DX1;
  const FW = ZF - 0.004;                                                          // 4 mm proud of the shell's own plaster face (no z-fighting)
  plane(retW, H, mWal, [XL + retW / 2, H / 2, FW], [0, Math.PI, 0]);
  plane(retW2, H, mWal, [DX1 + retW2 / 2, H / 2, FW], [0, Math.PI, 0]);
  plane(DX1 - DX0, H - DH, mWal, [(DX0 + DX1) / 2, DH + (H - DH) / 2, FW], [0, Math.PI, 0]);
  const rev = Math.abs(ZF - -10.12);
  plane(rev, DH, mBrassSolid, [DX0, DH / 2, ZF + rev / 2], [0, Math.PI / 2, 0]);
  plane(rev, DH, mBrassSolid, [DX1, DH / 2, ZF + rev / 2], [0, -Math.PI / 2, 0]);
  plane(DX1 - DX0, rev, mBrassSolid, [(DX0 + DX1) / 2, DH, ZF + rev / 2], [Math.PI / 2, 0, 0]);
  // brass: skirting on three walls, a handrail on each side wall, the frame of the opening
  box(0.03, 0.07, D, mBrass, [XL + 0.015, 0.035, (ZF + ZB) / 2]); box(0.03, 0.07, D, mBrass, [XR - 0.015, 0.035, (ZF + ZB) / 2]); box(W, 0.07, 0.03, mBrass, [cx, 0.035, ZB + 0.015]);
  for (const sx of [XL + 0.075, XR - 0.075]) place(new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, D - 0.5, 20), mBrass), [sx, 0.95, (ZF + ZB) / 2], [Math.PI / 2, 0, 0]);
  box(0.03, DH, 0.05, mBrass, [DX0 - 0.015, DH / 2, ZF + 0.012]); box(0.03, DH, 0.05, mBrass, [DX1 + 0.015, DH / 2, ZF + 0.012]); box(DX1 - DX0 + 0.06, 0.03, 0.05, mBrass, [(DX0 + DX1) / 2, DH + 0.015, ZF + 0.012]);
  // the car doors: two brass leaves just inside the court-side doors (the court-side leaves slide with them)
  const half = (LIFT_GEOM.xm - DX0), cz = -10.215;
  const dl = box(half - 0.004, DH, 0.03, mBrass, [(DX0 + LIFT_GEOM.xm) / 2, DH / 2, cz]), dr = box(half - 0.004, DH, 0.03, mBrass, [(LIFT_GEOM.xm + DX1) / 2, DH / 2, cz]);
  const dl0 = dl.position.x, dr0 = dr.position.x;

  // floor display above the doors (a small canvas redrawn only when the text changes)
  const [dc, dg] = mkCanvas(512, 160), dTex = tex(dc);
  let dText = "\u0000", dArrow: 0 | 1 = 0;
  const drawDisplay = (text: string, arrow: 0 | 1) => {
    if (text === dText && arrow === dArrow) return; dText = text; dArrow = arrow;
    dg.fillStyle = "#0b0a09"; dg.fillRect(0, 0, 512, 160); dg.strokeStyle = "#8f7345"; dg.lineWidth = 6; dg.strokeRect(3, 3, 506, 154);
    dg.fillStyle = "#ffcf8a"; dg.font = '700 108px Georgia, "Times New Roman", serif'; dg.textAlign = "center"; dg.textBaseline = "middle"; dg.fillText(text, text ? 300 : 256, 86);
    dg.font = "700 64px sans-serif"; dg.fillStyle = arrow ? "#ffcf8a" : "#3a2f20"; dg.fillText("▲", text ? 108 : 256, 90);
    dTex.needsUpdate = true;
  };
  drawDisplay(o.floor === null ? "" : "1", 0);
  plane(CAB_DISPLAY.w, CAB_DISPLAY.h, new THREE.MeshBasicMaterial({ map: dTex, toneMapped: false }), [cx, CAB_DISPLAY.y, ZF - 0.009], [0, Math.PI, 0]);

  // the floor-selection panel on the west wall, near the doors
  const layout = layoutPanel(o.levels, o.floor), [pc, pg] = mkCanvas(PANEL_W, PANEL_H), pTex = tex(pc);
  let pLit: boolean | null = null;
  const drawPanel = (lit: boolean) => {
    if (lit === pLit) return; pLit = lit;
    pg.fillStyle = "#8f8a80"; pg.fillRect(0, 0, PANEL_W, PANEL_H);
    const sh = pg.createLinearGradient(0, 0, PANEL_W, 0); sh.addColorStop(0, "rgba(255,255,255,.12)"); sh.addColorStop(1, "rgba(0,0,0,.18)"); pg.fillStyle = sh; pg.fillRect(0, 0, PANEL_W, PANEL_H);
    pg.fillStyle = "#0b0a09"; pg.fillRect(40, 40, 432, 120); pg.textAlign = "center"; pg.textBaseline = "alphabetic";
    pg.fillStyle = "#e6cc98"; pg.font = '600 44px Georgia, "Times New Roman", serif'; pg.fillText(o.title ?? "Private lift", 256, 92);
    pg.font = "500 23px sans-serif"; pg.fillStyle = "rgba(230,204,152,.82)"; pg.fillText(o.floor === null ? "PRIVATE LIFT" : `PRIVATE LIFT  ·  FLOOR ${o.floor}`, 256, 134);
    for (const b of layout.buttons) {
      pg.beginPath(); pg.arc(b.cx, b.cy, b.r, 0, Math.PI * 2);
      pg.fillStyle = b.live ? (lit ? "#ffdca0" : "#3b352c") : "#4a463f"; pg.fill();
      pg.lineWidth = b.live ? 5 : 3; pg.strokeStyle = b.live ? "#b8935a" : "#6c675d"; pg.stroke();
      pg.fillStyle = b.live ? (lit ? "#2a1c08" : "#e6cc98") : "#8f8a80"; pg.textBaseline = "middle";
      pg.font = b.kind === "door" ? "600 22px sans-serif" : `600 ${b.live && layout.buttons.length < 8 ? 66 : 26}px sans-serif`; pg.fillText(b.label, b.cx, b.cy + 2);
    }
    pg.textBaseline = "alphabetic"; pg.fillStyle = "rgba(20,16,10,.7)"; pg.font = "500 19px sans-serif"; pg.fillText("Only this home’s floor is served by this lift", 256, 1000);
    pTex.needsUpdate = true;
  };
  drawPanel(false);
  const PZ = ZF - CAB.panel.fromFront;
  plane(CAB.panel.w, CAB.panel.h, new THREE.MeshBasicMaterial({ map: pTex, toneMapped: false, color: new THREE.Color(0.9, 0.9, 0.9) }), [XL + 0.012, CAB.panel.cy, PZ], [0, Math.PI / 2, 0]);
  box(CAB.panel.w + 0.03, CAB.panel.h + 0.03, 0.01, mBrass, [XL + 0.004, CAB.panel.cy, PZ]).rotation.y = Math.PI / 2;

  // depth cues: a warm cove line along the ceiling edge of both side walls and above the doors (converging lines read as depth, and the ceiling edge is in frame)
  const mCove = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0 * gain, 0.86 * gain, 0.6 * gain), toneMapped: false });
  box(0.025, 0.02, D - 0.04, mCove, [XL + 0.05, H - 0.02, (ZF + ZB) / 2]); box(0.025, 0.02, D - 0.04, mCove, [XR - 0.05, H - 0.02, (ZF + ZB) / 2]); box(W - 0.1, 0.02, 0.025, mCove, [cx, H - 0.02, ZF - 0.02]);
  // the warm court light that arrives when the doors open: a pool on the floor in front of the doors, and a glow in the opening's depth
  const poolMat = new THREE.MeshBasicMaterial({ color: 0xffe6bd, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  plane(1.2, 1.5, poolMat, [cx, 0.004, ZF - 0.75], [-Math.PI / 2, 0, 0]);

  return {
    group, layout,
    setDoors: (p) => { const s = LIFT_GEOM.travel * Math.max(0, Math.min(1, p)); dl.position.x = dl0 - s; dr.position.x = dr0 + s; },
    setDisplay: drawDisplay,
    setPanel: drawPanel,
    setSpill: (k) => { poolMat.opacity = 0.3 * Math.max(0, Math.min(1, k)); },
    buttonWorld: (out) => {
      const b = layout.live; if (!b) return null;
      const u = (b.cx / PANEL_W - 0.5) * CAB.panel.w, v = -(b.cy / PANEL_H - 0.5) * CAB.panel.h;
      return out.set(XL + 0.012, CAB.panel.cy + v, PZ - u);                                // the plane's local +x runs along world -z
    },
  };
}
