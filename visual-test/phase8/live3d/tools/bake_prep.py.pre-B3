"""Stage A of the controlled simplex bake (no rendering): UV layers on a COPY of the scene.
  BakeUV   : every opaque mesh, one shared atlas (lightmap + AO), uniform texel density (Blender's own packer).
  AlbedoUV : marble objects only, a separate atlas (high density) for the baked marble albedo.
Loads blend/simplex_source.blend (never saved) and writes OUT.blend. Usage: Blender -b blend/simplex_source.blend --python bake_prep.py -- OUT.blend"""
import bpy, sys, os, json, math, time, numpy as np
from mathutils import Vector
out = sys.argv[sys.argv.index("--") + 1]; t0 = time.time()
MARBLE = {"floor_marble", "calacatta", "travertine"}
TRANSP = ("glass", "sheer", "shade", "rail_glass")      # B2 (2026-12-10): black_glass (TVs, hob, ovens, hood) is no longer left out: it gets a proper BakeUV island like every opaque mesh (bake_run.py has the same list)
def mat_names(o): return [s.material.name.split(".")[0] for s in o.material_slots if s.material]
meshes = [o for o in bpy.data.objects if o.type == "MESH"]
skip = [o for o in meshes if any(n in TRANSP for n in mat_names(o))]
keep = [o for o in meshes if o not in skip and not o.name.startswith("slab")]   # the 509 m2 floor slab above is never seen from inside: not baked
heavy = [o for o in keep if len(o.data.polygons) > 2500]      # chairs etc.: thousands of tiny islands, packed apart at a coarser density
# B2 (2026-12-10): two groups get a PLANAR lightmap field instead of per-face islands (their faces are 1.7..4 cm wide, under one 4.07 cm texel, so every island was a sub-texel
# stretched blob and the packer put neighbours next to each other that have nothing to do with each other: TV streaks across the slats C-05, dashed fascia C-06):
#   FLUTE : the 70 slats of the TV wall, planar projection along x onto the wall plane (u = y, v = z), a single continuous field at 4x the standard texel density (their back faces were removed in
#           home_simplex.py, so nothing overlaps); adjacent slats then share smooth lightmap samples and the TV's shadow edge is 1 cm wide instead of 4 cm
#   CEIL  : the false-ceiling boards (fceil*, ens3_ceiling, t2_ceiling), planar projection along z onto the ceiling plane (u = x, v = y), one continuous field at the standard density; the 2 cm
#           board edges (fascia) project onto the line at the edge of the underside, so they sample the lit ceiling texel beside them instead of an arbitrary neighbouring island
FLUTE = [o for o in keep if o.name.split(".")[0] == "flute"]
_CEIL_ALL = [o for o in keep if o.name.split(".")[0] in ("fceil", "fceil_k", "ens3_ceiling", "t2_ceiling")]
# G1 (2026-12-10): boards at the common false-ceiling height (z 2.85) share one planar field; boards at another height (t2_ceiling and ens3_ceiling at 2.45, fceil_k at 2.75) get a field of their own:
# t2_ceiling lies in plan under three court boards (2.5 m2 of plan overlap, 0.4 m higher, in the dark plenum), so one common field made the Toilet 2 ceiling share lightmap texels with surfaces that bake black.
# Boards at the SAME height may overlap in plan (the living slab runs 2.6 m west over the vestibule and Bedroom 1, pre-existing): they are physically coplanar, so shared texels carry identical light.
CEIL = [o for o in _CEIL_ALL if abs(min((o.matrix_world @ v.co).z for v in o.data.vertices) - 2.85) < 0.05]
CEIL_LOW = [o for o in _CEIL_ALL if o not in CEIL]
PLANAR = FLUTE + CEIL + CEIL_LOW
light = [o for o in keep if o not in heavy and o not in PLANAR]
marble = [o for o in keep if any(n in MARBLE for n in mat_names(o))]
def select(objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
# UV tools ignore parent/object scale: flatten the imported furniture hierarchy (world transform kept) and apply scale, so every mesh is in metres
select(keep); nparent = sum(1 for o in keep if o.parent is not None)
bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM"); bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
print("BAKEPREP unparented", nparent, flush=True)
for o in keep:
    me = o.data
    for nm in ("BakeUV", "AlbedoUV"):
        if nm in me.uv_layers: me.uv_layers.remove(me.uv_layers[nm])
    uv = me.uv_layers.new(name="BakeUV"); me.uv_layers.active = uv
def unwrap(objs, margin):
    select(objs); bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=margin, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode="OBJECT")
