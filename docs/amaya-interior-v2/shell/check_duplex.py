"""Self-check for shell/duplex.json. Run: python3 docs/amaya-interior-v2/shell/check_duplex.py
Asserts:
- schema keys present; unique room ids; exactly 15 nodes D0..D14; aliases keyed on the 22 old duplex tour ids
- every node inside its room and outside that room's cutout
- clearances: tall fixtures 0.65 m, low 0.35 m, same level only
- door swing arcs: no node inside the swept quarter-disc (radius = door width) on the swing side
- every graph edge passes its named opening(s): each door lies on a shared wall of two rooms, its centre is
  within 0.6 m of the node-to-node segment; 'open' and 'same' edges join touching or identical rooms;
  stair edges join the stair to a room that touches it; edges <= 9 m
- rect overlaps (same level) only for the allowed pairs, ignoring cutouts
Exit 0 when all pass."""
import json, math, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
D = json.load(open(os.path.join(HERE, "duplex.json")))
fails, notes = [], []
def fail(m): fails.append(m)
KEYS = ["home","title","source","frame","heights","provenance_key","rooms","doors","nodes","assumptions",
        "node_rules","heading_contract","graph","graph_via","graph_note","aliases","aliases_note","tolerances",
        "levels","stair","void","fixtures","conflicts"]
for k in KEYS:
    if k not in D: fail(f"missing key {k}")
rooms = {r["id"]: r for r in D["rooms"]}
if len(rooms) != len(D["rooms"]): fail("duplicate room ids")
nodes = {n["id"]: n for n in D["nodes"]}
if sorted(nodes) != sorted(f"D{i}" for i in range(15)): fail("nodes must be D0..D14")
OLD = ["lower-arrival-court", "lower-bedroom-1", "lower-dining", "lower-double-height-balcony", "lower-double-height-living-room", "lower-kitchen", "lower-vestibule", "upper-balcony", "upper-bedroom-2", "upper-bedroom-3", "upper-bedroom-4", "upper-landing", "upper-toilet-2"]  # updated WP-D1/H-10: aliases for rooms with no viewpoint removed
if sorted(D["aliases"]) != sorted(OLD): fail("alias keys differ from the approved WP-D1 list")
for k, v in D["aliases"].items():
    if v not in nodes: fail(f"alias {k} -> unknown node {v}")

def inside(p, r): return r[0] <= p[0] <= r[2] and r[1] <= p[1] <= r[3]
for n in D["nodes"]:
    r = rooms.get(n["room"])
    if r is None: fail(f"{n['id']}: unknown room"); continue
    if r["level"] != n["level"]: fail(f"{n['id']}: level mismatch")
    if not inside(n["xy"], r["rect"]): fail(f"{n['id']}: outside {n['room']}")
    if r.get("cutout") and inside(n["xy"], r["cutout"]): fail(f"{n['id']}: inside cutout of {n['room']}")

def dist_pt_rect(p, r):
    return math.hypot(max(r[0]-p[0],0,p[0]-r[2]), max(r[1]-p[1],0,p[1]-r[3]))
for n in D["nodes"]:
    for f in D["fixtures"][n["level"]]:
        d = dist_pt_rect(n["xy"], f["box"]); need = 0.65 if f["kind"] == "tall" else 0.35
        if d < need: fail(f"{n['id']}: {d:.2f} m from {f['id']} ({f['kind']}), need {need}")

def hinge_xy(dr):
    h = dr["span"][0] if dr.get("hinge", "").startswith(("south", "west")) else dr["span"][1]
    return (dr["at"], h) if dr["axis"] == "x" else (h, dr["at"])
for dr in D["doors"]:
    if dr.get("axis") and dr.get("swing_into") and dr.get("hinge"):
        hx, hy = hinge_xy(dr); R = abs(dr["span"][1]-dr["span"][0]); sr = rooms[dr["swing_into"]]["rect"]
        for n in D["nodes"]:
            if n["room"] == dr["swing_into"] and math.hypot(n["xy"][0]-hx, n["xy"][1]-hy) < R:
                fail(f"{n['id']}: inside the swing arc of door {dr['id']} (R={R:.2f})")

def seg_dist(p, a, b):
    vx, vy = b[0]-a[0], b[1]-a[1]; L2 = vx*vx+vy*vy
    t = 0 if L2 == 0 else max(0, min(1, ((p[0]-a[0])*vx+(p[1]-a[1])*vy)/L2))
    return math.hypot(a[0]+t*vx-p[0], a[1]+t*vy-p[1])
doors = {d["id"]: d for d in D["doors"]}
def door_is_boundary(dr):
    """true when two different rooms of the door's level sit on opposite sides of the door line."""
    sides = {"neg": set(), "pos": set()}
    for rid, r in rooms.items():
        if r["level"] != dr["level"]: continue
        rc = r["rect"]
        if dr["axis"] == "x":
            if abs(rc[2]-dr["at"]) <= 0.15 and min(rc[3], dr["span"][1])-max(rc[1], dr["span"][0]) > 0.3: sides["neg"].add(rid)
            if abs(rc[0]-dr["at"]) <= 0.15 and min(rc[3], dr["span"][1])-max(rc[1], dr["span"][0]) > 0.3: sides["pos"].add(rid)
        else:
            if abs(rc[3]-dr["at"]) <= 0.15 and min(rc[2], dr["span"][1])-max(rc[0], dr["span"][0]) > 0.3: sides["neg"].add(rid)
            if abs(rc[1]-dr["at"]) <= 0.15 and min(rc[2], dr["span"][1])-max(rc[0], dr["span"][0]) > 0.3: sides["pos"].add(rid)
    return bool(sides["neg"]) and bool(sides["pos"])
