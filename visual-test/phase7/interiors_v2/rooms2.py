# rooms2.py - the rest of the simplex apartment (I-2). Executed inside home_simplex.py's namespace (bpy, math, M, box, cyl, lathe, place, wall, glazing, curtain2, spot, point, C_CEIL, H_FC, H_SLAB ... are available).
# Plan data: official sheet 3bhk-simplex-2627sqft.png read with tools/sheet_grid.py (local metres). S = on the sheet, A = assumption, P = our proposal.
R_ = lambda a, b: (a, b)


def door_open(axis, fixed, a0, a1, hinge_end, swing, mat, angle=92.0, t=0.045, h=2.4, name="door_leaf"):
    """An open door leaf. axis 'y': wall runs along x at y=fixed, door spans x a0..a1; axis 'x': wall runs along y at x=fixed, spans y a0..a1.
    hinge_end 'a0'|'a1'; swing = +1/-1 direction the leaf swings into (+y/+x or -y/-x)."""
    w = a1 - a0
    if axis == "y":
        hx = a1 if hinge_end == "a1" else a0; th = (-swing if hinge_end == "a1" else swing) * math.radians(angle)
        box(name, mat, a0, fixed - t / 2, 0.0, a1, fixed + t / 2, h, bevel=0.003, rot=th, pivot=(hx, fixed))
    else:
        hy = a1 if hinge_end == "a1" else a0; th = (swing if hinge_end == "a1" else -swing) * math.radians(angle)
        box(name, mat, fixed - t / 2, a0, 0.0, fixed + t / 2, a1, h, bevel=0.003, rot=th, pivot=(fixed, hy))


def opening_wall(axis, p0, p1, a0, a1, openings, mat=None, z1=H_SLAB):
    """Wall slab p0..p1 (thickness range across the wall) along a0..a1 with openings [(o0,o1,zlo,zhi)] (zlo=0 for doors)."""
    segs = []; cur = a0
    for (o0, o1, zlo, zhi) in sorted(openings):
        if o0 > cur: segs.append((cur, o0, 0.0, z1))
        segs.append((o0, o1, zhi, z1))                    # header
        if zlo > 0: segs.append((o0, o1, 0.0, zlo))        # sill
        cur = o1
    if cur < a1: segs.append((cur, a1, 0.0, z1))
    for (s0, s1, zl, zh) in segs:
        if axis == "y": wall(s0, p0, s1, p1, zl, zh, mat)
        else: wall(p0, s0, p1, s1, zl, zh, mat)


def floor_rect(x0, y0, x1, y1, mat=None):
    box("floor", mat or M["floor"], x0, y0, -0.06, x1, y1, 0.0, bevel=0)
    FLOORS.append((x0, y0, x1, y1, (mat or M["floor"]).name))


def _rect_minus(r, c):
    """rectangle r minus rectangle c -> list of rectangles (x0, y0, x1, y1)."""
    x0, y0, x1, y1 = r; a0, b0, a1, b1 = c
    if a0 >= x1 or a1 <= x0 or b0 >= y1 or b1 <= y0: return [r]
    out = []
    if b0 > y0: out.append((x0, y0, x1, b0))
    if b1 < y1: out.append((x0, b1, x1, y1))
    ym0, ym1 = max(y0, b0), min(y1, b1)
    if a0 > x0: out.append((x0, ym0, a0, ym1))
    if a1 < x1: out.append((a1, ym0, x1, ym1))
    return out


def _floor_mat_at(x, y):
    for (a, b, c, d, mn) in FLOORS:
        if a - 1e-6 <= x <= c + 1e-6 and b - 1e-6 <= y <= d + 1e-6: return mn
    return None


THRESHOLDS = []    # (name, footprint rect, pieces) for the report


