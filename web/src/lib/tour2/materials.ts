/* Textures, shaders and tile geometry of the walkthrough (P7-A1: split out of engine.ts, code unchanged). */
import * as THREE from "three";
import { MAX_SLOTS, SLOT_NAMES, TILE_R, type Slot } from "./engine-types";

/** Loads an image as a texture: fetch, decode off the main thread, upload later (one per frame). */
export async function fetchTexture(url: string, repeat: boolean): Promise<THREE.Texture> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} ${r.status}`);
  const bmp = await createImageBitmap(await r.blob());
  const t = new THREE.Texture(bmp as unknown as HTMLImageElement);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false;
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
}
const VERT = /* glsl */ `
varying vec3 vW;
void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uT0; uniform sampler2D uT1; uniform sampler2D uT2; uniform sampler2D uT3;
uniform vec3 uP0; uniform vec3 uP1; uniform vec3 uP2; uniform vec3 uP3;
uniform float uW0; uniform float uW1; uniform float uW2; uniform float uW3;
varying vec3 vW;
vec2 eq(vec3 p, vec3 o) {
  vec3 d = normalize(p - o);
  return vec2(atan(d.z, d.x) / 6.283185307 + 0.5, 0.5 - asin(clamp(d.y, -1.0, 1.0)) / 3.141592654);
}
void main() {
  vec3 c = texture2D(uT0, eq(vW, uP0)).rgb * uW0;
  if (uW1 > 0.0) c += texture2D(uT1, eq(vW, uP1)).rgb * uW1;
  if (uW2 > 0.0) c += texture2D(uT2, eq(vW, uP2)).rgb * uW2;
  if (uW3 > 0.0) c += texture2D(uT3, eq(vW, uP3)).rgb * uW3;
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;
export function panoMaterial(placeholder: THREE.Texture, side: THREE.Side) {
  const slots = SLOT_NAMES.map(() => ({ tex: placeholder, pos: new THREE.Vector3(), w: 0 }));
  const uniforms: Record<string, THREE.IUniform> = {};
  slots.forEach((s, i) => { uniforms[`uT${i}`] = { value: s.tex }; uniforms[`uP${i}`] = { value: s.pos }; uniforms[`uW${i}`] = { value: 0 }; });
  return new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, side, depthWrite: true });
}
/** Writes a list of slots into a pano material's uniforms (unused slots: weight 0, placeholder texture). */
export function setSlots(mat: THREE.ShaderMaterial, placeholder: THREE.Texture, slots: Slot[]) {
  for (let i = 0; i < MAX_SLOTS; i++) {
    const s = slots[i];
    mat.uniforms[`uT${i}`]!.value = s?.tex ?? placeholder;
    (mat.uniforms[`uP${i}`]!.value as THREE.Vector3).copy(s?.pos ?? new THREE.Vector3());
    mat.uniforms[`uW${i}`]!.value = s?.w ?? 0;
  }
}
export const boundTextures = (mat: THREE.ShaderMaterial): THREE.Texture[] => SLOT_NAMES.map((_, i) => mat.uniforms[`uT${i}`]!.value as THREE.Texture);
/** Tile patch geometry for (r, c) of a rows x cols layout: the uv runs over the tile, the directions cover the tile's sphere patch. */
export function tileGeometry(rows: number, cols: number, r: number, c: number, n = 6): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [];
  const at = (i: number, j: number) => {
    const u = (c + i / n) / cols, v = (r + j / n) / rows;
    const lon = (u - 0.5) * 2 * Math.PI, lat = (0.5 - v) * Math.PI;
    pos.push(TILE_R * Math.cos(lat) * Math.cos(lon), TILE_R * Math.sin(lat), TILE_R * Math.cos(lat) * Math.sin(lon));
    uv.push(i / n, j / n);
  };
  const idx: number[] = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) at(i, j);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = j * (n + 1) + i, b = a + 1, d = a + (n + 1), e = d + 1;
    idx.push(a, d, b, b, d, e);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
