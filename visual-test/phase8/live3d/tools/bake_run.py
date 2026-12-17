"""Stage B: Cycles bakes on the unwrapped COPY (blend/simplex_baked_uv.blend). Never saves a .blend. One job per run.
  LM  : diffuse lighting (direct + indirect, no albedo) on BakeUV  -> float EXR
  AO  : ambient occlusion on BakeUV                                 -> 8-bit PNG
  ALB : marble albedo (colour only) on AlbedoUV                     -> 8-bit PNG (sRGB)
Usage: Blender -b blend/simplex_baked_uv.blend --python bake_run.py -- JOB SIZE SPP OUTDIR [--tag x]"""
import bpy, sys, os, time, json
a = sys.argv[sys.argv.index("--") + 1:]; JOB, SIZE, SPP, OUT = a[0], int(a[1]), int(a[2]), a[3]
TAG = a[a.index("--tag") + 1] if "--tag" in a else ""
os.makedirs(OUT, exist_ok=True); sc = bpy.context.scene
MARBLE = {"floor_marble", "calacatta", "travertine"}
TRANSP = ("glass", "sheer", "shade", "rail_glass")      # B2 (2026-12-10): same list as bake_prep.py (black_glass is baked now)
def mn(o): return [s.material.name.split(".")[0] for s in o.material_slots if s.material]
meshes = [o for o in bpy.data.objects if o.type == "MESH"]
baked = [o for o in meshes if not any(n in TRANSP for n in mn(o)) and not o.name.startswith("slab")]
marble = [o for o in baked if any(n in MARBLE for n in mn(o))]
objs, layer = (marble, "AlbedoUV") if JOB == "ALB" else (baked, "BakeUV")
if "--prefix" in a:        # B3 (2026-12-10): bake only objects whose base name is in the list (planar-field check at higher spp); the rest of the scene still lights them
    _pf = a[a.index("--prefix") + 1].split(","); objs = [o for o in objs if o.name.split(".")[0] in _pf]
if "--only" in a:        # extra pass for one object left out of the first bake (the ceiling slab): own UV island(s) in the free band of the atlas, then bake just it
    import math, numpy as np
    nm_ = a[a.index("--only") + 1]; o_ = bpy.data.objects[nm_]; objs = [o_]; me = o_.data
    print("ONLY", nm_, "scale", tuple(o_.scale), "parent", o_.parent.name if o_.parent else None, "polys", len(me.polygons), flush=True)
    bpy.ops.object.select_all(action="DESELECT"); o_.select_set(True); bpy.context.view_layer.objects.active = o_
    if o_.parent: bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if "BakeUV" in me.uv_layers: me.uv_layers.remove(me.uv_layers["BakeUV"])
    uv = me.uv_layers.new(name="BakeUV"); me.uv_layers.active = uv
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.01, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    uv = me.uv_layers["BakeUV"]                # B3 (2026-12-10): Blender 5.2 crashes on a layer reference held across the edit-mode round trip; fetch it again
    d = uv.data; n = len(d); u = np.empty(n * 2, np.float32); d.foreach_get("uv", u); u = u.reshape(-1, 2)
    ua = 0.0; a3 = 0.0
    for p_ in me.polygons:
        q = u[list(p_.loop_indices)]; ua += abs(np.dot(q[:, 0], np.roll(q[:, 1], -1)) - np.dot(q[:, 1], np.roll(q[:, 0], -1))) / 2; a3 += p_.area
    k = math.sqrt(a3 / ua); u = u * k                                  # UV units = metres
    PX = 20.0 / SIZE; u = u * PX; u[:, 0] -= u[:, 0].min() - 0.02; u[:, 1] -= u[:, 1].min() - 0.80
    print("ONLY uv extent", float(u[:, 0].max()), float(u[:, 1].max()), "px/m", 20, flush=True)
    d.foreach_set("uv", u.ravel()); TAG = TAG or "_" + nm_
TAGSET = True
# ---- Cycles: same light transport as the approved stills (kit.render_setup), no denoise (the bake is filtered afterwards), GPU Metal
sc.render.engine = "CYCLES"; prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "METAL"; prefs.get_devices()
for d in prefs.devices: d.use = (d.type == "METAL")
sc.cycles.device = "GPU"; c = sc.cycles; c.samples = SPP; c.use_adaptive_sampling = False; c.use_denoising = False
c.max_bounces = 16; c.diffuse_bounces = 6; c.glossy_bounces = 6; c.transmission_bounces = 12; c.transparent_max_bounces = 48
c.sample_clamp_indirect = 6.0; c.blur_glossy = 0.6; c.caustics_reflective = False; c.caustics_refractive = False
b = sc.render.bake; b.target = "IMAGE_TEXTURES"; b.use_clear = True; b.margin = 8 if SIZE >= 4096 else 5; b.margin_type = "EXTEND"; b.use_selected_to_active = False
if JOB == "LM": btype = "DIFFUSE"; b.use_pass_direct = True; b.use_pass_indirect = True; b.use_pass_color = False
elif JOB == "ALB": btype = "DIFFUSE"; b.use_pass_direct = False; b.use_pass_indirect = False; b.use_pass_color = True
else: btype = "AO"; sc.world.light_settings.distance = 0.9
img = bpy.data.images.new("bake_" + JOB, SIZE, SIZE, alpha=False, float_buffer=(JOB == "LM"))
img.colorspace_settings.name = "sRGB" if JOB == "ALB" else "Non-Color"
mats = {s.material for o in objs for s in o.material_slots if s.material}
for m in mats:                                            # one active image node per material = the bake target
    nt = m.node_tree; n = nt.nodes.new("ShaderNodeTexImage"); n.name = "BAKE_TARGET"; n.image = img; nt.nodes.active = n; n.select = True
bpy.ops.object.select_all(action="DESELECT")
for o in objs:
    o.select_set(True); o.data.uv_layers.active = o.data.uv_layers[layer]
bpy.context.view_layer.objects.active = objs[0]
print(f"BAKE job {JOB} size {SIZE} spp {SPP} objects {len(objs)} materials {len(mats)} gpu {sc.cycles.device}", flush=True)
t0 = time.time(); bpy.ops.object.bake(type=btype); dt = time.time() - t0
print("BAKE compute", round(dt, 1), "s", flush=True)
name = f"{JOB.lower()}_{SIZE}_{SPP}{TAG}"
ims = sc.render.image_settings
if JOB == "LM":
    ims.file_format = "OPEN_EXR"; ims.color_depth = "32"; ims.exr_codec = "ZIP"; ims.color_mode = "RGB"
    fp = os.path.join(OUT, name + ".exr")
else:
    ims.file_format = "PNG"; ims.color_depth = "8"; ims.color_mode = "RGB"
    fp = os.path.join(OUT, name + ".png")
img.save_render(fp, scene=sc)
img.filepath_raw = fp
json.dump(dict(job=JOB, size=SIZE, spp=SPP, objects=len(objs), seconds=round(dt, 1), file=img.filepath_raw), open(os.path.join(OUT, name + ".json"), "w"))
print("BAKE done", name, round(dt, 1), "s", flush=True)
