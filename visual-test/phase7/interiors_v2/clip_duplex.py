"""AMAYA duplex signature clips (I-5): renders the camera paths of clip_path.py as 1920x1080 PNG sequences.

  Pose and clearance check only (dry, no render, no GO needed):
    Blender -b --factory-startup --python clip_duplex.py -- --poses-only
  Benchmark (first, middle and last frame of each clip, to out/clips/_bench):
    Blender -b --factory-startup --python clip_duplex.py -- --bench --clips stair-lower-A
  Full sequences (resumable; skips frames already written with the same config):
    Blender -b --factory-startup --python clip_duplex.py -- --clips stair-lower-A,stair-lower-A-rev,...
  Renders need out/GO_CLIP_BLENDER (the duplex panorama queue owns the GPU until then); --no-go-check skips that test.

The scene is built by exec'ing home_duplex.py with --dry in this same process; its SystemExit is caught and must be 0.
Settings match the duplex panoramas (Cycles GPU, OIDN, AgX, exposure 0.3, same scene), with 64 spp and adaptive threshold 0.02
for the sequence, and a seed per frame (no frozen noise pattern). Depth of field, grain, chromatic aberration and distortion are off.
"""
import bpy, sys, os, math, json, time
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import clip_path as CP

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
def opt(k, d=None): return argv[argv.index(k) + 1] if k in argv else d

CLIP_IDS = [c for c in opt("--clips", ",".join(CP.CLIPS)).split(",") if c]
for c in CLIP_IDS:
    if c not in CP.CLIPS: raise SystemExit(f"unknown clip {c}")
SIZE = opt("--size", "1920x1080"); W, H = (int(v) for v in SIZE.lower().split("x"))
SPP = int(opt("--spp", "64")); THR = float(opt("--thr", "0.02")); EXPO = float(opt("--exposure", "0.3"))
OUT = opt("--out", os.path.join(HERE, "out", "clips"))
GO = os.path.join(HERE, "out", "GO_CLIP_BLENDER")
RANGE = opt("--frames")                     # a:b (frame indices, b exclusive)
BENCH = "--bench" in argv; POSES_ONLY = "--poses-only" in argv; NO_GO = "--no-go-check" in argv
FORCE = "--force" in argv
SEED_BASE = 1000

if not POSES_ONLY and not NO_GO and not os.path.exists(GO):
    raise SystemExit(f"no GO file ({GO}); the duplex panorama queue owns the GPU. Use --poses-only for the dry checks.")

# ------------------------------------------------------------------ the duplex scene, exactly as home_duplex.py builds it (dry)
home = os.path.join(HERE, "home_duplex.py")
saved_argv = sys.argv
sys.argv = [saved_argv[0], "--", "--dry", "--out", os.path.join(OUT, "_scene_dry"), "--mode", "day", "--exposure", str(EXPO),
            "--spp", str(SPP), "--thr", str(THR)]
g = {"__file__": home, "__name__": "home_duplex_exec"}
code = 0
try:
    exec(compile(open(home).read(), home, "exec"), g)
except SystemExit as e:
    code = e.code if isinstance(e.code, int) else (0 if e.code is None else 1)
finally:
    sys.argv = saved_argv
if code != 0:
    raise SystemExit(f"home_duplex dry self-check failed (code {code})")
print("CLIP_SCENE_OK", flush=True)

sc = bpy.context.scene
RD = g["RD"]
ND = g["ND"]
kit2 = g["kit2"]

# ------------------------------------------------------------------ camera: perspective, vertical FOV 70 (viewer default), no DOF
cd = bpy.data.cameras.new("clip_cam")
cd.type = "PERSP"; cd.sensor_fit = "VERTICAL"; cd.sensor_height = 24.0
cd.lens = 12.0 / math.tan(math.radians(CP.VFOV / 2))
cd.clip_start = 0.05; cd.clip_end = 80.0
cd.dof.use_dof = False
co = bpy.data.objects.new("clip_cam", cd)
sc.collection.objects.link(co)
sc.camera = co
co.rotation_mode = "QUATERNION"

def set_pose(p):
    co.location = (p["x"], p["y"], p["z"])
    co.rotation_quaternion = Vector(CP.look_dir(p["lon"], p["lat"])).to_track_quat("-Z", "Y")
    bpy.context.view_layer.update()

def read_pose():
    """Pose as the camera object reports it (matrix_world), in the viewer's lon/lat convention."""
    m = co.matrix_world
    f = m.to_3x3() @ Vector((0.0, 0.0, -1.0))
    loc = m.translation
    lon = math.degrees(math.atan2(-f.y, f.x)); lat = math.degrees(math.atan2(f.z, math.hypot(f.x, f.y)))
    return dict(x=loc.x, y=loc.y, z=loc.z, lon=lon, lat=lat)

def clearance(p):
    """Nearest geometry in 12 horizontal directions (eye height) and the floor distance straight down."""
    dg = bpy.context.evaluated_depsgraph_get()
    o = Vector((p["x"], p["y"], p["z"]))
    best = 9.9
    for k in range(12):
        a = math.radians(30 * k)
        ok, loc, nrm, idx, obj, mtx = sc.ray_cast(dg, o, Vector((math.cos(a), math.sin(a), 0.0)), distance=3.0)
        if ok: best = min(best, (loc - o).length)
    ok, loc, nrm, idx, obj, mtx = sc.ray_cast(dg, o, Vector((0.0, 0.0, -1.0)), distance=4.0)
    down = (loc - o).length if ok else None
    return best, down

