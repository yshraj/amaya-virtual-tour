"""G1 (2026-12-10) step 1 (Blender): dump every baked UV island (final atlas layout, as remap_bakeuv.py would write it) of bake_prep's output to an .npz for g1_uv_overlap.py (system python, PIL).
Usage: Blender -b baked_uv.blend --python g1_uv_dump.py -- out.npz"""
import bpy, sys, json, math, numpy as np
a = sys.argv[sys.argv.index("--") + 1:]; OUT = a[0]

LIGHT_K = 0.56 / 0.76
def final_uv(arr):
    if arr.min() > 0.99: return None
    heavy = (arr[:, 0].min() >= 0.77) and (arr[:, 0].max() <= 0.9951) and (arr[:, 1].max() <= 0.2155)
    if heavy: return (arr - np.array([0.775, 0.0])) / 0.215 * 0.43 + np.array([0.565, 0.0])
    return arr * LIGHT_K
def components(me, UVA):
    n = len(me.polygons); par = list(range(n))
    def find(x):
        while par[x] != x: par[x] = par[par[x]]; x = par[x]
        return x
    loops = {}
    for p in me.polygons:
        for li in p.loop_indices: loops[(p.index, me.loops[li].vertex_index)] = UVA[li]
    ef = {}
    for p in me.polygons:
        vs = [me.loops[li].vertex_index for li in p.loop_indices]
        for i in range(len(vs)): ef.setdefault((min(vs[i], vs[(i + 1) % len(vs)]), max(vs[i], vs[(i + 1) % len(vs)])), []).append(p.index)
    for (v0, v1), fs in ef.items():
        for i in range(len(fs)):
            for j in range(i + 1, len(fs)):
                f, g = fs[i], fs[j]
                if abs(loops[(f, v0)] - loops[(g, v0)]).max() < 1e-5 and abs(loops[(f, v1)] - loops[(g, v1)]).max() < 1e-5: par[find(f)] = find(g)
    gr = {}
    for i in range(n): gr.setdefault(find(i), []).append(i)
    return list(gr.values())
def group_of(name):
    b = name.split(".")[0]
    return "flute" if b == "flute" else "ceiling" if b in ("fceil", "fceil_k", "ens3_ceiling", "t2_ceiling") else "other"

dg = bpy.context.evaluated_depsgraph_get()
polys = []; pstart = [0]; pisl = []; names = []; grp = []; nid = 0
for o in bpy.data.objects:
    if o.type != "MESH" or "BakeUV" not in o.data.uv_layers: continue
    ev = o.evaluated_get(dg); me = ev.to_mesh()
    if "BakeUV" not in me.uv_layers or not len(me.polygons): ev.to_mesh_clear(); continue
    uvd = me.uv_layers["BakeUV"].data; arr = np.empty(len(uvd) * 2, np.float32); uvd.foreach_get("uv", arr); arr = arr.reshape(-1, 2)
    fu = final_uv(arr)
    if fu is None: ev.to_mesh_clear(); continue
    for g in components(me, arr):
        nid += 1; names.append(o.name); grp.append(group_of(o.name))
        for pi in g:
            q = fu[list(me.polygons[pi].loop_indices)]; polys.append(q); pstart.append(pstart[-1] + len(q)); pisl.append(nid)
    ev.to_mesh_clear()
np.savez_compressed(OUT, pts=np.concatenate(polys).astype(np.float32), pstart=np.array(pstart, np.int64), pisl=np.array(pisl, np.int32), names=np.array(names), grp=np.array(grp))
print("UVDUMP islands", nid, "polys", len(polys))
