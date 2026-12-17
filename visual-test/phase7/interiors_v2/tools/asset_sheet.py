"""Render a small 3/4 view of each candidate glTF on a neutral floor, to choose furniture before it goes into the scene.
Usage: Blender -b --factory-startup --python asset_sheet.py -- OUTDIR name=path[:fit_axis:metres] ...
Prints V2_GLTF size and the material list. Fast (EEVEE-like settings via Cycles 24 spp)."""
import bpy, sys, os, math
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import kit2
from kit2 import *

args = sys.argv[sys.argv.index("--") + 1:]
OUT = args[0]; os.makedirs(OUT, exist_ok=True)
for spec in args[1:]:
    name, rest = spec.split("=", 1)
    parts = rest.split(":")
    path = parts[0]; fit = (parts[1], float(parts[2])) if len(parts) >= 3 else None
    kit2.reset()
    sc = bpy.context.scene
    floor = box("floor", mat_flat("fl", (0.55, 0.53, 0.5), 0.6), -3, -3, -0.02, 3, 3, 0.0, bevel=0)
    root, size, objs = import_gltf(path, 0, 0, 0.0, fit=fit, tag=name)
    print("ASSET", name, "size", [round(v, 3) for v in size], "meshes", sum(1 for o in objs if o.type == "MESH"),
          "faces", sum(len(o.data.polygons) for o in objs if o.type == "MESH"), "mats", list_materials(objs), flush=True)
    world(sun_elev=45, sun_az=200, sky_strength=1.0, env=None, sun_energy=3.0)
    d = max(size) * 1.9 + 0.6
    cam = camera("c", (d * 0.8, -d * 0.9, size.z * 0.6 + 0.4), (0, 0, size.z * 0.4), 35)
    sc.camera = cam
    render_setup(900, 700, 24, 0.03, 0.0)
    sc.render.filepath = os.path.join(OUT, f"asset_{name}.png")
    bpy.ops.render.render(write_still=True)
    print("ASSET_RENDER", name, flush=True)
print("ASSET_DONE", flush=True)
