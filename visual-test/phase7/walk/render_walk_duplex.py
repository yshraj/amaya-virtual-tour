"""DUPLEX walk segments: renders the pose files of paths_walkturn_duplex.py with the duplex scene builder (home_duplex.py, --dry build).
Mirrors visual-test/phase7/interiors_v2/clip_duplex.py and render_walk.py (same scene, camera lens for VFOV 70, kit2.render_setup, seed per frame,
depth of field / grain / CA / distortion off). Read-only with respect to the scene; writes frames under out/ only.

  Blender -b --factory-startup --python render_walk_duplex.py -- --seg D9-D10 --bench --spp 20 --thr 0.02 --exposure 0.3 --out DIR
  --moving-only is REFUSED (2026-12-02): every frame of the segment is rendered, holds included, so the clip has the
  same frame count as the walk's pose table (the scrub contract in web/src/lib/walk/journey.ts).
  Full segment: --seg D9-D10 (add --frames a:b to render a range; resumable: existing frames are kept)
Frames are written to <out>/<seg>/frames/NNNN.png, timings to <out>/<seg>/timing.jsonl.
Gate: the caller holds docs/amaya-exec-p7/locks/GPU_LOCK and checks that no PLAYWRIGHT_ACTIVE_* exists (see README).
"""
import bpy, sys, os, math, json, time
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
SCENE_DIR = os.path.abspath(os.path.join(HERE, "..", "interiors_v2"))
sys.path.insert(0, SCENE_DIR)
VFOV = 70.0

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
def opt(k, d=None): return argv[argv.index(k) + 1] if k in argv else d
SEG = opt("--seg", "D0-D1")
SIZE = opt("--size", "1920x1080"); W, H = (int(v) for v in SIZE.lower().split("x"))
SPP = int(opt("--spp", "20")); THR = float(opt("--thr", "0.02")); EXPO = float(opt("--exposure", "0.3"))
OUT = opt("--out", os.path.join(HERE, "out", "duplex_walk"))
RANGE = opt("--frames"); BENCH = "--bench" in argv; NO_DENOISE = "--no-denoise" in argv
POSES = os.path.join(HERE, "out", "duplex", f"poses_{SEG}.json")
SEED_BASE = 1000

# ---- build the duplex scene in this process (its --dry exit is the scene-ready signal, as in clip_duplex.py)
home = os.path.join(SCENE_DIR, "home_duplex.py")
saved = sys.argv
sys.argv = [saved[0], "--", "--dry", "--size", str(W), "--spp", str(SPP), "--thr", str(THR), "--exposure", str(EXPO)]
g = {"__file__": home, "__name__": "home_duplex_exec"}
code = 0
try:
    exec(compile(open(home).read(), home, "exec"), g)
except SystemExit as e:
    code = e.code if isinstance(e.code, int) else (0 if e.code is None else 1)
finally:
    sys.argv = saved
if code != 0:
    raise SystemExit(f"home_duplex dry build failed (code {code})")
print("WALK_SCENE_OK", flush=True)

sc = bpy.context.scene
kit2 = g["kit2"]
kit2.render_setup(W, H, SPP, THR, EXPO)
sc.cycles.adaptive_min_samples = 16
sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = W, H, 100
sc.render.use_motion_blur = False
if NO_DENOISE:
    sc.cycles.use_denoising = False
print("WALK_RENDER", dict(size=[W, H], spp=SPP, thr=THR, exposure=EXPO, device=sc.cycles.device,
                          denoiser=sc.cycles.denoiser, use_denoising=sc.cycles.use_denoising,
                          view=sc.view_settings.view_transform, look=sc.view_settings.look), flush=True)

cd = bpy.data.cameras.new("walk_cam")
cd.type = "PERSP"; cd.sensor_fit = "VERTICAL"; cd.sensor_height = 24.0
cd.lens = 12.0 / math.tan(math.radians(VFOV / 2))
cd.clip_start = 0.05; cd.clip_end = 80.0
cd.dof.use_dof = False
co = bpy.data.objects.new("walk_cam", cd)
sc.collection.objects.link(co)
sc.camera = co
co.rotation_mode = "QUATERNION"

def look_dir(lon, lat):
    cl = math.cos(math.radians(lat))
    return (cl * math.cos(math.radians(lon)), -cl * math.sin(math.radians(lon)), math.sin(math.radians(lat)))

def set_pose(p):
    co.location = (p["x"], p["y"], p["z"])
    co.rotation_quaternion = Vector(look_dir(p["lon"], p["lat"])).to_track_quat("-Z", "Y")
    bpy.context.view_layer.update()

poses = json.load(open(POSES))
if isinstance(poses, dict):
    poses = poses["frames"]
N = len(poses)
if RANGE:
    a, b = (int(v) for v in RANGE.split(":")); frames = list(range(a, min(b, N)))
elif BENCH:
    frames = [N // 2]
else:
    frames = list(range(N))
if "--moving-only" in argv:
    raise SystemExit("REFUSED: --moving-only would drop the hold frames and break the frame contract (clip frames == pose frames). Render all frames.")
if RANGE is None and not BENCH and len(frames) != len(poses):
    raise SystemExit("internal: a full segment must render every pose frame")
cdir = os.path.join(OUT, SEG if not BENCH else os.path.join("_bench", SEG))
os.makedirs(os.path.join(cdir, "frames"), exist_ok=True)
timing = open(os.path.join(cdir, "timing.jsonl"), "a")
for i in frames:
    fp = os.path.join(cdir, "frames", f"{i:04d}.png")
    if os.path.exists(fp) and not BENCH:
        continue
    set_pose(poses[i])
    sc.cycles.seed = SEED_BASE + i
    tmp = fp[:-4] + ".part.png"
    sc.render.filepath = tmp
    t0 = time.time()
    bpy.ops.render.render(write_still=True)
    dt = time.time() - t0
    os.replace(tmp, fp)
    timing.write(json.dumps(dict(i=i, seconds=round(dt, 2), spp=SPP, denoise=sc.cycles.use_denoising, W=W, H=H)) + "\n"); timing.flush()
    print("WALK_FRAME", SEG, i, round(dt, 2), flush=True)
timing.close()
print("WALK_DONE", SEG, flush=True)
