"""AMAYA interiors v2 - duplex production scene (I-4): both levels in one scene, 15 nodes D0-D14, dollhouse job.

  Blender -b --factory-startup --python home_duplex.py -- --nodes D0,D1 --size 2048 --spp 128 --out OUT [--force]
  Dry build (scene + self-check + dollhouse framing, no render):   ... -- --dry [--doll]
  Dollhouse (both levels, cut at upper floor + 1.3 m):            ... -- --doll --size 3840 --still-size 3840x2160
  Dollhouse, lower level only (cut at 1.3 m):                     ... -- --doll --doll-cut lower

Geometry: docs/amaya-interior-v2/shell/duplex.json (single source of truth). Structure, stair, fixtures: rooms_duplex.py.
Frame: +x east, +y north, +z up; origin SW interior corner of Bedroom 1 (lower). Panorama u=0.5 faces +x for every node.
Resumable: every output PNG has a sidecar .json with a config hash; an unchanged node is skipped unless --force.
"""
import bpy, sys, os, math, json, time, subprocess
HERE_ = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE_)
import importlib, kit2
importlib.reload(kit2)
from kit2 import *            # noqa: F401,F403
import rooms_duplex as RD
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
def opt(k, d=None): return argv[argv.index(k) + 1] if k in argv else d
OUT = opt("--out", os.path.join(HERE_, "out", "duplex")); os.makedirs(OUT, exist_ok=True)
NODES = [n for n in opt("--nodes", "").split(",") if n]
STILLS = [n for n in opt("--stills", "").split(",") if n]
WIDTH = int(opt("--size", "2048")); SPP = int(opt("--spp", "128")); THR = float(opt("--thr", "0.01"))
STILL_SIZE = opt("--still-size", "2560x1440")
MODE = opt("--mode", "day")                 # day | evening
EXPO = float(opt("--exposure", "0.0")); TAG = opt("--tag", "")
# per-node exposure offsets (EV). I-4 revision: double-height rooms rendered blown out (mean luma ~190) at the global exposure.
EXPO_ADJ = {"D2": -1.0, "D3": -1.0, "D7": -1.0}   # I-4 fix M2: -0.3 EV more on D2, D3, D7 (was -0.7)
ENV = opt("--env", os.path.join(HERE_, "env", "env_east_mid.png"))
ENV_STR = float(opt("--env-strength", "1.0"))
OUTLOOK = os.path.join(kit2.ROOT, "web", "public", "media", "outlook")
DOLL_CUT = opt("--doll-cut", "both")        # both | lower
FORCE = "--force" in argv; DRY = "--dry" in argv; DOLL = "--doll" in argv

SHELL = kit2.load_shell("duplex")
ND = {n["id"]: n for n in SHELL["nodes"]}
EYE = RD.EYE
FAILS, NOTES = [], []


# ------------------------------------------------------------------ build the scene
reset()
sc = bpy.context.scene
C_CEIL = bpy.data.collections.new("ceiling"); sc.collection.children.link(C_CEIL)
RD.THIN_BLEND = float(opt("--thin-blend", "0.0"))   # WP-S1 F-A: 0.0 adopted; pass 0.25 to reproduce the old look
M = RD.make_materials()
wall_counts = RD.build_walls(M)
stair_info = RD.build_stair(M)
roof_n = RD.build_floors_and_slabs(M, C_CEIL)
ceil_n = RD.build_ceilings(M, C_CEIL)
RD.build_fixtures(M, C_CEIL)
print("V2_BUILT walls", wall_counts, "roof_pieces", roof_n, "ceilings", ceil_n, "stair", stair_info, flush=True)