def threshold(name, axis, w0, w1, a0, a1, brass=True):
    """B2 (2026-12-10): fill the floor under a doorway. axis 'x': the wall runs along y (thickness x w0..w1, door spans y a0..a1); axis 'y': the wall runs along x (thickness y w0..w1, door x a0..a1).
    The footprint (wall thickness x door width) minus every floor slab already there is filled with slab pieces (6 cm thick, top at 0, like the rooms), each half (split at the wall
    centre line) in the material of the floor on its own side, so the floor runs through the door with no slit. Where the two sides differ a flush 12 mm brass transition strip marks the line."""
    rect = (w0, a0, w1, a1) if axis == "x" else (a0, w0, a1, w1)
    wc = (w0 + w1) / 2
    halves = [(w0, wc), (wc, w1)]
    pieces = []
    for k, (h0, h1) in enumerate(halves):
        hr = (h0, a0, h1, a1) if axis == "x" else (a0, h0, a1, h1)
        side = (w0 - 0.02, (a0 + a1) / 2) if k == 0 else (w1 + 0.02, (a0 + a1) / 2)
        sx, sy = side if axis == "x" else (side[1], side[0])
        mn = _floor_mat_at(sx, sy)
        mat = next((m for m in bpy.data.materials if m.name == mn), None) or M["floor"]
        rest = [hr]
        for (a, b, c, d, _m) in FLOORS: rest = [q for r_ in rest for q in _rect_minus(r_, (a, b, c, d))]
        for (x0, y0, x1, y1) in rest:
            if (x1 - x0) > 1e-4 and (y1 - y0) > 1e-4:
                box("floor_thr", mat, x0, y0, -0.06, x1, y1, 0.0, bevel=0); pieces.append((round(x0, 3), round(y0, 3), round(x1, 3), round(y1, 3), mat.name))
    ma, mb = _floor_mat_at(*((w0 - 0.02, (a0 + a1) / 2) if axis == "x" else ((a0 + a1) / 2, w0 - 0.02))), _floor_mat_at(*((w1 + 0.02, (a0 + a1) / 2) if axis == "x" else ((a0 + a1) / 2, w1 + 0.02)))
    if brass and ma != mb:
        if axis == "x": box("thr_brass", M["bronze"], wc - 0.006, a0, -0.004, wc + 0.006, a1, 0.002, bevel=0.001)
        else: box("thr_brass", M["bronze"], a0, wc - 0.006, -0.004, a1, wc + 0.006, 0.002, bevel=0.001)
    THRESHOLDS.append(dict(name=name, axis=axis, wall=[w0, w1], span=[a0, a1], sides=[ma, mb], pieces=pieces, brass=bool(brass and ma != mb)))


def ceiling_rect(x0, y0, x1, y1, z=H_FC, coves=None, cove=None):
    """False ceiling board with optional rectangular tray (x0,y0,x1,y1) and cove light around it."""
    box("fceil", M["ceiling"], x0, y0, z, x1, y1, z + 0.02, bevel=0.002, coll=C_CEIL) if not coves else None
    if coves:
        slab_with_holes("fceil", M["ceiling"], (x0, y0, x1, y1), coves, z, z + 0.02, C_CEIL)
        for (a0, b0, a1, b1) in coves:
            for (p0, q0, p1, q1) in [(a0, b0, a1, b0 + 0.01), (a0, b1 - 0.01, a1, b1), (a0, b0, a0 + 0.01, b1), (a1 - 0.01, b0, a1, b1)]:
                box("upstand", M["ceiling"], p0, q0, z + 0.02, p1, q1, z + 0.08, bevel=0, coll=C_CEIL)
            s = 0.07
            for (p0, q0, p1, q1) in [(a0 - s - 0.02, b0 - s - 0.02, a1 + s + 0.02, b0 - s), (a0 - s - 0.02, b1 + s, a1 + s + 0.02, b1 + s + 0.02),
                                     (a0 - s - 0.02, b0 - s, a0 - s, b1 + s), (a1 + s, b0 - s, a1 + s + 0.02, b1 + s)]:
                box("cove", cove or M["cove"], p0, q0, z + 0.02, p1, q1, z + 0.035, bevel=0, coll=C_CEIL)


def downlights(pts, z=H_FC, energy=30):
    for (x, y) in pts:
        cyl("dl_trim", M["black_metal"], x, y, z - 0.002, z + 0.005, 0.04, bevel=0, coll=C_CEIL)
        setattr(cyl("dl_lens", M["slot"], x, y, z - 0.003, z - 0.001, 0.022, bevel=0, coll=C_CEIL), 'visible_glossy', False)
        EXTRA_DL.append((x, y, z))


EXTRA_DL = []
FILL = []
# WP-S1 F-C levers (S9 and S10 only). Defaults = the approved values; --bed-lamp-k / --bed-cove-k are the 2K test switches.
BED_LAMP_K = float(opt("--bed-lamp-k", "2400"))
_bed_cove_k = opt("--bed-cove-k", None)
BED_COVE = M["cove"] if _bed_cove_k is None else mat_emit("cove_bed", float(_bed_cove_k), 7.0)   # shared living cove unless a bedroom K is set
        # (name, cx, cy, w, h, watts) neutral ceiling fill panels, added in the light section


