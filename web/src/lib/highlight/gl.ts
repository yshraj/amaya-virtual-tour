/*
 * P7-B3 selection highlight v2: one WebGL2 fragment pass over a registered still (03b 3.3).
 *
 * The still stays the <img> beneath (unchanged crop and push). This canvas sits on top and computes, per display pixel:
 *   slot  = the exact ID pass (RG8 texture, NEAREST) -> style code (RGBA8 lookup, NEAREST),
 *   d     = distance to the pixel's own slot edge (R8 SDF, LINEAR, 8 mask px range),
 * and writes the premultiplied highlight. No CPU loop per pixel and no putImageData: a hover change is one small lookup upload
 * and one draw. Returns null when WebGL2 or the shader is unavailable (the caller keeps the legacy canvas path).
 */
import { HL_TOKENS, clampFill, selRimCss, type HlMode } from "@/lib/highlight/tokens";

const VS = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const FS = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uSlot;
uniform sampler2D uSdf;
uniform sampler2D uLut;
uniform vec2 uMaskSize;
uniform vec2 uCropXY;
uniform float uScale;
uniform float uDpr;
uniform float uViewH;
uniform float uSdfMax;
uniform float uRimSel;
uniform float uRimSelA;
uniform float uLiftSel;
uniform float uRimHover;
uniform float uRimHoverA;
uniform float uLiftHover;
uniform float uTowerRimA;
uniform float uDim;
uniform float uFloorFill;
uniform float uFloorRimA;
uniform float uHatchA;
uniform float uHatchPeriod;
uniform float uHatchWidth;
uniform float uReveal;
uniform vec2 uOriginCss;
uniform float uMaxR;
uniform vec3 uBrass;
uniform vec3 uCream;
out vec4 outColor;

// premultiplied over: dst is premultiplied, src colour is straight
vec4 over(vec4 dst, vec3 c, float a) {
  return vec4(c * a + dst.rgb * (1.0 - a), a + dst.a * (1.0 - a));
}