# ------------------------------------------------------------------ render settings: the panorama settings, scaled for a sequence
kit2.render_setup(W, H, SPP, THR, EXPO)
sc.cycles.adaptive_min_samples = 16
sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = W, H, 100
sc.render.use_motion_blur = False
print("CLIP_RENDER", dict(size=[W, H], spp=SPP, thr=THR, exposure=EXPO, device=sc.cycles.device, denoiser=sc.cycles.denoiser,
                          view=sc.view_settings.view_transform, look=sc.view_settings.look), flush=True)

def leaf_boxes():
    out = []
    for o in bpy.data.objects:
        if o.name.startswith("door_leaf_open"):
            pts = [o.matrix_world @ Vector(c) for c in o.bound_box]
            mn = [min(p[i] for p in pts) for i in range(3)]; mx = [max(p[i] for p in pts) for i in range(3)]
            out.append((o.name, [round(v, 3) for v in mn], [round(v, 3) for v in mx]))
    return out

print("CLIP_DOOR_LEAVES", leaf_boxes(), flush=True)
print("CLIP_CAMERA lens_mm", round(cd.lens, 3), "sensor_fit", cd.sensor_fit, "sensor_h", cd.sensor_height, flush=True)

# ------------------------------------------------------------------ per clip: poses, checks, frames
def frame_list(N):
    if RANGE:
        a, b = (int(v) for v in RANGE.split(":"))
        return list(range(a, min(b, N)))
    if BENCH:
        return sorted({0, N // 2, N - 1})
    return list(range(N))

all_summary = []
for cid in CLIP_IDS:
    poses, meta = CP.build_clip(cid)
    N = len(poses)
    cdir = os.path.join(OUT, cid if not BENCH else os.path.join("_bench", cid))
    os.makedirs(cdir, exist_ok=True)
    json.dump(dict(meta=meta, poses=poses), open(os.path.join(cdir, "poses.json"), "w"), indent=1)
    # proof: the camera object's pose at the first and last frame against the node pose
    proof = {}
    for tag, p in (("first", poses[0]), ("last", poses[-1])):
        set_pose(p)
        got = read_pose()
        proof[tag] = dict(loc_err_m=round(math.dist((got["x"], got["y"], got["z"]), (p["x"], p["y"], p["z"])), 6),
                          lon_err_deg=round(((got["lon"] - p["lon"] + 180) % 360) - 180, 4), lat_err_deg=round(got["lat"] - p["lat"], 4),
                          cam_loc=[round(got["x"], 4), round(got["y"], 4), round(got["z"], 4)],
                          cam_lon_lat=[round(got["lon"], 3), round(got["lat"], 3)])
    # clearance over every frame: the nearest wall or rail at eye height, and the floor distance below the eye
    near = []; floor_d = []
    for p in poses:
        set_pose(p)
        b, dn = clearance(p)
        near.append(b); floor_d.append(dn)
    fl = [d for d in floor_d if d is not None]
    summary = dict(clip=cid, frames=N, T=meta["T"], length_m=meta["length_m"], peak_speed_mps=meta["peak_speed_mps"],
                   min_horizontal_clearance_m=round(min(near), 3), floor_below_eye_m=[round(min(fl), 3), round(max(fl), 3)] if fl else None,
                   proof=proof, hfov_16x9_deg=meta["hfov_16x9"])
    print("CLIP_CHECK", json.dumps(summary), flush=True)
    all_summary.append(summary)
    if POSES_ONLY:
        continue

    # manifest: a config hash over the poses and the render settings; a changed config re-renders the clip
    cfg = kit2.config_hash(open(os.path.abspath(__file__)).read(), open(os.path.join(HERE, "clip_path.py")).read(), json.dumps(poses),
                           W, H, SPP, THR, EXPO, SEED_BASE)
    man_path = os.path.join(cdir, "manifest.json")
    if os.path.exists(man_path) and json.load(open(man_path)).get("cfg") != cfg and not BENCH:
        import shutil
        print("CLIP_CONFIG_CHANGED", cid, "re-rendering its frames", flush=True)
        shutil.rmtree(os.path.join(cdir, "frames"), ignore_errors=True)
    os.makedirs(os.path.join(cdir, "frames"), exist_ok=True)
    json.dump(dict(cfg=cfg, meta=meta, settings=dict(W=W, H=H, spp=SPP, thr=THR, exposure=EXPO, seed_base=SEED_BASE)), open(man_path, "w"), indent=1)
    timing = open(os.path.join(cdir, "timing.jsonl"), "a")
    for i in frame_list(N):
        fp = os.path.join(cdir, "frames", f"{i:04d}.png")
        if os.path.exists(fp) and not FORCE and not BENCH:
            continue
        set_pose(poses[i])
        sc.cycles.seed = SEED_BASE + i
        tmp = fp[:-4] + ".part.png"
        sc.render.filepath = tmp
        t0 = time.time()
        bpy.ops.render.render(write_still=True)
        dt = time.time() - t0
        os.replace(tmp, fp)
        timing.write(json.dumps(dict(i=i, seconds=round(dt, 2))) + "\n"); timing.flush()
        print("CLIP_FRAME", cid, i, round(dt, 2), flush=True)
    timing.close()

json.dump(all_summary, open(os.path.join(OUT, "_checks_" + ("poses" if POSES_ONLY else "run") + ".json"), "w"), indent=1)
print("CLIP_DONE", flush=True)