def wardrobe(x0, y0, x1, y1, face, h=2.55, n=4, mat=None, pull=True):
    """Built-in wardrobe, doors in vertical-grain oak, 3 mm reveals, bronze edge pulls. face = '+x','-x','+y','-y' (direction the doors face)."""
    m = mat or (M["oak_vx"] if face in ("+x", "-x") else M["oak_vy"])
    box("wd_carcass", M["plaster"], x0, y0, 0.0, x1, y1, h, bevel=0.003)
    if face in ("+x", "-x"):
        L = y1 - y0; xf = x1 if face == "+x" else x0; dx = 0.0 if face == "+x" else -0.0
        for i in range(n):
            a = y0 + i * L / n; b = y0 + (i + 1) * L / n
            fx0, fx1 = (xf, xf + 0.02) if face == "+x" else (xf - 0.02, xf)
            box("wd_door", m, fx0, a + 0.003, 0.02, fx1, b - 0.003, h - 0.03, bevel=0.002)
            if pull:
                px = (fx1 + 0.005) if face == "+x" else (fx0 - 0.005); py = b - 0.05 if i % 2 == 0 else a + 0.05
                box("wd_pull", M["bronze"], min(px, px + (0.012 if face == "+x" else -0.012)), py - 0.006, 0.9, max(px, px + (0.012 if face == "+x" else -0.012)), py + 0.006, 1.5, bevel=0.003)
    else:
        L = x1 - x0; yf = y1 if face == "+y" else y0
        for i in range(n):
            a = x0 + i * L / n; b = x0 + (i + 1) * L / n
            fy0, fy1 = (yf, yf + 0.02) if face == "+y" else (yf - 0.02, yf)
            box("wd_door", m, a + 0.003, fy0, 0.02, b - 0.003, fy1, h - 0.03, bevel=0.002)
            if pull:
                py = (fy1 + 0.005) if face == "+y" else (fy0 - 0.005); px = b - 0.05 if i % 2 == 0 else a + 0.05
                box("wd_pull", M["bronze"], px - 0.006, min(py, py + (0.012 if face == "+y" else -0.012)), 0.9, px + 0.006, max(py, py + (0.012 if face == "+y" else -0.012)), 1.5, bevel=0.003)


def rug_rect(x0, y0, x1, y1, mat=None):
    box("rug", mat or M["rug"], x0, y0, 0.0, x1, y1, 0.012, bevel=0.006, seg=2)


# ====================================================================== VESTIBULE (S1)  [-2.62,2.53,0,4.68]  S: size, doors (entry W, bedroom 1 S, powder N), open to the living room E
# entry door leaf open 92 deg into the vestibule, hinged at the north end (sheet), bedroom 1 door open into the bedroom, hinged at the east end (sheet)
door_open("x", -2.70, 3.75, 4.88, "a1", +1, M["walnut_vx"], angle=90.0, t=0.06, h=2.4, name="door_entry")   # B2 (2026-12-10): swings INTO the vestibule as on the sheet (F1 had put it out into the court); open 90 deg against the door pocket
box("entry_pull_a", M["bronze"], -2.74, 3.86, 0.6, -2.715, 3.89, 1.9, bevel=0.004, rot=math.radians(90.0), pivot=(-2.70, 4.88))   # B2: the pull is hung on the leaf (it turned with the leaf; before it stayed in the doorway)
# B2: door pocket floor + ceiling (the leaf lies at y 4.85..4.91, x -2.70..-1.57)
floor_rect(-2.62, 4.68, -1.52, 4.91)
box("fceil", M["ceiling"], -2.62, 4.68, H_FC, -1.52, 4.91, H_FC + 0.02, bevel=0.002, coll=C_CEIL)
door_open("y", 2.455, -1.23, -0.3725, "a1", -1, M["oak_vy"], angle=90.0, name="door_bed1")   # F9: hinge at the east wall face (x -0.35) so the 90 deg leaf stays inside the bedroom (was -0.34 at 92 deg: 4 cm into the wall)
# console, mirror and art on the north wall, west of the powder door; shoe niche
# B2 (2026-12-10): console group moved 0.91 m east (was x -2.45..-1.25): the inward main-door leaf sweeps a 1.13 m quarter circle about (-2.70, 4.88) that the old console stood in.
VDX = 1.03   # G1: B2 had 0.91; with the powder door gone from this wall (see home_simplex.py) the group is centred on the solid wall x -1.52..0 and clears the leaf sweep by 0.17 m (was 0.053)
box("v_console", M["walnut"], -2.45 + VDX, 4.38, 0.2, -1.25 + VDX, 4.68, 0.82, bevel=0.005)
box("v_top", M["travertine"], -2.45 + VDX, 4.38, 0.82, -1.25 + VDX, 4.68, 0.85, bevel=0.004)
box("v_mirror", M["bronze"], -2.28 + VDX, 4.665, 1.0, -1.42 + VDX, 4.675, 2.05, bevel=0.01)
box("v_mirror_glass", M["steel"], -2.265 + VDX, 4.67, 1.02, -1.435 + VDX, 4.68, 2.03, bevel=0.006)
lathe("v_vase", M["ceramic"], -1.55 + VDX, 4.52, [(0.0, 0.85), (0.05, 0.85), (0.08, 0.95), (0.05, 1.12), (0.02, 1.2), (0.0, 1.2)])
# G1 (2026-12-10): shoe cabinet trimmed 0.28 m at its west end (was x -2.58..-1.35, 1.23 m long; now -2.30..-1.35, 0.95 m): its corner stood 0.21 m into the new Bedroom 2 doorway (y 2.69..3.58) and
# left only 0.68 m of the door clear (access minimum 0.80, the same rule used for the Toilet 2 door). The sheet does not draw this cabinet (designer furniture).
SHOE_X0 = -2.13   # G2: 0.45 m total trim vs B2 (-2.58); G1 was -2.30. East-anchored at the Bedroom 1 jamb (x -1.35)
box("v_shoe", M["oak_vy"], SHOE_X0, 2.53, 0.0, -1.35, 2.88, 1.15, bevel=0.004)      # shallow shoe cabinet by the bedroom 1 door
box("v_shoe_top", M["travertine"], SHOE_X0 - 0.02, 2.53, 1.15, -1.33, 2.9, 1.18, bevel=0.004)
box("v_shoe_gap", M["pocket"], SHOE_X0, 2.875, 0.2, -1.35, 2.885, 1.1, bevel=0)
# B2 (2026-12-10): the entry-wall bench (x -2.58..-2.22, y 3.05..3.55) stood in the corrected Bedroom 2 doorway (y 2.69..3.58) and is removed; the vestibule has no free wall for it (owner may re-site it).
ceiling_rect(-2.62, 2.53, 0.0, 4.68)
downlights([(-1.9, 3.1), (-1.9, 4.1), (-0.9, 3.6)])