def equalise(objs, layer):
    """smart_project does not keep relative 3D scale between objects (small props came out ~100x denser): set every object to the same density
    (UV units = metres here), then let the packer scale the whole lot into 0..1 once."""
    for o in objs:
        d = o.data.uv_layers[layer].data; n = len(d); a = np.empty(n * 2, np.float32); d.foreach_get("uv", a); a = a.reshape(-1, 2)
        u2 = 0.0; a3 = 0.0
        for p_ in o.data.polygons:
            q = a[list(p_.loop_indices)]; u2 += abs(np.dot(q[:, 0], np.roll(q[:, 1], -1)) - np.dot(q[:, 1], np.roll(q[:, 0], -1))) / 2; a3 += p_.area
        if u2 > 1e-12 and a3 > 1e-9:
            c = a.mean(0); a = (a - c) * math.sqrt(a3 / u2) + c; d.foreach_set("uv", a.ravel())
def pack(objs, margin):
    select(objs); bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=False, scale=True, margin_method="SCALED", margin=margin, shape_method="CONCAVE")
    bpy.ops.object.mode_set(mode="OBJECT")
def place(objs, layer, scale, off):
    for o in objs:
        d = o.data.uv_layers[layer].data; n = len(d); a = np.empty(n * 2, np.float32); d.foreach_get("uv", a); a = a.reshape(-1, 2) * scale + np.array(off, np.float32); d.foreach_set("uv", a.ravel())
unwrap(light, 0.0016); equalise(light, "BakeUV")
# B2: the surfaces a black glass object (TV, hob, oven, hood) sits on get 3x linear texel density: the soft dark halo around them was the host's 4 cm texel blurring the contact shadow
def wbox(o):
    c = [o.matrix_world @ Vector(v) for v in o.bound_box]; return [min(v[i] for v in c) for i in range(3)], [max(v[i] for v in c) for i in range(3)]
BG = [o for o in keep if "black_glass" in mat_names(o)]
HOSTS = {}
for g in BG:
    g0, g1 = wbox(g)
    for o in light:
        if o is g or "black_glass" in mat_names(o): continue
        o0, o1 = wbox(o)
        if all(o0[i] - 0.06 <= g1[i] and o1[i] + 0.06 >= g0[i] for i in range(3)): HOSTS.setdefault(o.name, []).append(g.name)
for nm in HOSTS:
    o = bpy.data.objects[nm]; d = o.data.uv_layers["BakeUV"].data; a = np.empty(len(d) * 2, np.float32); d.foreach_get("uv", a); a = a.reshape(-1, 2); c = a.mean(0); d.foreach_set("uv", ((a - c) * 3.0 + c).ravel())
print("BAKEPREP black-glass hosts at 3x density", len(HOSTS), {k: v for k, v in list(HOSTS.items())[:12]}, flush=True)
pack(light, 0.0016); place(light, "BakeUV", 0.76, (0.0, 0.0))
unwrap(heavy, 0.0016); equalise(heavy, "BakeUV"); pack(heavy, 0.0016); place(heavy, "BakeUV", 0.215, (0.775, 0.0))
for o in meshes:                                                # objects left out of the bake still need a valid second UV set: one spot of the atlas (painted neutral after the bake)
    if o in skip or o.name.startswith("slab"):
        if "BakeUV" not in o.data.uv_layers: o.data.uv_layers.new(name="BakeUV")
        d = o.data.uv_layers["BakeUV"].data; d.foreach_set("uv", np.full(len(d) * 2, 0.9995, np.float32))