# ------------------------------------------------------------------ world, emission, lights (lessons of I-2: see docs/amaya-interior-v2/qa/I4_scene_notes.md)
def warm_world(k=(1.0, 0.86, 0.70)):   # I-4 fix M1: warmer environment (sky-lit walls were blue-grey; was 1.0, 0.92, 0.80)
    """Warm white balance of the environment (window panoramas and sky) so portal light and the glass walls do not go blue-white (I-4 revision)."""
    nt = sc.world.node_tree; n_done = 0
    for n in list(nt.nodes):
        if n.type == "BACKGROUND" and n.inputs["Color"].is_linked:
            src = n.inputs["Color"].links[0].from_socket
            nt.links.remove(n.inputs["Color"].links[0])
            mx = nt.nodes.new("ShaderNodeMixRGB"); mx.blend_type = "MULTIPLY"; mx.inputs[0].default_value = 1.0
            nt.links.new(src, mx.inputs[1]); mx.inputs[2].default_value = (*k, 1.0)
            nt.links.new(mx.outputs[0], n.inputs["Color"]); n_done += 1
    print("V2_WARM_WORLD", n_done, flush=True)


if MODE == "day":
    world_multi(46, 100, 0.55, {"E": ENV, "S": os.path.join(OUTLOOK, "south_mid.webp"), "W": os.path.join(OUTLOOK, "west_mid.webp"),
                                "N": os.path.join(OUTLOOK, "north_mid.webp")}, ENV_STR, 4.0)
    cove_k, lamps_on, fill_k = 1.0, 0.6, 1.0
else:   # evening: sun gone, window views still the day panoramas (assumption, logged)
    world_multi(-4, 280, 0.25, {"E": ENV}, 0.12, 0.0)
    cove_k, lamps_on, fill_k = 1.6, 1.6, 0.5
if "--no-warm-world" not in argv: warm_world()   # WP-S1 F-C A/B switch; default on (approved)
else: print("V2_WARM_WORLD off (WP-S1 test)", flush=True)
for n_ in bpy.context.scene.world.node_tree.nodes:
    if n_.type == "TEX_SKY": n_.air_density = 0.55; n_.aerosol_density = 1.6
