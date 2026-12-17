"""AMAYA interiors v2 - duplex (I-4): shared materials, plan-derived structure, dog-leg stair and furnishing.

Imported by home_duplex.py (which owns the CLI, lights, cameras, render loop and the dollhouse job).
Everything is built from docs/amaya-interior-v2/shell/duplex.json (S = official sheet, A = assumption, P = our proposal).

Structure is derived from the shell rects, not hand-typed per wall:
  * each room is split into rectangles (rect minus cutouts and minus upper-level openings);
  * rectangles that touch (within 0.15 m, the sheet's drawing tolerance) share one wall line;
  * shared lines become walls, open passages (OPEN_PAIRS, graph 'open' edges), glass (GLASS_PAIRS) or rails;
  * exterior sides become walls, glazing (double-height E/S, balcony E) or balustrades (balconies, void edges);
  * door openings and leaves come from the shell's doors list (+ EXTRA_DOORS for the closed lift door).
Heights: A-tags from the shell; the double-height ceiling is the upper false-ceiling height above the upper floor (A).
"""
import bpy, bmesh, math, os, json
from mathutils import Vector
from kit2 import *                       # noqa: F401,F403  (box, cyl, lathe, torus, sphere, mat_*, import_gltf, recolor, wardrobe helpers ...)
from kit2 import P2, P7, load_shell
import kit2

SHELL = load_shell("duplex")
ROOMS = {r["id"]: r for r in SHELL["rooms"]}
DOORS = list(SHELL["doors"])
HEIGHTS = {k: v["v"] for k, v in SHELL["heights"].items() if isinstance(v, dict) and v.get("v") is not None}
H_FC = HEIGHTS["false_ceiling_m"]            # 2.85 A
H_SLAB = HEIGHTS["slab_soffit_m"]            # 3.05 A (soffit above each floor)
KC = HEIGHTS["kitchen_ceiling_m"]            # 2.75 A
DOOR_H = HEIGHTS["door_m"]                   # 2.40 A
RAIL_H = HEIGHTS["balustrade_m"]             # 1.10 A
EYE = HEIGHTS["eye_m"]                       # 1.50 P
LOW_Z = 0.0
UP_Z = SHELL["levels"]["upper"]["z_floor_m"] # 3.445 A (floor to floor)
DH_CEIL_ABOVE_UP = H_FC                      # A: double-height ceiling = upper false-ceiling height above the upper floor (no sheet value)
DH_CEIL = UP_Z + DH_CEIL_ABOVE_UP            # 6.295 A  (named constant, see notes)
UP_TOP = UP_Z + H_SLAB                       # 6.495 A: upper walls run to the roof slab soffit (slab above the upper false ceiling)
ROOF_T = 0.40                                # P: roof slab thickness over the upper rooms

# stair (dog-leg, two flights, turn landing at the south end): 18 equal risers over the floor-to-floor rise
N_RISERS = 18
RISE = UP_Z / N_RISERS                       # 0.1914 m
RUN_TREAD = 0.27                             # P: tread depth
N_PER_FLIGHT = N_RISERS // 2
STAIR = dict(x0=5.33, x1=8.00, y0=-0.69, y1=2.75, land_y1=0.31,
             east=(6.95, 8.00), west=(5.33, 6.38), flight_y0=0.31, flight_y1=2.74)
STAIR_LAND_Z = N_PER_FLIGHT * RISE           # 1.7225 m, turn landing

INT_T, EXT_T, GLASS_T, TOL = 0.15, 0.20, 0.03, 0.15
DH_IDS = {"L-double-height-living", "L-double-height-balcony"}
UP_HOLES = {"U-stair": "stair", "U-void": "void", "U-double-height-balcony-below": "void"}
LOW_STAIR = "L-stair"

# ---- wall rules (room-id pairs, from the shell graph and the sheet)
OPEN_PAIRS = {frozenset(p) for p in [
    ("L-hall", "L-vestibule"),                      # hall-vest (A open passage, sheet has no gap)
    ("L-stair", "L-vestibule"),                     # east flight foot opens into the vestibule
    ("L-vestibule", "L-double-height-living"),      # nook (graph D1-D2 open)
    ("L-double-height-living", "L-double-height-balcony"),
    ("L-double-height-balcony", "L-dining"),        # graph D7-D5 open (A)
    ("L-dining", "L-kitchen"),                      # graph D5-D6 open (A)
    ("U-hall", "U-bedroom-4"),                      # bedroom4-hall open passage (A, C3)
    ("U-landing", "U-hall"),                        # landing to hall (A: not drawn, needed for D9-D12)
    ("U-landing", "U-puja"),                        # puja opens on the landing (A)
]}
# P8 O-1 (approved 2026-12-01): retracted sliding glazing on the bedroom-2 balcony wall. The slot is the walk crossing;
# the sliding panel is parked on the west end, on a track 0.05 m inside the room. Slot head stays across the opening.
SLIDERS = {frozenset(("U-bedroom-2", "U-balcony-south")): dict(s0=0.75, s1=2.25, park_inside=0.05)}
GLASS_PAIRS = {frozenset(p) for p in [
    ("L-bedroom-1", "L-balcony-south"),             # glaz-bed1-balcony (A)
    ("U-bedroom-2", "U-balcony-south"),             # glaz-bed2-balcony (A)
]}
EXTRA_DOORS = [dict(id="lift-door", level="lower", axis="y", at=9.86, span=[4.2, 5.2], hinge=None,
                    swing_into=None, state_in_render="closed", prov="A: lift doors closed; position assumed")]

# ---- floors and wall kinds
FLOOR = {"L-arrival-court": "floor", "L-vestibule": "floor", "L-hall": "floor", "L-dining": "floor",
         "L-double-height-living": "floor", "L-double-height-balcony": "floor", "L-kitchen": "floor",
         "L-bedroom-1": "oak_floor", "L-toilet-1": "bath_tile", "L-powder": "bath_tile", "L-wash": "bath_tile",
         "L-store": "oak", "L-duct": "pocket", "L-private-lift": "floor", "L-balcony-south": "deck", "L-stair": "oak",
         "U-arrival-court": "floor", "U-servant-room": "oak_floor", "U-toilet-small": "bath_tile", "U-duct": "pocket",
         "U-toilet-4": "bath_tile", "U-puja": "travertine", "U-toilet-2": "bath_tile", "U-bedroom-2": "oak_floor",
         "U-balcony-south": "deck", "U-bedroom-4": "oak_floor", "U-toilet-3": "bath_tile", "U-bedroom-3": "oak_floor",
         "U-hall": "floor", "U-landing": "floor"}
NO_CEILING = {"L-double-height-living", "L-double-height-balcony", "L-balcony-south", "L-stair", "U-balcony-south"}
COVED = {"L-dining", "L-bedroom-1", "U-bedroom-2", "U-bedroom-3", "U-landing", "L-arrival-court"}
WARM = {"L-bedroom-1", "L-dining", "U-bedroom-2", "U-bedroom-3", "U-landing", "L-arrival-court", "L-vestibule"}
FILL_ROOMS = {"L-bedroom-1", "L-arrival-court", "L-vestibule", "L-hall", "L-dining", "L-kitchen", "L-powder", "L-store", "L-wash",
              "L-toilet-1", "U-bedroom-3", "U-bedroom-4", "U-toilet-2", "U-toilet-3", "U-toilet-4", "U-toilet-small",
              "U-hall", "U-landing", "U-puja", "U-arrival-court", "U-servant-room", "U-bedroom-2"}

# ---- registries used by the self-check and the dollhouse
WALLS2D = []     # (level, x0, y0, x1, y1)
SOLIDS = []      # dict(level, box=(x0,y0,x1,y1), ztop, kind, name)
GLASS = []       # dict(level, axis, c, a0, a1, base, top, inward)
DOOR_LEAVES = []
# WP-S1 F-A: box-projection blend for thin members (slats, headboards, art frames, door leaves). 0.25 = approved default; set by home_duplex.py --thin-blend
THIN_BLEND = 0.0    # WP-S1 F-A: adopted (see WP-S1 evidence); 0.25 was the approved default
MAKE_LOG = []


def reg_solid(level, box2d, ztop, kind, name):
    SOLIDS.append(dict(level=level, box=tuple(box2d), ztop=ztop, kind=kind, name=name))


def base_of(level):
    return UP_Z if level == "upper" else LOW_Z


# =============================================================================== materials
def art_material(name="art", mid=(0.52, 0.30, 0.18), low=(0.62, 0.52, 0.40), dark=(0.2, 0.18, 0.16), seed=1.2):
    """Abstract art canvas (same recipe as the simplex 'art' material). I-4 fix H5/L4: a different palette per bedroom."""
    m, nt, b = material(name)
    v = coords(nt, (seed, seed, seed))
    w1 = nt.nodes.new("ShaderNodeTexNoise"); w1.inputs["Scale"].default_value = 1.3
    w1.inputs["Detail"].default_value = 3; w1.inputs["Distortion"].default_value = 2.5
    nt.links.new(v, w1.inputs["Vector"])
    cream = (0.80, 0.76, 0.68)
    col = ramp(nt, w1.outputs["Fac"], [(0.0, cream), (0.46, cream), (0.5, mid), (0.6, low), (0.66, cream), (0.8, dark), (0.83, cream)])
    nt.links.new(col, b.inputs["Base Color"]); b.inputs["Roughness"].default_value = 0.85
    return m