def planar(objs, ax_u, ax_v, dens, ox, oy):
    """UV = (world[ax_u] - min, world[ax_v] - min) * dens + (ox, oy), per loop, in metres x dens (dens = UV units per metre in this file's pre-remap space)."""
    pts = []
    for o in objs:
        mw = o.matrix_world; pts += [mw @ v.co for v in o.data.vertices]
    lo = (min(p[ax_u] for p in pts), min(p[ax_v] for p in pts)); hi = (max(p[ax_u] for p in pts), max(p[ax_v] for p in pts))
    for o in objs:
        me = o.data; mw = o.matrix_world; d = me.uv_layers["BakeUV"].data; a = np.empty(len(d) * 2, np.float32)
        for li, l in enumerate(me.loops):
            q = mw @ me.vertices[l.vertex_index].co; a[2 * li] = (q[ax_u] - lo[0]) * dens + ox; a[2 * li + 1] = (q[ax_v] - lo[1]) * dens + oy
        d.foreach_set("uv", a)
    return dict(objects=len(objs), extent_m=[round(hi[0] - lo[0], 3), round(hi[1] - lo[1], 3)], uv_box=[ox, oy, round(ox + (hi[0] - lo[0]) * dens, 4), round(oy + (hi[1] - lo[1]) * dens, 4)])
# the aux band y 0.78..0.99 of this (pre-remap) file is free: light is 0..0.76 square, heavy sits at y <= 0.2155, the unbaked spot at 0.9995; after remap_bakeuv (x0.737) it lands at y 0.575..0.73, clear of the slab pass (v >= 0.80)
_c_l, _a_l = 0.0, 0.0
for o in [o for o in light if o.name not in HOSTS]:      # the 3x hosts are left out so DENS is the density of everything else (the standard texel)
    d = o.data.uv_layers["BakeUV"].data; a = np.empty(len(d) * 2, np.float32); d.foreach_get("uv", a); a = a.reshape(-1, 2)
    for p_ in o.data.polygons:
        q = a[list(p_.loop_indices)]; _c_l += abs(np.dot(q[:, 0], np.roll(q[:, 1], -1)) - np.dot(q[:, 1], np.roll(q[:, 0], -1))) / 2; _a_l += p_.area
DENS = math.sqrt(_c_l / _a_l)       # UV units per metre of the standard (light) density
planar_info = {}
if CEIL: planar_info["ceiling"] = planar(CEIL, 0, 1, DENS, 0.012, 0.78)
if CEIL_LOW: planar_info["ceiling_low"] = planar(CEIL_LOW, 0, 1, DENS, 0.012, 0.915)      # G1: below the main ceiling block (y 0.78..0.91), x 0.012..0.135, y 0.915..0.968
if FLUTE: planar_info["flute"] = planar(FLUTE, 1, 2, DENS * 4.0, 0.16, 0.78)
# G1 (2026-12-10): the 12 mm brass transition strips (thr_brass) are 0.3 texel wide, so their own island would hit no lightmap texel (black or arbitrary neighbours). Each strip loop instead takes the lightmap UV of the
# floor_thr piece it lies on (affine map of that piece's top face), so the strip samples the lit floor texel beside it, like the ceiling edge faces.
_FT = [o for o in keep if o.name.split(".")[0] == "floor_thr"]; _TB = [o for o in keep if o.name.split(".")[0] == "thr_brass"]
_ftmaps = []
for o in _FT:
    me = o.data; mw = o.matrix_world; d = me.uv_layers["BakeUV"].data; rows_ = []; rhs_ = []
    top = max(me.polygons, key=lambda p_: (mw.to_3x3() @ p_.normal).z)
    for li in top.loop_indices:
        q = mw @ me.vertices[me.loops[li].vertex_index].co; rows_.append([q.x, q.y, 1.0]); rhs_.append(list(d[li].uv))
    sol = np.linalg.lstsq(np.array(rows_), np.array(rhs_), rcond=None)[0]
    xs_ = [r[0] for r in rows_]; ys_ = [r[1] for r in rows_]
    _ftmaps.append((min(xs_), min(ys_), max(xs_), max(ys_), sol, o.name))