for m_, base in ((M["cove"], 5.0), (M["slot"], 8.0), (M["lamp"], 2.0)):   # I-4 fix M1: coves 7.0 -> 5.0
    b = next(n for n in m_.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Emission Strength"].default_value = base * (cove_k if m_ is M["cove"] else (lamps_on / 0.6 * 0.6))

# downlights: a grid per ceiling piece (spacing ~2.3 m), trim + emissive lens hidden from glossy rays, spot 3000 K
DL_COUNT = 0
for level in ("lower", "upper"):
    base = RD.base_of(level)
    for p in RD.level_pieces(level):
        if p["hole"] or p["id"] in RD.NO_CEILING: continue
        x0, y0, x1, y1 = p["rect"]
        z = base + (RD.KC if p["id"] == "L-kitchen" else RD.H_FC)
        if (x1 - x0) < 1.2 or (y1 - y0) < 1.2: continue
        nx = max(1, round((x1 - x0) / 2.3)); ny = max(1, round((y1 - y0) / 2.3))
        for i in range(nx):
            for j in range(ny):
                x = x0 + (i + 0.5) * (x1 - x0) / nx; y = y0 + (j + 0.5) * (y1 - y0) / ny
                cyl("dl_trim", M["black_metal"], x, y, z - 0.002, z + 0.005, 0.04, bevel=0, coll=C_CEIL)
                lens = cyl("dl_lens", M["slot"], x, y, z - 0.003, z - 0.001, 0.022, bevel=0, coll=C_CEIL)
                lens.visible_glossy = False
                spot(f"dl_{level}_{p['id']}_{i}{j}", x, y, z - 0.01, 30 * lamps_on, 3600, 60, 0.7, 0.02)   # I-4 fix M1: downlights 3600 K (was 3000 K)
                DL_COUNT += 1
point("dining_pendant", 11.40, 8.40, 1.90, 25 * lamps_on, 2400, 0.03)
# portals on the glazing (inward normals from the shell walls) so the sky samples through the glass; invisible to camera
PORTALS = 0
for g in RD.GLASS:
    base = g["base"]; h = g["top"] - base; a0, a1, c = g["a0"], g["a1"], g["c"]
    ins = g["inward"]; zc = base + h / 2; w = a1 - a0
    if g["axis"] == "y":
        rot = (math.pi / 2, 0, 0) if ins > 0 else (-math.pi / 2, 0, 0)
        area_light(f"portal_{PORTALS}", (a0 + a1) / 2, c + ins * 0.05, zc, w, h, 0, rot=rot, portal=True)
    else:
        rot = (0, -math.pi / 2, 0) if ins > 0 else (0, math.pi / 2, 0)
        area_light(f"portal_{PORTALS}", c + ins * 0.05, (a0 + a1) / 2, zc, h, w, 0, rot=rot, portal=True)
    PORTALS += 1

# sheers (P): drapes hung from the head of each glazed run to the floor, 0.38 opacity (I-2 lesson: irregular folds, not blinds),
# with a slim bronze rod at the head
SHEER_N = 0
for g in RD.GLASS:
    base = g["base"]; top = g["top"] - 0.05; a0, a1, c = g["a0"], g["a1"], g["c"]; ins = g["inward"]
    off = c + ins * 0.14
    for (s0, s1) in ((a0 + 0.05, min(a0 + 0.95, a1 - 0.3)), (max(a1 - 0.95, a0 + 1.0), a1 - 0.05)):
        if s1 - s0 < 0.4: continue
        if g["axis"] == "y":
            curtain2(f"sheer_{SHEER_N}", M["sheer"], (s0, off), (s1, off), base + 0.01, top, wave=0.22, amp=0.07, seed=50 + SHEER_N)
            box(f"sheer_rod_{SHEER_N}", M["bronze"], s0, off - 0.012, top, s1, off + 0.012, top + 0.025, bevel=0)
        else:
            curtain2(f"sheer_{SHEER_N}", M["sheer"], (off, s0), (off, s1), base + 0.01, top, wave=0.22, amp=0.07, seed=50 + SHEER_N)
            box(f"sheer_rod_{SHEER_N}", M["bronze"], off - 0.012, s0, top, off + 0.012, s1, top + 0.025, bevel=0)
        SHEER_N += 1

# neutral fill panels (invisible to camera and glossy rays) under the false ceilings of rooms with little daylight
FILL_N = 0
for level in ("lower", "upper"):
    base = RD.base_of(level)
    for p in RD.level_pieces(level):
        if p["hole"] or p["id"] not in RD.FILL_ROOMS: continue
        x0, y0, x1, y1 = p["rect"]
        if (x1 - x0) < 1.0 or (y1 - y0) < 1.0: continue
        z = base + (RD.KC if p["id"] == "L-kitchen" else RD.H_FC) - 0.04
        w_, h_ = (x1 - x0) - 0.4, (y1 - y0) - 0.4
        ld = bpy.data.lights.new(f"fill_{level}_{p['id']}_{FILL_N}", "AREA"); ld.shape = "RECTANGLE"; ld.size = w_; ld.size_y = h_
        ld.energy = 5.0 * w_ * h_ * fill_k; ld.color = (1.0, 0.94, 0.87)   # I-4 fix M1: fill 4000 K-ish (was 0.88, 0.74 peach)
        ob = bpy.data.objects.new(ld.name, ld); sc.collection.objects.link(ob); ob.location = ((x0 + x1) / 2, (y0 + y1) / 2, z)
        ob.visible_camera = False; ob.visible_glossy = False
        FILL_N += 1
# I-4 fix H2/M1: the stair well is now closed on its sides (no sky light reaches D4): a neutral 4000 K fill sits inside the shaft
# under the 6.295 m plate, invisible to camera and glossy rays (the simplex fill-panel approach)
ld_st = bpy.data.lights.new("fill_stair", "AREA"); ld_st.shape = "RECTANGLE"; ld_st.size = 2.6; ld_st.size_y = 3.4
ld_st.energy = 5.0 * 2.6 * 3.4 * 1.5 * fill_k; ld_st.color = (1.0, 0.97, 0.93)
ob_st = bpy.data.objects.new("fill_stair", ld_st); sc.collection.objects.link(ob_st); ob_st.location = (6.665, 1.03, 5.9)
ob_st.visible_camera = False; ob_st.visible_glossy = False
FILL_N += 1
LIGHT_N = sum(1 for o in bpy.data.objects if o.type == "LIGHT")


# ------------------------------------------------------------------ self-check (geometry against the shell)
def aabb_dist(p, b):
    return math.hypot(max(b[0] - p[0], 0, p[0] - b[2]), max(b[1] - p[1], 0, p[1] - b[3]))


def self_check():
    fails, notes = [], []
    rooms = {r["id"]: r for r in SHELL["rooms"]}
    chk = os.path.join(HERE_, "..", "..", "..", "docs", "amaya-interior-v2", "shell", "check_duplex.py")
    try:
        r = subprocess.run(["python3", chk], capture_output=True, text=True, timeout=60)
        # H-10 closed (main 1d474fc): check_duplex.py alias list matches the WP-D1 set, so no tolerance is needed.
        if r.returncode != 0: fails.append("shell check_duplex.py failed: " + r.stdout[-400:] + r.stderr[-200:])
        else: notes.append("shell check_duplex.py: " + r.stdout.strip().splitlines()[-1])
    except Exception as e:
        notes.append(f"shell check_duplex.py not run: {e}")
    R, T = RD.RISE, RD.RUN_TREAD
    if abs(RD.N_RISERS * R - RD.UP_Z) > 1e-9: fails.append("stair: 18 risers do not sum to the floor-to-floor rise")
    if not (0.165 <= R <= 0.2): fails.append(f"stair: riser {R:.4f} outside 0.165-0.20")
    if not (0.6 <= 2 * R + T <= 0.66): fails.append(f"stair: 2R+G = {2*R+T:.3f} outside 0.60-0.66")
    notes.append(f"stair: 18 x {R*1000:.1f} mm risers, tread {T*1000:.0f} mm, 2R+G = {2*R+T:.3f} m, turn landing z {RD.STAIR_LAND_Z:.4f}")
    if abs(RD.STAIR_LAND_Z - ND["D4"]["z_floor_m"]) > 0.01: fails.append(f"D4 z_floor {ND['D4']['z_floor_m']} vs landing {RD.STAIR_LAND_Z:.4f}")
    def close(a, b, tol=0.02): return all(abs(x - y) <= tol for x, y in zip(a, b))
    pairs = [("U-stair", SHELL["stair"]["upper_rect"]), ("U-void", SHELL["void"]["upper_void_rect"]),
             ("U-double-height-balcony-below", SHELL["void"]["upper_balcony_rect"]), ("L-stair", SHELL["stair"]["lower_rect"])]
    for rid, sr in pairs:
        if not close(rooms[rid]["rect"], sr): fails.append(f"opening {rid} {rooms[rid]['rect']} != shell {sr}")
    dh = rooms["L-double-height-living"]["rect"]; lo = SHELL["void"]["lower_rect"]
    if not close(dh, lo): fails.append(f"double-height living {dh} != void lower {lo}")
    for level in ("lower", "upper"):
        P = RD.level_pieces(level)
        for i in range(len(P)):
            for j in range(i + 1, len(P)):
                a, b = P[i]["rect"], P[j]["rect"]
                ox = min(a[2], b[2]) - max(a[0], b[0]); oy = min(a[3], b[3]) - max(a[1], b[1])
                if ox > 0.01 and oy > 0.01 and P[i]["id"] != P[j]["id"]:
                    fails.append(f"{level}: overlap {P[i]['id']} / {P[j]['id']} {ox:.2f} x {oy:.2f}")
    for nid, n in ND.items():
        r = rooms[n["room"]]; x, y = n["xy"]
        if not (r["rect"][0] <= x <= r["rect"][2] and r["rect"][1] <= y <= r["rect"][3]): fails.append(f"{nid} outside its room")
        for s in RD.SOLIDS:
            if s["level"] != n["level"] or s["kind"] in ("stair", "wall"): continue
            d = aabb_dist((x, y), s["box"])
            need = 0.65 if s["kind"] == "tall" else 0.35
            if d < need: fails.append(f"{nid}: {d:.2f} m from {s['name']} ({s['kind']}), need {need}")
        for (lvl, x0, y0, x1, y1) in RD.WALLS2D:
            if lvl != n["level"]: continue
            d = aabb_dist((x, y), (x0, y0, x1, y1))
            if d < 0.15: fails.append(f"{nid}: {d:.2f} m from a wall {tuple(round(v, 3) for v in (x0, y0, x1, y1))}")
            elif d < 0.4: notes.append(f"{nid}: {d:.2f} m from a wall {tuple(round(v, 3) for v in (x0, y0, x1, y1))} (tight; wall corner or partition)")
    for i in range(len(RD.SOLIDS)):
        for j in range(i + 1, len(RD.SOLIDS)):
            a, b = RD.SOLIDS[i], RD.SOLIDS[j]
            if a["level"] != b["level"] or "stair" in (a["kind"], b["kind"]): continue
            ox = min(a["box"][2], b["box"][2]) - max(a["box"][0], b["box"][0]); oy = min(a["box"][3], b["box"][3]) - max(a["box"][1], b["box"][1])
            if ox > 0.05 and oy > 0.05: notes.append(f"solids overlap: {a['name']} / {b['name']} ({ox:.2f} x {oy:.2f} m)")
    return fails, notes


fails, notes = self_check()
FAILS += fails; NOTES += notes


# ------------------------------------------------------------------ dollhouse: cut, hide, world, camera (auto-fit to frame)
def doll_setup(bool_cut):
    """Cut-away of both levels (or the lower level). Booleans only when bool_cut (not in a dry build). Returns (camera, stats)."""
    CUT_Z = RD.UP_Z + 1.3 if DOLL_CUT == "both" else 1.3
    # I-4 fix M10: the framing search must run at the still's aspect (16:9); it used to run at the previous node's 2:1 size
    _rx, _ry = (int(v) for v in STILL_SIZE.lower().split("x")); sc.render.resolution_x, sc.render.resolution_y = _rx, _ry
    cutter = box("doll_cutter", M["pocket"], -20.0, -20.0, CUT_Z, 30.0, 30.0, CUT_Z + 20.0, bevel=0)
    cutter.display_type = "WIRE"; cutter.hide_render = True
    st = dict(cut_z=round(CUT_Z, 3), hidden=0, boolean=0, boolean_fail=0, slab_edge=0)
    # I-4 fix M10: the upper slab edge stays as a 0.4 m concrete band under the upper exterior walls (footprint only, does not cover rooms)
    for o in [o for o in bpy.data.objects if o.type == "MESH" and o.name.startswith("upper_ext")]:
        pts_ = [o.matrix_world @ Vector(c) for c in o.bound_box]
        box("doll_slab_edge", M["concrete"], min(p.x for p in pts_), min(p.y for p in pts_), RD.H_SLAB,
            max(p.x for p in pts_), max(p.y for p in pts_), RD.UP_Z, bevel=0)
        st["slab_edge"] += 1
    for o in list(bpy.data.objects):
        if o.type != "MESH" or o is cutter: continue
        # dollhouse decision (logged): upper floor plate and slab hidden so the lower level shows from above; ceilings and sheers hidden
        if o.name.startswith(("sheer", "dh_plate", "ceil", "cove", "upstand", "slot", "dl_", "slab", "floor_U", "roof_U", "roof_L")):
            o.hide_render = True; st["hidden"] += 1; continue
        zs = [(o.matrix_world @ Vector(c)).z for c in o.bound_box]
        if min(zs) >= CUT_Z:
            o.hide_render = True; st["hidden"] += 1; continue
        if max(zs) > CUT_Z and bool_cut:
            try:
                md = o.modifiers.new("cut", "BOOLEAN"); md.operation = "DIFFERENCE"; md.object = cutter; md.solver = "MANIFOLD"
                st["boolean"] += 1
            except Exception:
                st["boolean_fail"] += 1
    for o in bpy.data.objects:
        if o.type == "LIGHT" and o.name.startswith(("dining_pendant", "dl_upper", "portal")):
            o.hide_render = True
    nt = sc.world.node_tree
    for n_ in list(nt.nodes): nt.nodes.remove(n_)
    bg_ = nt.nodes.new("ShaderNodeBackground"); bg_.inputs["Color"].default_value = (0.86, 0.85, 0.83, 1); bg_.inputs["Strength"].default_value = 1.1
    wo_ = nt.nodes.new("ShaderNodeOutputWorld"); nt.links.new(bg_.outputs[0], wo_.inputs["Surface"])
    sd_ = bpy.data.lights.new("doll_sun", "SUN"); sd_.energy = 2.2; sd_.angle = math.radians(6)
    so_ = bpy.data.objects.new("doll_sun", sd_); sc.collection.objects.link(so_); so_.rotation_euler = (math.radians(40), 0, math.radians(35))
    # framing: the centre of the plan, the camera on an orbit at azimuth 140 / elevation 50 deg, distance chosen so every room corner fits
    ctr = Vector((6.8, 5.4, 0.0 if DOLL_CUT == "lower" else RD.UP_Z * 0.5))
    az = math.radians(float(opt("--doll-az", "90"))); el = math.radians(float(opt("--doll-el", "50")))   # I-4 fix M10: azimuth/elevation sweepable
    pts = []
    for r_ in SHELL["rooms"]:
        x0, y0, x1, y1 = r_["rect"]; zb = RD.base_of(r_["level"])
        for z in (zb, min(CUT_Z, zb + 2.9)):
            pts += [Vector((x0, y0, z)), Vector((x1, y0, z)), Vector((x0, y1, z)), Vector((x1, y1, z))]
    cd = bpy.data.cameras.new("doll"); cd.lens = 42; cd.sensor_width = 36; cd.clip_start = 0.05
    co = bpy.data.objects.new("doll", cd); sc.collection.objects.link(co)
    def place(d):
        loc = Vector((ctr.x + d * math.cos(el) * math.sin(az), ctr.y - d * math.cos(el) * math.cos(az), ctr.z + d * math.sin(el)))
        co.location = loc; co.rotation_euler = (ctr - loc).to_track_quat("-Z", "Y").to_euler()
        bpy.context.view_layer.update()
    best = None
    for d10 in range(600, 150, -10):
        d = d10 / 10.0; place(d)
        ok = all(0.09 <= (v := world_to_camera_view(sc, co, p)).x <= 0.91 and 0.09 <= v.y <= 0.91 and v.z > 0 for p in pts)   # I-4 fix M10: 9% margin
        if ok: best = d
        elif best is not None: break
    place(best if best else 40.0)
    st["dist_m"] = best
    return co, st


if DRY and DOLL:
    co_d, st_d = doll_setup(False)
    print("V2_DOLL_FRAME", st_d, flush=True)

if DRY and "--raycast" in argv:
    # what stands within 1.2 m of each node, along 24 lon x 4 lat rays (I-4 revision: the D11 basin/chair problem)
    dg = bpy.context.evaluated_depsgraph_get()
    for nid, nd in ND.items():
        zf = RD.STAIR_LAND_Z if nid == "D4" else nd["z_floor_m"]
        origin = Vector((nd["xy"][0], nd["xy"][1], zf + EYE))
        near = {}
        for lon in range(0, 360, 15):
            for lat in (-35, -10, 10, 35):
                d = Vector((math.cos(math.radians(lat)) * math.cos(math.radians(lon)),
                            math.cos(math.radians(lat)) * math.sin(math.radians(lon)), math.sin(math.radians(lat))))
                ok, loc, nrm, idx, obj, mtx = sc.ray_cast(dg, origin, d, distance=12.0)
                if ok and obj is not None:
                    dist = (loc - origin).length
                    if dist < 1.2:
                        key = obj.name.split(".")[0]
                        near[key] = min(near.get(key, 9.9), round(dist, 2))
        print("V2_RAY", nid, nd["room"], sorted(near.items(), key=lambda kv: kv[1]), flush=True)
    print("V2_RAY_DONE", flush=True)

if DRY and "--probe-d6" in argv:
    # WP-S1 D6 probe: which object does the D6 eye see on the splashback face (x 6.51, y 11.0, z 1.2)?
    dg = bpy.context.evaluated_depsgraph_get()
    nd = ND["D6"]; origin = Vector((nd["xy"][0], nd["xy"][1], nd["z_floor_m"] + EYE))
    for tgt in ((6.51, 11.0, 1.2), (6.52, 11.0, 1.2), (6.56, 11.0, 1.2), (6.60, 11.0, 1.2)):
        d = (Vector(tgt) - origin); dist = d.length; d.normalize()
        ok, loc, nrm, idx, obj, mtx = sc.ray_cast(dg, origin, d, distance=dist + 0.5)
        print("V2_PROBE", tgt, "hit", (obj.name if obj else None), "at", (tuple(round(v, 3) for v in loc) if ok else None), flush=True)
    print("V2_PROBE_DONE", flush=True)

if DRY and "--upcheck" in argv:
    # I-4 fix round: rays from each node's eye upward (lat 30..89). A ray that hits nothing within 40 m escapes to the sky.
    dg = bpy.context.evaluated_depsgraph_get()
    for nid in ("D1,D9,D4,D2,D3,D8,D10,D11,D12,D13,D14,D5,D6,D7,D0").split(","):
        nd = ND[nid]
        zf = RD.STAIR_LAND_Z if nid == "D4" else nd["z_floor_m"]
        origin = Vector((nd["xy"][0], nd["xy"][1], zf + EYE))
        esc, tot, esc_lon = 0, 0, []
        for lon in range(0, 360, 10):
            for lat in (30, 45, 60, 75, 89):
                d = Vector((math.cos(math.radians(lat)) * math.cos(math.radians(lon)),
                            math.cos(math.radians(lat)) * math.sin(math.radians(lon)), math.sin(math.radians(lat))))
                ok, loc, nrm, idx, obj, mtx = sc.ray_cast(dg, origin, d, distance=40.0)
                tot += 1
                if not ok:
                    esc += 1; esc_lon.append((lon, lat))
        print("V2_UP", nid, "escape", esc, "of", tot, "sample", esc_lon[:12], flush=True)
    print("V2_UP_DONE", flush=True)

if DRY:
    print("V2_DRY objects", len(bpy.data.objects), "meshes", sum(1 for o in bpy.data.objects if o.type == "MESH"),
          "lights", LIGHT_N, "downlights", DL_COUNT, "fill", FILL_N, "portals", PORTALS, "glass", len(RD.GLASS),
          "sheers", SHEER_N, "door_leaves", RD.DOOR_LEAVES, "solids", len(RD.SOLIDS), "wall_segments", len(RD.WALLS2D), flush=True)
    for n in NOTES: print("V2_NOTE", n, flush=True)
    if FAILS:
        print("V2_DUPLEX_FAIL", len(FAILS), flush=True)
        for f in FAILS: print("V2_VIOLATION", f, flush=True)
    else:
        print("V2_DUPLEX_OK", flush=True)
    print("V2_DONE", flush=True)
    raise SystemExit(0 if not FAILS else 1)
if FAILS:
    print("V2_DUPLEX_FAIL", FAILS, flush=True)
    raise SystemExit(1)
print("V2_SHELL_OK", flush=True)

# ------------------------------------------------------------------ cameras, render loop (resumable, as home_simplex.py)
STILL_DEF = {
    "ST1": dict(loc=(6.67, 0.0, RD.STAIR_LAND_Z + 1.5), target=(6.67, 3.0, RD.STAIR_LAND_Z + 0.9), lens=20, shift_y=0.0),
    "ST2": dict(loc=(8.70, 4.20, RD.UP_Z + 1.5), target=(11.0, 0.5, RD.UP_Z + 0.9), lens=20, shift_y=0.0),
}
SCRIPT_HASH = config_hash(open(os.path.abspath(__file__)).read(), open(os.path.join(HERE_, "kit2.py")).read(),
                          open(os.path.join(HERE_, "rooms_duplex.py")).read(), MODE, EXPO, EXPO_ADJ, ENV_STR, SPP, THR, DOLL_CUT)
if "--save" in argv: bpy.ops.wm.save_as_mainfile(filepath=opt("--save"))

jobs = [("node", n) for n in NODES] + [("still", s) for s in STILLS] + ([("doll", "DOLL")] if DOLL else [])
for kind, jid in jobs:
    exp_j = EXPO + (EXPO_ADJ.get(jid, 0.0) if kind == "node" else 0.0)
    if kind == "node":
        nd = ND[jid]; cx, cy = nd["xy"]
        zf = RD.STAIR_LAND_Z if jid == "D4" else nd["z_floor_m"]
        co = pano_camera("pano_" + jid, cx, cy, zf + EYE)
        w, h = WIDTH, WIDTH // 2
        render_setup(w, h, SPP, THR, exp_j)
    elif kind == "still":
        d = STILL_DEF[jid]; co = camera("cam" + jid, d["loc"], d["target"], d["lens"], shift_y=d["shift_y"])
        w, h = (int(v) for v in STILL_SIZE.lower().split("x")); render_setup(w, h, SPP, THR, exp_j)
    else:
        co, st = doll_setup(True)
        print("V2_DOLL", DOLL_CUT, st, flush=True)
        w, h = (int(v) for v in STILL_SIZE.lower().split("x")); render_setup(w, h, SPP, THR, exp_j)
    sc.render.resolution_x, sc.render.resolution_y = w, h
    sc.camera = co
    name = f"duplex_{jid}_{MODE}{TAG}"
    path = os.path.join(OUT, name + ".png"); side = os.path.join(OUT, name + ".json")
    hsh = config_hash(SCRIPT_HASH, jid, w, h, exp_j)
    if not FORCE and os.path.exists(path) and os.path.exists(side) and json.load(open(side)).get("hash") == hsh:
        print("V2_SKIP", name, flush=True); continue
    sc.render.filepath = path
    t0 = time.time(); bpy.ops.render.render(write_still=True); dt = time.time() - t0
    json.dump(dict(hash=hsh, node=jid, kind=kind, size=[w, h], spp=SPP, thr=THR, seconds=round(dt, 1), mode=MODE, exposure=exp_j,
                   env_rot=0.0, xy=ND[jid]["xy"] if kind == "node" else None, eye_m=EYE if kind == "node" else None,
                   z_cam=((RD.STAIR_LAND_Z if jid == "D4" else ND[jid]["z_floor_m"]) + EYE) if kind == "node" else None,
                   heading="image centre = +x (east)", assumptions=["DH ceiling 6.295 m (A)", "upper roof soffit 6.495 m (A)", "stair tread 0.27 m (P)"]),
              open(side, "w"), indent=1)
    if kind == "doll":
        hit = {}
        for nid, nd in ND.items():
            zf = RD.STAIR_LAND_Z if nid == "D4" else nd["z_floor_m"]
            p = world_to_camera_view(sc, co, Vector((nd["xy"][0], nd["xy"][1], zf + 0.15))); hit[nid] = [round(p.x, 4), round(1 - p.y, 4)]
        rooms_pts = {}
        for r_ in SHELL["rooms"]:
            x0, y0, x1, y1 = r_["rect"]; zb = RD.base_of(r_["level"])
            p = world_to_camera_view(sc, co, Vector(((x0 + x1) / 2, (y0 + y1) / 2, zb + 0.05))); rooms_pts[r_["id"]] = [round(p.x, 4), round(1 - p.y, 4)]
        json.dump(dict(image=name + ".png", size=[w, h], cut=DOLL_CUT, nodes=hit, rooms=rooms_pts,
                       camera=dict(loc=[round(v, 3) for v in co.location], lens=co.data.lens)),
                  open(os.path.join(OUT, name + "_hit.json"), "w"), indent=1)
    print("V2_RENDER", name, w, h, round(dt, 1), flush=True)
print("V2_DONE", flush=True)