# ====================================================================== BEDROOM 1 (S9)  [-3.84,-0.86,-0.35,2.53]  S: bed (headboard W), sliding wardrobe N, TV unit E, door N
floor_rect(-3.84, -0.86, -0.15, 2.53)
wall(-3.99, -0.98, -3.84, 2.69)                                           # west wall (shared with bedroom 2)
wall(-3.99, -1.01, -0.15, -0.86)                                          # south wall (glazing below)
glazing("y", -0.93, -3.6, -0.5, 3)
box("b1_head_s", M["plaster"], -3.84, -1.0, 2.55, -0.15, -0.86, H_SLAB, bevel=0)
wall(-3.84, 2.53, -2.62, 2.69)                                            # north wall west of the vestibule
# bed: headboard to the west wall; sheet 1.55 x 1.87 m at x -3.64..-1.77, y -0.27..1.27 (centre y 0.5)
bed1 = place("p7", "bed_c713701e", -2.78, 0.5, 0.0, fit=("max", 2.1), tag="bed1", head=(-1, 0))
for yy in (-0.2, 1.2):
    place("p7", "nightstand_65bf3027", -3.6, yy, math.pi / 2, fit=("z", 0.5), tag="ns1")
wardrobe(-3.7, 2.0, -1.5, 2.38, "-y", n=4)   # G1 (2026-12-10): last bay removed (was end -0.95, n=5, same 0.55 m bays): the Bedroom 1 door leaf cut through it at 10..35 deg and it left 0.55 m between the wardrobe end and the open leaf; the sheet draws the wardrobe ending near x -1.6.
#   # F6: east end 0.35 m shorter (was -0.6), so the walk clears the wardrobe end and the leaf by 25 cm                               # sliding wardrobe on the north wall (face south)
box("b1_tvunit", M["oak"], -0.55, -0.55, 0.3, -0.40, 0.75, 0.62, bevel=0.004)   # F11/F14: moved 1.1 m south along the east wall (y -0.55..0.75): clears the bedroom 1 door approach (walk passes >= 0.5 m) and the wardrobe
box("b1_tv", M["black_glass"], -0.43, -0.45, 0.95, -0.40, 0.65, 1.6, bevel=0.003)
rug_rect(-3.2, -0.5, -0.9, 1.7)
curtain2("b1_sheer", M["sheer"], (-3.7, -0.78), (-0.4, -0.78), 0.01, H_SLAB - 0.03, wave=0.22, amp=0.07, seed=21)
ceiling_rect(-3.84, -0.86, -0.15, 2.53, coves=[(-3.2, -0.3, -0.8, 1.9)], cove=BED_COVE)
downlights([(-3.5, 2.2), (-1.5, 2.2), (-0.7, 0.4)])
point("b1_lamp", -3.6, 1.2, 0.85, 8, BED_LAMP_K, 0.03)

