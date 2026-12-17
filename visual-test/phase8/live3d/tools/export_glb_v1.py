"""Simplex baked-UV copy -> browser GLB v1 (marble albedo atlas on UV0, BakeUV on UV1 for the lightmap / AO loaded by the viewer). Works on the loaded copy only; NEVER saves the .blend.
Usage: Blender -b blend/simplex_baked_uv.blend --python export_glb.py -- OUT_DIR
Writes: OUT_DIR/simplex_v1_raw.glb, OUT_DIR/footprints.json, OUT_DIR/export_report.json
Steps: drop lights/cameras; box-project UVs (metres) on meshes without UV; flatten each material to a glTF-safe Principled
(procedural base colours -> their Principled default; marble/travertine/boucle flagged as 'needs bake'); export with modifiers applied."""
import bpy, bmesh, sys, os, json, math
from mathutils import Vector
OUT = sys.argv[sys.argv.index("--") + 1]; os.makedirs(OUT, exist_ok=True)
dg = bpy.context.evaluated_depsgraph_get()
report = dict(dropped=[], uv_generated=0, mats={})
# 1 lights / cameras are not exported (realtime lighting is rebuilt in the viewer; 63 source lights would be far over budget)
for o in list(bpy.data.objects):
    if o.type in ("LIGHT", "CAMERA"): report["dropped"].append(o.name); bpy.data.objects.remove(o, do_unlink=True)
import numpy as np
RES = 1024
srgb2lin = lambda a: np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
lin2srgb = lambda a: np.where(np.clip(a, 0, 1) <= 0.0031308, np.clip(a, 0, 1) * 12.92, 1.055 * np.clip(a, 0, 1) ** (1 / 2.4) - 0.055)
_img_cache = {}
def img_array(img):
    """linear RGB array RES x RES x 3 (Blender returns raw sRGB-encoded values for byte images: verified against PIL)"""
    if img.name in _img_cache: return _img_cache[img.name]
    c = img.copy(); c.scale(RES, RES); n = np.empty(RES * RES * 4, np.float32); c.pixels.foreach_get(n); bpy.data.images.remove(c)
    a = n.reshape(RES, RES, 4)[..., :3]
    if img.colorspace_settings.name == "sRGB" and not img.is_float: a = srgb2lin(a)
    _img_cache[img.name] = a; return a
def ident(n, key):
    return next((i for i in n.inputs if i.identifier == key), None)
def lum(a): return a[..., 0] * 0.2126 + a[..., 1] * 0.7152 + a[..., 2] * 0.0722
def const_of(sock):
    v = sock.default_value
    return np.array(list(v)[:3] if hasattr(v, "__len__") else [v] * 3, np.float32)
def factor_of(n):
    f = ident(n, "Factor_Float") or ident(n, "Fac") or n.inputs[0]
    if not f.is_linked: return float(f.default_value)
    src = f.links[0].from_node
    return 0.25 if src.type == "VALTORGB" else 0.5        # vein masks are thin; noise-driven blends average out
def blend(kind, A, B):
    if kind == "MULTIPLY": return A * B
    if kind == "OVERLAY": return np.where(A < 0.5, 2 * A * B, 1 - 2 * (1 - A) * (1 - B))
    if kind == "ADD": return A + B
    if kind == "SCREEN": return 1 - (1 - A) * (1 - B)
    return B
