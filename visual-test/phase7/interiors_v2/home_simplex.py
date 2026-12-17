"""AMAYA interiors v2 - 3BHK simplex production scene (living, dining, kitchen, vestibule glimpse, balconies).

  Blender -b --factory-startup --python home_simplex.py -- --nodes S2,S3,S4 --stills L1,L2 --size 8192 --spp 128 --out OUT [--force] [--save x.blend]

Derived from the phase-6 concept (visual-test/phase6/interior_concept/simplex_living.py, untouched). Geometry is in the shell frame of
docs/amaya-interior-v2/shell/simplex.json (local metres, +x east, +y north, origin SW inner corner of Living & dining).
Provenance: S = from the official sheet (rooms, doors, fixed fittings), A = assumption (heights, glazing, sills), P = our proposal (all finishes and loose furniture).
Resumable: every output PNG has a sidecar .json with a config hash; an unchanged node is skipped unless --force.
"""
import bpy, sys, os, math, json, time, hashlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib, kit2
importlib.reload(kit2)
from kit2 import *
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
def opt(k, d=None): return argv[argv.index(k) + 1] if k in argv else d
HERE_ = os.path.dirname(os.path.abspath(__file__))
OUT = opt("--out", os.path.join(HERE_, "out", "simplex")); os.makedirs(OUT, exist_ok=True)
NODES = [n for n in opt("--nodes", "").split(",") if n]
STILLS = [n for n in opt("--stills", "").split(",") if n]
WIDTH = int(opt("--size", "2048")); SPP = int(opt("--spp", "64")); THR = float(opt("--thr", "0.01"))
STILL_SIZE = opt("--still-size", "2560x1440")
MODE = opt("--mode", "day")            # day | evening
EXPO = float(opt("--exposure", "0.0")); TAG = opt("--tag", "")
ENV = opt("--env", os.path.join(HERE_, "env", "env_east_mid.png"))
ENV_ROT = float(opt("--env-rot", "0"))   # derived+verified (tools/env_heading_test.py): with the world shader's Generated coords env u=0.5 already lands on +x (east); the N4 east view's image centre faces site +x (visual-test/phase4/orbit/panos.py SIDES)
ENV_STR = float(opt("--env-strength", "1.0"))
SUN_DISC = opt("--sun-disc", "0") == "1"      # the visible sky sun disc read as a halo/planet through the glass (QA); the sun LAMP stays
OUTLOOK = os.path.join(ROOT, "web", "public", "media", "outlook")      # N4 window views (read only): east/south/west/north mid band, 4096x2048 webp
FORCE = "--force" in argv

SHELL = load_shell("simplex")
R = {r["id"]: r["rect"] for r in SHELL["rooms"]}
ND = {n["id"]: n for n in SHELL["nodes"]}
# the hand-built geometry below must match the shell file (single source of truth for room rectangles)
assert R["living-dining"] == [0.0, 0.0, 4.27, 7.04], R["living-dining"]
assert R["kitchen"] == [0.97, 7.04, 4.94, 10.0] and R["vestibule"] == [-2.62, 2.53, 0.0, 4.68]
H_FC, H_SLAB = SHELL["heights"]["false_ceiling_m"], SHELL["heights"]["slab_soffit_m"]
EYE = SHELL["heights"]["eye_m"]
print("V2_SHELL_OK", flush=True)

reset()
sc = bpy.context.scene
C_CEIL = bpy.data.collections.new("ceiling"); sc.collection.children.link(C_CEIL)

# ------------------------------------------------------------------ materials ("Stone, Oak & Linen")
def veneer(name, folder, rot=0.0, scale=1.1, tint=(1, 1, 1), mix=0.0, rough=1.0, nstr=0.5):
    return mat_arm(name, folder, scale, tint, mix, nstr, rough, rot)
VX = (math.pi / 2, 0, 0)      # vertical grain on faces that look along x
VY = (0, math.pi / 2, 0)      # vertical grain on faces that look along y
M = dict(
    floor=mat_marble("floor_marble", (0.50, 0.485, 0.46), (0.74, 0.72, 0.69), (0.30, 0.29, 0.27), slab=(1.2, 1.2), vein_scale=0.9, warp=8.0),
    calacatta=mat_marble("calacatta", (0.86, 0.85, 0.83), (0.45, 0.43, 0.41), (0.66, 0.64, 0.61), slab=(3.2, 1.6), vein_scale=0.8, grout=False, rough=(0.08, 0.14), warp=10.0),
    travertine=mat_marble("travertine", (0.70, 0.63, 0.53), (0.62, 0.55, 0.46), None, slab=(3, 3), vein_scale=2.5, grout=False, rough=(0.38, 0.5), warp=4.0),
    plaster=mat_image("plaster", os.path.join(kit.P2, "white_plaster_02"), "white_plaster_02", 1.6, (0.80, 0.74, 0.65), 0.2, tex_mix=0.22),
    ceiling=mat_flat("ceiling_paint", (0.86, 0.85, 0.82), 0.9, rough_var=0.04),
    pocket=mat_flat("pocket", (0.08, 0.075, 0.07), 0.8),
    walnut=veneer("walnut_h", "smoked_walnut_veneer"),                       # grain along the long side, x-facing faces
    walnut_vx=veneer("walnut_vx", "smoked_walnut_veneer", VX), walnut_vy=veneer("walnut_vy", "smoked_walnut_veneer", VY),
    oak=veneer("oak_h", "white_oak_veneer", 0.0, 1.1, (0.78, 0.60, 0.42), 0.55),
    oak_vx=veneer("oak_vx", "white_oak_veneer", VX, 1.1, (0.78, 0.60, 0.42), 0.55), oak_vy=veneer("oak_vy", "white_oak_veneer", VY, 1.1, (0.78, 0.60, 0.42), 0.55),
    lacquer=mat_flat("greige_lacquer", (0.50, 0.46, 0.41), 0.42, rough_var=0.05),
    bronze=mat_flat("bronze", (0.50, 0.38, 0.27), 0.32, 1.0, 0.08, 40),
    black_metal=mat_flat("black_metal", (0.035, 0.033, 0.03), 0.38, 1.0, 0.06, 30),
    frame=mat_flat("frame", (0.06, 0.05, 0.045), 0.4, 1.0, 0.05, 20),
    steel=mat_flat("steel", (0.78, 0.77, 0.75), 0.22, 1.0, 0.05, 60),
    black_glass=mat_flat("black_glass", (0.012, 0.012, 0.012), 0.04, 0.0, 0.01, 10, coat=0.6),
    boucle=mat_fabric("boucle", (0.66, 0.62, 0.55), scale=220, sheen=0.3),
    linen=mat_fabric("linen", (0.50, 0.45, 0.38), (0.43, 0.38, 0.32), scale=420, sheen=0.15, rough=0.95),
    oat=mat_fabric("oat", (0.55, 0.49, 0.41), (0.48, 0.42, 0.35), scale=380, sheen=0.25, rough=0.95),
    rust=mat_fabric("rust", (0.40, 0.17, 0.09), scale=380, sheen=0.2),
    olive=mat_fabric("olive", (0.25, 0.26, 0.15), scale=380, sheen=0.2),
    taupe=mat_fabric("taupe", (0.36, 0.30, 0.25), scale=300, sheen=0.35),
    rug=mat_fabric("rug", (0.52, 0.47, 0.40), (0.44, 0.39, 0.33), scale=140, sheen=0.2, rough=1.0),
    ceramic=mat_flat("ceramic", (0.82, 0.78, 0.71), 0.35),
    ceramic_dark=mat_flat("ceramic_dark", (0.13, 0.12, 0.11), 0.45),
    terracotta=mat_flat("terracotta", (0.45, 0.26, 0.17), 0.7),
    deck=mat_marble("deck", (0.52, 0.50, 0.47), (0.45, 0.43, 0.40), None, slab=(0.6, 0.6), vein_scale=2.0, rough=(0.55, 0.7), warp=2.0),
    soil=mat_flat("soil", (0.10, 0.075, 0.05), 0.95),
    paper=mat_flat("paper", (0.80, 0.77, 0.70), 0.8),
    glass=mat_glass2("glass", (0.96, 0.97, 0.97), 0.55), rail_glass=mat_glass2("rail_glass", (0.97, 0.98, 0.97), 0.55),
    sheer=mat_sheer2("sheer2", (0.95, 0.93, 0.88), 0.38),
    cove=mat_emit("cove", 2700, 7.0), slot=mat_emit("slot", 3000, 8.0), lamp=mat_emit("lamp", 2400, 2.0),
    shade=mat_fabric("shade", (0.9, 0.86, 0.78), scale=500, sheen=0.2),
)
_b = next(n for n in M["shade"].node_tree.nodes if n.type == "BSDF_PRINCIPLED"); _b.inputs["Subsurface Weight"].default_value = 0.0; _b.inputs["Transmission Weight"].default_value = 0.35