void main() {
  vec2 css = vec2(gl_FragCoord.x / uDpr, uViewH - gl_FragCoord.y / uDpr);
  vec2 m = uCropXY + css / uScale;
  if (m.x < 0.0 || m.y < 0.0 || m.x >= uMaskSize.x || m.y >= uMaskSize.y) { outColor = vec4(0.0); return; }
  vec4 sv = texelFetch(uSlot, ivec2(floor(m)), 0);
  int slot = int(sv.r * 255.0 + 0.5) + 256 * int(sv.g * 255.0 + 0.5);
  int code = int(texelFetch(uLut, ivec2(slot, 0), 0).r * 255.0 + 0.5);
  if (code == 0) { outColor = vec4(0.0); return; }
  float dC = texture(uSdf, m / uMaskSize).r * uSdfMax * uScale;   // CSS px to the own slot's edge
  float dO = length(css - uOriginCss);
  float inReveal = 1.0 - smoothstep(uMaxR * uReveal - 3.0, uMaxR * uReveal, dO);
  vec4 o = vec4(0.0);
  if (code == 6) {                       // selected home: lift (gain) and brass rim, swept from the origin
    o = over(o, vec3(1.0), uLiftSel * inReveal);
    o = over(o, uBrass, uRimSelA * inReveal * (1.0 - smoothstep(uRimSel - 0.5, uRimSel + 0.5, dC)));
  } else if (code == 5) {                // hovered home: paper rim, slight lift
    o = over(o, vec3(1.0), uLiftHover);
    o = over(o, uCream, uRimHoverA * (1.0 - smoothstep(uRimHover - 0.5, uRimHover + 0.5, dC)));
  } else if (code == 1) {                // hovered tower, no tower chosen: paper rim on the silhouette
    o = over(o, uCream, uTowerRimA * (1.0 - smoothstep(0.5, 1.5, dC)));
  } else if (code == 2) {                // other towers: dimmed, feathered 2 px inside their edge
    o = over(o, vec3(0.0), uDim * smoothstep(0.0, 2.0, dC));
  } else if (code == 3) {                // chosen floor: feathered brass fill and a hairline at the edge
    o = over(o, uBrass, uFloorFill * smoothstep(0.0, 3.0, dC));
    o = over(o, uBrass, uFloorRimA * (1.0 - smoothstep(0.5, 1.5, dC)));
  } else if (code == 7) {                // homes the finder is not showing: a light dim, feathered like the other dim
    o = over(o, vec3(0.0), uDim * 0.42 * smoothstep(0.0, 2.0, dC));
  } else if (code == 4) {                // excluded home: 12 % diagonal hatch, no rim, no affordance
    float ph = fract((css.x + css.y) / uHatchPeriod);
    o = over(o, uCream, uHatchA * step(ph, uHatchWidth / uHatchPeriod));
  }
  outColor = o;
}
`;

export interface HlMask {
  width: number;
  height: number;
  /** RG8 slot bytes (slotBytes), W*H*2 */
  slotRG: Uint8Array;
  /** R8 distance field (decoded from the *_sdf.png), W*H */
  sdf: Uint8Array;
  /** slots the lookup must hold (homes + 8, as in the pick mask) */
  slots: number;
}

export interface HlView {
  /** crop of the still on screen (mask px at the top-left, CSS px per mask px) */
  x: number; y: number; s: number;
  /** view box size in CSS px */
  vw: number; vh: number; dpr: number;
}

export interface HlParams {
  /** selected home's box centre in mask px, and the half-diagonal of that box (mask px): the reveal sweeps to it */
  origin: { x: number; y: number; r: number } | null;
  /** 0..1 reveal progress (revealProgress) */
  reveal: number;
  mode: HlMode;
  /** other-tower dim: 0.28 with a home chosen, 0.25 otherwise */
  dim: number;
}

export interface Highlighter {
  /** lookup texels (RGBA8, lutW wide, one row): one small upload */
  setLut(lut: Uint8Array, lutW: number): void;
  setParams(p: HlParams): void;
  draw(v: HlView): void;
  dispose(): void;
}

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) { gl.deleteShader(sh); return null; }
  return sh;
}

/** Create the highlighter on a canvas, or null (no WebGL2, or the shader does not compile). */
export function createHighlighter(canvas: HTMLCanvasElement, mask: HlMask): Highlighter | null {
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: false, depth: false, stencil: false });
  if (!gl) return null;
  const vs = compile(gl, gl.VERTEX_SHADER, VS);
  const fs = compile(gl, gl.FRAGMENT_SHADER, FS);
  if (!vs || !fs) return null;
  const prog = gl.createProgram();
  if (!prog) return null;
  gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);

  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "aPos");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  const tex = (unit: number, internal: number, fmt: number, filter: number, w: number, h: number, data: ArrayBufferView | null) => {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, fmt, gl.UNSIGNED_BYTE, data);
    return t;
  };
  const { width: W, height: H } = mask;
  tex(0, gl.RG8, gl.RG, gl.NEAREST, W, H, mask.slotRG);
  tex(1, gl.R8, gl.RED, gl.LINEAR, W, H, mask.sdf);
  let lutW = 16;
  const lutTex = tex(2, gl.RGBA8, gl.RGBA, gl.NEAREST, lutW, 1, new Uint8Array(lutW * 4));

  const U = (n: string) => gl.getUniformLocation(prog, n);
  const u = {
    slot: U("uSlot"), sdf: U("uSdf"), lut: U("uLut"), maskSize: U("uMaskSize"), crop: U("uCropXY"), scale: U("uScale"),
    dpr: U("uDpr"), viewH: U("uViewH"), sdfMax: U("uSdfMax"), rimSel: U("uRimSel"), rimSelA: U("uRimSelA"), liftSel: U("uLiftSel"),
    rimHover: U("uRimHover"), rimHoverA: U("uRimHoverA"), liftHover: U("uLiftHover"), towerRimA: U("uTowerRimA"), dim: U("uDim"),
    floorFill: U("uFloorFill"), floorRimA: U("uFloorRimA"), hatchA: U("uHatchA"), hatchPeriod: U("uHatchPeriod"), hatchWidth: U("uHatchWidth"),
    reveal: U("uReveal"), origin: U("uOriginCss"), maxR: U("uMaxR"), brass: U("uBrass"), cream: U("uCream"),
  };
  gl.uniform1i(u.slot, 0); gl.uniform1i(u.sdf, 1); gl.uniform1i(u.lut, 2);
  gl.uniform2f(u.maskSize, W, H);
  gl.uniform1f(u.sdfMax, HL_TOKENS.sdfMaxPx);
  gl.uniform3f(u.brass, 226 / 255, 190 / 255, 122 / 255);
  gl.uniform3f(u.cream, 255 / 255, 250 / 255, 240 / 255);
  gl.uniform1f(u.rimHover, HL_TOKENS.hoverRimCss);
  gl.uniform1f(u.rimHoverA, HL_TOKENS.hoverRimAlpha);
  gl.uniform1f(u.liftHover, HL_TOKENS.hoverLift);
  gl.uniform1f(u.towerRimA, HL_TOKENS.towerHoverRimAlpha);
  gl.uniform1f(u.rimSelA, HL_TOKENS.selRimAlpha);
  gl.uniform1f(u.liftSel, HL_TOKENS.selLift);
  gl.uniform1f(u.floorFill, clampFill(HL_TOKENS.floorFill));
  gl.uniform1f(u.floorRimA, HL_TOKENS.floorRimAlpha);
  gl.uniform1f(u.hatchA, clampFill(HL_TOKENS.hatchAlpha));
  gl.uniform1f(u.hatchPeriod, HL_TOKENS.hatchPeriodCss);
  gl.uniform1f(u.hatchWidth, HL_TOKENS.hatchWidthCss);
  gl.disable(gl.BLEND);

  let params: HlParams | null = null;
  let hasLut = false;
  let disposed = false;

  return {
    setLut(lut, w) {
      if (disposed) return;
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, lutTex);
      if (w !== lutW) {
        lutW = w;
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, lutW, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, lut);
      } else {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, lutW, 1, gl.RGBA, gl.UNSIGNED_BYTE, lut);
      }
      hasLut = true;
    },
    setParams(p) {
      if (disposed) return;
      params = p;
    },
    draw(v) {
      if (disposed || !hasLut || !params) return;
      const pw = Math.max(1, Math.round(v.vw * v.dpr)), ph = Math.max(1, Math.round(v.vh * v.dpr));
      if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
      gl.viewport(0, 0, pw, ph);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const s = params;
      const rimSel = selRimCss(s.mode, v.dpr);
      gl.uniform2f(u.crop, v.x, v.y);
      gl.uniform1f(u.scale, v.s);
      gl.uniform1f(u.dpr, v.dpr);
      gl.uniform1f(u.viewH, v.vh);
      gl.uniform1f(u.rimSel, rimSel);
      gl.uniform1f(u.dim, s.dim);
      gl.uniform1f(u.reveal, s.reveal);
      const o = s.origin;
      if (o) {
        gl.uniform2f(u.origin, (o.x - v.x) * v.s, (o.y - v.y) * v.s);
        gl.uniform1f(u.maxR, Math.max(1, o.r * v.s + 4));
      } else {
        gl.uniform2f(u.origin, -1e6, -1e6);
        gl.uniform1f(u.maxR, 1);
      }
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