def make_materials():
    VX = (math.pi / 2, 0, 0)     # vertical grain on faces that look along x
    VY = (0, math.pi / 2, 0)     # vertical grain on faces that look along y

    def veneer(name, folder, rot=0.0, scale=1.1, tint=(1, 1, 1), mix=0.0, rough=1.0, nstr=0.5, blend=0.25):
        return mat_arm(name, folder, scale, tint, mix, nstr, rough, rot, blend=blend)
    M = dict(
        # I-4 fix M2: polished marble roughness 0.15-0.25 (was 0.06-0.16): removes the blown glints on the floors
        floor=mat_marble("floor_marble", (0.50, 0.485, 0.46), (0.74, 0.72, 0.69), (0.30, 0.29, 0.27), slab=(1.2, 1.2), vein_scale=0.9, warp=8.0, rough=(0.15, 0.25)),
        calacatta=mat_marble("calacatta", (0.86, 0.85, 0.83), (0.45, 0.43, 0.41), (0.66, 0.64, 0.61), slab=(3.2, 1.6), vein_scale=0.8, grout=False, rough=(0.15, 0.25), warp=10.0),
        travertine=mat_marble("travertine", (0.70, 0.63, 0.53), (0.62, 0.55, 0.46), None, slab=(3, 3), vein_scale=2.5, grout=False, rough=(0.38, 0.5), warp=4.0),
        plaster=mat_image("plaster", os.path.join(kit2.kit.P2, "white_plaster_02"), "white_plaster_02", 1.6, (0.80, 0.74, 0.65), 0.2, tex_mix=0.22),
        # I-4 fix M1: the double-height walls (D2, D3) were read blue-grey under the sky light; same cream plaster, warmer albedo
        plaster_dh=mat_image("plaster_dh", os.path.join(kit2.kit.P2, "white_plaster_02"), "white_plaster_02", 1.6, (0.90, 0.80, 0.66), 0.2, tex_mix=0.22),
        ceiling=mat_flat("ceiling_paint", (0.86, 0.85, 0.82), 0.9, rough_var=0.04),
        concrete=mat_flat("concrete", (0.42, 0.41, 0.39), 0.9, rough_var=0.05),
        pocket=mat_flat("pocket", (0.08, 0.075, 0.07), 0.8),
        walnut=veneer("walnut_h", "smoked_walnut_veneer"),
        walnut_vx=veneer("walnut_vx", "smoked_walnut_veneer", VX), walnut_vy=veneer("walnut_vy", "smoked_walnut_veneer", VY),
        oak=veneer("oak_h", "white_oak_veneer", 0.0, 1.1, (0.78, 0.60, 0.42), 0.55),
        oak_vx=veneer("oak_vx", "white_oak_veneer", VX, 1.1, (0.78, 0.60, 0.42), 0.55),
        oak_vy=veneer("oak_vy", "white_oak_veneer", VY, 1.1, (0.78, 0.60, 0.42), 0.55),
        oak_vx_thin=veneer("oak_vx_thin", "white_oak_veneer", VX, 1.1, (0.78, 0.60, 0.42), 0.55, blend=THIN_BLEND),
        oak_vy_thin=veneer("oak_vy_thin", "white_oak_veneer", VY, 1.1, (0.78, 0.60, 0.42), 0.55, blend=THIN_BLEND),
        oak_floor=veneer("oak_floor", "white_oak_veneer", 0.0, 2.2, (0.82, 0.66, 0.48), 0.45, rough=1.0, nstr=0.25),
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
        bath_tile=mat_flat("bath_tile", (0.80, 0.78, 0.74), 0.22),
        terracotta=mat_flat("terracotta", (0.45, 0.26, 0.17), 0.7),
        deck=mat_marble("deck", (0.52, 0.50, 0.47), (0.45, 0.43, 0.40), None, slab=(0.6, 0.6), vein_scale=2.0, rough=(0.55, 0.7), warp=2.0),
        soil=mat_flat("soil", (0.10, 0.075, 0.05), 0.95),
        paper=mat_flat("paper", (0.80, 0.77, 0.70), 0.8),
        glass=mat_glass2("glass", (0.96, 0.97, 0.97), 0.55), rail_glass=mat_glass2("rail_glass", (0.97, 0.98, 0.97), 0.55),
        sheer=mat_sheer2("sheer2", (0.98, 0.92, 0.82), 0.38),     # warm voile (I-4 revision: no cool cast in the glass rooms)
        # I-4 fix M1: one interior white balance: coves 3200 K (were 2700 K) and a lower multiplier (set in home_duplex.py)
        cove=mat_emit("cove", 3200, 7.0), slot=mat_emit("slot", 3600, 8.0), lamp=mat_emit("lamp", 2400, 2.0),
        shade=mat_fabric("shade", (0.9, 0.86, 0.78), scale=500, sheen=0.2),
        art=art_material(),
        art2=art_material("art2", mid=(0.44, 0.48, 0.36), low=(0.70, 0.52, 0.24), dark=(0.22, 0.24, 0.20), seed=2.1),   # sage and ochre
        art3=art_material("art3", mid=(0.30, 0.32, 0.34), low=(0.55, 0.55, 0.52), dark=(0.12, 0.12, 0.13), seed=3.4),  # charcoal and stone
    )
    b = next(n for n in M["shade"].node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Subsurface Weight"].default_value = 0.0; b.inputs["Transmission Weight"].default_value = 0.35
    return M


# =============================================================================== geometry helpers
def rect_minus(rect, holes):
    """Rectangles covering rect minus the holes (cell decomposition, row runs merged)."""
    x0, y0, x1, y1 = rect
    holes = [h for h in holes if h and h[0] < x1 and h[2] > x0 and h[1] < y1 and h[3] > y0]
    if not holes:
        return [tuple(rect)]
    xs = sorted({x0, x1} | {min(x1, max(x0, h[0])) for h in holes} | {min(x1, max(x0, h[2])) for h in holes})
    ys = sorted({y0, y1} | {min(y1, max(y0, h[1])) for h in holes} | {min(y1, max(y0, h[3])) for h in holes})
    out = []
    for j in range(len(ys) - 1):
        run = None
        for i in range(len(xs) - 1):
            cx, cy = (xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2
            inside = not any(h[0] < cx < h[2] and h[1] < cy < h[3] for h in holes)
            if inside:
                if run is None: run = [xs[i], ys[j], xs[i + 1], ys[j + 1]]
                else: run[2] = xs[i + 1]
            elif run is not None:
                out.append(tuple(run)); run = None
        if run is not None: out.append(tuple(run))
    return out


def box2(name, mat, rect, z0, z1, bevel=0.0, coll=None):
    x0, y0, x1, y1 = rect
    return box(name, mat, x0, y0, z0, x1, y1, z1, bevel=bevel, coll=coll)


def prism_yz(name, mat, pts, x0, x1, coll=None):
    """Extrude a simple polygon given in (y, z) along x from x0 to x1."""
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    v0 = [bm.verts.new((x0, y, z)) for (y, z) in pts]
    v1 = [bm.verts.new((x1, y, z)) for (y, z) in pts]
    n = len(pts)
    bm.faces.new(v0); bm.faces.new(list(reversed(v1)))
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((v0[i], v0[j], v1[j], v1[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(me); bm.free()
    ob = link(bpy.data.objects.new(name, me), coll)
    return finish(ob, mat, 0.0)


def wall_box(name, mat, axis, c, a0, a1, z0, z1, t, coll=None):
    h = t / 2
    if axis == "x":
        return box(name, mat, c - h, a0, z0, c + h, a1, z1, bevel=0.002, coll=coll)
    return box(name, mat, a0, c - h, z0, a1, c + h, z1, bevel=0.002, coll=coll)


# =============================================================================== plan -> pieces, walls
def level_pieces(level):
    """Rect pieces per room on a level (cutouts and upper openings removed). Holes come back with hole=True."""
    out = []
    rooms = [r for r in SHELL["rooms"] if r["level"] == level]
    upper_holes = [ROOMS[k]["rect"] for k in UP_HOLES] if level == "upper" else []
    for r in rooms:
        if level == "upper" and r["id"] in UP_HOLES:
            out.append(dict(id=r["id"], rect=tuple(r["rect"]), hole=True, wk=UP_HOLES[r["id"]])); continue
        cut = [r["cutout"]] if r.get("cutout") else []
        holes = (upper_holes if level == "upper" else []) + cut
        for rc in rect_minus(tuple(r["rect"]), holes):
            out.append(dict(id=r["id"], rect=rc, hole=False, wk="stair" if r["id"] == LOW_STAIR else None))
    return out


def touch(a, b):
    """Shared wall line between two rects within TOL: (axis, centre, s0, s1, gap) or None. axis 'x' = line at x = c."""
    ax0, ay0, ax1, ay1 = a; bx0, by0, bx1, by1 = b
    for pa, pb in ((ax1, bx0), (bx1, ax0)):
        if abs(pa - pb) <= TOL:
            s0, s1 = max(ay0, by0), min(ay1, by1)
            if s1 - s0 > 0.2: return ("x", (pa + pb) / 2, s0, s1, abs(pa - pb))
    for pa, pb in ((ay1, by0), (by1, ay0)):
        if abs(pa - pb) <= TOL:
            s0, s1 = max(ax0, bx0), min(ax1, bx1)
            if s1 - s0 > 0.2: return ("y", (pa + pb) / 2, s0, s1, abs(pa - pb))
    return None


def cover_on_side(p, side, others):
    """Intervals of a rect side covered by the neighbouring pieces."""
    x0, y0, x1, y1 = p["rect"]; spans = []
    for q in others:
        if q is p: continue                 # same-room pieces cover the side too (no wall between them)
        qx0, qy0, qx1, qy1 = q["rect"]
        if side in ("E", "W"):
            edge = x1 if side == "E" else x0
            if abs(qx0 - edge) <= TOL or abs(qx1 - edge) <= TOL:
                s0, s1 = max(y0, qy0), min(y1, qy1)
                if s1 > s0: spans.append((s0, s1))
        else:
            edge = y1 if side == "N" else y0
            if abs(qy0 - edge) <= TOL or abs(qy1 - edge) <= TOL:
                s0, s1 = max(x0, qx0), min(x1, qx1)
                if s1 > s0: spans.append((s0, s1))
    return spans


def subtract_spans(a, b, spans):
    cur = a; out = []
    for s0, s1 in sorted(spans):
        if s0 > cur: out.append((cur, min(s0, b)))
        cur = max(cur, s1)
    if cur < b: out.append((cur, b))
    return [(p, q) for p, q in out if q - p > 0.02]


def pair_rule(a, b):
    ids = frozenset([a["id"], b["id"]])
    if a["hole"] and b["hole"]: return "skip"
    if ids in OPEN_PAIRS: return "open"
    if ids in GLASS_PAIRS: return "glass"
    holes = a["hole"] or b["hole"]
    if holes:
        other = b if a["hole"] else a
        hole = a if a["hole"] else b
        if hole["wk"] == "void" and other["id"] == "U-landing": return "rail"
        if hole["wk"] == "stair" and other["id"] == "U-landing": return "stair_head"
        return "wall"
    return "wall"


def build_level_walls(level):
    """Returns wall records (dict axis c a0 a1 kind top t base room-ids) for a level, before door cuts."""
    P = level_pieces(level); recs = []
    base = base_of(level)
    # I-4 fix round (H2/H3): walls that bound the stair shaft run to the shaft ceiling (DH_CEIL), so no ray up the well escapes
    dh_adjacent = lambda p, q: (p["id"] in DH_IDS or q["id"] in DH_IDS or LOW_STAIR in (p["id"], q["id"]))
    top_for = lambda p, q: (DH_CEIL if (level == "lower" and dh_adjacent(p, q)) else (H_SLAB if level == "lower" else UP_TOP))
    for i in range(len(P)):
        for j in range(i + 1, len(P)):
            p, q = P[i], P[j]
            if p["id"] == q["id"]: continue
            tch = touch(p["rect"], q["rect"])
            if not tch: continue
            axis, c, s0, s1, _ = tch
            rule = pair_rule(p, q)
            if rule == "skip": continue
            if rule == "open": continue
            if rule == "stair_head":
                # the west flight head (x 5.33..6.38) is open to the landing; the well edge (6.38..) is railed
                if s0 < STAIR["west"][1] - 0.01: recs_open = (s0, min(s1, STAIR["west"][1]))
                if s1 > STAIR["west"][1] + 0.01:
                    recs.append(dict(axis=axis, c=c, a0=max(s0, STAIR["west"][1]), a1=s1, kind="rail", top=base + RAIL_H, t=GLASS_T,
                                     base=base, ids=(p["id"], q["id"]), side=None))
                continue
            if rule == "rail":
                recs.append(dict(axis=axis, c=c, a0=s0, a1=s1, kind="rail", top=base + RAIL_H, t=GLASS_T, base=base, ids=(p["id"], q["id"]), side=None)); continue
            if rule == "glass":
                room = p if ROOMS[p["id"]]["level"] == level and "bedroom" in p["id"] else q
                other = q if room is p else p
                sign = 1 if (room["rect"][1] + room["rect"][3]) / 2 > c and axis == "y" else (1 if (room["rect"][0] + room["rect"][2]) / 2 > c else -1)
                if axis == "y": sign = 1 if (room["rect"][1] + room["rect"][3]) / 2 > c else -1
                else: sign = 1 if (room["rect"][0] + room["rect"][2]) / 2 > c else -1
                GLASS.append(dict(level=level, axis=axis, c=c, a0=s0, a1=s1, base=base, top=base + H_FC, inward=sign, ids=(p["id"], q["id"])))
                recs.append(dict(axis=axis, c=c, a0=s0, a1=s1, kind="glass", top=base + H_FC, t=GLASS_T, base=base, ids=(p["id"], q["id"]), side=None))
                if top_for(p, q) > base + H_FC + 0.01:
                    recs.append(dict(axis=axis, c=c, a0=s0, a1=s1, kind="int", top=top_for(p, q), t=INT_T, base=base, ids=(p["id"], q["id"]), side=None, z0=base + H_FC))
                continue
            recs.append(dict(axis=axis, c=c, a0=s0, a1=s1, kind="int", top=top_for(p, q), t=INT_T, base=base, ids=(p["id"], q["id"]), side=None))
    # exterior sides
    for p in P:
        x0, y0, x1, y1 = p["rect"]
        for side, axis, c, a0, a1 in (("E", "x", x1, y0, y1), ("W", "x", x0, y0, y1), ("S", "y", y0, x0, x1), ("N", "y", y1, x0, x1)):
            span = a1 - a0
            spans = cover_on_side(p, side, P)
            # only the sides that are not covered by a neighbour
            free = subtract_spans(a0, a1, spans) if span > 0 else []
            for (f0, f1) in free:
                if f1 - f0 < 0.02: continue
                rid = p["id"]
                if p["hole"] and p["wk"] == "stair":
                    # I-4 fix (H2): the upper stair well is enclosed on its exterior sides up to the shaft ceiling (was a 1.1 m rail)
                    recs.append(dict(axis=axis, c=c, a0=f0, a1=f1, kind="ext", top=DH_CEIL, t=EXT_T, base=base, ids=(rid, "exterior"), side=side)); continue
                if p["hole"]:
                    recs.append(dict(axis=axis, c=c, a0=f0, a1=f1, kind="rail", top=base + RAIL_H, t=GLASS_T, base=base, ids=(rid, "exterior"), side=side)); continue
                if rid == "L-double-height-living" and side in ("E", "S"):
                    GLASS.append(dict(level=level, axis=axis, c=c, a0=f0, a1=f1, base=base, top=DH_CEIL, inward=-1 if side == "E" else 1, ids=(rid, "exterior")))
                    recs.append(dict(axis=axis, c=c, a0=f0, a1=f1, kind="glass", top=DH_CEIL, t=GLASS_T, base=base, ids=(rid, "exterior"), side=side))
                    continue
                if rid == "L-double-height-balcony" and side == "E":
                    GLASS.append(dict(level=level, axis=axis, c=c, a0=f0, a1=f1, base=base, top=DH_CEIL, inward=-1, ids=(rid, "exterior")))
                    recs.append(dict(axis=axis, c=c, a0=f0, a1=f1, kind="glass", top=DH_CEIL, t=GLASS_T, base=base, ids=(rid, "exterior"), side=side))
                    continue
                if rid.endswith("balcony-south"):
                    recs.append(dict(axis=axis, c=c, a0=f0, a1=f1, kind="rail", top=base + RAIL_H, t=GLASS_T, base=base, ids=(rid, "exterior"), side=side))
                    continue
                top = DH_CEIL if (level == "lower" and (rid in DH_IDS or rid == LOW_STAIR)) else (H_SLAB if level == "lower" else UP_TOP)
                recs.append(dict(axis=axis, c=c, a0=f0, a1=f1, kind="ext", top=top, t=EXT_T, base=base, ids=(rid, "exterior"), side=side))
    return recs


def cut_openings(recs, doors):
    """Split wall records where door openings fall. Returns (wall records, leaves to model)."""
    out = []
    for r in recs:
        if r["kind"] not in ("int", "ext"):
            out.append(r); continue
        cuts = []
        for d in doors:
            if d["level"] != r["level_name"]: continue
            if d["axis"] != r["axis"] or abs(d["at"] - r["c"]) > 0.25: continue
            s0, s1 = d["span"]
            if s1 <= r["a0"] or s0 >= r["a1"]: continue
            cuts.append((max(s0, r["a0"]), min(s1, r["a1"]), d))
        if not cuts:
            out.append(r); continue
        cur = r["a0"]
        for (c0, c1, d) in sorted(cuts, key=lambda t: t[0]):
            if c0 > cur + 1e-4: out.append(dict(r, a0=cur, a1=c0))
            out.append(dict(r, a0=c0, a1=c1, kind="header", z0=r["base"] + DOOR_H, top=r["top"]))
            cur = c1
        if cur < r["a1"] - 1e-4: out.append(dict(r, a0=cur, a1=r["a1"]))
    return out


def split_sliders(recs):
    """Replace the full glass pane of a SLIDERS pair by: fixed glass beyond the slot, the parked sliding panel (offset into
    the room), and a head over the slot. Records keep their axis/c so the rest of build_walls is unchanged."""
    out = []
    for r in recs:
        sl = SLIDERS.get(frozenset(r.get("ids", ()))) if r["kind"] == "glass" else None
        if sl is None:
            out.append(r); continue
        s0, s1, inside = sl["s0"], sl["s1"], sl["park_inside"]
        a0, a1 = r["a0"], r["a1"]
        assert a0 < s0 and s1 < a1, ("slider slot must lie inside the glass span", a0, a1, s0, s1)
        # the bedroom 2 wall is the south wall of the bedroom (y ~ -0.05): the room lies at y > c, so the panel moves +y
        out.append(dict(r, a0=s1, a1=a1))                                                  # fixed glass beyond the slot
        out.append(dict(r, a0=a0, a1=s0, c=r["c"] + inside, slider_panel=True))  # parked sliding panel
        out.append(dict(r, kind="slot_head", a0=s0, a1=s1))                               # head across the open slot
    return out

def build_walls(M):
    """Builds all walls, glazing, rails, door openings and door leaves for both levels."""
    global DOOR_LEAVES
    all_doors = []
    for d in DOORS + EXTRA_DOORS:
        if d.get("axis") is None or d.get("span") is None: continue
        all_doors.append(dict(d, level=d["level"]))
    count = dict(int=0, ext=0, glass=0, rail=0, header=0)
    for level in ("lower", "upper"):
        recs = build_level_walls(level)
        for r in recs: r["level_name"] = level
        recs = split_sliders(recs)
        recs = cut_openings(recs, all_doors)
        for r in recs:
            kind = r["kind"]; base = r["base"]
            axis, c, a0, a1 = r["axis"], r["c"], r["a0"], r["a1"]
            name = f"{level}_{kind}"
            if kind in ("int", "ext"):
                z0 = r.get("z0", base)
                wm = M["plaster_dh"] if "L-double-height-living" in r.get("ids", ()) else M["plaster"]   # I-4 fix M1
                wall_box(name, wm, axis, c, a0, a1, z0, r["top"], r["t"])
                WALLS2D.append((level, *((c - r["t"] / 2, a0, c + r["t"] / 2, a1) if axis == "x" else (a0, c - r["t"] / 2, a1, c + r["t"] / 2))))
                count[kind] += 1
            elif kind == "header":
                wall_box("door_header", M["plaster"], axis, c, a0, a1, r["z0"], r["top"], r["t"])
                count["header"] += 1
                WALLS2D.append((level, *((c - r["t"] / 2, a0, c + r["t"] / 2, a1) if axis == "x" else (a0, c - r["t"] / 2, a1, c + r["t"] / 2))))
            elif kind == "glass":
                count["glass"] += 1
                pane_top = r["top"]
                wall_box("glass_pane", M["glass"], axis, c, a0, a1, base, pane_top, GLASS_T)
                # mullions every ~1.3 m and a head/sill frame
                n = max(1, int(round((a1 - a0) / 1.3)))
                for k in range(n + 1):
                    a = a0 + (a1 - a0) * k / n
                    wall_box("mullion", M["frame"], axis, c, a - 0.025, a + 0.025, base, pane_top, 0.06)
                wall_box("glass_head", M["frame"], axis, c, a0, a1, pane_top - 0.05, pane_top, 0.08)
                wall_box("glass_sill", M["frame"], axis, c, a0, a1, base, base + 0.04, 0.08)
            elif kind == "slot_head":
                wall_box("glass_head", M["frame"], axis, c, a0, a1, base + H_FC - 0.05, base + H_FC, 0.08)
            elif kind == "rail":
                count["rail"] += 1
                wall_box("rail_glass", M["rail_glass"], axis, c, a0, a1, base, base + RAIL_H, GLASS_T)
                wall_box("rail_top", M["bronze"], axis, c, a0, a1, base + RAIL_H, base + RAIL_H + 0.04, 0.05)
                # I-4 fix M7: a bronze post at each end and about every 1.2 m (rails floated between fixings)
                npost = max(1, int(round((a1 - a0) / 1.2)))
                for kk in range(npost + 1):
                    aa = a0 + (a1 - a0) * kk / npost
                    if axis == "x": box("rail_post", M["bronze"], c - 0.03, aa - 0.03, base, c + 0.03, aa + 0.03, base + RAIL_H, bevel=0)
                    else: box("rail_post", M["bronze"], aa - 0.03, c - 0.03, base, aa + 0.03, c + 0.03, base + RAIL_H, bevel=0)
                WALLS2D.append((level, *((c - 0.05, a0, c + 0.05, a1) if axis == "x" else (a0, c - 0.05, a1, c + 0.05))))
    # door leaves: closed in the wall, or open at 92 degrees about the hinge (shell 'state_in_render')
    for d in all_doors:
        if str(d.get("swing", "")).startswith("none"):
            continue                       # open passages (hall-vest, bedroom4-hall): no leaf
        leaf(d, M)
    return count


def leaf(d, M):
    base = base_of(d["level"]); s0, s1 = d["span"]; at = d["at"]; axis = d["axis"]
    t = 0.045; L = s1 - s0
    mat = M["oak_vy_thin"] if axis == "y" else M["oak_vx_thin"]
    is_open = "open" in str(d.get("state_in_render", "closed"))
    if d["id"] in ("entry",):
        mat = M["walnut_vx"]
    if d["id"] == "lift-door":
        mat = M["steel"]
    if not is_open or d.get("hinge") is None:
        if axis == "x": box("door_leaf", mat, at - t / 2, s0, base, at + t / 2, s1, base + DOOR_H, bevel=0.002)
        else: box("door_leaf", mat, s0, at - t / 2, base, s1, at + t / 2, base + DOOR_H, bevel=0.002)
        DOOR_LEAVES.append(dict(id=d["id"], state="closed"))
        return
    hinge_low = d["hinge"].startswith(("south", "west"))
    hy = s0 if hinge_low else s1           # the hinge coordinate along the wall
    # direction of the leaf from the hinge, and the room side it must swing into
    room = ROOMS.get(d.get("swing_into"))
    if room is None: side = 1.0
    else:
        rx0, ry0, rx1, ry1 = room["rect"]
        side = (((rx0 + rx1) / 2) - at) if axis == "x" else (((ry0 + ry1) / 2) - at)
        side = 1.0 if side > 0 else -1.0
    dirv = (0.0, 1.0 if hinge_low else -1.0) if axis == "x" else (1.0 if hinge_low else -1.0, 0.0)
    chosen = None
    for ang in (92.0, -92.0):
        th = math.radians(ang)
        vx = dirv[0] * math.cos(th) - dirv[1] * math.sin(th); vy = dirv[0] * math.sin(th) + dirv[1] * math.cos(th)
        comp = vx if axis == "x" else vy
        if comp * side > 0: chosen = th; break
    if chosen is None: chosen = math.radians(92.0)
    if axis == "x":
        hx, hyc = at, hy
        box("door_leaf_open", mat, at - t / 2, hy, base, at + t / 2, hy + (L if hinge_low else -L), base + DOOR_H,
            bevel=0.002, rot=chosen, pivot=(hx, hyc))
        # the leaf is drawn from hinge to free end; the box above is closed-length, so rotate about the hinge
    else:
        hxc = hy
        box("door_leaf_open", mat, hy, at - t / 2, base, hy + (L if hinge_low else -L), at + t / 2, base + DOOR_H,
            bevel=0.002, rot=chosen, pivot=(hxc, at))
    DOOR_LEAVES.append(dict(id=d["id"], state="open92", rot_deg=round(math.degrees(chosen)), hinge=d["hinge"]))


# =============================================================================== stair
def build_stair(M):
    """Dog-leg: east flight rises from the north foot (vestibule) south to the turn landing; west flight rises north to the upper head."""
    R = RISE; T = RUN_TREAD
    s = STAIR
    # turn landing block (solid, oak top at the landing height)
    box("stair_landing", M["plaster"], s["x0"], s["y0"], LOW_Z, s["x1"], s["land_y1"], STAIR_LAND_Z - 0.03, bevel=0)
    box("stair_landing_top", M["oak"], s["x0"], s["y0"], STAIR_LAND_Z - 0.03, s["x1"], s["land_y1"], STAIR_LAND_Z, bevel=0.003)
    reg_solid("lower", (s["x0"], s["y0"], s["x1"], s["land_y1"]), STAIR_LAND_Z, "stair", "stair_landing")

    def steps(y0, dirn, z_base, first_k):
        pts = [(y0, z_base)]
        for i in range(N_PER_FLIGHT):
            yi = y0 + dirn * i * T
            zi = z_base + (i + 1) * R if z_base == 0 else (first_k + i + 1) * R
            pts += [(yi, zi), (yi + dirn * T, zi)]
        zend = pts[-1][1]
        yend = pts[-1][0]
        pts += [(yend, zend - 0.25), (y0, z_base - 0.25 if z_base else -0.25)]
        return pts
    # east flight: foot at the north end (y 2.74, z 0), climbing south (dirn -1) to the landing (z 9R)
    east = steps(STAIR["flight_y1"], -1, 0, 0)
    prism_yz("stair_east_flight", M["oak"], east, STAIR["east"][0], STAIR["east"][1])
    # west flight: starts on the landing (y 0.31, z 9R), climbing north (dirn +1) to the upper head (z 18R)
    west = steps(STAIR["flight_y0"], +1, STAIR_LAND_Z, N_PER_FLIGHT)
    prism_yz("stair_west_flight", M["oak"], west, STAIR["west"][0], STAIR["west"][1])
    reg_solid("lower", (STAIR["east"][0], STAIR["flight_y0"], STAIR["east"][1], STAIR["flight_y1"]), STAIR_LAND_Z, "stair", "stair_east")
    reg_solid("lower", (STAIR["west"][0], STAIR["flight_y0"], STAIR["west"][1], STAIR["flight_y1"]), UP_Z, "stair", "stair_west")
    # glass balustrade on the well side of each flight, 0.95 m above the nosings, with a bronze handrail
    rail_h = 0.95
    e_pts = [(STAIR["flight_y1"], R), (STAIR["flight_y0"], N_PER_FLIGHT * R), (STAIR["flight_y0"], N_PER_FLIGHT * R + rail_h), (STAIR["flight_y1"], R + rail_h)]
    prism_yz("stair_glass_east", M["rail_glass"], e_pts, STAIR["east"][0] - 0.012, STAIR["east"][0] + 0.012)
    prism_yz("stair_rail_east", M["bronze"], [(y, z + 0.0) for (y, z) in [(STAIR["flight_y1"], R + rail_h), (STAIR["flight_y0"], N_PER_FLIGHT * R + rail_h), (STAIR["flight_y0"], N_PER_FLIGHT * R + rail_h + 0.04), (STAIR["flight_y1"], R + rail_h + 0.04)]],
             STAIR["east"][0] - 0.02, STAIR["east"][0] + 0.02)
    w_pts = [(STAIR["flight_y0"], STAIR_LAND_Z), (STAIR["flight_y1"], 2 * N_PER_FLIGHT * R), (STAIR["flight_y1"], 2 * N_PER_FLIGHT * R + rail_h), (STAIR["flight_y0"], STAIR_LAND_Z + rail_h)]
    prism_yz("stair_glass_west", M["rail_glass"], w_pts, STAIR["west"][1] - 0.012, STAIR["west"][1] + 0.012)
    prism_yz("stair_rail_west", M["bronze"], [(STAIR["flight_y0"], STAIR_LAND_Z + rail_h), (STAIR["flight_y1"], 2 * N_PER_FLIGHT * R + rail_h),
                                             (STAIR["flight_y1"], 2 * N_PER_FLIGHT * R + rail_h + 0.04), (STAIR["flight_y0"], STAIR_LAND_Z + rail_h + 0.04)],
             STAIR["west"][1] - 0.02, STAIR["west"][1] + 0.02)
    # upper void edge at the stair head: the well edge is railed in build_walls (rail records)
    return dict(rise=N_RISERS * R, riser=R, tread=T, landing_z=STAIR_LAND_Z)


# =============================================================================== floors, ceilings, slabs
def build_floors_and_slabs(M, C_CEIL):
    lower = level_pieces("lower"); upper = level_pieces("upper")
    up_solid = [p["rect"] for p in upper]
    for p in lower:
        if p["hole"]: continue
        m = M[FLOOR.get(p["id"], "floor")]
        x0, y0, x1, y1 = p["rect"]
        # lower floors: skip the area under the stair (stair stands on the floor, floor kept under it)
        box("floor_L", m, x0, y0, -0.06, x1, y1, 0.0, bevel=0)
    for p in upper:
        if p["hole"]: continue
        m = M[FLOOR.get(p["id"], "floor")]
        x0, y0, x1, y1 = p["rect"]
        box("floor_U", m, x0, y0, UP_Z - 0.06, x1, y1, UP_Z, bevel=0)
        box("slab", M["concrete"], x0, y0, H_SLAB, x1, y1, UP_Z - 0.06, bevel=0)
        if not p["id"].endswith("balcony-south"):    # roof slab above the upper false ceiling (A: 6.495 soffit)
            box("roof_U", M["concrete"], x0, y0, UP_TOP, x1, y1, UP_TOP + ROOF_T, bevel=0)
    # I-4 fix M9: the 0.08 m strip between the upper stair head (y 2.75) and the landing (y 2.83) had no floor (black gap)
    box("floor_U_gap", M["floor"], 5.35, 2.75, UP_Z - 0.06, 7.98, 2.83, UP_Z, bevel=0)
    # lower roof: lower floor not under any upper piece (service roofs and courts, A)
    roof_n = 0
    for p in lower:
        if p["hole"]: continue
        for rc in rect_minus(p["rect"], up_solid):
            if (rc[2] - rc[0]) * (rc[3] - rc[1]) < 0.01: continue
            box("roof_L", M["concrete"], rc[0], rc[1], H_SLAB, rc[2], rc[3], UP_Z, bevel=0)
            roof_n += 1
    return roof_n


def tray_ceiling(rect, z, tray, M, C_CEIL, kind):
    """Ceiling board over the whole room (tray interior in the same ceiling material: no dark coffer); the cove light sits only
    on the inner rim of the tray, 70 mm wide, emitting 2700 K."""
    x0, y0, x1, y1 = rect; a0, b0, a1, b1 = tray
    box("ceil", M["ceiling"], x0, y0, z, x1, y1, z + 0.02, bevel=0.002, coll=C_CEIL)
    s = 0.07
    for (p0, q0, p1, q1) in [(a0, b0, a1, b0 + s), (a0, b1 - s, a1, b1), (a0, b0, a0 + s, b1), (a1 - s, b0, a1, b1)]:
        box("cove", M["cove"], p0, q0, z + 0.02, p1, q1, z + 0.03, bevel=0, coll=C_CEIL)


def build_ceilings(M, C_CEIL):
    """False ceilings per room at 2.85 m above each floor (kitchen 2.75), double-height and stair-shaft plates at DH_CEIL."""
    n = 0
    for level in ("lower", "upper"):
        base = base_of(level)
        for p in level_pieces(level):
            if p["hole"] or p["id"] in NO_CEILING: continue
            z = base + (KC if p["id"] == "L-kitchen" else H_FC)
            if p["id"] in COVED and (p["rect"][2] - p["rect"][0]) > 2.2 and (p["rect"][3] - p["rect"][1]) > 2.2:
                x0, y0, x1, y1 = p["rect"]; ins = 0.7
                tray = (x0 + ins, y0 + ins, x1 - ins, y1 - ins)
                tray_ceiling(p["rect"], z, tray, M, C_CEIL, p["id"])
            else:
                box("ceil", M["ceiling"], p["rect"][0], p["rect"][1], z, p["rect"][2], p["rect"][3], z + 0.02, bevel=0.002, coll=C_CEIL)
            n += 1
    # double-height top plate (above lower dh rooms) and stair-shaft top plate (above the upper stair opening): A
    # top of the double-height volumes and stair shaft: the three upper openings (non-overlapping; they cover the lower dh rooms)
    plates = [ROOMS["U-stair"]["rect"], ROOMS["U-void"]["rect"], ROOMS["U-double-height-balcony-below"]["rect"]]
    for rc in plates:
        box("dh_plate", M["ceiling"], rc[0], rc[1], DH_CEIL, rc[2], rc[3], DH_CEIL + 0.02, bevel=0.002, coll=C_CEIL)
    return n


# =============================================================================== furniture (shell fixtures + P items)
def apath(src, name):
    if src == "p2":
        for r in ("1k", "2k"):
            p = os.path.join(P2, name, f"{name}_{r}.gltf")
            if os.path.exists(p): return p
        raise FileNotFoundError(name)
    if src == "p6":
        return os.path.join(kit2.P6, name, f"{name}_2k.gltf")
    return os.path.join(P7, name + "_extracted", "scene.gltf")


def world_aabb(objs):
    pts = [o.matrix_world @ Vector(c) for o in objs if o.type == "MESH" for c in o.bound_box]
    if not pts: return None
    return (min(p.x for p in pts), min(p.y for p in pts), max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts))


_MAT = {}


def dress_chair(objs, M, tag):
    """Replace every slot of an imported seat: frame-like names get walnut, everything else oat boucle (no black surfaces)."""
    names = set()
    for o in objs:
        if o.type != "MESH": continue
        for slot in o.material_slots:
            m = slot.material
            n = m.name.lower() if m else "none"
            names.add(n)
            frame = any(k in n for k in ("leg", "metal", "frame", "steel", "wood", "base", "chrome", "alum", "iron", "black"))
            slot.material = M["walnut"] if frame else M["oat"]
    print("V2_CHAIR", tag, sorted(names), flush=True)


def place_asset(level, src, name, cx, cy, rot, fit, tag, kind="tall", recol=None, head=None, scale=None):
    base = base_of(level)
    root, size, objs = import_gltf(apath(src, name), cx, cy, rot, base, fit, scale, None, tag, head)
    if recol: recolor(objs, *recol)
    if tag.startswith(("chair_", "balc_chair", "landing_chair", "lounge")):
        dress_chair(objs, _MAT, tag)          # the library chairs arrive with black/unusable slots: fabric seat, walnut frame
    bb = world_aabb(objs)
    if bb: reg_solid(level, (bb[0], bb[1], bb[2], bb[3]), bb[4] - base, kind, tag)
    return objs


def solid(level, rect, z_top, kind, name):
    reg_solid(level, rect, z_top, kind, name)


def wardrobe_b(level, x0, y0, x1, y1, face, M, h=2.55, n=4, mat=None, pull=True):
    """Built-in wardrobe: oak leaves, bronze pulls; registered as a tall solid."""
    m = mat or (M["oak_vx_thin"] if face in ("+x", "-x") else M["oak_vy_thin"])
    box("wd_carcass", M["plaster"], x0, y0, base_of(level), x1, y1, base_of(level) + h, bevel=0.003)
    if face in ("+x", "-x"):
        L = y1 - y0; xf = x1 if face == "+x" else x0
        for i in range(n):
            a = y0 + i * L / n; b = y0 + (i + 1) * L / n
            fx0, fx1 = (xf, xf + 0.02) if face == "+x" else (xf - 0.02, xf)
            box("wd_door", m, fx0, a + 0.003, base_of(level) + 0.02, fx1, b - 0.003, base_of(level) + h - 0.03, bevel=0.002)
    else:
        L = x1 - x0; yf = y1 if face == "+y" else y0
        for i in range(n):
            a = x0 + i * L / n; b = x0 + (i + 1) * L / n
            fy0, fy1 = (yf, yf + 0.02) if face == "+y" else (yf - 0.02, yf)
            box("wd_door", m, a + 0.003, fy0, base_of(level) + 0.02, b - 0.003, fy1, base_of(level) + h - 0.03, bevel=0.002)
    solid(level, (x0, y0, x1, y1), base_of(level) + h, "tall", "wardrobe")


def bath(level, M, wc, basin, wc_rot=0.0, basin_rot=0.0, tag="bath"):
    """Procedural WC + vanity basin (like toilet 2 in rooms2.py). wc = (x, y); basin = (x, y, length_along_x_bool)."""
    b = base_of(level); x, y = wc
    box(f"{tag}_wc_bowl", M["ceramic"], x - 0.19, y - 0.25, b + 0.0, x + 0.19, y + 0.25, b + 0.40, bevel=0.05, seg=3, rot=wc_rot, pivot=(x, y))
    box(f"{tag}_wc_tank", M["ceramic"], x - 0.20, y + 0.23, b + 0.0, x + 0.20, y + 0.36, b + 0.80, bevel=0.01, rot=wc_rot, pivot=(x, y))
    solid(level, (x - 0.22, y - 0.27, x + 0.22, y + 0.38), b + 0.8, "low", f"{tag}_wc")
    bx, by = basin
    box(f"{tag}_vanity", M["oak"], bx - 0.3, by - 0.25, b, bx + 0.3, by + 0.25, b + 0.82, bevel=0.005)
    box(f"{tag}_vtop", M["calacatta"], bx - 0.32, by - 0.27, b + 0.82, bx + 0.32, by + 0.27, b + 0.85, bevel=0.004)
    lathe(f"{tag}_basin", M["ceramic"], bx, by, [(0.0, b + 0.85), (0.16, b + 0.85), (0.19, b + 0.92), (0.17, b + 0.94), (0.12, b + 0.9), (0.0, b + 0.89)])
    solid(level, (bx - 0.32, by - 0.27, bx + 0.32, by + 0.27), b + 0.85, "low", f"{tag}_vanity")


def mirror_mat():
    """Polished metal mirror (reflects the room; 0.02 roughness)."""
    m = bpy.data.materials.new("mirror"); m.use_nodes = True; nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (0.90, 0.91, 0.92, 1.0)
    b.inputs["Metallic"].default_value = 1.0; b.inputs["Roughness"].default_value = 0.02
    return m


def toilet2_fit(M):
    """I-4 fix H1 (D11 bathroom, toilet 2). Room rect x -0.07..5.26, y 3.79..5.79 (S, sheet 5.33 x 1.91 m).
    Sheet (S): WC footprint x 1.32..1.64, y 5.01..5.49; vanity x 2.01..3.02 along the north wall (y 5.17..5.49).
    Proposal (P, logged in I4_fix_report): WC pan 0.36 x 0.55 m, wall-hung on a carrier wall (x 1.20..1.32), 0.40 m seat height;
    vessel basin 0.55 m wide with tap, mirror over the vanity; shower at the east end (x 4.30..5.14) with glass screens;
    tile on the west, east and north walls, calacatta stone behind the vanity; towel rail on the east wall."""
    b = UP_Z
    # wall finish (P): tile on the interior faces (wall faces: exterior 0.20 m thick centred on the rect edge, int 0.15 m)
    tile = M["bath_tile"]
    box("t2_tile_w", tile, 0.030, 3.865, b, 0.042, 5.678, b + 2.40, bevel=0)           # west face
    box("t2_tile_n", M["calacatta"], 0.03, 5.678, b, 5.16, 5.690, b + 2.40, bevel=0)  # north face: stone (vanity wall)
    box("t2_tile_e", tile, 5.148, 3.865, b, 5.160, 5.678, b + 2.40, bevel=0)           # east face
    # wall-hung WC (S footprint, P size 0.36 x 0.55): carrier wall with the cistern, pan cantilevered, seat ring
    box("t2_wc_carrier", tile, 1.20, 4.90, b, 1.32, 5.60, b + 1.25, bevel=0.004)
    box("t2_wc_pan", M["ceramic"], 1.32, 4.975, b + 0.24, 1.68, 5.525, b + 0.42, bevel=0.04, seg=3)
    box("t2_wc_seat", M["ceramic"], 1.33, 5.00, b + 0.42, 1.67, 5.50, b + 0.45, bevel=0.012, seg=3)
    box("t2_wc_flush", M["steel"], 1.318, 5.18, b + 0.95, 1.332, 5.30, b + 1.05, bevel=0.002)   # on the carrier's east (room) face
    solid("upper", (1.20, 4.90, 1.68, 5.60), b + 0.45, "low", "t2_wc")
    # vanity on the north wall (S footprint x 2.01..3.02): oak cabinet, calacatta top, vessel basin 0.55 m, tap
    box("t2_vanity", M["oak"], 2.01, 5.42, b, 3.02, 5.66, b + 0.85, bevel=0.004)
    box("t2_vtop", M["calacatta"], 1.99, 5.40, b + 0.85, 3.04, 5.67, b + 0.87, bevel=0.003)
    box("t2_basin", M["ceramic"], 2.245, 5.44, b + 0.87, 2.795, 5.64, b + 0.98, bevel=0.02, seg=3)
    cyl("t2_tap_stem", M["steel"], 2.52, 5.60, b + 0.87, b + 1.12, 0.016, bevel=0)
    box("t2_tap_spout", M["steel"], 2.51, 5.50, b + 1.07, 2.53, 5.61, b + 1.10, bevel=0.002)
    solid("upper", (1.99, 5.40, 3.04, 5.67), b + 0.87, "low", "t2_vanity")
    # mirror over the vanity (P), in front of the stone wall
    box("t2_mirror", mirror_mat(), 2.00, 5.666, b + 1.22, 3.03, 5.678, b + 1.95, bevel=0)
    # shower at the east end (P): tray, two glass screens with black metal posts, wall head
    box("t2_shower_tray", M["ceramic"], 4.30, 3.90, b, 5.14, 4.86, b + 0.04, bevel=0.01)
    box("t2_shower_glass_w", M["glass"], 4.296, 3.90, b + 0.04, 4.308, 4.86, b + 2.00, bevel=0)
    box("t2_shower_glass_s", M["glass"], 4.30, 3.896, b + 0.04, 5.14, 3.908, b + 2.00, bevel=0)
    for (x_, y_) in ((4.296, 4.86), (4.30, 3.90), (5.14, 3.90)):
        box("t2_shower_post", M["black_metal"], x_ - 0.02, y_ - 0.02, b + 0.04, x_ + 0.02, y_ + 0.02, b + 2.00, bevel=0)
    box("t2_shower_head", M["steel"], 5.10, 4.25, b + 1.95, 5.145, 4.40, b + 2.10, bevel=0.004)
    box("t2_shower_arm", M["steel"], 5.12, 4.30, b + 2.00, 5.16, 4.34, b + 2.02, bevel=0)
    solid("upper", (4.30, 3.90, 5.14, 4.86), b + 2.0, "tall", "t2_shower")
    # towel rail on the east wall (P): steel bar on two brackets, one towel
    box("t2_towel_bar", M["steel"], 5.105, 5.00, b + 1.00, 5.125, 5.50, b + 1.02, bevel=0.002)
    for yy in (4.99, 5.49):
        box("t2_towel_bracket", M["steel"], 5.125, yy, b + 0.97, 5.148, yy + 0.02, b + 1.05, bevel=0)
    box("t2_towel", M["oat"], 5.095, 5.06, b + 0.88, 5.125, 5.44, b + 1.00, bevel=0.01, seg=2)


def build_fixtures(M, C_CEIL):
    """Furniture from the shell's fixtures (sheet footprints), P items, and bathrooms. Returns the list of placed tags."""
    global _MAT
    _MAT = M
    placed = []
    # ----- lower
    # bedroom 1: bed (headboard west, moved 0.25 m west of the sheet box, which overlapped the east wardrobe (C8))
    place_asset("lower", "p7", "bed_c713701e", 3.50, 1.49, 0.0, ("max", 2.05), "bed_b1", recol=None, head=(-1, 0))
    for yy in (0.6, 2.4):
        place_asset("lower", "p7", "nightstand_65bf3027", 2.17, yy, math.pi / 2, ("z", 0.5), "ns_b1", kind="low")
    for xx in (0.90, 1.60):
        place_asset("lower", "p2", "modern_arm_chair_01", xx, 0.42, math.pi, None, "chair_b1", kind="low", scale=0.8)
    wardrobe_b("lower", 0.0, 0.91, 0.62, 3.73, "+x", M, n=4)
    wardrobe_b("lower", 4.59, 0.16, 5.33, 2.83, "-x", M, n=4)
    rug_rect_b("lower", 1.9, 0.9, 4.1, 3.2, M)
    # double-height living: sectional (two pieces, shortened at the corner C9), coffee tables, floor sofa, planter
    place_asset("lower", "p7", "sofa_ac92f6e9", 12.00, 2.735, 0.0, ("x", 0.96), "sofa_L", kind="tall", recol=((0.44, 0.36, 0.27), (0.92, 0.83, 0.70), 0.25))  # P8 O-2 (approved, revised): was (11.865, 3.235) fit 1.23; arm shortened 0.27 m and moved east so the passage clears 0.4 m (see FIXES.md)
    place_asset("lower", "p7", "sofa_ac92f6e9", 13.075, 1.945, -math.pi / 2, ("x", 2.93), "sofa_long", kind="tall", recol=((0.44, 0.36, 0.27), (0.92, 0.83, 0.70), 0.25))
    place_asset("lower", "p2", "modern_coffee_table_01", 11.885, 1.71, math.pi / 2, ("max", 1.2), "coffee", kind="low")
    place_asset("lower", "p7", "sofa_ac92f6e9", 11.49, -0.08, math.pi, ("x", 2.18), "sofa_floor", kind="tall", recol=((0.44, 0.36, 0.27), (0.92, 0.83, 0.70), 0.25))
    rug_rect_b("lower", 10.3, 0.9, 13.0, 3.3, M)
    cyl("planter_L", M["ceramic_dark"], 13.10, -0.25, LOW_Z, 0.6, 0.36, bevel=0)
    gltf("pachira_aquatica_01", 13.10, -0.25, 0.0, z=0.6, pick="tallest")
    solid("lower", (12.74, -0.61, 13.46, 0.11), 1.6, "tall", "planter")
    # double-height balcony: table and two chairs (sheet box 1.33 x 0.48 m)
    cyl("balc_table", M["travertine"], 11.70, 5.95, LOW_Z, 0.72, 0.2, bevel=0.004)
    solid("lower", (11.5, 5.75, 11.9, 6.15), 0.72, "low", "balc_table")
    place_asset("lower", "p2", "modern_arm_chair_01", 10.95, 5.95, math.pi / 2, None, "balc_chair", kind="low", scale=0.8)
    place_asset("lower", "p2", "modern_arm_chair_01", 12.45, 5.95, -math.pi / 2, None, "balc_chair", kind="low", scale=0.8)
    # dining: travertine table (sheet box 2.48 x 0.99), six chairs, pendant
    box("dtable", M["travertine"], 10.16, 7.86, 0.735, 12.64, 8.85, 0.765, bevel=0.008, seg=4)
    for xx in (10.55, 12.25):
        box("dleg", M["walnut"], xx - 0.05, 8.2, LOW_Z, xx + 0.05, 8.5, 0.735, bevel=0.012, seg=4)
    solid("lower", (10.16, 7.86, 12.64, 8.85), 0.765, "low", "dtable")
    for xx in (10.55, 11.40, 12.25):
        place_asset("lower", "p7", "dining_chair_3503f197", xx, 7.585, math.pi, ("z", 0.94), "chairS", kind="low",
                    recol=((0.40, 0.31, 0.23), (0.88, 0.75, 0.60), 0.0, 2.2))
        place_asset("lower", "p7", "dining_chair_3503f197", xx, 9.125, 0.0, ("z", 0.94), "chairN", kind="low",
                    recol=((0.40, 0.31, 0.23), (0.88, 0.75, 0.60), 0.0, 2.2))
    torus("pend_ring", M["bronze"], 11.40, 8.40, 2.00, 0.42, 0.012)
    cyl("pend_wire", M["black_metal"], 11.40, 8.40, 2.00, H_FC, 0.0015, bevel=0)
    lathe("pend_bowl", M["ceramic_dark"], 11.40, 8.40, [(0.0, 1.88), (0.2, 1.88), (0.24, 1.93), (0.0, 1.93)])
    # kitchen: hob (sheet strip), hood, counters and tall units on the west run (P)
    box("hob", M["black_glass"], 6.43, 11.30, 0.9, 7.04, 11.94, 0.906, bevel=0.002)
    box("hood_plate", M["steel"], 6.43, 11.20, 1.62, 7.04, 12.00, 1.68, bevel=0.004)
    box("hood_body", M["steel"], 6.43, 11.20, 1.68, 6.90, 12.00, 2.25, bevel=0.004)     # chimney hood over the hob
    # WP-S1 D6: the kitchen west wall is an exterior 0.20 m wall centred on x 6.43 (face x 6.53, lower_ext probe 2026-11-28); the old splash (x 6.44..6.50) was buried in it
    # and read as plaster. The splash now sits on the wall face; the hood zone (y 11.20..12.00) is filled up to the hood plate at 1.62 m.
    box("k_backsplash", M["calacatta"], 6.535, 9.05, 0.93, 6.55, 13.20, 1.50, bevel=0)  # calacatta splashback behind the run (wall face)
    box("k_backsplash_hood", M["calacatta"], 6.535, 11.20, 1.50, 6.55, 12.00, 1.62, bevel=0)  # fills the blank gap behind the hood
    box("k_hob_glass", M["black_glass"], 6.44, 11.30, 0.905, 7.00, 11.94, 0.912, bevel=0)  # hob glass on the counter (reads as a hob)
    for hy in (11.45, 11.80):
        cyl("hob_ring", M["frame"], 6.70, hy, 0.912, 0.915, 0.07, bevel=0)
    box("k_base_a", M["lacquer"], 6.43, 9.05, 0.1, 7.03, 11.25, 0.86, bevel=0.002)
    box("k_base_b", M["lacquer"], 6.43, 11.99, 0.1, 7.03, 13.19, 0.86, bevel=0.002)
    box("k_top_a", M["calacatta"], 6.41, 9.01, 0.86, 7.05, 13.2, 0.9, bevel=0.003)
    solid("lower", (6.43, 9.05, 7.03, 13.2), 0.9, "low", "k_run")
    box("k_tall", M["oak_vx"], 6.43, 13.20, 0.0, 7.03, 13.81, 2.4, bevel=0.002)
    box("k_handle", M["steel"], 7.03, 13.35, 0.9, 7.06, 13.45, 1.7, bevel=0.003)
    box("k_oven", M["black_glass"], 7.03, 13.25, 0.35, 7.05, 13.75, 0.95, bevel=0.002)      # oven in the tall column
    box("k_oven_bar", M["steel"], 7.05, 13.28, 0.96, 7.08, 13.72, 0.99, bevel=0.003)
    solid("lower", (6.43, 13.20, 7.03, 13.81), 2.4, "tall", "fridge_tall")
    # upper cabinets on the west run (A/P), kept clear of the hood at y 11.25-11.99
    box("k_upper_a", M["oak_vx"], 6.43, 9.05, 1.5, 6.93, 11.22, 2.4, bevel=0.002)
    box("k_upper_b", M["oak_vx"], 6.43, 12.0, 1.5, 6.93, 13.2, 2.4, bevel=0.002)
    solid("lower", (6.43, 9.05, 6.93, 11.22), 2.4, "tall", "k_upper_a")
    solid("lower", (6.43, 12.0, 6.93, 13.2), 2.4, "tall", "k_upper_b")
    # breakfast counter with two stools (P), south of the north run, well clear of node D6
    box("bk_body", M["oak"], 7.15, 12.65, 0.0, 8.95, 13.30, 0.90, bevel=0.003)
    box("bk_top", M["calacatta"], 7.12, 12.62, 0.90, 8.98, 13.33, 0.93, bevel=0.003)
    solid("lower", (7.15, 12.65, 8.95, 13.30), 0.93, "low", "bk_counter")
    for sx in (7.60, 8.30):
        cyl("stool_seat", M["oat"], sx, 12.25, 0.62, 0.68, 0.19, bevel=0.02)
        cyl("stool_leg", M["walnut"], sx, 12.25, 0.0, 0.62, 0.02, bevel=0)
        solid("lower", (sx - 0.2, 12.05, sx + 0.2, 12.45), 0.68, "low", "stool")
    # vestibule: console and mirror on the north wall (P)
    box("v_console", M["walnut"], 6.60, 4.52, 0.2, 7.80, 4.94, 0.82, bevel=0.005)
    box("v_mirror", M["bronze"], 6.70, 4.93, 1.0, 7.70, 4.945, 2.05, bevel=0.01)
    solid("lower", (6.60, 4.52, 7.80, 4.94), 0.82, "low", "v_console")
    # court: bench, planter (P); lift door closed
    box("court_bench", M["oak"], 2.0, 9.0, 0.0, 3.4, 9.5, 0.44, bevel=0.01)
    box("court_bench_pad", M["oat"], 2.0, 9.0, 0.44, 3.4, 9.5, 0.5, bevel=0.025, seg=3)
    solid("lower", (2.0, 9.0, 3.4, 9.5), 0.5, "low", "court_bench")
    cyl("court_planter", M["ceramic_dark"], 5.8, 8.7, LOW_Z, 0.6, 0.4, bevel=0)
    gltf("pachira_aquatica_01", 5.8, 8.7, 0.0, z=0.6, pick="tallest")
    solid("lower", (5.4, 8.3, 6.2, 9.1), 1.6, "tall", "court_planter")
    # balcony south (P): two lounge chairs and a planter; same on the upper balcony (node D14 keeps clear of them)
    for lvl in ("lower", "upper"):
        base = base_of(lvl)
        # I-4 fix M4/M7: the balcony is 1.06 m deep (y -1.17..-0.11), so the pair moves 0.08 m off the rail; the upper pair also
        # moves 0.5 m east, away from the D14 lens (was 0.6 m, now about 1.1 m clear of the lens)
        cx_ = (3.95, 4.85) if lvl == "upper" else (3.45, 4.58)
        # WP-V3 (NIGHT3): the upper balcony lounge pair is removed. It sat 0.9 m from the D14 lens (R2-H1); the balcony keeps its planter.
        if lvl == "lower":
            place_asset(lvl, "p2", "mid_century_lounge_chair", cx_[0], -0.60, math.pi / 2, None, "lounge", kind="low", scale=0.9)
            place_asset(lvl, "p2", "mid_century_lounge_chair", cx_[1], -0.60, -math.pi / 2, None, "lounge", kind="low", scale=0.9)
        cyl("bal_planter", M["ceramic_dark"], 0.4, -0.7, base, base + 0.5, 0.3, bevel=0)
        solid(lvl, (0.1, -1.0, 0.7, -0.4), base + 0.5, "low", "bal_planter")
    # toilet 1 (lower) and powder: procedural baths
    bath("lower", M, wc=(1.36, 4.16), basin=(0.6, 5.42), wc_rot=0.0, basin_rot=0.0, tag="toilet1")
    bath("lower", M, wc=(7.25, 5.55), basin=(8.36, 5.6), wc_rot=math.pi / 2, tag="powder")
    # store (P): shelving on the east wall
    box("store_shelf", M["oak"], 8.36, 7.5, 0.0, 8.61, 8.8, 2.2, bevel=0.004)
    solid("lower", (8.36, 7.5, 8.61, 8.8), 2.2, "tall", "store_shelf")
    # wash (P): counter with washing machine on the north side
    box("wash_counter", M["lacquer"], 10.0, 11.75, 0.0, 13.3, 12.0, 0.9, bevel=0.003)
    box("washer", M["ceramic"], 12.6, 10.4, 0.0, 13.35, 11.1, 0.85, bevel=0.01)
    solid("lower", (10.0, 11.75, 13.3, 12.0), 0.9, "low", "wash_counter")
    solid("lower", (12.6, 10.4, 13.35, 11.1), 0.85, "low", "washer")
    # ----- upper
    place_asset("upper", "p7", "bed_c713701e", 3.50, 1.49, 0.0, ("max", 2.05), "bed_b2", head=(-1, 0))
    for yy in (0.6, 2.4):
        place_asset("upper", "p7", "nightstand_65bf3027", 2.17, yy, math.pi / 2, ("z", 0.5), "ns_b2", kind="low")
    for xx in (3.40, 4.10):   # P8 O-1 (approved 2026-12-01): moved off the bedroom-2 glazing line onto the balcony, clear of the slider walk
        place_asset("upper", "p2", "modern_arm_chair_01", xx, -0.62, math.pi, None, "chair_b2", kind="low", scale=0.8)
    wardrobe_b("upper", 0.04, 0.80, 0.62, 3.73, "+x", M, n=4)
    wardrobe_b("upper", 4.65, 0.69, 5.29, 2.83, "-x", M, n=4)
    rug_rect_b("upper", 1.9, 0.9, 4.2, 3.0, M)
    # toilet 2 (upper): I-4 fix H1, see toilet2_fit()
    toilet2_fit(M)
    # landing: two reading chairs (sheet box 0.53 x 1.54)
    place_asset("upper", "p2", "mid_century_lounge_chair", 5.80, 4.10, math.pi / 2, None, "landing_chair", kind="low", scale=0.85)
    place_asset("upper", "p2", "mid_century_lounge_chair", 5.80, 5.00, -math.pi / 2, None, "landing_chair", kind="low", scale=0.85)
    # puja (P): travertine niche with a brass bowl; no figures, no text
    box("puja_plinth", M["travertine"], 6.70, 5.87, 0.0, 8.30, 6.24, 0.5, bevel=0.005)
    box("puja_niche", M["pocket"], 7.05, 5.95, 0.5, 7.95, 6.20, 1.4, bevel=0)
    lathe("puja_bowl", M["bronze"], 7.50, 6.07, [(0.0, 0.9), (0.08, 0.9), (0.12, 0.96), (0.09, 0.99), (0.0, 0.99)])
    box("puja_shelf", M["travertine"], 6.95, 5.87, 1.4, 8.05, 6.24, 1.44, bevel=0.003)
    solid("upper", (6.70, 5.87, 8.30, 6.24), 1.5, "low", "puja")
    # bedroom 4: bed (sheet box 1.92 x 1.76, headboard west), wardrobes, chairs
    bed4 = place_asset("upper", "p7", "bed_c713701e", 7.40, 11.28, 0.0, ("max", 2.05), "bed_b4", head=(-1, 0))
    for yy in (10.0, 12.5):
        place_asset("upper", "p7", "nightstand_65bf3027", 6.65, yy, math.pi / 2, ("z", 0.5), "ns_b4", kind="low")
    wardrobe_b("upper", 6.43, 9.04, 7.90, 9.62, "+y", M, n=4)   # P8 journey: shortened 0.7 m (was x1 8.60) to free the bedroom-4 vantage (approved furniture compromise)
    wardrobe_b("upper", 9.42, 10.40, 9.74, 12.16, "-x", M, n=2)
    place_asset("upper", "p2", "modern_arm_chair_01", 7.70, 13.50, math.pi, None, "chair_b4", kind="low", scale=0.8)
    place_asset("upper", "p2", "modern_arm_chair_01", 8.50, 13.50, math.pi, None, "chair_b4", kind="low", scale=0.8)
    # bedroom 3: bed (headboard west, sheet box 1.91 x 1.65), wardrobe on the east wall, nightstands
    bed3 = place_asset("upper", "p7", "bed_c713701e", 10.80, 8.875, 0.0, ("max", 2.05), "bed_b3", head=(-1, 0))
    for yy in (7.75, 10.10):
        place_asset("upper", "p7", "nightstand_65bf3027", 10.12, yy, math.pi / 2, ("z", 0.5), "ns_b3", kind="low")
    wardrobe_b("upper", 13.24, 8.05, 13.58, 9.70, "-x", M, n=2)
    # toilets 3 and 4 and the servant toilet: procedural (sheet fixtures not drawn)
    bath("upper", M, wc=(6.62, 8.30), basin=(7.9, 8.80), wc_rot=0.0, tag="toilet4")
    bath("upper", M, wc=(13.25, 11.30), basin=(10.9, 10.55), wc_rot=math.pi / 2, tag="toilet3")
    bath("upper", M, wc=(2.10, 6.20), basin=(2.9, 6.9), wc_rot=0.0, tag="servant_wc")
    # upper arrival court: planter (P)
    cyl("uac_planter", M["ceramic_dark"], 2.2, 9.3, UP_Z, UP_Z + 0.6, 0.4, bevel=0)
    gltf("pachira_aquatica_01", 2.2, 9.3, 0.0, z=UP_Z + 0.6, pick="tallest")
    solid("upper", (1.8, 8.9, 2.6, 9.7), UP_Z + 1.6, "tall", "uac_planter")
    # ----- feature walls and art (P), Stone, Oak & Linen language: oak headboard panels, a tall art panel on the landing,
    # a framed art panel in bedroom 3, vertical oak slats on the double-height wall that backs the stair
    def art_panel(name, axis, c, a0, a1, z0, z1, frame_mat, th=0.02, fw=0.035, art_mat=None):
        def b(nm, m, p0, q0, r0, p1, q1, r1):
            if axis == "y":
                box(nm, m, p0, c - th / 2, r0, p1, c + th / 2, r1, bevel=0)
            else:
                box(nm, m, c - th / 2, p0, r0, c + th / 2, p1, r1, bevel=0)
        b(name, art_mat or _MAT["art"], a0, 0, z0, a1, 0, z1)
        b(name + "_ft", frame_mat, a0 - fw, 0, z1, a1 + fw, 0, z1 + fw)
        b(name + "_fb", frame_mat, a0 - fw, 0, z0 - fw, a1 + fw, 0, z0)
        b(name + "_fl", frame_mat, a0 - fw, 0, z0, a0, 0, z1)
        b(name + "_fr", frame_mat, a1, 0, z0, a1 + fw, 0, z1)
    art_panel("art_landing", "x", 10.36, 4.00, 5.20, UP_Z + 1.00, UP_Z + 2.30, _MAT["oak_vx_thin"])
    art_panel("art_b3", "x", 13.45, 6.70, 7.90, UP_Z + 1.10, UP_Z + 2.20, _MAT["oak_vx_thin"], art_mat=_MAT["art3"])
    # headboard walls (oak, vertical grain) behind the bed heads in bedrooms 1 and 2 (bed head at x 2.475 A)
    box("hb_b1", _MAT["oak_vx_thin"], 2.415, 0.10, 0.00, 2.455, 3.10, 2.60, bevel=0.004)     # headboard wall, bedroom 1
    box("hb_b2", _MAT["oak_vx_thin"], 2.415, 0.10, UP_Z, 2.455, 3.10, UP_Z + 2.60, bevel=0.004)  # headboard wall, bedroom 2
    # vertical timber slats on the double-height wall (west face at x 8.09) that backs the stair: 80 mm slats on 140 mm centres
    y = -0.45
    while y < 2.50:
        box("slat", _MAT["oak_vx_thin"], 8.09, y, 0.0, 8.12, y + 0.08, 5.20, bevel=0.002)
        y += 0.14
    # ----- bedroom decor (P): art on the walls the nodes face, bedside lamps, rugs at the foot of the beds
    def lamp_at(x, y, base, tag):
        cyl(tag + "_base", _MAT["ceramic"], x, y, base + 0.50, base + 0.62, 0.07, bevel=0)
        cyl(tag + "_shade", _MAT["shade"], x, y, base + 0.62, base + 0.85, 0.13, r_top=0.10, bevel=0.002)
        point(tag + "_bulb", x, y, base + 0.75, 6, 2400, 0.03)
    art_panel("art_b1", "y", 3.655, 1.00, 2.00, 1.00, 2.20, _MAT["oak"])               # bedroom 1, north wall
    art_panel("art_b2", "y", 3.705, 0.90, 2.20, UP_Z + 1.00, UP_Z + 2.20, _MAT["oak"])  # bedroom 2, north wall
    art_panel("art_b3n", "y", 10.245, 11.00, 12.50, UP_Z + 1.10, UP_Z + 2.30, _MAT["oak"], art_mat=_MAT["art3"])  # bedroom 3, north partition
    art_panel("art_b4", "y", 13.735, 6.90, 8.60, UP_Z + 1.00, UP_Z + 2.20, _MAT["oak_vx_thin"], art_mat=_MAT["art2"])   # bedroom 4, north wall
    art_panel("art_court", "y", 9.745, 2.00, 3.10, 1.20, 2.20, _MAT["oak"])            # arrival court, north wall by the lift
    lamp_at(2.17, 0.60, LOW_Z, "lamp_b1a"); lamp_at(2.17, 2.40, LOW_Z, "lamp_b1b")
    lamp_at(2.17, 0.60, UP_Z, "lamp_b2a"); lamp_at(2.17, 2.40, UP_Z, "lamp_b2b")
    lamp_at(10.12, 7.75, UP_Z, "lamp_b3a"); lamp_at(10.12, 10.10, UP_Z, "lamp_b3b")
    lamp_at(6.65, 10.00, UP_Z, "lamp_b4a"); lamp_at(6.65, 12.50, UP_Z, "lamp_b4b")
    rug_rect_b("upper", 11.95, 7.90, 13.00, 9.90, _MAT)                                 # bedroom 3, foot of the bed (east of it)
    # bedroom 4: taupe rug (not the cream rug of the other rooms), so the two bedrooms differ (I-4 fix H5)
    box("rug_b4", _MAT["taupe"], 8.50, 10.40, UP_Z, 9.35, 12.20, UP_Z + 0.012, bevel=0.006, seg=2)
    # I-4 fix H5: throws and cushions, different per bedroom (bedroom 3 olive and taupe, bedroom 4 rust and oat)
    dress_bed(bed3, _MAT["olive"], _MAT["taupe"], "b3")
    dress_bed(bed4, _MAT["rust"], _MAT["oat"], "b4")
    # lift lobby console and vase on the court's north wall (as in the simplex court), P
    box("lift_console", _MAT["walnut"], 1.90, 9.52, 0.20, 3.20, 9.74, 0.82, bevel=0.005)
    box("lift_console_top", _MAT["travertine"], 1.88, 9.50, 0.82, 3.22, 9.76, 0.85, bevel=0.004)
    solid("lower", (1.90, 9.52, 3.20, 9.74), 0.85, "low", "lift_console")
    lathe("lift_vase", _MAT["ceramic"], 2.55, 9.63, [(0.0, 0.85), (0.06, 0.85), (0.09, 0.95), (0.06, 1.12), (0.02, 1.20), (0.0, 1.20)])
    # 2026-12-01 staging accents (critique open item): warm console lamp at the lift lobby, potted plants (CC0 library assets) in bedrooms 3 and 4 and by the landing
    lamp_at(3.00, 9.63, 0.85 - 0.50, "lift_lamp")
    place_asset("upper", "p2", "potted_plant_01", 12.70, 10.00, 0.6, ("z", 1.05), "plant_b3", kind="low")
    place_asset("upper", "p2", "potted_plant_02", 6.95, 13.30, 2.2, ("z", 0.95), "plant_b4", kind="low")
    # 2026-12-01 diagnostic for the orange floor object seen in the old D6 kitchen pano: log every object near D6 that lies low on the floor (name, material, bounds)
    try:
        for o_ in bpy.data.objects:
            if o_.type != "MESH": continue
            ws = [o_.matrix_world @ Vector(c_) for c_ in o_.bound_box]
            xs, ys, zs = [w_.x for w_ in ws], [w_.y for w_ in ws], [w_.z for w_ in ws]
            if min(zs) < 0.35 and max(zs) < 0.6 and max(xs) > 5.5 and min(xs) < 10.7 and max(ys) > 8.0 and min(ys) < 13.0:
                print("V2_D6_NEAR", o_.name, [m_.name for m_ in o_.data.materials if m_], [round(v_, 2) for v_ in (min(xs), min(ys), min(zs), max(xs), max(ys), max(zs))], flush=True)
    except Exception as e_:
        print("V2_D6_NEAR failed", e_, flush=True)
    return placed


def rug_rect_b(level, x0, y0, x1, y1, M):
    box("rug", M["rug"], x0, y0, base_of(level), x1, y1, base_of(level) + 0.012, bevel=0.006, seg=2)


def _top_between(objs, xa, xb):
    """Highest world z of the bed's mesh boxes whose x lies in [xa, xb] (mattress or foot height)."""
    zs = []
    for o in objs:
        if o.type != "MESH": continue
        for c in o.bound_box:
            p = o.matrix_world @ Vector(c)
            if xa <= p.x <= xb: zs.append(p.z)
    return max(zs) if zs else None


def dress_bed(objs, throw_m, cush_m, tag):
    """Throw across the foot and two cushions at the head (headboard west, as placed). I-4 fix H5."""
    bb = world_aabb(objs)
    if not bb: return
    x0, y0, x1, y1, _ = bb
    zf = _top_between(objs, x1 - 0.80, x1 - 0.20) or 0.5
    box(f"{tag}_throw", throw_m, x1 - 0.80, y0 + 0.12, zf - 0.01, x1 - 0.22, y1 - 0.12, zf + 0.05, bevel=0.02, seg=2)
    zm = _top_between(objs, x0 + 0.40, x0 + 0.90) or zf
    for i, yy in enumerate((y0 + 0.40, y1 - 0.40)):
        box(f"{tag}_cush{i}", cush_m, x0 + 0.12, yy - 0.17, zm - 0.01, x0 + 0.42, yy + 0.17, zm + 0.16, bevel=0.05, seg=3)