def rect_gap(a, b):
    return math.hypot(max(a[0]-b[2], b[0]-a[2], 0), max(a[1]-b[3], b[1]-a[3], 0))
for a, b in D["graph"]:
    na, nb = nodes[a], nodes[b]; key = f"{a}-{b}"; via = D["graph_via"].get(key)
    if via is None: fail(f"{key}: no graph_via"); continue
    dist = math.hypot(na["xy"][0]-nb["xy"][0], na["xy"][1]-nb["xy"][1])
    # P8: an edge with walked waypoints (graph_waypoints) is tested along its polyline, not the straight line
    wps = [tuple(w) for w in D.get("graph_waypoints", {}).get(key, [])]
    poly = [tuple(na["xy"])] + wps + [tuple(nb["xy"])]
    def seg_dist_poly(p):
        return min(seg_dist(p, poly[i], poly[i+1]) for i in range(len(poly)-1))
    if dist > 9.0: fail(f"{key}: {dist:.2f} m too long")
    ra, rb = rooms[na["room"]]["rect"], rooms[nb["room"]]["rect"]
    if via in ("entry",) or "+" in via or via.startswith(("bed","hall","bedroom","toilet2")) or via in ("glaz-dh-living","glaz-bed2-balcony"):
        for piece in via.split("+"):
            if piece in ("glaz-dh-living", "glaz-bed2-balcony"): continue
            if piece not in doors: fail(f"{key}: unknown door {piece}"); continue
            dr = doors[piece]
            c = (dr["at"], sum(dr["span"])/2) if dr["axis"] == "x" else (sum(dr["span"])/2, dr["at"])
            if seg_dist_poly(c) > 0.6: fail(f"{key}: segment misses door {piece} (>0.6 m)")
            if not door_is_boundary(dr): fail(f"{key}: door {piece} is not on a shared wall of two rooms")
        if via in ("glaz-dh-living", "glaz-bed2-balcony"):
            if rect_gap(ra, rb) > 0.25: fail(f"{key}: glazed rooms do not touch")
    elif via.startswith("stair"):
        stair = "L-stair" if na["level"] == "lower" or nb["level"] == "lower" else "U-stair"
        s_low, s_up = rooms["L-stair"]["rect"], rooms["U-stair"]["rect"]
        ok_low = rect_gap(ra, s_low) <= 0.25 or rect_gap(rb, s_low) <= 0.25
        ok_up = rect_gap(ra, s_up) <= 0.25 or rect_gap(rb, s_up) <= 0.25
        if not (ok_low and ok_up): fail(f"{key}: stair edge does not reach both levels")
    elif via in ("open", "same"):
        same = na["room"] == nb["room"]
        if not (same or rect_gap(ra, rb) <= 0.25): fail(f"{key}: rooms do not touch (gap {rect_gap(ra, rb):.2f} m)")
    else:
        fail(f"{key}: unknown via {via}")
    notes.append(f"{key}: {dist:.2f} m via {via}")

ALLOW = {frozenset(["U-landing","U-void"]), frozenset(["U-stair","U-void"]), frozenset(["U-void","U-double-height-balcony-below"])}
rl = list(rooms.values())
for i in range(len(rl)):
    for j in range(i+1, len(rl)):
        a, b = rl[i], rl[j]
        if a["level"] != b["level"]: continue
        ox0, oy0 = max(a["rect"][0], b["rect"][0]), max(a["rect"][1], b["rect"][1])
        ox1, oy1 = min(a["rect"][2], b["rect"][2]), min(a["rect"][3], b["rect"][3])
        if ox1-ox0 <= 0.05 or oy1-oy0 <= 0.05: continue
        ov = [ox0, oy0, ox1, oy1]
        if any(r.get("cutout") and r["cutout"][0] <= ox0 and r["cutout"][1] <= oy0 and ox1 <= r["cutout"][2] and oy1 <= r["cutout"][3] for r in (a, b)): continue
        if frozenset([a["id"], b["id"]]) in ALLOW: notes.append(f"overlap allowed (void): {a['id']} / {b['id']}"); continue
        fail(f"overlap {a['id']} / {b['id']}: {ox1-ox0:.2f} x {oy1-oy0:.2f} m")

for r in D["rooms"]:
    if r.get("printed_m"):
        w, h = r["rect"][2]-r["rect"][0], r["rect"][3]-r["rect"][1]
        pw, ph = r["printed_m"]
        if max(abs(w-pw), abs(h-ph)) > 0.25: notes.append(f"residual >0.25 m: {r['id']} drawn {w:.2f}x{h:.2f} vs printed {pw}x{ph}")
print("CHECK nodes:", len(nodes), "rooms:", len(rooms), "edges:", len(D["graph"]))
for n in notes: print("  note:", n)
if fails:
    print("FAILURES:"); [print("  -", f) for f in fails]; sys.exit(1)
print("ALL CHECKS PASS")
