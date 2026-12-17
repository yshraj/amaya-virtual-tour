"""B3 (2026-12-10): paste the planar-field boxes (slat wall, false ceiling, low ceilings) of a higher-spp subset bake into the full lightmap EXR.
Usage: Blender -b --factory-startup --python merge_lm_boxes.py -- FULL.exr SUB.exr OUT.exr   (boxes from bake_prep.py planar_info, x remap 0.56/0.76, +/- 10 px)"""
import bpy, sys, numpy as np
full, sub, out = sys.argv[sys.argv.index("--") + 1:][:3]
K = 0.56 / 0.76
import json, os
_st = json.load(open(os.environ["STATS"]))["planar_blocks"]      # uv boxes written by bake_prep.py (baked_uv_stats.json)
ONLY = os.environ.get("ONLY", "flute,ceiling,ceiling_low").split(",")
BOX = [tuple(_st[k]["uv_box"]) for k in ONLY if k in _st]
def load(p):
    im = bpy.data.images.load(p); W, H = im.size; a = np.empty(W * H * 4, np.float32); im.pixels.foreach_get(a); return a.reshape(H, W, 4), W, H
A, W, H = load(full); B, _, _ = load(sub)
for (x0, y0, x1, y1) in BOX:
    X0, X1, Y0, Y1 = int(x0 * K * W) - 10, int(x1 * K * W) + 10, int(y0 * K * H) - 10, int(y1 * K * H) + 10
    A[Y0:Y1, X0:X1] = B[Y0:Y1, X0:X1]; print("MERGE box", X0, X1, Y0, Y1, flush=True)
o = bpy.data.images.new("m", W, H, alpha=False, float_buffer=True); o.pixels.foreach_set(A.ravel())
sc = bpy.context.scene; ims = sc.render.image_settings; ims.file_format = "OPEN_EXR"; ims.color_depth = "32"; ims.color_mode = "RGB"; ims.exr_codec = "ZIP"
o.save_render(out, scene=sc); print("MERGE wrote", out)