# ====================================================================== BEDROOM 2 (S7)  [-9.36,-0.30,-4.0,3.63] + bay [-4.0,2.69,-2.78,3.63]
floor_rect(-9.36, -0.30, -4.0, 3.63); floor_rect(-4.0, 2.69, -2.78, 3.63)
wall(-9.56, -0.55, -9.36, 3.78)                                           # west wall
opening_wall("y", 3.63, 3.78, -9.56, -2.78, [(-7.45, -6.60, 0, 2.4)])   # C-door: toilet door 0.85 m (was 0.77, below the 0.80 m access minimum). B2 (2026-12-10): the court-side opening x -3.65..-2.8 is gone; the court south wall is continuous (sheet)
wall(-4.0, -0.86, -3.84, 2.69)
wall(-4.0, -0.55, -3.99, -0.3)
wall(-9.56, -0.50, -8.55, -0.30); wall(-4.95, -0.50, -4.0, -0.30)           # piers either side of the south glazing
glazing("y", -0.37, -8.55, -4.95, 4)
box("b2_head_s", M["plaster"], -9.36, -0.50, H_FC, -4.0, -0.30, H_SLAB, bevel=0)
# B2 (2026-12-10): Bedroom 2's door is on the vestibule side (sheet: vertical door in the bay's east wall, x -2.65, y 2.67..3.59, hinge at the north end, swings west into the bay)
opening_wall("x", -2.78, -2.62, 2.69, 3.75, [(2.69, 3.58, 0, 2.4)])      # bay east wall = vestibule west wall (x -2.78..-2.62) with the doorway y 2.69..3.58
door_open("x", -2.70, 2.70, 3.58, "a1", -1, M["oak_vy"], angle=90.0, name="door_bed2")   # leaf 0.88 m, hinge (-2.70, 3.58), open 90 deg into the bay, lying along the court south wall (y 3.56..3.60)
door_open("y", 3.705, -7.45, -6.60, "a1", +1, M["oak_vy"], angle=90.0, name="door_toilet2")   # F16: 90 deg, flush with the bedroom 2 wall (92 deg tilted 7 cm into it)   # toilet 2 door, open into the toilet
wardrobe(-9.36, 1.85, -8.76, 3.6, "+x", n=4)
box("b2_media", M["oak"], -9.36, 0.7, 0.3, -9.06, 1.8, 0.62, bevel=0.004)
box("b2_tv", M["black_glass"], -9.33, 0.85, 0.95, -9.3, 1.65, 1.6, bevel=0.003)
wardrobe(-9.36, -0.20, -8.76, 0.65, "+x", n=2)
# bed (sheet: headboard on the east wall, 1.69 x 2.07 m at x -6.11..-4.04, y 0.42..2.11, nightstands at the head), bench at the foot
bed2 = place("p7", "bed_c713701e", -5.1, 1.27, 0.0, fit=("max", 2.1), tag="bed2", head=(1, 0))   # same linen bed as bedroom 1 (the dff77bbd duvet read charcoal)
for yy in (0.1, 2.45):
    place("p7", "nightstand_65bf3027", -4.25, yy, -math.pi / 2, fit=("z", 0.5), tag="ns2")
box("b2_bench", M["oat"], -6.62, 0.62, 0.0, -6.18, 1.91, 0.42, bevel=0.07, seg=4, sub=2)
rug_rect(-7.4, -0.1, -3.9, 2.9)
for (x, y, r_) in [(-8.1, 0.25, math.radians(-30)), (-7.1, 0.25, math.radians(210))]:                 # reading corner at the glazing
    place("p2", "modern_arm_chair_01", x, y, r_, scale=0.8, tag="b2_chair", retarget={("pillow",): "boucle"})
cyl("b2_tbl", M["travertine"], -7.6, 0.28, 0.0, 0.5, 0.25)
curtain2("b2_sheer", M["sheer"], (-8.5, -0.2), (-5.0, -0.2), 0.01, H_SLAB - 0.03, wave=0.24, amp=0.075, seed=31)
ceiling_rect(-9.36, -0.30, -4.0, 3.63, coves=[(-8.5, 0.0, -4.7, 3.2)])
ceiling_rect(-4.0, 2.69, -2.78, 3.63)
downlights([(-9.0, 1.2), (-9.0, 3.0), (-7.4, 3.3), (-6.0, 3.3), (-5.0, -0.1), (-8.0, -0.1)])
point("b2_lamp", -4.3, 0.1, 0.85, 8, 2400, 0.03); point("b2_lamp2", -4.3, 2.45, 0.85, 8, 2400, 0.03)

