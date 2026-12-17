"""Read-only audit of the simplex source scene (no render, no save). Usage: Blender -b FILE.blend --python audit_scene.py -- OUT.json"""
import bpy, sys, json, re, collections
from mathutils import Vector
out = sys.argv[sys.argv.index("--") + 1]
dg = bpy.context.evaluated_depsgraph_get()
def kind(m):
    if not m: return "none"
    if not m.use_nodes: return "flat"
    nt = m.node_tree; types = {n.type for n in nt.nodes}
    img = any(n.type == "TEX_IMAGE" for n in nt.nodes)
    proc = types & {"TEX_NOISE", "TEX_VORONOI", "TEX_MUSGRAVE", "TEX_WAVE", "TEX_GRADIENT", "TEX_MAGIC", "TEX_CHECKER", "TEX_BRICK", "VALTORGB", "BUMP", "TEX_WHITE_NOISE"} - set()
    emit = any(n.type == "EMISSION" or (n.type == "BSDF_PRINCIPLED" and (n.inputs["Emission Strength"].default_value > 0 and (n.inputs["Emission Color"].is_linked or sum(n.inputs["Emission Color"].default_value[:3]) > 0))) for n in nt.nodes)
    return ("image" if img else "") + ("+proc" if proc and img else ("proc" if proc else "")) + ("+emit" if emit else "") or "principled-flat"
objs = []
tri_total = 0
for o in bpy.data.objects:
    d = dict(name=o.name, type=o.type, hide_render=o.hide_render, hide_viewport=o.hide_viewport, collection=[c.name for c in o.users_collection], mods=[m.type for m in getattr(o, "modifiers", [])])
    if o.type == "MESH":
        me = o.data
        tris = sum(len(p.vertices) - 2 for p in me.polygons)
        bb = [o.matrix_world @ Vector(c) for c in o.bound_box]
        mn = [min(v[i] for v in bb) for i in range(3)]; mx = [max(v[i] for v in bb) for i in range(3)]
        d.update(tris=tris, verts=len(me.vertices), mesh=me.name, users=me.users, mats=[(s.material.name if s.material else None) for s in o.material_slots], bbox=[[round(x, 3) for x in mn], [round(x, 3) for x in mx]], uv=len(me.uv_layers))
        tri_total += tris
    elif o.type == "LIGHT":
        l = o.data; d.update(light=l.type, energy=l.energy, vis_cam=o.visible_camera)
    objs.append(d)
mats = {}
for m in bpy.data.materials:
    if m.users == 0: continue
    k = kind(m)
    imgs = sorted({n.image.name for n in m.node_tree.nodes if n.type == "TEX_IMAGE" and n.image}) if m.use_nodes else []
    mats[m.name] = dict(kind=k, users=m.users, images=imgs, nodes=len(m.node_tree.nodes) if m.use_nodes else 0)
imgs = [dict(name=i.name, size=list(i.size), packed=bool(i.packed_file), path=i.filepath, colorspace=i.colorspace_settings.name) for i in bpy.data.images if i.users and i.name not in ("Render Result", "Viewer Node")]
pre = collections.Counter(re.sub(r"[._]?\d+$", "", re.split(r"[._]", o["name"])[0]) for o in objs if o["type"] == "MESH")
meshes = [o for o in objs if o["type"] == "MESH"]
res = dict(
    blender=bpy.app.version_string, scene=bpy.context.scene.name, unit=bpy.context.scene.unit_settings.system, scale=bpy.context.scene.unit_settings.scale_length,
    objects=len(objs), meshes=len(meshes), lights=sum(1 for o in objs if o["type"] == "LIGHT"), cameras=sum(1 for o in objs if o["type"] == "CAMERA"), empties=sum(1 for o in objs if o["type"] == "EMPTY"),
    tris_base=tri_total, hidden_render=sum(1 for o in objs if o["hide_render"]), hidden_viewport=sum(1 for o in objs if o["hide_viewport"]),
    with_modifiers=[o["name"] for o in objs if o["mods"]][:40], n_with_modifiers=sum(1 for o in objs if o["mods"]),
    shared_mesh_instances=sum(1 for o in meshes if o["users"] > 1), unique_meshes=len({o["mesh"] for o in meshes}),
    no_uv=[o["name"] for o in meshes if o["uv"] == 0][:50], n_no_uv=sum(1 for o in meshes if o["uv"] == 0),
    materials=mats, mat_kinds=dict(collections.Counter(v["kind"] for v in mats.values())), images=imgs,
    light_types=dict(collections.Counter(o["light"] for o in objs if o["type"] == "LIGHT")), light_energy_total=round(sum(o["energy"] for o in objs if o["type"] == "LIGHT"), 1),
    collections={c.name: len(c.objects) for c in bpy.data.collections},
    name_prefix_counts=dict(pre.most_common(60)), objs=objs,
    world=[n.type for n in bpy.context.scene.world.node_tree.nodes] if bpy.context.scene.world and bpy.context.scene.world.use_nodes else None,
)
if meshes:
    res["scene_bbox"] = [[round(min(o["bbox"][0][i] for o in meshes), 2) for i in range(3)], [round(max(o["bbox"][1][i] for o in meshes), 2) for i in range(3)]]
json.dump(res, open(out, "w"), indent=1)
print("AUDIT_DONE", out)