_tb_info = []
for o in _TB:
    me = o.data; mw = o.matrix_world; d = me.uv_layers["BakeUV"].data; a = np.empty(len(d) * 2, np.float32)
    for li, l in enumerate(me.loops):
        q = mw @ me.vertices[l.vertex_index].co
        hit = [m_ for m_ in _ftmaps if m_[0] - 0.002 <= q.x <= m_[2] + 0.002 and m_[1] - 0.002 <= q.y <= m_[3] + 0.002]
        m_ = hit[0] if hit else min(_ftmaps, key=lambda m2: max(m2[0] - q.x, 0, q.x - m2[2]) ** 2 + max(m2[1] - q.y, 0, q.y - m2[3]) ** 2)
        u_ = np.array([q.x, q.y, 1.0]) @ m_[4]; a[2 * li], a[2 * li + 1] = u_[0], u_[1]
    d.foreach_set("uv", a); _tb_info.append(o.name)
print("BAKEPREP thr_brass strips follow the floor_thr UV", _tb_info, flush=True)
print("BAKEPREP planar blocks", json.dumps(planar_info), "DENS uv/m", round(DENS, 5), "= px/m final 4096", round(DENS * 4096 * 0.56 / 0.76, 1), flush=True)
print("BAKEPREP BakeUV done", round(time.time() - t0, 1), "s  light", len(light), "heavy", len(heavy), flush=True)
for o in marble:
    uv = o.data.uv_layers.new(name="AlbedoUV"); o.data.uv_layers.active = uv
unwrap(marble, 0.0012); equalise(marble, "AlbedoUV"); pack(marble, 0.0012); print("BAKEPREP AlbedoUV done", round(time.time() - t0, 1), "s", flush=True)
for o in marble: o.data.uv_layers.active = o.data.uv_layers["BakeUV"]
# stats
def cov(objs, layer):
    tot = 0.0; a3 = 0.0
    for o in objs:
        d = o.data.uv_layers[layer].data; n = len(d); a = np.empty(n * 2, np.float32); d.foreach_get("uv", a); a = a.reshape(-1, 2)
        for p_ in o.data.polygons:
            q = a[list(p_.loop_indices)]; x, y = q[:, 0], q[:, 1]; tot += float(abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))) / 2); a3 += float(p_.area)
    return tot, a3
cb, ab = cov(light, "BakeUV"); ch, ah = cov(heavy, "BakeUV"); cm, am = cov(marble, "AlbedoUV")
res = dict(planar_blocks=planar_info, black_glass_hosts_3x=HOSTS, objects=len(keep), not_baked=[o.name for o in meshes if o.name.startswith("slab")], skipped=[o.name for o in skip], marble_objects=len(marble),
           bake_uv_light=dict(objects=len(light), coverage=round(cb, 3), area_m2=round(ab, 1), px_per_m_2048=round(math.sqrt(cb / ab) * 2048, 1), px_per_m_4096=round(math.sqrt(cb / ab) * 4096, 1)),
           bake_uv_heavy=dict(objects=len(heavy), coverage=round(ch, 4), area_m2=round(ah, 1), px_per_m_4096=round(math.sqrt(ch / ah) * 4096, 1)),
           albedo_uv=dict(coverage=round(cm, 3), area_m2=round(am, 1), px_per_m_4096=round(math.sqrt(cm / am) * 4096, 1)))
json.dump(res, open(out.replace(".blend", "_stats.json"), "w"), indent=1); print("BAKEPREP", json.dumps(res), flush=True)
bpy.ops.wm.save_as_mainfile(filepath=out); print("BAKEPREP saved", round(time.time() - t0, 1), "s")