# ====================================================================== TOILET 2 (S8)  [-9.45,3.68,-5.97,5.78]
TOIL_H = 2.45
M["cove_t2"] = mat_emit("cove_t2", 3900, 4.0)      # windowless room: a near-neutral cove so the marble does not turn orange
floor_rect(-9.45, 3.78, -5.97, 5.78, M["deck"])
box("t2_wall_w", M["calacatta"], -9.56, 3.78, 0.0, -9.45, 5.78, TOIL_H, bevel=0)
box("t2_wall_n", M["calacatta"], -9.45, 5.78, 0.0, -5.82, 5.93, TOIL_H, bevel=0)
box("t2_wall_e", M["calacatta"], -5.97, 3.78, 0.0, -5.82, 5.93, TOIL_H, bevel=0)
wall(-9.56, 5.78, -9.45, 5.93, 0, H_SLAB); wall(-5.97, 5.78, -5.82, 5.93, 0, H_SLAB)
wall(-9.56, 5.93, -5.82, 6.1); wall(-5.97, 3.78, -5.82, 5.93, TOIL_H, H_SLAB)
box("t2_ceiling", M["ceiling"], -9.45, 3.78, TOIL_H, -5.97, 5.78, TOIL_H + 0.02, bevel=0, coll=C_CEIL)
# wall-hung WC against the south wall (sheet: WC at x -8.05..-7.7), concealed cistern panel
box("wc_panel", M["calacatta"], -8.35, 3.78, 0.0, -7.35, 3.88, 1.2, bevel=0.003)
box("wc_bowl", M["ceramic"], -8.12, 3.88, 0.38, -7.62, 4.4, 0.78, bevel=0.07, seg=4, sub=2)
box("wc_seat", M["ceramic"], -8.10, 3.9, 0.78, -7.64, 4.38, 0.8, bevel=0.03, seg=3)
box("wc_flush", M["steel"], -8.0, 3.88, 0.98, -7.75, 3.89, 1.04, bevel=0.003)
# vanity on the north wall: floating oak unit, calacatta top, vessel basin, bronze tap, round mirror
box("t2_vanity", M["oak"], -8.9, 5.28, 0.45, -7.5, 5.78, 0.85, bevel=0.005)
box("t2_vtop", M["calacatta"], -8.95, 5.25, 0.85, -7.45, 5.78, 0.88, bevel=0.004)
lathe("t2_basin", M["ceramic"], -8.2, 5.55, [(0.0, 0.88), (0.17, 0.88), (0.2, 0.96), (0.19, 0.97), (0.15, 0.92), (0.0, 0.9)])
cyl("t2_tap", M["bronze"], -8.2, 5.7, 0.88, 1.08, 0.012); box("t2_spout", M["bronze"], -8.2 - 0.01, 5.62, 1.06, -8.2 + 0.01, 5.72, 1.085, bevel=0.005)
box("t2_mirror_f", M["bronze"], -8.95, 5.755, 1.12, -7.45, 5.775, 2.25, bevel=0.004)      # full-width mirror in a bronze frame above the vanity (was a horizontal disc: cyl() has a vertical axis)
box("t2_mirror", M["steel"], -8.92, 5.74, 1.15, -7.48, 5.755, 2.22, bevel=0.002)
box("t2_south_lining", M["oak_vx"], -9.0, 3.78, 0.0, -7.49, 3.80, TOIL_H, bevel=0); box("t2_south_lining_b", M["oak_vx"], -6.56, 3.78, 0.0, -5.98, 3.80, TOIL_H, bevel=0)   # F15: lining cut at the bedroom 2 to toilet 2 door (x -7.43..-6.62 was covered by the board)           # oak lining on the door wall behind the WC so the white fixtures read against it
box("t2_wc_shelf", M["oak"], -8.45, 3.80, 1.25, -7.25, 3.98, 1.29, bevel=0.004)

bpy.context.view_layer.update()
# walk-in shower at the west end: glass screen, rain head, niche
box("t2_shower_glass", M["rail_glass"], -9.0, 3.78, 0.0, -8.98, 4.65, 2.1, bevel=0)
cyl("t2_rain", M["bronze"], -9.25, 4.1, 2.05, 2.07, 0.12, bevel=0); cyl("t2_rain_arm", M["bronze"], -9.3, 4.1, 2.07, 2.38, 0.012)
box("t2_niche", M["pocket"], -9.45, 4.2, 1.1, -9.43, 4.5, 1.4, bevel=0)
box("t2_shower_tray", M["calacatta"], -9.45, 3.78, 0.0, -9.0, 4.65, 0.01, bevel=0)
# heated towel rail, linen cabinet (louvred, sheet), door
for k in range(6): box("t2_rail", M["bronze"], -6.22, 5.62, 0.9 + 0.1 * k, -6.02, 5.68, 0.92 + 0.1 * k, bevel=0.004)
wardrobe(-6.25, 3.8, -5.97, 4.7, "-x", h=2.3, n=2, mat=M["oak_vx"], pull=False)
box("t2_cove", M["cove_t2"], -9.4, 3.85, TOIL_H - 0.01, -6.0, 3.9, TOIL_H, bevel=0, coll=C_CEIL)
box("t2_cove2", M["cove_t2"], -9.4, 5.7, TOIL_H - 0.01, -6.0, 5.75, TOIL_H, bevel=0, coll=C_CEIL)
downlights([(-8.2, 4.6), (-6.5, 5.2), (-9.1, 4.2)], z=TOIL_H)
point("t2_fill", -7.2, 4.7, 2.3, 8, 4200, 0.1)