def art_mat():
    m, nt, b = kit.material("art")
    v = kit.coords(nt, (1.2, 1.2, 1.2))
    w1 = nt.nodes.new("ShaderNodeTexNoise"); w1.inputs["Scale"].default_value = 1.3; w1.inputs["Detail"].default_value = 3; w1.inputs["Distortion"].default_value = 2.5
    nt.links.new(v, w1.inputs["Vector"])
    col = kit.ramp(nt, w1.outputs["Fac"], [(0.0, (0.80, 0.76, 0.68)), (0.46, (0.80, 0.76, 0.68)), (0.5, (0.52, 0.30, 0.18)), (0.6, (0.62, 0.52, 0.40)),
                                           (0.66, (0.80, 0.76, 0.68)), (0.8, (0.2, 0.18, 0.16)), (0.83, (0.80, 0.76, 0.68))])
    nt.links.new(col, b.inputs["Base Color"]); b.inputs["Roughness"].default_value = 0.85
    return m
M["art"] = art_mat()

# ------------------------------------------------------------------ asset helpers (CC0 Poly Haven p2/p6, CC BY Sketchfab p7; ledger in docs/amaya-interior-v2/assets)
def apath(src, name):
    if src == "p2": return os.path.join(kit.P2, name, f"{name}_1k.gltf") if os.path.exists(os.path.join(kit.P2, name, f"{name}_1k.gltf")) else os.path.join(kit.P2, name, f"{name}_2k.gltf")
    if src == "p6": return os.path.join(P6, name, f"{name}_2k.gltf")
    return os.path.join(P7, name + "_extracted", "scene.gltf")
def place(src, name, x, y, rot=0.0, fit=None, scale=None, z=0.0, tint=None, retarget=None, tag=None, recol=None, head=None):
    root, size, objs = import_gltf(apath(src, name), x, y, rot, z, fit, scale, None, tag or name, head)
    print("V2_MATS", tag or name, list_materials(objs), flush=True)
    for keys, mname in (retarget or {}).items(): retarget_material(objs, keys if isinstance(keys, tuple) else (keys,), M[mname])
    if tint: tint_materials(objs, *tint)
    if recol: print("V2_LUM", tag or name, recolor(objs, *recol), flush=True)
    return root, size, objs

# ------------------------------------------------------------------ floors, walls (unchanged from the concept: sheet rects + assumed thicknesses)
FLOORS = []      # B2 (2026-12-10): every floor slab (x0, y0, x1, y1, material name) so the door thresholds can fill exactly what no slab covers
for (x0, y0, x1, y1) in [(0, 0, 4.27, 7.04), (0.97, 7.04, 4.94, 10.0), (-2.62, 2.53, 0, 4.68), (-0.12, 7.04, 0.97, 7.9)]:
    box("floor", M["floor"], x0, y0, -0.06, x1, y1, 0.0, bevel=0); FLOORS.append((x0, y0, x1, y1, M["floor"].name))
box("deck_e", M["deck"], 4.32, -1.6, -0.09, 5.64, 6.13, -0.03, bevel=0)
box("deck_s", M["deck"], -0.35, -1.6, -0.09, 4.32, -0.05, -0.03, bevel=0)
box("sill_s", M["bronze"], 0, -0.05, -0.03, 4.27, 0.0, 0.002, bevel=0.001)
box("sill_e", M["bronze"], 4.27, 0, -0.03, 4.32, 6.13, 0.002, bevel=0.001)

def wall(x0, y0, x1, y1, z0=0.0, z1=H_SLAB, mat=None):
    box("wall", mat or M["plaster"], x0, y0, z0, x1, y1, z1, bevel=0.003)
wall(-0.15, 0, 0, 2.53); wall(-0.35, -0.05, -0.15, 2.53)
wall(-2.62, 2.38, -1.23, 2.53); wall(-0.34, 2.38, 0, 2.53); wall(-1.23, 2.38, -0.34, 2.53, 2.4, H_SLAB)
# B2 (2026-12-10): the main door now swings INTO the vestibule (sheet). Its 1.13 m leaf lies against the north wall at 90 deg (y 4.85..4.91), so the north wall west of
# x -1.52 is set back to y 4.91 (a door pocket, 0.23 m deep, 1.10 m long); east of the pocket the wall is as before (powder door header unchanged).
wall(-1.52, 4.68, -1.1, 4.83); wall(-1.52, 4.83, -1.37, 5.06); wall(-2.62, 4.91, -1.52, 5.06)
wall(-0.35, 4.68, 0, 4.83); wall(-1.1, 4.68, -0.35, 4.83)   # G1 (2026-12-10): the powder door is not on this wall in the sheet (solid wall; the sheet's powder door is on its east wall, behind the dining sideboard): full-height wall, door and handle removed
wall(-2.78, 2.38, -2.62, 2.69); wall(-2.78, 3.75, -2.62, 4.88, 2.4, H_SLAB); wall(-2.78, 4.88, -2.62, 5.0)   # F1: entry opening 3.75..4.88; B2: leaf swings into the vestibule; the bay east wall y 2.69..3.75 (with the Bedroom 2 doorway) is built in rooms2.py
wall(-0.12, 4.83, 0, 7.9)
wall(-0.12, 7.9, 0.0, 8.05); wall(0.0, 7.9, 0.875, 8.05, 2.4, H_SLAB); wall(0.875, 7.9, 0.97, 8.05)   # F3: corridor-bed3 opening 0.00..0.875 (the leaf stands at the bedroom face, not in the wall)
wall(0.97, 7.04, 1.0, 10.0)
wall(1.0, 10.0, 1.45, 10.15); wall(1.45, 10.0, 2.25, 10.15, 2.4, H_SLAB); wall(2.25, 10.0, 2.35, 10.15)
wall(2.35, 10.0, 3.1, 10.15, 2.4, H_SLAB); wall(3.1, 10.0, 5.08, 10.15)
wall(4.94, 7.3, 5.14, 8.95); wall(4.94, 9.75, 5.14, 10.0)
wall(4.94, 8.95, 5.14, 9.75, 0, 1.15); wall(4.94, 8.95, 5.14, 9.75, 2.15, H_SLAB)
box("kwin", M["glass"], 5.03, 8.95, 1.15, 5.05, 9.75, 2.15, bevel=0)
for yy in (8.95, 9.75): box("kwin_f", M["frame"], 4.99, yy - 0.025, 1.15, 5.09, yy + 0.025, 2.15, bevel=0.002)
box("column", M["plaster"], 4.2, 6.13, 0, 5.06, 7.3, H_SLAB, bevel=0.004)
box("slab_edge_s", M["ceiling"], -0.35, -1.62, H_SLAB, 5.66, -1.5, H_SLAB + 0.35, bevel=0.004)
box("slab_edge_e", M["ceiling"], 5.54, -1.62, H_SLAB, 5.66, 6.13, H_SLAB + 0.35, bevel=0.004)
# both balcony soffits sit 6 mm below the roof slab and the slab edge: in one plane with them they z-fought
box("bal_soffit", M["ceiling"], -0.35, -1.6, H_SLAB - 0.006, 5.64, 0, H_SLAB + 0.25, bevel=0)
box("bal_soffit_e", M["ceiling"], 4.27, 0, H_SLAB - 0.006, 5.64, 6.13, H_SLAB + 0.25, bevel=0)
box("bed1_ext", M["plaster"], -0.35, -1.6, -0.03, -0.15, -0.05, H_SLAB, bevel=0.004)
for (x0, y0, x1, y1) in [(0, 0.0, 0.01, 2.53), (0.0, 4.83, 0.01, 7.04), (1.0, 9.98, 4.94, 10.0)]:
    box("skirt", M["ceiling"], x0, y0, 0, x1, y1, 0.07, bevel=0.002)

