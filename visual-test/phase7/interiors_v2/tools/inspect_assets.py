"""List size, triangle count and material names of glTF assets (headless). Usage: Blender -b --factory-startup --python inspect_assets.py -- path1 path2 ..."""
import bpy, sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import kit2
from mathutils import Vector
paths = sys.argv[sys.argv.index("--") + 1:]
for p in paths:
    kit2.reset()
    root, size, objs = kit2.import_gltf(p, 0, 0)
    tris = sum(len(o.data.polygons) for o in objs if o.type == "MESH")
    print("INSPECT", os.path.basename(os.path.dirname(p)), "size", [round(v, 3) for v in size], "faces", tris, "meshes", sum(1 for o in objs if o.type == "MESH"))
    for m in kit2.list_materials(objs):
        mat = bpy.data.materials[m]; b = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        c = tuple(round(v, 2) for v in b.inputs["Base Color"].default_value[:3]) if b else None
        print("   MAT", m, "color", c, "linked" if b and b.inputs["Base Color"].is_linked else "flat", "rough", round(b.inputs["Roughness"].default_value, 2) if b else None)