tile_hint = {}
def ev(sock, mat):
    """-> linear colour: a (3,) constant or a (RES,RES,3) image. Exact for image x tint mixes; documented heuristics for procedural masks."""
    if not sock.is_linked: return const_of(sock)
    n = sock.links[0].from_node
    if n.type == "TEX_IMAGE" and n.image:
        m = next((l.from_node for l in n.inputs["Vector"].links if l.from_node.type == "MAPPING"), None) if n.inputs["Vector"].is_linked else None
        while m is not None and m.inputs["Vector"].is_linked and m.inputs["Vector"].links[0].from_node.type == "MAPPING" and m.inputs["Scale"].default_value[0] == 1.0: m = m.inputs["Vector"].links[0].from_node
        if m is not None: tile_hint[mat.name] = 1.0 / max(1e-3, m.inputs["Scale"].default_value[0])
        return img_array(n.image)
    if n.type == "RGB": return np.array(n.outputs[0].default_value[:3], np.float32)
    if n.type == "TEX_BRICK": return np.array([0.95, 0.95, 0.95], np.float32)        # tile grout is not reproduced without a bake
    if n.type in ("MIX", "MIX_RGB"):
        A = ev(ident(n, "A_Color") or n.inputs[1], mat); B = ev(ident(n, "B_Color") or n.inputs[2], mat); f = factor_of(n)
        return A + (blend(getattr(n, "blend_type", "MIX"), A, B) - A) * f
    if n.type == "VALTORGB":
        src = n.inputs["Fac"].links[0].from_node if n.inputs["Fac"].is_linked else None
        t = None
        stack = [src]
        while stack and t is None:
            q = stack.pop()
            if q is None: continue
            if q.type == "TEX_IMAGE" and q.image: t = lum(img_array(q.image))
            else: stack += [i.links[0].from_node for i in q.inputs if i.is_linked]
        els = n.color_ramp.elements; pos = np.array([e.position for e in els]); cols = np.array([list(e.color)[:3] for e in els])
        if t is None: t = np.float32(0.5)
        return np.stack([np.interp(t, pos, cols[:, k]) for k in range(3)], -1).astype(np.float32)
    return np.array([0.5, 0.5, 0.5], np.float32)
def tex_of(sock):
    seen = set(); st = [sock]
    while st:
        s_ = st.pop()
        if not s_.is_linked: continue
        n = s_.links[0].from_node
        if n.type == "TEX_IMAGE" and n.image: return n
        if n.name in seen: continue
        seen.add(n.name); st += [i for i in n.inputs if i.is_linked]
    return None
ALB_PNG = os.path.abspath("bake/out/alb_graded.png" if os.path.exists("bake/out/alb_graded.png") else "bake/out/alb_4096_64.png")
alb_img = bpy.data.images.load(ALB_PNG); alb_img.colorspace_settings.name = "sRGB"; alb_img.pack()
MARBLE_M = {"floor_marble", "calacatta", "travertine"}
NEEDS_BAKE = {"boucle", "oat"}      # surface pattern (veins, weave) that a flat colour cannot carry
GLASSY = ("glass", "pane")
for m in bpy.data.materials:
    if not m.users or not m.use_nodes: continue
    nt = m.node_tree; p = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None); info = {}
    if not p:
        # no Principled (curtains: translucent + diffuse + transparent mix): make one so the exporter has something to write
        p = nt.nodes.new("ShaderNodeBsdfPrincipled"); info["synthesised"] = True
        dif = next((n for n in nt.nodes if n.type in ("BSDF_DIFFUSE", "BSDF_TRANSLUCENT")), None)
        if dif is not None: p.inputs["Base Color"].default_value = dif.inputs["Color"].default_value
        p.inputs["Roughness"].default_value = 0.9
        if "sheer" in m.name: p.inputs["Alpha"].default_value = 0.30; info["translucent"] = True
        else: p.inputs["Alpha"].default_value = 0.2
        try: m.surface_render_method = "BLENDED"
        except Exception: pass
        report["mats"][m.name] = info; continue
    bs = p.inputs["Base Color"]
    if m.name.split(".")[0] in MARBLE_M:
        for l in list(bs.links): nt.links.remove(l)
        tn = nt.nodes.new("ShaderNodeTexImage"); tn.image = alb_img; tn.interpolation = "Linear"; nt.links.new(tn.outputs["Color"], bs)
        info["albedo_atlas"] = True
    elif bs.is_linked and not (bs.links[0].from_node.type == "TEX_IMAGE"):
        res = ev(bs, m)
        for l in list(bs.links): nt.links.remove(l)
        if res.ndim == 1:
            bs.default_value = (float(res[0]), float(res[1]), float(res[2]), 1.0); info["flat_colour"] = [round(float(x), 3) for x in res]
        else:
            ni = bpy.data.images.new(m.name + "_base", RES, RES, alpha=False); ni.colorspace_settings.name = "sRGB"
            px = np.ones((RES, RES, 4), np.float32); px[..., :3] = lin2srgb(res)
            ni.pixels.foreach_set(px.ravel()); ni.update(); ni.pack()
            tn = nt.nodes.new("ShaderNodeTexImage"); tn.image = ni
            first_vec = next((q for q in nt.nodes if q.type == "TEX_IMAGE" and q.inputs["Vector"].is_linked), None)
            if first_vec is not None: nt.links.new(first_vec.inputs["Vector"].links[0].from_socket, tn.inputs["Vector"])
            nt.links.new(tn.outputs["Color"], bs); info["composited_image"] = ni.name
    for k in ("Roughness", "Metallic", "Normal"):
        sk = p.inputs[k]
        if sk.is_linked and sk.links[0].from_node.type not in ("TEX_IMAGE", "SEPARATE_COLOR", "NORMAL_MAP"):
            for l in list(sk.links): nt.links.remove(l)
    if m.name.split(".")[0] in NEEDS_BAKE: info["needs_bake"] = True
    if any(g in m.name.lower() for g in GLASSY) or p.inputs["Transmission Weight"].default_value > 0.3:
        p.inputs["Alpha"].default_value = 0.10; p.inputs["Transmission Weight"].default_value = 0.0; info["glass_as_alpha"] = True
        try: m.surface_render_method = "BLENDED"
        except Exception: pass
    info["rough"] = round(p.inputs["Roughness"].default_value, 3)
    report["mats"][m.name] = info

