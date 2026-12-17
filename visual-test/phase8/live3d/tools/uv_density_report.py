"""Lightmap UV island and texel-density report (read only; never saves the .blend). 2026-12-10 (B2).
Run on the output of bake_prep.py (the scene with BakeUV). The report is made as if remap_bakeuv.py had been applied (the shipped atlas layout), at ATLAS px.
For every baked mesh it uses the EVALUATED mesh (bevel modifiers applied, as the exporter and the baker see it), finds the UV islands (faces joined where they share an
edge whose two UV corners coincide), and measures each island's bounding box in atlas texels. Also a per-face density (texels per metre) histogram, area weighted.
Usage: Blender -b OUT.blend --python uv_density_report.py -- report.json [ATLAS=4096] [prefix,prefix,... objects to list in detail]
"""
import bpy, sys, json, math, numpy as np
a = sys.argv[sys.argv.index("--") + 1:]
OUT = a[0]; ATLAS = int(a[1]) if len(a) > 1 else 4096
DETAIL = [s for s in (a[2].split(",") if len(a) > 2 else ["flute", "tv", "b1_tv", "b2_tv", "b3_tv", "hob", "oven1", "oven2", "bal_soffit", "slab_edge", "glaze_top", "pocket"]) if s]
dg = bpy.context.evaluated_depsgraph_get()
LIGHT_K = 0.56 / 0.76; HEAVY_K = 0.43 / 0.215
def final_uv(arr):
    """remap_bakeuv.py: unbaked spot untouched; heavy furniture box -> 0.43 square at (0.565, 0); everything else x0.56/0.76 (+ B2: nothing else changes)."""
    if arr.min() > 0.99: return arr, "unbaked"
    heavy = (arr[:, 0].min() >= 0.77) and (arr[:, 0].max() <= 0.9951) and (arr[:, 1].max() <= 0.2155)
    if heavy: return (arr - np.array([0.775, 0.0])) / 0.215 * 0.43 + np.array([0.565, 0.0]), "heavy"
    return arr * LIGHT_K, "light"
def islands(me, UVA):
    n = len(me.polygons); par = list(range(n))
    def find(x):
        while par[x] != x: par[x] = par[par[x]]; x = par[x]
        return x
    loops = {}                       # (face, vert) -> uv
    for p in me.polygons:
        for li in p.loop_indices: loops[(p.index, me.loops[li].vertex_index)] = UVA[li]
    edge_faces = {}
    for p in me.polygons:
        vs = [me.loops[li].vertex_index for li in p.loop_indices]
        for i in range(len(vs)):
            k = (min(vs[i], vs[(i + 1) % len(vs)]), max(vs[i], vs[(i + 1) % len(vs)])); edge_faces.setdefault(k, []).append(p.index)
    for (v0, v1), fs in edge_faces.items():
        for i in range(len(fs)):
            for j in range(i + 1, len(fs)):
                f, g = fs[i], fs[j]
                if abs(loops[(f, v0)] - loops[(g, v0)]).max() < 1e-5 and abs(loops[(f, v1)] - loops[(g, v1)]).max() < 1e-5: par[find(f)] = find(g)
    groups = {}
    for i in range(n): groups.setdefault(find(i), []).append(i)
    return list(groups.values())
rows = []; allmin = []; dens = []; densw = []
for o in bpy.data.objects:
    if o.type != "MESH" or "BakeUV" not in o.data.uv_layers: continue
    ev = o.evaluated_get(dg); me = ev.to_mesh()
    if "BakeUV" not in me.uv_layers or len(me.polygons) == 0: ev.to_mesh_clear(); continue
    uvd = me.uv_layers["BakeUV"].data; arr = np.empty(len(uvd) * 2, np.float32); uvd.foreach_get("uv", arr); arr = arr.reshape(-1, 2)
    fu, kind = final_uv(arr)
    if kind == 'heavy': rows.append(dict(name=o.name, kind=kind, polys=len(me.polygons), islands=-1)); ev.to_mesh_clear(); continue
    if kind == "unbaked": rows.append(dict(name=o.name, kind=kind, polys=len(me.polygons), islands=0)); ev.to_mesh_clear(); continue
    # bake_prep stored the unscaled mesh in object space; the evaluated mesh has object scale applied by bake_prep (scale applied), so face areas are in metres
    mw = o.matrix_world; sc3 = mw.to_scale()
    isl = islands(me, arr); mins = []; maxs = []; tex_per_m_faces = []
    for g in isl:
        li = [l for pi in g for l in me.polygons[pi].loop_indices]; q = fu[li] * ATLAS
        w, h = float(q[:, 0].max() - q[:, 0].min()), float(q[:, 1].max() - q[:, 1].min()); mins.append(min(w, h)); maxs.append(max(w, h))
    for p in me.polygons:
        li = list(p.loop_indices); q = fu[li] * ATLAS; x, y = q[:, 0], q[:, 1]
        ua = abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))) / 2; a3 = p.area * abs(sc3.x * sc3.y)   # area in object space x scale^2 (1 after bake_prep)
        if a3 > 1e-8: dens.append(math.sqrt(ua / a3)); densw.append(a3)
    mins = np.array(mins); maxs = np.array(maxs)
    rows.append(dict(name=o.name, kind=kind, polys=len(me.polygons), islands=len(isl), min_texels=[round(float(v), 2) for v in sorted(mins)[:6]],
                     under1=int((mins < 1).sum()), u1_2=int(((mins >= 1) & (mins < 2)).sum()), u2_4=int(((mins >= 2) & (mins < 4)).sum()), ge4=int((mins >= 4).sum()),
                     median_min_texels=round(float(np.median(mins)), 2), max_texels=round(float(maxs.max()), 1)))
    allmin += list(mins)
    ev.to_mesh_clear()
allmin = np.array(allmin); dens = np.array(dens); densw = np.array(densw)
bins = [0, 1, 2, 4, 8, 16, 64, 1e9]
hist = {f"{bins[i]}-{bins[i+1]}": int(((allmin >= bins[i]) & (allmin < bins[i + 1])).sum()) for i in range(len(bins) - 1)}
dbins = [0, 5, 10, 15, 20, 30, 50, 100, 200, 1e9]            # texels per metre
dh = {f"{dbins[i]}-{dbins[i+1]}": round(float(densw[(dens >= dbins[i]) & (dens < dbins[i + 1])].sum()), 2) for i in range(len(dbins) - 1)}
def group(prefix):
    r = [x for x in rows if x["name"].split(".")[0] == prefix or x["name"].startswith(prefix)]
    return dict(objects=len(r), islands=sum(x.get("islands", 0) for x in r), under1=sum(x.get("under1", 0) for x in r), u1_2=sum(x.get("u1_2", 0) for x in r), u2_4=sum(x.get("u2_4", 0) for x in r))
det = {p: group(p) for p in DETAIL}
res = dict(atlas=ATLAS, baked_objects=sum(1 for x in rows if x["kind"] != "unbaked"), unbaked=[x["name"] for x in rows if x["kind"] == "unbaked"],
           island_min_texels_hist=hist, islands_total=int(len(allmin)), islands_under_1=int((allmin < 1).sum()), islands_under_2=int((allmin < 2).sum()),
           density_texels_per_m_area_m2=dh, detail=det, objects=rows)
json.dump(res, open(OUT, "w"), indent=1)
print("UVREPORT", json.dumps(dict(hist=hist, density_area_m2=dh, detail=det)))
