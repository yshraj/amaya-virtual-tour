"""B2 (2026-12-10): footprints.json from a scene, with the same hull code as export_glb.py section 4 (no GLB export, no .blend save).
Usage: Blender -b scene.blend --python footprints_b2.py -- OUT_footprints.json"""
import bpy, sys, json
from mathutils import Vector
OUT = sys.argv[sys.argv.index("--") + 1]
for o in list(bpy.data.objects):
    if o.type in ("LIGHT", "CAMERA"): bpy.data.objects.remove(o, do_unlink=True)
fps = []
for o in bpy.data.objects:
    if o.type != "MESH": continue
    c = [o.matrix_world @ Vector(v) for v in o.bound_box]
    z0 = min(v.z for v in c); z1 = max(v.z for v in c)
    pts = sorted({(round(v.x, 3), round(v.y, 3)) for v in c})
    def cross(a, b, c_): return (b[0]-a[0])*(c_[1]-a[1]) - (b[1]-a[1])*(c_[0]-a[0])
    lo = []
    for q in pts:
        while len(lo) >= 2 and cross(lo[-2], lo[-1], q) <= 0: lo.pop()
        lo.append(q)
    up = []
    for q in reversed(pts):
        while len(up) >= 2 and cross(up[-2], up[-1], q) <= 0: up.pop()
        up.append(q)
    hull = lo[:-1] + up[:-1]
    fps.append(dict(name=o.name, z0=round(z0, 3), z1=round(z1, 3), hull=[list(h) for h in hull], mats=[s.material.name for s in o.material_slots if s.material]))
json.dump(fps, open(OUT, "w")); print("FOOTPRINTS", len(fps))