# 1b ceiling slab: same UV prep as bake_run.py --only slab (deterministic smart_project), so the slab pass of the lightmap lines up
import math as _m
_o = bpy.data.objects["slab"]; _me = _o.data
bpy.ops.object.select_all(action="DESELECT"); _o.select_set(True); bpy.context.view_layer.objects.active = _o
if _o.parent: bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
if "BakeUV" in _me.uv_layers: _me.uv_layers.remove(_me.uv_layers["BakeUV"])
_uv = _me.uv_layers.new(name="BakeUV"); _me.uv_layers.active = _uv
bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.smart_project(angle_limit=_m.radians(66), island_margin=0.01, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
bpy.ops.object.mode_set(mode="OBJECT")
_uv = _me.uv_layers["BakeUV"]; _d = _uv.data; _u = np.empty(len(_d) * 2, np.float32); _d.foreach_get("uv", _u); _u = _u.reshape(-1, 2); _ua = 0.0; _a3 = 0.0
for _p in _me.polygons:
    _q = _u[list(_p.loop_indices)]; _ua += abs(np.dot(_q[:, 0], np.roll(_q[:, 1], -1)) - np.dot(_q[:, 1], np.roll(_q[:, 0], -1))) / 2; _a3 += _p.area
_u = _u * _m.sqrt(_a3 / _ua) * (20.0 / 4096); _u[:, 0] -= _u[:, 0].min() - 0.02; _u[:, 1] -= _u[:, 1].min() - 0.80
_d.foreach_set("uv", _u.ravel()); print("SLAB uv extent", float(_u[:, 0].max()), float(_u[:, 1].max()))
# 2 UV layers: exactly [UV0, BakeUV]; marble -> UV0 = AlbedoUV (atlas), others -> the source UV or a metre-scale box projection
def read(o, nm):
    d = o.data.uv_layers[nm].data; a = np.empty(len(d) * 2, np.float32); d.foreach_get("uv", a); return a
def write(o, nm, a):
    L = o.data.uv_layers.new(name=nm); L.data.foreach_set("uv", a)
def box_uv(o):
    me = o.data; mw = o.matrix_world; nm = mw.to_3x3().inverted().transposed(); tile = 1.0
    for s_ in o.material_slots:
        if s_.material and s_.material.name in tile_hint: tile = tile_hint[s_.material.name]
    out = np.zeros(len(me.loops) * 2, np.float32)
    for p_ in me.polygons:
        n = nm @ p_.normal; ax = max(range(3), key=lambda i: abs(n[i]))
        for li in p_.loop_indices:
            q = mw @ me.vertices[me.loops[li].vertex_index].co
            u_, v_ = ((q.y, q.z) if ax == 0 else (q.x, q.z) if ax == 1 else (q.x, q.y))
            out[2 * li] = u_ / tile; out[2 * li + 1] = v_ / tile
    return out
TRANSP_ = ("glass", "sheer", "shade", "black_glass", "rail_glass")
HEAVY = {o.name for o in bpy.data.objects if o.type == "MESH" and len(o.data.polygons) > 2500 and o.name != "slab" and not any(s_.material and any(t in s_.material.name for t in TRANSP_) for s_ in o.material_slots)}
report["probe_lit_objects"] = sorted(HEAVY)      # heavy furniture / plants: no lightmap UV, lit at run time from probe spherical harmonics (smooth, no island seams)
for o in bpy.data.objects:
    if o.type != "MESH": continue
    names = [l.name for l in o.data.uv_layers]
    bake = read(o, "BakeUV") if "BakeUV" in names else np.full(len(o.data.loops) * 2, 0.9995, np.float32)
    if "AlbedoUV" in names: uv0 = read(o, "AlbedoUV")
    else:
        src = [n for n in names if n not in ("BakeUV", "AlbedoUV")]
        if src: uv0 = read(o, src[0])
        else: uv0 = box_uv(o); report["uv_generated"] += 1
    for n in list(names): o.data.uv_layers.remove(o.data.uv_layers[n])
    write(o, "UV0", uv0)
    if o.name not in HEAVY: write(o, "BakeUV", bake)
# 4 footprints for collision (world XY hull of each evaluated mesh's bounding box corners; oriented in the object frame)
fps = []
for o in bpy.data.objects:
    if o.type != "MESH": continue
    c = [o.matrix_world @ Vector(v) for v in o.bound_box]
    z0 = min(v.z for v in c); z1 = max(v.z for v in c)
    pts = sorted({(round(v.x, 3), round(v.y, 3)) for v in c})
    # convex hull (monotone chain)
    def cross(a, b, c_): return (b[0]-a[0])*(c_[1]-a[1]) - (b[1]-a[1])*(c_[0]-a[0])
    lo = []; 
    for q in pts:
        while len(lo) >= 2 and cross(lo[-2], lo[-1], q) <= 0: lo.pop()
        lo.append(q)
    up = []
    for q in reversed(pts):
        while len(up) >= 2 and cross(up[-2], up[-1], q) <= 0: up.pop()
        up.append(q)
    hull = lo[:-1] + up[:-1]
    fps.append(dict(name=o.name, z0=round(z0, 3), z1=round(z1, 3), hull=[list(h) for h in hull], mats=[s.material.name for s in o.material_slots if s.material]))
json.dump(fps, open(os.path.join(OUT, "footprints.json"), "w"))
# 5 export
glb = os.path.join(OUT, "simplex_v1_raw.glb")
bpy.ops.export_scene.gltf(filepath=glb, export_format="GLB", export_apply=True, export_yup=True, export_lights=False, export_cameras=False,
                          export_image_format="AUTO", export_texcoords=True, export_normals=True, export_materials="EXPORT", export_extras=False, export_draco_mesh_compression_enable=False)
report["glb_bytes"] = os.path.getsize(glb)
json.dump(report, open(os.path.join(OUT, "export_report.json"), "w"), indent=1)
print("EXPORT_DONE", report["glb_bytes"], "uv_generated", report["uv_generated"], "needs_bake", sum(1 for v in report["mats"].values() if v.get("needs_bake")))