# ====================================================================== ARRIVAL COURT (S0)  [-7.64,3.78,-2.62,10.1]  S: size, lift (N), entry door (E, into the vestibule); the west edge is open on the sheet (A: modelled closed)
floor_rect(-7.64, 3.78, -2.62, 10.1)
floor_rect(-5.97, 3.78, -2.62, 5.78)
wall(-7.84, 6.10, -7.64, 10.25)                                            # west wall of the court north of toilet 2 (A); it used to start at y 3.78 and cut straight through toilet 2
wall(-7.84, 10.1, -4.87, 10.25); wall(-3.76, 10.1, -2.62, 10.25)         # north wall either side of the lift door
box("lift_block", M["plaster"], -5.98, 10.25, 0.0, -2.64, 12.5, H_SLAB, bevel=0.004)
box("lift_door", M["steel"], -4.84, 10.08, 0.0, -3.79, 10.12, 2.3, bevel=0.003)
box("lift_door_gap", M["pocket"], -4.32, 10.075, 0.02, -4.30, 10.125, 2.28, bevel=0)
box("lift_frame", M["bronze"], -4.9, 10.06, 0.0, -3.73, 10.14, 2.35, bevel=0.004)
box("lift_call", M["bronze"], -3.62, 10.06, 1.05, -3.56, 10.12, 1.30, bevel=0.003)   # C-lift: call panel beside the lift door (private lift lobby, critique 2026-12-01)
box("lift_call_led", M["slot"], -3.60, 10.058, 1.18, -3.58, 10.062, 1.22, bevel=0)
wall(-2.78, 5.0, -2.62, 10.25)                                             # east wall (the block of powder, duct and toilet)
# F5 (2026-12-01): removed a solid box wall(-9.56, 3.78, -5.97, 6.1) that filled the toilet-2 interior (node S8 sat inside it; coincident faces with the calacatta east wall)
wall(-7.84, 5.93, -5.82, 6.1)
opening_wall("y", 3.63, 3.78, -7.64, -2.78, [(-7.45, -6.60, 0, 2.4)])        # south wall: only the bedroom 2 to toilet 2 door (F17); B2 (2026-12-10): the old Bedroom 2 court door x -3.65..-2.8 is closed, the wall is continuous as on the sheet
# court stone: warm travertine cladding panel behind a console, bench, planters, wall niche light
box("court_clad", M["travertine"], -7.64, 6.6, 0.0, -7.6, 9.2, H_FC, bevel=0)
box("court_bench", M["oak"], -7.45, 6.9, 0.0, -7.0, 8.6, 0.44, bevel=0.01)
box("court_bench_pad", M["oat"], -7.45, 6.9, 0.44, -7.0, 8.6, 0.5, bevel=0.03, seg=3)
cyl("court_planter", M["ceramic_dark"], -7.2, 9.6, 0.0, 0.6, 0.4); cyl("court_soil", M["soil"], -7.2, 9.6, 0.6, 0.61, 0.38, bevel=0)
gltf("pachira_aquatica_01", -7.2, 9.6, 0.4, z=0.6, pick="tallest")
box("court_console", M["walnut"], -3.2, 6.0, 0.25, -2.78, 7.6, 0.85, bevel=0.005)
box("court_console_top", M["travertine"], -3.25, 5.97, 0.85, -2.78, 7.63, 0.88, bevel=0.004)
box("court_mirror", M["bronze"], -2.80, 6.1, 1.0, -2.77, 7.5, 2.3, bevel=0.005); box("court_mirror_g", M["steel"], -2.79, 6.14, 1.04, -2.775, 7.46, 2.26, bevel=0)
lathe("court_vase", M["ceramic"], -3.0, 6.8, [(0.0, 0.88), (0.07, 0.88), (0.12, 1.0), (0.08, 1.2), (0.03, 1.35), (0.0, 1.35)])
ceiling_rect(-7.64, 3.78, -2.62, 10.1, coves=[(-6.9, 4.9, -3.5, 9.0)])
downlights([(-7.3, 4.3), (-7.3, 6.5), (-7.3, 8.4), (-3.2, 9.4), (-5.2, 9.5), (-4.0, 4.4), (-6.0, 4.4)])
box("court_slot", M["slot"], -4.34, 5.2, H_FC - 0.005, -4.30, 8.7, H_FC, bevel=0, coll=C_CEIL)
# sconces on the lift wall flanks
for xx in (-5.4, -3.2): box("sconce", M["lamp"], xx - 0.03, 10.08, 1.65, xx + 0.03, 10.1, 1.95, bevel=0.01)

