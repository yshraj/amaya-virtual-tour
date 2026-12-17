"""Stage B2: float lightmap EXR -> filtered, normalised 8-bit sRGB PNG + scale (no scene needed).
3x3 median (kills Monte-Carlo fireflies) then 3x3 Gaussian (smooths irradiance); both kernels stay inside the bake margin.
enc = sRGB_OETF( clip(lm / scale) ), scale = P99.9 of the valid texels, so 8 bits carry the useful range; the viewer multiplies back (lightMapIntensity = pi * scale).
Usage: Blender -b --factory-startup --python lm_process.py -- IN.exr OUT.png"""
import bpy, sys, json, numpy as np
args = sys.argv[sys.argv.index("--") + 1:]; src, dst = args[:2]; extra = args[2:]       # extra EXRs (e.g. the slab pass) are added: their atlas regions are disjoint
img = bpy.data.images.load(src); W, H = img.size
a = np.empty(W * H * 4, np.float32); img.pixels.foreach_get(a); a = a.reshape(H, W, 4)[..., :3].copy()
for ex in extra:
    e = bpy.data.images.load(ex); b_ = np.empty(W * H * 4, np.float32); e.pixels.foreach_get(b_); a += b_.reshape(H, W, 4)[..., :3]
valid = (a.sum(-1) > 0)
nvalid0 = float(valid.mean())
import os
WB = [float(x) for x in os.environ.get("WB", "1,1,1").split(",")]; a *= np.array(WB, np.float32)    # white-balance gain on the lightmap (linear): warms the live look toward the graded stills
# neutral patch for objects that were left out of the bake (their UV sits at the top-right corner): mid-grey light, not black
a[-64:, -64:] = 0.3; valid[-64:, -64:] = True
# dilate the islands into the empty gutter (push the edge colour outwards) so mip-mapping and block compression never blend island texels with black
fill = a.copy(); have = valid.copy()
for _ in range(24):
    acc = np.zeros_like(fill); cnt = np.zeros(fill.shape[:2], np.float32)
    p_ = np.pad(fill, ((1, 1), (1, 1), (0, 0))); h_ = np.pad(have.astype(np.float32), 1)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            if dx == 0 and dy == 0: continue
            hh = h_[1 + dy:1 + dy + H, 1 + dx:1 + dx + W]; acc += p_[1 + dy:1 + dy + H, 1 + dx:1 + dx + W] * hh[..., None]; cnt += hh
    grow = (~have) & (cnt > 0); fill[grow] = acc[grow] / cnt[grow][:, None]; have = have | grow
a = fill
def shifts(x):
    p = np.pad(x, ((1, 1), (1, 1), (0, 0)), mode="edge"); return [p[1 + dy:1 + dy + x.shape[0], 1 + dx:1 + dx + x.shape[1]] for dy in (-1, 0, 1) for dx in (-1, 0, 1)]
out = np.empty_like(a); B = 512
for y in range(0, H, B):                                                   # tiled: keeps memory modest at 4096^2
    t = a[max(0, y - 2):y + B + 2]; m = np.median(np.stack(shifts(t)), axis=0)
    g = sum(w * s for w, s in zip([1, 2, 1, 2, 4, 2, 1, 2, 1], shifts(m))) / 16.0
    y0 = y - max(0, y - 2); out[y:y + B] = g[y0:y0 + min(B, H - y)]
# B3 2026-12-10: the slat-wall field (4 mm gaps, 1.5 texels) must keep its detail: take the dilated but UNFILTERED values inside FLUTE_BOX ("x0,x1,y0,y1" in pixels, y from the bottom, as in bake_prep planar_info)
if os.environ.get("FLUTE_BOX"):
    fx0, fx1, fy0, fy1 = [int(v) for v in os.environ["FLUTE_BOX"].split(",")]; out[fy0:fy1, fx0:fx1] = a[fy0:fy1, fx0:fx1]
lum = out @ np.array([0.2126, 0.7152, 0.0722], np.float32); v = lum[valid]
scale = float(np.percentile(v, 99.9)); print("LMPROC valid", round(float(valid.mean()), 3), "lum mean", round(float(v.mean()), 4), "p50", round(float(np.percentile(v, 50)), 4), "p99.9 (scale)", round(scale, 4), "max", round(float(v.max()), 2), flush=True)
n = np.clip(out / scale, 0, 1); enc = np.where(n <= 0.0031308, n * 12.92, 1.055 * np.power(n, 1 / 2.4) - 0.055)
o = bpy.data.images.new("lm8", W, H, alpha=False); o.colorspace_settings.name = "sRGB"
px = np.ones((H, W, 4), np.float32); px[..., :3] = enc; o.pixels.foreach_set("px" if False else "pixels", []) if False else o.pixels.foreach_set(px.ravel())
o.filepath_raw = dst; o.file_format = "PNG"; bpy.context.scene.render.image_settings.color_depth = "8"; o.save()
json.dump(dict(scale=scale, size=[W, H], valid_fraction=float(valid.mean()), lum_mean=float(v.mean())), open(dst.replace(".png", ".json"), "w")); print("LMPROC wrote", dst)
