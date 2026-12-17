"""Repack BakeUV on a copy: architecture/light objects scaled by 0.56/0.76 (still at the origin), heavy furniture (the 0.775..0.99 x 0..0.215 box) rescaled into a 0.43 square at (0.565, 0): ~4x the texels for furniture.
Usage: Blender -b blend/simplex_baked_uv.blend --python remap_bakeuv.py -- OUT.blend"""
import bpy, sys, numpy as np, json
out = sys.argv[sys.argv.index("--") + 1]
rep = dict(light=0, heavy=0, other=0, bad=[])
lo = np.array([9, 9], np.float32); hi = np.array([-9, -9], np.float32); hlo = lo.copy(); hhi = hi.copy()
for o in bpy.data.objects:
    if o.type != "MESH" or "BakeUV" not in o.data.uv_layers: continue
    d = o.data.uv_layers["BakeUV"].data; a = np.empty(len(d) * 2, np.float32); d.foreach_get("uv", a); a = a.reshape(-1, 2)
    if len(a) == 0: continue
    if a.min() > 0.99:  rep["other"] += 1; continue                        # unbaked spot
    heavy = (a[:, 0].min() >= 0.77) and (a[:, 0].max() <= 0.9951) and (a[:, 1].max() <= 0.2155)
    if heavy:
        b = (a - np.array([0.775, 0.0], np.float32)) / 0.215; b = b * 0.43 + np.array([0.565, 0.0], np.float32); rep["heavy"] += 1; hlo = np.minimum(hlo, b.min(0)); hhi = np.maximum(hhi, b.max(0))
    else:
        b = a * (0.56 / 0.76); rep["light"] += 1; lo = np.minimum(lo, b.min(0)); hi = np.maximum(hi, b.max(0))
        if (b.max() > 0.5601 and a[:, 1].min() < 0.77) or b.min() < -1e-4: rep["bad"].append(o.name)      # B2 (2026-12-10): the planar blocks (slat wall, ceiling) sit in the aux band y 0.78..0.99 of bake_prep.py, remapped x0.737 like the rest
    d.foreach_set("uv", b.ravel())
rep["light_box"] = [lo.tolist(), hi.tolist()]; rep["heavy_box"] = [hlo.tolist(), hhi.tolist()]
print("REMAP", json.dumps(rep)[:900], flush=True)
bpy.ops.wm.save_as_mainfile(filepath=out)
