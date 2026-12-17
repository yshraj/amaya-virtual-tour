"""B3 experiment (2026-12-10): give the faces of the TV-wall backing plaster that sit behind the slats a near-black material (a dark felt/shadow backing), because the 4 mm gaps between the slats can not be carried by a 1 cm lightmap texel.
Run BEFORE export_glb_v1.py in the same Blender process:  Blender -b baked_uv2.blend --python b3_slat_backing.py --python export_glb_v1.py -- OUT_DIR   (changes the loaded copy only, never saved)"""
import bpy
o = bpy.data.objects["wall"]; me = o.data
m = bpy.data.materials.get("slat_back") or bpy.data.materials.new("slat_back"); m.use_nodes = True
p = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"); p.inputs["Base Color"].default_value = (0.02, 0.016, 0.012, 1); p.inputs["Roughness"].default_value = 0.9
import bmesh
bm = bmesh.new(); bm.from_mesh(me)
for yy in (0.2015, 2.2985):          # split the big east face at the slat ends (slats span y 0.202..2.298) so only the part behind the slats changes
    g = bm.verts[:] + bm.edges[:] + bm.faces[:]
    bmesh.ops.bisect_plane(bm, geom=g, dist=1e-5, plane_co=(0, yy, 0), plane_no=(0, 1, 0))
bm.to_mesh(me); bm.free(); me.update()
me.materials.append(m); idx = len(me.materials) - 1; n = 0
for poly in me.polygons:
    c = o.matrix_world @ poly.center; nm = (o.matrix_world.to_3x3() @ poly.normal).normalized()
    if nm.x > 0.9 and abs(c.x) < 0.01 and 0.2 < c.y < 2.3: poly.material_index = idx; n += 1
print("SLATBACK faces", n, flush=True)