# glazing (A: full height sliding glazing where the sheet draws a thin line to a balcony)
def glazing(axis, fixed, a0, a1, n, open_bays=()):
    for k in range(n + 1):
        a = a0 + (a1 - a0) * k / n; w = 0.05 if 0 < k < n else 0.07
        if axis == "y": box("mull", M["frame"], a - w / 2, fixed - 0.04, 0, a + w / 2, fixed + 0.04, H_FC, bevel=0.002)
        else: box("mull", M["frame"], fixed - 0.04, a - w / 2, 0, fixed + 0.04, a + w / 2, H_FC, bevel=0.002)
    if axis == "y":
        box("pane", M["glass"], a0, fixed - 0.006, 0, a1, fixed + 0.006, H_FC, bevel=0)
        box("head", M["frame"], a0, fixed - 0.05, H_FC - 0.06, a1, fixed + 0.05, H_FC, bevel=0.002)
        box("track", M["frame"], a0, fixed - 0.05, 0, a1, fixed + 0.05, 0.02, bevel=0.002)
    else:
        # open_bays: sliding leaves drawn back (the shell says "sliding glazing (A)"; the S2-S6 and S3-S6 walks cross it). The bay loses its pane and its leaf
        # stands in front of a closed bay on the inside track (interior door audit item 1: a full fixed pane shut the balcony the camera walks through).
        step = (a1 - a0) / n
        for k in range(n):
            b0, b1 = a0 + step * k, a0 + step * (k + 1)
            if k not in open_bays: box("pane", M["glass"], fixed - 0.006, b0, 0, fixed + 0.006, b1, H_FC, bevel=0)
        for j, k in enumerate(sorted(open_bays)):
            c = n - 1 - j   # parked leaves stack on the closed bays from the far end
            box("slider_leaf", M["glass"], fixed - 0.06, a0 + step * c + 0.03, 0, fixed - 0.054, a0 + step * (c + 1) - 0.03, H_FC - 0.07, bevel=0)
        box("head", M["frame"], fixed - 0.05, a0, H_FC - 0.06, fixed + 0.05, a1, H_FC, bevel=0.002)
        box("track", M["frame"], fixed - 0.05, a0, 0, fixed + 0.05, a1, 0.02, bevel=0.002)
glazing("y", -0.02, 0.0, 4.27, 3)
glazing("x", 4.29, 0.0, 6.13, 4, open_bays=(0, 1))
box("glaze_top_s", M["plaster"], -0.15, -0.08, H_FC, 4.35, 0.0, H_SLAB, bevel=0)
box("glaze_top_e", M["plaster"], 4.27, 0, H_FC, 4.35, 6.13, H_SLAB, bevel=0)
# sheers: irregular folds, drawn back to the corner post and the south end (P)
curtain2("sheer_s1", M["sheer"], (0.05, 0.14), (1.30, 0.14), 0.01, H_SLAB - 0.03, wave=0.24, amp=0.075, seed=3)
curtain2("sheer_s2", M["sheer"], (3.45, 0.14), (4.14, 0.14), 0.01, H_SLAB - 0.03, wave=0.20, amp=0.07, seed=5)
curtain2("sheer_e1", M["sheer"], (4.15, 0.05), (4.15, 0.85), 0.01, H_SLAB - 0.03, wave=0.22, amp=0.07, seed=7)
curtain2("sheer_e2", M["sheer"], (4.15, 5.76), (4.15, 6.08), 0.01, H_SLAB - 0.03, wave=0.14, amp=0.075, seed=9)

