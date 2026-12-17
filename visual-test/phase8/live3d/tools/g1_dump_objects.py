"""G1: object / material / mesh-health table of a scene. Blender -b scene.blend --python g1_dump_objects.py -- out.json
Per mesh object: base name, collection, material names, evaluated vertex/face count, world bbox (rounded 1 mm), non-manifold edge count, boundary edge count, loose verts,
faces whose normal points toward the object's centroid (flipped test, only meaningful for closed convex-ish solids: reported as 'inward_frac')."""
import bpy, bmesh, sys, json
from mathutils import Vector
OUT = sys.argv[sys.argv.index("--") + 1]
dg = bpy.context.evaluated_depsgraph_get(); rows = []
for o in bpy.data.objects:
    if o.type != "MESH": continue
    ob = o.evaluated_get(dg); me = ob.to_mesh(); bm = bmesh.new(); bm.from_mesh(me); bm.transform(o.matrix_world)
    bm.faces.ensure_lookup_table(); bm.normal_update()
    nm = sum(1 for e in bm.edges if not e.is_manifold and len(e.link_faces) > 2); bd = sum(1 for e in bm.edges if len(e.link_faces) == 1); lv = sum(1 for v in bm.verts if not v.link_edges)
    cen = sum((v.co for v in bm.verts), Vector()) / max(1, len(bm.verts))
    inw = sum(1 for f in bm.faces if (f.calc_center_median() - cen).dot(f.normal) < -1e-6)
    tot = len(bm.faces); 
    c = [o.matrix_world @ Vector(v) for v in o.bound_box]
    rows.append(dict(name=o.name, base=o.name.split(".")[0], mats=[s.material.name if s.material else None for s in o.material_slots], verts=len(bm.verts), faces=tot,
                     bbox=[round(min(p[i] for p in c), 3) for i in range(3)] + [round(max(p[i] for p in c), 3) for i in range(3)], nonmanifold=nm, boundary=bd, loose=lv,
                     inward_frac=round(inw / tot, 3) if tot else 0, uvs=[u.name for u in me.uv_layers], hide=o.hide_render))
    bm.free(); ob.to_mesh_clear()
json.dump(rows, open(OUT, "w")); print("DUMPED", len(rows))
