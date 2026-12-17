"""B2: dump per-face lightmap UV data (final atlas texels, as remap_bakeuv.py would leave them) for the slat wall, the ceiling boards and the black glass hosts, for plotting with PIL (no render).
Usage: Blender -b baked_uv.blend --python uv_maps_b2.py -- OUT.json"""
import bpy, sys, json, numpy as np
OUT = sys.argv[sys.argv.index("--") + 1]; ATLAS = 4096; dg = bpy.context.evaluated_depsgraph_get()
GROUPS = {"flute": ("flute",), "ceiling": ("fceil", "fceil_k", "ens3_ceiling", "t2_ceiling"), "tv_wall_other": ("wall",)}
def final(a):
    if a.min() > 0.99: return a
    heavy = (a[:, 0].min() >= 0.77) and (a[:, 0].max() <= 0.9951) and (a[:, 1].max() <= 0.2155)
    return ((a - np.array([0.775, 0.0])) / 0.215 * 0.43 + np.array([0.565, 0.0])) if heavy else a * (0.56 / 0.76)
out = dict(faces=[], atlas_tris=[])
for o in bpy.data.objects:
    if o.type != "MESH" or "BakeUV" not in o.data.uv_layers: continue
    base = o.name.split(".")[0]; grp = next((g for g, names in GROUPS.items() if base in names and g != "tv_wall_other"), None)
    ev = o.evaluated_get(dg); me = ev.to_mesh(); d = me.uv_layers["BakeUV"].data; a = np.empty(len(d) * 2, np.float32); d.foreach_get("uv", a); a = final(a.reshape(-1, 2))
    mw = o.matrix_world
    for p in me.polygons:
        li = list(p.loop_indices); q = a[li] * ATLAS; x, y = q[:, 0], q[:, 1]
        ua = abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))) / 2
        if grp:
            vs = [mw @ me.vertices[me.loops[l].vertex_index].co for l in li]; n = mw.to_3x3() @ p.normal
            out["faces"].append(dict(g=grp, o=o.name, n=[round(n.x, 2), round(n.y, 2), round(n.z, 2)], v=[[round(v.x, 4), round(v.y, 4), round(v.z, 4)] for v in vs], area=p.area, uva=float(ua)))
        if grp in ("flute", "ceiling") or base in ("k_top", "hob", "tv", "k_splash", "wall"):
            out["atlas_tris"].append(dict(g=grp or base, uv=[[round(float(u), 5), round(float(v), 5)] for (u, v) in a[li]]))
    ev.to_mesh_clear()
json.dump(out, open(OUT, "w")); print("UVMAPS", len(out["faces"]), len(out["atlas_tris"]))