# ceiling: false ceiling with coves (A heights), curtain pockets
def slab_with_holes(name, mat, rect, holes, z0, z1, coll):
    xs = sorted({rect[0], rect[2], *[h[0] for h in holes], *[h[2] for h in holes]})
    ys = sorted({rect[1], rect[3], *[h[1] for h in holes], *[h[3] for h in holes]})
    for i in range(len(xs) - 1):
        for j in range(len(ys) - 1):
            cx, cy = (xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2
            if any(h[0] < cx < h[2] and h[1] < cy < h[3] for h in holes): continue
            if not (rect[0] <= cx <= rect[2] and rect[1] <= cy <= rect[3]): continue
            box(name, mat, xs[i], ys[j], z0, xs[i + 1], ys[j + 1], z1, bevel=0.002, coll=coll)
TRAYS = [(0.55, 0.62, 3.72, 3.72), (0.75, 4.35, 3.45, 6.6)]
POCKETS = [(0.0, 0.0, 4.27, 0.2), (4.07, 0.2, 4.27, 6.13)]
slab_with_holes("fceil", M["ceiling"], (-2.62, 0.0, 4.27, 7.04), TRAYS + POCKETS, H_FC, H_FC + 0.02, C_CEIL)
KC = SHELL["heights"]["kitchen_ceiling_m"]
box("fceil_k", M["ceiling"], 0.97, 7.04, KC, 4.94, 10.0, KC + 0.02, bevel=0, coll=C_CEIL)
box("fceil_kdrop", M["ceiling"], 0.97, 7.0, KC, 4.2, 7.06, H_FC, bevel=0.002, coll=C_CEIL)
box("slab", M["ceiling"], -10.2, -1.2, H_SLAB, 5.14, 15.0, H_SLAB + 0.2, bevel=0, coll=C_CEIL)
for (x0, y0, x1, y1) in POCKETS:
    box("pocket", M["pocket"], x0, y0, H_SLAB - 0.01, x1, y1, H_SLAB, bevel=0, coll=C_CEIL)
for i, (x0, y0, x1, y1) in enumerate(TRAYS):
    for (a0, b0, a1, b1) in [(x0, y0, x1, y0 + 0.01), (x0, y1 - 0.01, x1, y1), (x0, y0, x0 + 0.01, y1), (x1 - 0.01, y0, x1, y1)]:
        box("upstand", M["ceiling"], a0, b0, H_FC + 0.02, a1, b1, H_FC + 0.08, bevel=0, coll=C_CEIL)
    s = 0.07
    for (a0, b0, a1, b1) in [(x0 - s - 0.02, y0 - s - 0.02, x1 + s + 0.02, y0 - s), (x0 - s - 0.02, y1 + s, x1 + s + 0.02, y1 + s + 0.02),
                             (x0 - s - 0.02, y0 - s, x0 - s, y1 + s), (x1 + s, y0 - s, x1 + s + 0.02, y1 + s)]:
        box("cove", M["cove"], a0, b0, H_FC + 0.02, a1, b1, H_FC + 0.035, bevel=0, coll=C_CEIL)
for xx in (2.1, 3.75):
    box("slot", M["slot"], xx - 0.015, 7.35, KC - 0.005, xx + 0.015, 9.7, KC, bevel=0, coll=C_CEIL)
DOWN = [(0.35, 0.6), (0.35, 1.9), (0.35, 3.3), (0.3, 5.0), (0.3, 6.5), (-1.4, 3.6), (3.75, 2.9), (2.1, 3.95), (0.55, 4.05)]
for (x, y) in DOWN:
    cyl("dl_trim", M["black_metal"], x, y, H_FC - 0.002, H_FC + 0.005, 0.04, bevel=0, coll=C_CEIL)
    setattr(cyl("dl_lens", M["slot"], x, y, H_FC - 0.003, H_FC - 0.001, 0.022, bevel=0, coll=C_CEIL), 'visible_glossy', False)

# doors (positions and swings from the sheet; leaf design P)
def door(name, axis, fixed, a0, a1, mat, h=2.4, t=0.045):
    if axis == "y": box(name, mat, a0, fixed - t / 2, 0.0, a1, fixed + t / 2, h, bevel=0.003)
    else: box(name, mat, fixed - t / 2, a0, 0.0, fixed + t / 2, a1, h, bevel=0.003)
# G1 (2026-12-10): door_powder removed (was a closed leaf in the vestibule north wall; wrong wall vs the sheet, and the console group now stands in front of it)
# door_bed3: no closed slab here; the bedroom 3 door is the open leaf door_bed3_open built in rooms2.py (shell state: open). A slab here shut the opening (interior door audit item 6).
door("door_store", "y", 10.075, 1.45, 2.25, M["oak_vy"]); door("door_wash", "y", 10.075, 2.35, 3.1, M["oak_vy"])
for (x, y) in [(0.85, 7.94), (2.17, 10.04), (2.43, 10.04)]:   # G1: powder handle (-0.45, 4.72) removed with its door
    box("handle", M["bronze"], x - 0.01, y - 0.03, 0.95, x + 0.01, y + 0.03, 1.15, bevel=0.003)

# ------------------------------------------------------------------ TV wall (P): fluted walnut, floating console, screen
for k in range(70):
    y0 = 0.2 + k * 0.03
    box("flute", M["walnut_vx"], 0.0, y0 + 0.002, 0.0, 0.035, y0 + 0.028, H_FC, bevel=0.011, seg=4)
box("tv", M["black_glass"], 0.05, 0.6, 1.05, 0.08, 2.05, 1.88, bevel=0.004)
box("console", M["oak"], 0.04, 0.35, 0.26, 0.5, 2.25, 0.6, bevel=0.005)
box("console_top", M["travertine"], 0.04, 0.35, 0.6, 0.5, 2.25, 0.63, bevel=0.004)
box("console_gap", M["pocket"], 0.495, 1.29, 0.27, 0.502, 1.31, 0.59, bevel=0)
lathe("vase1", M["ceramic_dark"], 0.27, 0.55, [(0.0, 0.63), (0.07, 0.635), (0.09, 0.7), (0.07, 0.82), (0.035, 0.9), (0.04, 0.93), (0.0, 0.93)])
for i, (h, c) in enumerate([(0.03, "linen"), (0.025, "rust"), (0.035, "paper")]):
    box("book", M[c], 0.12, 1.75, 0.63 + 0.035 * i, 0.38, 1.95 - 0.01 * i, 0.63 + 0.035 * i + h, bevel=0.003)
lathe("bowl1", M["ceramic"], 0.27, 1.85, [(0.0, 0.735), (0.05, 0.735), (0.09, 0.76), (0.11, 0.8), (0.105, 0.8), (0.085, 0.765), (0.0, 0.745)])

# ------------------------------------------------------------------ living: L-shaped group (sheet: two sofas, armchairs, table) - clearances checked in plan
LIV = dict(
    sofaA=dict(c=(2.5, 3.05), L=2.2, rot=0.0),                  # long sofa, faces south. F18: 0.1 m west (balcony approach clearance)
    sofaB=dict(c=(3.70, 1.30), L=1.6, rot=-math.pi / 2),        # shorter sofa, faces west (towards the TV wall). F13: 1.6 m (was 2.0 at y 1.50): clears the bay-1 approach to the balcony
    table=(2.0, 1.75), rug=(0.85, 0.5, 3.95, 3.45),
)
rx0, ry0, rx1, ry1 = LIV["rug"]
box("rug", M["rug"], rx0, ry0, 0.0, rx1, ry1, 0.012, bevel=0.006, seg=2)
sofaA, sA, oA = place("p7", "sofa_ac92f6e9", *LIV["sofaA"]["c"], LIV["sofaA"]["rot"], fit=("x", LIV["sofaA"]["L"]), tag="sofaA",
                      recol=((0.44, 0.36, 0.27), (0.92, 0.83, 0.70), 0.25))
sofaB, sB, oB = place("p7", "sofa_ac92f6e9", *LIV["sofaB"]["c"], LIV["sofaB"]["rot"], fit=("x", LIV["sofaB"]["L"]), tag="sofaB",
                      recol=((0.44, 0.36, 0.27), (0.92, 0.83, 0.70), 0.25))
place("p2", "modern_coffee_table_01", *LIV["table"], math.pi / 2, tag="coffee")
box("ottoman", M["boucle"], 1.0, 1.1, 0.0, 1.55, 1.65, 0.38, bevel=0.07, seg=4, sub=2)
for (x, y, rot) in [(1.45, 0.8, math.radians(165)), (2.7, 0.75, math.radians(-165))]:
    place("p2", "modern_arm_chair_01", x, y, rot, tag="armchair", retarget={("pillow",): "boucle"})
def cushion(x, y, z, rot, mat, w=0.5, t=0.16):
    box("cushion", mat, x - w / 2, y - t / 2, z, x + w / 2, y + t / 2, z + w * 0.88, bevel=0.075, seg=4, rot=rot, sub=2)
for i, (dz, c) in enumerate([(0.04, "paper"), (0.03, "taupe")]):
    box("cbook", M[c], 1.85, 1.65 + 0.02 * i, 0.42 + 0.04 * i, 2.2 - 0.02 * i, 1.95, 0.42 + 0.04 * i + dz, bevel=0.003, rot=math.radians(12 * i))
lathe("cbowl", M["travertine"], 2.4, 1.85, [(0.0, 0.42), (0.1, 0.42), (0.14, 0.47), (0.135, 0.47), (0.09, 0.432), (0.0, 0.432)])
sphere("sculpt", M["ceramic"], 1.95, 1.8, 0.53, 0.05)
place("p6", "side_table_01", 3.98, 4.55, 0.0, fit=("z", 0.5), tag="side", tint=((0.8, 0.68, 0.55), 0.6))
lathe("tl2", M["ceramic"], 3.98, 4.55, [(0.0, 0.5), (0.06, 0.5), (0.09, 0.58), (0.06, 0.72), (0.015, 0.78), (0.0, 0.78)])
cyl("tl2_shade", M["shade"], 3.98, 4.55, 0.76, 0.98, 0.15, r_top=0.12, bevel=0.002)
point("fl_bulb", 3.98, 4.55, 0.88, 9, 2400, 0.03)
gltf("pachira_aquatica_01", 0.5, 0.45, 0.4, pick="tallest")
gltf("calathea_orbifolia_01", 0.27, 1.0, 0.0, z=0.63, pick=0)

# ------------------------------------------------------------------ dining (table + 6 chairs from the sheet; ring chandelier as the sample flat)
DT = (1.07, 4.98, 3.07, 5.90)
box("dtable", M["travertine"], DT[0], DT[1], 0.735, DT[2], DT[3], 0.765, bevel=0.008, seg=4)
for x in (1.5, 2.64):
    box("dleg", M["walnut"], x - 0.05, 5.1, 0.0, x + 0.05, 5.78, 0.735, bevel=0.012, seg=4)
for x in (1.45, 2.07, 2.69):
    place("p7", "dining_chair_3503f197", x, 4.68, math.pi, fit=("z", 0.94), tag="chairS", recol=((0.40, 0.31, 0.23), (0.88, 0.75, 0.60), 0.0, 2.2))
    place("p7", "dining_chair_3503f197", x, 6.1, 0.0, fit=("z", 0.94), tag="chairN", recol=((0.40, 0.31, 0.23), (0.88, 0.75, 0.60), 0.0, 2.2))   # F19: 0.1 m north (kitchen approach clearance)
for i, z in enumerate((2.05, 1.88)):
    Rr = 0.48 - 0.14 * i
    torus("ring", M["bronze"], 2.07, 5.44, z, Rr, 0.012); torus("ring_led", M["lamp"], 2.07, 5.44, z - 0.012, Rr, 0.006)
for a in (0, 2.09, 4.19):
    cyl("wire", M["black_metal"], 2.07 + 0.48 * math.cos(a), 5.44 + 0.48 * math.sin(a), 2.05, H_SLAB, 0.0015, bevel=0)
point("ring_glow", 2.07, 5.44, 1.9, 25, 2600, 0.3)
lathe("dbowl", M["ceramic_dark"], 2.07, 5.44, [(0.0, 0.765), (0.12, 0.765), (0.19, 0.83), (0.185, 0.835), (0.11, 0.775), (0.0, 0.775)])
for dx in (-0.45, 0.45):
    cyl("candle_h", M["bronze"], 2.07 + dx, 5.44, 0.765, 0.80, 0.03); cyl("candle", M["ceramic"], 2.07 + dx, 5.44, 0.80, 0.98, 0.02)
box("sideboard", M["walnut_vx"], 0.0, 5.0, 0.18, 0.45, 6.8, 0.78, bevel=0.005)
for k in range(1, 4): box("sb_gap", M["pocket"], 0.448, 5.0 + 0.45 * k - 0.004, 0.19, 0.452, 5.0 + 0.45 * k + 0.004, 0.77, bevel=0)
box("sb_top", M["calacatta"], 0.0, 5.0, 0.78, 0.47, 6.8, 0.81, bevel=0.004)
box("art_frame", M["oak_vx"], 0.0, 5.25, 1.25, 0.04, 6.55, 2.2, bevel=0.003)
box("art", M["art"], 0.04, 5.29, 1.29, 0.045, 6.51, 2.16, bevel=0)
lathe("tlamp", M["ceramic"], 0.24, 6.45, [(0.0, 0.81), (0.07, 0.81), (0.1, 0.9), (0.06, 1.1), (0.015, 1.15), (0.0, 1.15)])
cyl("tlamp_shade", M["shade"], 0.24, 6.45, 1.12, 1.32, 0.16, r_top=0.12, bevel=0.002)
point("tlamp_bulb", 0.24, 6.45, 1.2, 10, 2400, 0.03)
lathe("vase2", M["ceramic"], 0.22, 5.25, [(0.0, 0.81), (0.06, 0.81), (0.11, 0.95), (0.08, 1.12), (0.04, 1.2), (0.05, 1.24), (0.0, 1.24)])

# ------------------------------------------------------------------ kitchen (hob, sink, fridge, breakfast counter from the sheet; design P)
KX0, KX1 = 4.29, 4.94
box("k_plinth", M["pocket"], KX0 + 0.06, 7.32, 0.0, KX1, 9.98, 0.1, bevel=0)
for k in range(5):
    y0 = 7.32 + k * (2.66 / 5)
    box("k_base", M["lacquer"], KX0, y0 + 0.002, 0.1, KX1, y0 + 2.66 / 5 - 0.002, 0.86, bevel=0.002)
box("k_top", M["calacatta"], KX0 - 0.02, 7.3, 0.86, KX1, 10.0, 0.9, bevel=0.003)
box("k_splash", M["calacatta"], 4.92, 7.3, 0.9, 4.94, 8.95, 2.4, bevel=0); box("k_splash2", M["calacatta"], 4.92, 9.75, 0.9, 4.94, 10.0, 2.4, bevel=0)
box("k_splash3", M["calacatta"], 4.92, 8.95, 0.9, 4.94, 9.75, 1.15, bevel=0)
box("hob", M["black_glass"], 4.33, 8.15, 0.9, 4.86, 8.75, 0.906, bevel=0.002)
for (dy, rr) in ((0.15, 0.09), (0.45, 0.11)): cyl("hob_ring", M["frame"], 4.6, 8.15 + dy, 0.906, 0.907, rr, bevel=0)
box("hood", M["black_glass"], 4.45, 8.12, 1.62, 4.94, 8.78, 1.68, bevel=0.004)
box("hood_body", M["black_metal"], 4.62, 8.2, 1.68, 4.94, 8.7, 2.4, bevel=0.004)
box("k_upper", M["oak_vx"], 4.58, 7.32, 1.5, 4.92, 8.08, 2.4, bevel=0.002)
box("k_upper_led", M["slot"], 4.6, 7.34, 1.49, 4.64, 8.06, 1.5, bevel=0)
box("k_shelf", M["oak"], 4.68, 9.78, 1.55, 4.92, 9.98, 1.58, bevel=0.003)
for i, rr in enumerate((0.07, 0.05)): lathe("k_pot", M["ceramic"], 4.8, 9.83 + 0.1 * i, [(0.0, 1.58), (rr, 1.58), (rr, 1.68 + 0.04 * i), (0.0, 1.68 + 0.04 * i)])
for (x, y) in [(2.1, 7.6), (2.1, 9.4), (3.7, 7.6), (3.7, 9.4)]: spot("k_dl", x, y, KC - 0.01, 25, 3000, 60, 0.7, 0.02)
box("sink", M["pocket"], 4.42, 9.07, 0.7, 4.82, 9.62, 0.901, bevel=0.002)
box("sink_in", M["steel"], 4.43, 9.08, 0.70, 4.81, 9.61, 0.705, bevel=0)
cyl("tap", M["bronze"], 4.86, 9.35, 0.9, 1.22, 0.012); box("spout", M["bronze"], 4.66, 9.338, 1.2, 4.86, 9.362, 1.225, bevel=0.008)
TY = [7.06, 7.82, 8.46, 9.1, 9.98]
for i in range(len(TY) - 1):
    box("k_tall", M["oak_vx"], 1.0, TY[i] + 0.003, 0.0, 1.62, TY[i + 1] - 0.003, 2.4, bevel=0.002)
box("oven1", M["black_glass"], 1.62, 8.52, 0.85, 1.625, 9.04, 1.42, bevel=0.002); box("oven2", M["black_glass"], 1.62, 8.52, 1.48, 1.625, 9.04, 1.9, bevel=0.002)
box("oven_bar", M["steel"], 1.63, 8.6, 1.36, 1.65, 8.96, 1.375, bevel=0.004)
box("k_bulk", M["plaster"], 1.0, 7.04, 2.4, 1.62, 10.0, KC, bevel=0.002)
box("bc_top", M["calacatta"], 2.56, 6.85, 0.88, 4.18, 7.3, 0.92, bevel=0.003)
box("bc_endW", M["calacatta"], 2.56, 6.85, 0.0, 2.6, 7.3, 0.88, bevel=0.003)
box("bc_body", M["oak"], 2.6, 6.9, 0.0, 4.18, 7.26, 0.88, bevel=0.003)
for x in (3.4, 3.95):
    cyl("stool_seat", M["boucle"], x, 6.55, 0.62, 0.68, 0.19, bevel=0.02)
    for a in range(4):
        aa = math.pi / 4 + a * math.pi / 2
        cyl("stool_leg", M["bronze"], x + 0.13 * math.cos(aa), 6.55 + 0.13 * math.sin(aa), 0.0, 0.62, 0.01)
    torus("stool_ring", M["bronze"], x, 6.55, 0.25, 0.135, 0.006)
lathe("fruit_bowl", M["ceramic"], 3.4, 7.08, [(0.0, 0.92), (0.06, 0.92), (0.15, 0.97), (0.145, 0.975), (0.05, 0.93), (0.0, 0.93)])
for i, (dx, dy) in enumerate([(-0.04, 0.0), (0.05, 0.03), (0.0, -0.05)]):
    sphere("fruit", M["terracotta"] if i != 1 else M["olive"], 3.4 + dx, 7.08 + dy, 0.97, 0.04)
box("board", M["oak"], 4.4, 7.55, 0.9, 4.85, 7.85, 0.92, bevel=0.006, seg=3)
for i, (h, rr) in enumerate([(0.22, 0.06), (0.17, 0.055), (0.12, 0.05)]):
    cyl("jar", M["ceramic"], 4.82, 9.85 - 0.13 * i, 0.9, 0.9 + h, rr)
gltf("periwinkle_plant", 4.7, 7.45, 0.0, z=0.92, pick=0)

# vestibule glimpse
# vestibule furnishing: see rooms2.py

# balconies (glass railing 1.1 m A, planter, lounge pair)
Rl = SHELL["heights"]["balustrade_m"]
box("rail_e", M["rail_glass"], 5.6, -1.6, -0.03, 5.62, 6.13, Rl, bevel=0); box("rail_e_top", M["bronze"], 5.585, -1.6, Rl, 5.635, 6.13, Rl + 0.04, bevel=0.005)
box("rail_s", M["rail_glass"], -0.35, -1.58, -0.03, 5.62, -1.56, Rl, bevel=0); box("rail_s_top", M["bronze"], -0.35, -1.595, Rl, 5.635, -1.545, Rl + 0.04, bevel=0.005)
# COLFIX (2026-12-14): the round column the official sheet draws at the balcony's south-east corner (centre 4.545, -0.526, diameter 0.95; finish plaster A). The planter stood where the column is,
# so it sits at the dead south-west end of the same balcony (A: no planter on the sheet). The shipped bake got the same change from visual-test/phase8/live3d/bake_2026-12-10/colfix/make_col.py.
cyl("column_bal", M["plaster"], 4.545, -0.526, -0.03, H_SLAB, 0.475, bevel=0)
cyl("planter", M["ceramic_dark"], 0.30, -1.08, -0.03, 0.55, 0.42); cyl("planter_soil", M["soil"], 0.30, -1.08, 0.5, 0.56, 0.4, bevel=0)
gltf("shrub_sorrel_01", 0.30, -1.08, 0.0, z=0.56)
place("p2", "mid_century_lounge_chair", 5.0, 4.0, math.pi / 2 + 0.25, scale=0.9, tag="lounge1", retarget={("leather", "cushion"): "taupe"})
place("p2", "mid_century_lounge_chair", 5.0, 5.15, math.pi / 2 - 0.25, scale=0.9, tag="lounge2", retarget={("leather", "cushion"): "taupe"})
cyl("bal_tbl", M["travertine"], 5.25, 4.6, -0.03, 0.42, 0.2)

# ------------------------------------------------------------------ rest of the apartment (I-2)
exec(compile(open(os.path.join(HERE_, "rooms2.py")).read(), "rooms2.py", "exec"))

# ------------------------------------------------------------------ B2 (2026-12-10): faces that can never be seen, removed so the lightmap UV prep can project the visible faces onto one plane without overlaps
# (bake_prep.py: slat wall = one planar lightmap field on the wall plane; false-ceiling boards = one planar field on the ceiling plane). A slat's back face lies on the wall plane (x = 0), a board's top face
# is above the false ceiling. Geometry seen from any room is unchanged; the triangle count drops.
import bmesh as _bm
def _strip_faces(o, test):
    me = o.data; b = _bm.new(); b.from_mesh(me); b.faces.ensure_lookup_table()
    dead = [f for f in b.faces if test(f.normal)]
    if dead: _bm.ops.delete(b, geom=dead, context="FACES")
    b.to_mesh(me); b.free(); return len(dead)
_nflute = sum(_strip_faces(o, lambda n: n.x < -0.5) for o in bpy.data.objects if o.type == "MESH" and o.name.split(".")[0] == "flute")
_ncol = sum(_strip_faces(o, lambda n: abs(n.z) > 0.5) for o in bpy.data.objects if o.type == "MESH" and o.name.split(".")[0] == "column_bal")   # its end caps would lie on the deck and the soffit
_nceil = sum(_strip_faces(o, lambda n: n.z > 0.5) for o in bpy.data.objects if o.type == "MESH" and o.name.split(".")[0] in ("fceil", "fceil_k", "ens3_ceiling", "t2_ceiling"))
print("B2_HIDDEN_FACES flute_back", _nflute, "ceiling_top", _nceil, flush=True)

# ------------------------------------------------------------------ light
if MODE == "day":
    # south and anything else falls back to the east panorama (its south side shows the sister tower), as in the pilot
    world_multi(46, 100, 0.55, {"E": ENV, "W": os.path.join(OUTLOOK, "west_mid.webp"), "N": os.path.join(OUTLOOK, "north_mid.webp")}, ENV_STR, 4.0)
    cove_k, lamps_on = 1.0, 0.6
else:   # evening: sun gone, window view still the day panorama until the N6 blue-hour source is wired (assumption, logged)
    world_multi(-4, 280, 0.06, {"E": ENV}, ENV_STR, 0.0)   # pass --env env/env_east_dusk.png (tools/make_dusk_env.py: graded, not re-rendered)
    cove_k, lamps_on = 1.6, 1.6
for n_ in bpy.context.scene.world.node_tree.nodes:
    if n_.type == "TEX_SKY": n_.air_density = 0.55; n_.aerosol_density = 1.6; n_.sun_disc = SUN_DISC
for o_ in bpy.data.objects:       # the sun lamp is visible to camera rays as a disc (QA: "planet / halo in the sky"); hide the disc, keep its light
    if o_.type == "LIGHT" and o_.data.type == "SUN": o_.visible_camera = False; o_.visible_glossy = False; o_.visible_transmission = False
FD_COVE_GLOSSY = "--fd-cove-glossy" in argv   # WP-S1 F-D test switch: toilet-2 coves hidden from glossy rays (default off = approved)
for o_ in bpy.data.objects:       # bright emitters reflected in the big glass read as "ghost discs / streaks" (QA); keep them visible to the camera but not in glossy reflections
    if o_.type == "MESH" and o_.name.split(".")[0] in ("ring", "ring_led", "wire", "slot", "k_upper_led", "k_slot", "tlamp_shade") + (("t2_cove", "t2_cove2") if FD_COVE_GLOSSY else ()): o_.visible_glossy = False
FB_NOGLOSSY_ALL = "--fb-noglossy-all" in argv   # WP-S1 F-B diagnostic only: every mesh hidden from glossy rays (default off)
if FB_NOGLOSSY_ALL:
    for o_ in bpy.data.objects:
        if o_.type == "MESH" and not o_.name.startswith(("glass", "pane", "rail_glass", "shower_glass", "kwin")): o_.visible_glossy = False
FB_NOLIGHT_GLOSSY = "--fb-nolight-glossy" in argv   # WP-S1 F-B diagnostic: light objects hidden from glossy and transmission rays (default off)
if FB_NOLIGHT_GLOSSY:
    for o_ in bpy.data.objects:
        if o_.type == "LIGHT": o_.visible_glossy = False; o_.visible_transmission = False
GLOSSY_OFF_LIGHTS = [n for n in opt("--glossy-off-lights", "ring_glow,t2_fill").split(",") if n]   # WP-S1 F-B fix: the dining pendant point light (radius 0.3 m) reflected as a disc in the window glass. WP-S1 F-D fix: the toilet-2 fill point (t2_fill) reflected as round blobs on the marble. Both hidden from glossy rays
for o_ in bpy.data.objects:
    if o_.type == "LIGHT" and o_.name.split(".")[0] in GLOSSY_OFF_LIGHTS: o_.visible_glossy = False
FB_NOPORTAL = "--fb-noportal" in argv   # WP-S1 F-B diagnostic: portal area lights removed from the scene (default off)
if FB_NOPORTAL:
    for o_ in list(bpy.data.objects):
        if o_.type == "LIGHT" and o_.name.startswith("portal"): o_.hide_render = True
for m_, base in ((M["cove"], 7.0), (M["slot"], 8.0), (M["lamp"], 2.0)):
    b = next(n for n in m_.node_tree.nodes if n.type == "BSDF_PRINCIPLED"); b.inputs["Emission Strength"].default_value = base * cove_k * (1 if m_ is M["cove"] else lamps_on / 0.6 * 0.6)
if BED_COVE is not M["cove"]:
    _bc = next(n for n in BED_COVE.node_tree.nodes if n.type == "BSDF_PRINCIPLED"); _bc.inputs["Emission Strength"].default_value = 7.0 * cove_k
for o in bpy.data.objects:
    if o.type == "LIGHT" and o.name.split(".")[0] in ("fl_bulb", "tlamp_bulb", "ring_glow"): o.data.energy *= lamps_on
for (x, y) in DOWN: spot("dl", x, y, H_FC - 0.01, 30 * lamps_on, 3000, 60, 0.7, 0.02)
for (x, y, z_) in EXTRA_DL: spot("dl", x, y, z_ - 0.01, 30 * lamps_on, 3000, 60, 0.7, 0.02)
area_light("portal_s", 2.135, 0.02, 1.42, 4.27, 2.84, 0, rot=(math.radians(90), 0, 0), portal=True)
area_light("portal_e", 4.27, 3.06, 1.42, 6.13, 2.84, 0, rot=(0, math.radians(90), math.radians(90)), portal=True)
# I-2: portals on the bedroom glazing (inward normals: south windows +y, north window -y) so the sky samples through the sheers
area_light("portal_b1", -2.05, -0.90, 1.42, 3.1, 2.84, 0, rot=(math.radians(90), 0, 0), portal=True)
area_light("portal_b2", -6.75, -0.34, 1.42, 3.6, 2.84, 0, rot=(math.radians(90), 0, 0), portal=True)
area_light("portal_b3", 0.19, 14.34, 1.42, 1.38, 2.84, 0, rot=(math.radians(-90), 0, 0), portal=True)
# neutral fill for rooms the day light barely reaches (invisible to the camera): a soft ceiling panel, 3800 K-ish, so coves do not turn the room orange
def fill_panel(name, cx, cy, w, h, energy, col=(1.0, 0.88, 0.74), z=None):
    ld = bpy.data.lights.new(name, "AREA"); ld.shape = "RECTANGLE"; ld.size = w; ld.size_y = h; ld.energy = energy; ld.color = col
    ob = bpy.data.objects.new(name, ld); sc.collection.objects.link(ob); ob.location = (cx, cy, (H_FC - 0.04) if z is None else z)
    ob.visible_camera = False; ob.visible_glossy = False
FILL_K = 1.0 if MODE == "day" else 0.3
for (nm, cx, cy, w_, h_, en, *zz) in FILL:
    fill_panel(nm, cx, cy, w_, h_, en * FILL_K, z=(zz[0] if zz else None))

# ------------------------------------------------------------------ cameras and render (resumable)
STILL_DEF = {
    "L1": dict(loc=(0.55, 6.95, 1.5), target=(4.1, 0.4, 1.5), lens=16, shift_y=-0.05),     # dining edge -> living corner glazing
    "L2": dict(loc=(3.75, 0.95, 1.5), target=(2.1, 9.6, 1.5), lens=18, shift_y=-0.03),      # living -> dining + open kitchen
    "L3": dict(loc=(3.4, 4.25, 1.5), target=(0.0, 2.0, 1.5), lens=20, shift_y=-0.04),       # TV wall, vestibule glimpse
    "K1": dict(loc=(2.2, 6.1, 1.5), target=(4.6, 9.4, 1.4), lens=20, shift_y=-0.03),        # kitchen
}
SCRIPT_HASH = config_hash(open(os.path.abspath(__file__)).read(), open(os.path.join(HERE_, "kit2.py")).read(), open(os.path.join(HERE_, "rooms2.py")).read(), MODE, EXPO, ENV_ROT, ENV_STR, SPP, THR)
if "--save" in argv: bpy.ops.wm.save_as_mainfile(filepath=opt("--save"))
if "--dry" in argv:
    print("V2_DRY objects", len(bpy.data.objects), "meshes", sum(1 for o in bpy.data.objects if o.type == "MESH"), "lights", sum(1 for o in bpy.data.objects if o.type == "LIGHT"), flush=True); print("V2_DONE", flush=True); raise SystemExit
jobs = [("node", n) for n in NODES] + [("still", s) for s in STILLS] + ([("plan", "PLAN")] if "--plan" in argv else []) + ([("doll", "DOLL")] if "--doll" in argv else [])
for kind, jid in jobs:
    if kind == "node":
        nd = ND[jid]; cx, cy = nd["xy"]; co = pano_camera("pano_" + jid, cx, cy, EYE)
        w, h = WIDTH, WIDTH // 2
        render_setup(w, h, SPP, THR, EXPO)
    elif kind == "still":
        d = STILL_DEF[jid]; co = camera("cam" + jid, d["loc"], d["target"], d["lens"], shift_y=d["shift_y"])
        w, h = (int(v) for v in STILL_SIZE.lower().split("x")); render_setup(w, h, SPP, THR, EXPO)
    elif kind == "doll":
        # cut-away "dollhouse": every wall-like object is cut at CUT_Z by a Boolean, ceilings, sheers and pendants are hidden; perspective from the south-east
        CUT_Z = 1.3
        cutter = box("cutter", M["pocket"], -12.0, -4.0, CUT_Z, 8.0, 17.0, 6.0, bevel=0); cutter.display_type = "WIRE"; cutter.hide_render = True
        WALLISH = ("wall", "column", "mull", "pane", "head", "track", "glaze_top", "slab_edge", "bal_soffit", "b1_head", "b2_head", "b3_head", "t2_wall", "lift_block", "court_clad", "kwin", "rail_", "entry_pull", "skirt", "wd_carcass")
        for o in list(bpy.data.objects):
            if o.type != "MESH" or o is cutter: continue
            if o.name.startswith(WALLISH):
                md = o.modifiers.new("cut", "BOOLEAN"); md.operation = "DIFFERENCE"; md.object = cutter; md.solver = "MANIFOLD"
            if o.name.startswith(("ring", "wire", "sheer", "b1_sheer", "b2_sheer", "b3_sheer", "fceil", "upstand", "cove", "slab", "pocket", "dl_", "slot", "ens3_ceiling", "t2_ceiling", "t2_cove", "court_slot", "k_dl")):
                o.hide_render = True
        for o in bpy.data.objects:
            if o.type == "LIGHT" and o.name.split(".")[0] in ("ring_glow",): o.hide_render = True
        # dollhouse presentation: a clean light studio ground and neutral sky instead of the exterior city (the cut-away model is the subject)
        nt = sc.world.node_tree
        for n_ in list(nt.nodes): nt.nodes.remove(n_)
        bg_ = nt.nodes.new("ShaderNodeBackground"); bg_.inputs["Color"].default_value = (0.86, 0.85, 0.83, 1); bg_.inputs["Strength"].default_value = 1.1
        wo_ = nt.nodes.new("ShaderNodeOutputWorld"); nt.links.new(bg_.outputs[0], wo_.inputs["Surface"])
        gr_ = box("doll_ground", M["plaster"], -40, -40, -0.35, 40, 40, -0.3, bevel=0)
        sd_ = bpy.data.lights.new("doll_sun", "SUN"); sd_.energy = 2.2; sd_.angle = math.radians(6); so_ = bpy.data.objects.new("doll_sun", sd_); sc.collection.objects.link(so_); so_.rotation_euler = (math.radians(40), 0, math.radians(35))
        ctr = Vector((-2.2, 6.2, 0.0)); az = math.radians(135.0); el = math.radians(50.0); dist = 32.5
        loc = ctr + Vector((math.cos(az) * math.cos(el), -math.sin(az) * math.cos(el) * -1.0, math.sin(el))) * dist
        loc = Vector((ctr.x + dist * math.cos(el) * math.sin(math.radians(140)), ctr.y - dist * math.cos(el) * math.cos(math.radians(140)), dist * math.sin(el)))
        cd = bpy.data.cameras.new("doll"); cd.lens = 42; cd.sensor_width = 36
        co = link(bpy.data.objects.new("doll", cd)); co.location = loc
        co.rotation_euler = (ctr - loc).to_track_quat("-Z", "Y").to_euler()
        w, h = (int(v) for v in STILL_SIZE.lower().split("x")); render_setup(w, h, SPP, THR, EXPO)
    else:
        cd = bpy.data.cameras.new("plan"); cd.type = "ORTHO"; cd.ortho_scale = 12.5
        co = link(bpy.data.objects.new("plan", cd)); co.location = (1.2, 4.2, 12); co.rotation_euler = (0, 0, 0)
        C_CEIL.hide_render = True
        for o in bpy.data.objects:
            if o.name.startswith(("slab", "bal_soffit", "glaze_top", "slab_edge")): o.hide_render = True
        w = h = 1800; render_setup(w, h, min(SPP, 64), 0.03, EXPO)
    sc.render.resolution_x, sc.render.resolution_y = w, h
    sc.camera = co
    name = f"simplex_{jid}_{MODE}{TAG}"
    path = os.path.join(OUT, name + ".png"); side = os.path.join(OUT, name + ".json")
    hsh = config_hash(SCRIPT_HASH, jid, w, h)
    if not FORCE and os.path.exists(path) and os.path.exists(side) and json.load(open(side)).get("hash") == hsh:
        print("V2_SKIP", name, flush=True); continue
    sc.render.filepath = path
    t0 = time.time(); bpy.ops.render.render(write_still=True); dt = time.time() - t0
    json.dump(dict(hash=hsh, node=jid, kind=kind, size=[w, h], spp=SPP, thr=THR, seconds=round(dt, 1), mode=MODE, exposure=EXPO, env_rot=ENV_ROT,
                   xy=ND[jid]["xy"] if kind == "node" else None, eye_m=EYE if kind == "node" else None, heading="image centre = +x (east)"), open(side, "w"), indent=1)
    if kind == "doll":
        hit = {}
        for nid, nd in ND.items():
            p = world_to_camera_view(sc, co, Vector((nd["xy"][0], nd["xy"][1], 0.15))); hit[nid] = [round(p.x, 4), round(1 - p.y, 4)]
        rooms_pts = {}
        for r_ in SHELL["rooms"]:
            x0, y0, x1, y1 = r_["rect"]; p = world_to_camera_view(sc, co, Vector(((x0 + x1) / 2, (y0 + y1) / 2, 0.05))); rooms_pts[r_["id"]] = [round(p.x, 4), round(1 - p.y, 4)]
        json.dump(dict(image=name + ".png", size=[w, h], nodes=hit, rooms=rooms_pts, camera=dict(loc=[round(v, 3) for v in co.location], lens=co.data.lens)), open(os.path.join(OUT, name + "_hit.json"), "w"), indent=1)
    print("V2_RENDER", name, w, h, round(dt, 1), flush=True)
    C_CEIL.hide_render = False
    for o in bpy.data.objects: o.hide_render = False if not o.name.startswith("portal") else o.hide_render
print("V2_DONE", flush=True)
