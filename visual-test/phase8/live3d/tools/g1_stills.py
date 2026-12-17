"""G1 (2026-12-10) inspection stills. Blender -b scene.blend --python g1_stills.py -- views.json OUTDIR [spp] [engine]
views.json: list of {name, loc:[x,y,z], target:[x,y,z], closed:[door names] (optional), hide:[object-name prefixes] (optional), vfov (default 68)}
Plan frame (x east, y north, z up). Doors in the scene are baked OPEN; 'closed' rotates the named leaves back about their hinge."""
import bpy, sys, json, math, os
from mathutils import Vector, Matrix
a = sys.argv[sys.argv.index("--") + 1:]
views = json.load(open(a[0])); OUT = a[1]; SPP = int(a[2]) if len(a) > 2 else 24; ENGINE = a[3] if len(a) > 3 else "CYCLES"
HINGE = {"door_entry": ((-2.70, 4.88), 90.0), "door_bed2": ((-2.70, 3.58), -90.0), "door_bed1": ((-0.3725, 2.455), None), "door_toilet2": ((-6.60, 3.705), None)}
sc = bpy.context.scene
sc.render.engine = ENGINE
sc.render.resolution_x = 1280; sc.render.resolution_y = 720; sc.render.resolution_percentage = 100
if ENGINE == "CYCLES":
    sc.cycles.samples = SPP; sc.cycles.use_denoising = True
    try:
        pr = bpy.context.preferences.addons["cycles"].preferences; pr.compute_device_type = "METAL"; pr.get_devices()
        for d in pr.devices: d.use = True
        sc.cycles.device = "GPU"
    except Exception as e: print("gpu n/a", e)
cam_d = bpy.data.cameras.new("g1cam"); cam = bpy.data.objects.new("g1cam", cam_d); sc.collection.objects.link(cam); sc.camera = cam
cam_d.sensor_fit = "VERTICAL"; cam_d.sensor_height = 24.0; cam_d.clip_start = 0.03; cam_d.clip_end = 200
os.makedirs(OUT, exist_ok=True)
def rot_about(o, hx, hy, deg):
    T = Matrix.Translation((hx, hy, 0)); R = Matrix.Rotation(math.radians(deg), 4, "Z")
    o.matrix_world = T @ R @ T.inverted() @ o.matrix_world
for v in views:
    saved = {}
    for nm in v.get("closed", []):
        (h, ang) = HINGE[nm]
        for o in bpy.data.objects:
            if o.name.split(".")[0] == nm:
                saved[o.name] = o.matrix_world.copy(); rot_about(o, h[0], h[1], -(ang if ang is not None else v["closed_angle"][nm]))
    for o in bpy.data.objects:
        if any(o.name.startswith(p) for p in v.get("hide", [])): o.hide_render = True; saved.setdefault(("hide", o.name), None)
    lamp = None
    if v.get("lamp", 250.0):
        ld = bpy.data.lights.new("g1lamp", "POINT"); ld.energy = v.get("lamp", 250.0); ld.shadow_soft_size = 0.3; lamp = bpy.data.objects.new("g1lamp", ld); sc.collection.objects.link(lamp)
        lamp.location = Vector(v["loc"]) + Vector((0, 0, 0.5)) + (Vector(v["target"]) - Vector(v["loc"])).normalized() * -0.2
    if v.get("cutz"):
        for o in bpy.data.objects:
            if o.type == "MESH" and min((o.matrix_world @ Vector(c)).z for c in o.bound_box) >= v["cutz"] - 0.01 and not o.hide_render: o.hide_render = True; saved.setdefault(("hide", o.name), None)
    if v.get("ortho"):
        cam_d.type = "ORTHO"; cam_d.ortho_scale = v["ortho"]
    else: cam_d.type = "PERSP"
    cam_d.lens = 12.0 / math.tan(math.radians(v.get("vfov", 68.0)) / 2)
    cam.location = Vector(v["loc"]); cam.rotation_euler = (Vector(v["target"]) - cam.location).to_track_quat("-Z", "Y").to_euler()
    sc.render.filepath = os.path.join(OUT, v["name"] + ".png")
    bpy.ops.render.render(write_still=True); print("G1_RENDERED", v["name"], flush=True)
    if lamp: bpy.data.objects.remove(lamp)
    for k, m in saved.items():
        if isinstance(k, tuple): bpy.data.objects[k[1]].hide_render = False
        else: bpy.data.objects[k].matrix_world = m