# ====================================================================== BEDROOM 3 (S10)  inner x[-2.55,0.9] y[7.95,14.3]; en-suite toilet x[-2.55,-0.25] y[7.95,9.0]  S: bed (headboard W), wardrobe above the en-suite, TV strip E, seating N
floor_rect(-2.55, 9.15, 0.9, 14.3); floor_rect(-0.1, 8.05, 0.9, 9.15); floor_rect(-2.55, 7.95, -0.25, 9.0, M["deck"])
wall(-2.75, 7.8, -2.55, 14.5)                                             # west wall
wall(0.9, 8.05, 1.05, 14.5)                                               # east wall (kitchen / store side)
wall(-2.75, 14.3, 1.05, 14.5)                                             # north wall (glazing x -0.5..0.88 added below)
glazing("y", 14.37, -0.5, 0.88, 2)
wall(-2.75, 14.3, -0.5, 14.5)
box("b3_head_n", M["plaster"], -0.5, 14.3, H_FC, 0.9, 14.5, H_SLAB, bevel=0)
wall(-2.55, 7.8, -2.4, 7.95); wall(-2.4, 7.8, -0.25, 7.95); wall(-0.25, 7.8, -0.1, 9.15)   # en-suite south and east walls (F12: the south run x -2.4..-0.25 was missing, so the en-suite opened onto the duct void)
opening_wall("y", 9.0, 9.15, -2.55, -0.1, [(-1.05, -0.25, 0, 2.4)])          # en-suite north wall with its door
door_open("y", 9.075, -1.05, -0.25, "a1", -1, M["oak_vy"], angle=90.0, name="door_ens3")   # F4b: 90 deg so the leaf stays flush with the en-suite east wall (92 deg tilted 5 cm into it)   # F4: swings into the en-suite (was +1: the leaf passed through the bedroom 3 wardrobe)
door_open("y", 7.975, 0.0, 0.875, "a1", +1, M["oak_vy"], angle=90.0, name="door_bed3_open")   # F3: opening 0.00..0.875, leaf at the bedroom face at 90 deg (was 0.97 with the leaf buried in the x 0.97..1.00 wall)   # bedroom 3 door from the dining corridor, open into the bedroom
# bed: headboard W, centre (-1.55, 11.55), sheet x -2.6..-0.5 y 10.65..12.5; nightstands at the head
bed3 = place("p7", "bed_c713701e", -1.5, 11.58, 0.0, fit=("max", 2.1), tag="bed3", head=(-1, 0), recol=None)
for yy in (10.4, 12.75):
    place("p7", "nightstand_65bf3027", -2.35, yy, math.pi / 2, fit=("z", 0.5), tag="ns3")
wardrobe(-2.5, 9.15, -0.45, 9.65, "+y", n=4)   # F2: east end at x -0.45 (was 0.6), leaves a 1.35 m passage from the corridor door into the room                                 # wardrobe along the en-suite's north wall
box("b3_tvunit", M["oak"], 0.5, 10.65, 0.3, 0.88, 12.5, 0.62, bevel=0.004)
box("b3_tv", M["black_glass"], 0.8, 10.8, 0.95, 0.83, 12.35, 1.7, bevel=0.003)
for (x, y, r_) in [(-1.9, 13.8, math.radians(-120)), (-0.85, 13.9, math.radians(-60))]:
    place("p2", "modern_arm_chair_01", x, y, r_, scale=0.8, tag="b3_chair", retarget={("pillow",): "boucle"})
cyl("b3_tbl", M["travertine"], -1.4, 14.0, 0.0, 0.5, 0.25)
rug_rect(-2.3, 10.2, 0.2, 13.0)
curtain2("b3_sheer", M["sheer"], (0.85, 14.2), (-0.5, 14.2), 0.01, H_SLAB - 0.03, wave=0.2, amp=0.07, seed=41)
ceiling_rect(-2.55, 9.15, 0.9, 14.3, coves=[(-2.0, 10.0, 0.3, 12.8)], cove=BED_COVE)
ceiling_rect(-0.1, 8.05, 0.9, 9.15)
box("ens3_ceiling", M["ceiling"], -2.55, 7.95, 2.45, -0.25, 9.0, 2.47, bevel=0, coll=C_CEIL)
downlights([(-2.1, 9.9), (-0.5, 9.9), (0.6, 10.5), (0.6, 12.3), (-1.2, 13.3), (0.2, 13.6), (0.45, 8.6)])
point("b3_lamp", -2.35, 10.4, 0.85, 8, BED_LAMP_K, 0.03); point("b3_lamp2", -2.35, 12.75, 0.85, 8, BED_LAMP_K, 0.03)

# I-2 neutral fill (watts are area-light power; tuned on 1K tests): windowless or deep rooms
FILL += [("fill_court", -5.1, 6.9, 4.0, 5.0, 80), ("fill_t2", -7.7, 4.7, 2.4, 1.6, 14, 2.38), ("fill_b1", -2.0, 0.8, 3.0, 2.8, 40),
         ("fill_b3", -1.0, 11.2, 2.8, 4.0, 55), ("fill_vest", -1.2, 2.6, 2.4, 3.0, 40), ("fill_b2", -6.7, 1.6, 4.0, 3.2, 30)]

# ====================================================================== B2 (2026-12-10) THRESHOLDS: the floor runs through every walkable doorway (no see-through slit under the wall thickness)
threshold("main door", "x", -2.78, -2.62, 3.75, 4.88)
threshold("bedroom 2 door (vestibule)", "x", -2.78, -2.62, 2.69, 3.58)
threshold("toilet 2 door", "y", 3.63, 3.78, -7.45, -6.60)
threshold("bedroom 1 door", "y", 2.38, 2.53, -1.23, -0.3725)
threshold("bedroom 3 door", "y", 7.9, 8.05, 0.0, 0.875)
threshold("bedroom 3 en-suite door", "y", 9.0, 9.15, -1.05, -0.25)
print("B2_THRESHOLDS", json.dumps(THRESHOLDS), flush=True)
