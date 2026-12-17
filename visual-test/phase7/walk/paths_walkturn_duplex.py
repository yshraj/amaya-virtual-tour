"""DUPLEX walk path definitions (12 walkable links; stairs stay clips).

Writes, for every walkable tour link:
  visual-test/phase7/walk/out/duplex/poses_<id>.json   per-frame pose (i, t, x, y, z, lon, lat, s); not in git
  web/public/data/walk-duplex.json                      segment contract (mirrors walk-simplex.json, WALK_SCHEMA.md)
  docs/amaya-p8/interior/duplex/segments_duplex.md      segment table

Model (P = our proposal, labelled in the output):
  fps 24; eye 1.5 m (P); trapezoidal speed profile, v_max 0.8 m/s, accel 0.6 m/s^2 (P)
  start hold 0.5 s at the node look; end hold 0.5 s, or 2.5 s at bedroom nodes (presentation dwell, P)
  yaw: look 1.6 m ahead along the path (lookahead, P), rate-limited to 45 deg/s (P, as walk-simplex)
  lon = -deg(atan2(dy, dx)) (tour convention); heading_end reaches the destination node look.
Run: nice -n 19 python3 paths_walkturn_duplex.py
"""
import json, math, os

ROOT = "/Users/yashdarji/finley-re"
TOUR = os.path.join(ROOT, "web", "public", "data", "tours", "duplex2.json")
OUT_POSE = os.path.join(ROOT, "visual-test", "phase7", "walk", "out", "duplex")
OUT_JSON = os.path.join(ROOT, "web", "public", "data", "walk-duplex.json")
OUT_MD = os.path.join(ROOT, "docs", "amaya-p8", "interior", "duplex", "segments_duplex.md")
FPS = 24; EYE = 1.5; VMAX = 1.0; ACC = 0.6; LOOK_AHEAD = 1.6; TURN_MAX = 45.0
HOLD_START = 6; HOLD_END = 6; HOLD_BED = 6   # 0.25 s holds (P8 O-4, approved 2026-12-01)

# Waypoints (x, y) in tour metres, start and end are the node xy. Each route is checked by
# tools/validate_duplex_paths.py (poses) and must pass before it is rendered.
ROUTES = {
    "D0-D1": dict(level="lower", pts=[(4.90, 6.00), (6.00, 4.25), (6.35, 4.20), (7.85, 4.20), (7.85, 3.75), (7.36, 3.31)],
                  via="entry", honest="none", why="court -> entry at y 4.20 (leaf hinged south at y 3.89, open into the vestibule; vestibule console at y >= 4.52 on the north side); passes the leaf free end at x 7.6"),
    "D1-D8": dict(level="lower", pts=[(7.36, 3.31), (6.00, 3.25), (5.33, 3.25), (4.90, 3.30), (3.40, 3.42), (2.50, 3.42), (1.80, 3.38), (1.40, 2.70), (1.35, 1.85)],
                  via="bed1-hall+hall-vest", honest="none", why="vestibule -> open passage -> bedroom 1 door centre (y 3.25, leaf at y 3.65); R1: through the middle of the gap between the headboard end (y 3.10) and the north wall (y 3.73) at y 3.42", present=None),
    "D1-D2": dict(level="lower", pts=[(7.36, 3.31), (8.40, 3.20), (9.50, 2.40), (10.56, 1.87)],
                  via="open", honest="none", why="open nook; stays north of the stair east flight (y 2.75)"),
    "D2-D3": dict(level="lower", pts=[(10.56, 1.87), (8.74, 1.01)], via="same", honest="none", why="same room"),
    "D2-D7": dict(level="lower", pts=[(10.56, 1.87), (10.90, 2.50), (11.10, 3.40), (11.20, 3.95), (12.26, 4.75)],
                  via="glaz-dh-living", honest="none", why="open double-height passage (scene open, OPEN_PAIRS); passes west of the L-sofa (x 11.25)"),
    "D7-D5": dict(level="lower", pts=[(12.26, 4.75), (13.15, 5.30), (13.15, 6.20), (12.85, 6.80), (11.41, 6.77)], via="open", honest="none",
                  why="balcony -> dining: the D5-D7 passage walked the other way (open passage at y 6.39, east of the balcony table and chairs); new route for the 2026-12-02 journey"),
    "D5-D7": dict(level="lower", pts=[(11.41, 6.77), (12.85, 6.80), (13.15, 6.20), (13.15, 5.30), (12.26, 4.75)],
                  via="open", honest="none", why="open passage at y 6.39; goes east of the balcony table and chairs"),
    "D5-D6": dict(level="lower", pts=[(11.41, 6.77), (9.30, 6.86), (9.30, 9.60), (8.10, 10.50)],
                  via="open", honest="none", why="dining -> kitchen around the dining group (x >= 9.92)"),
    "D9-D10": dict(level="upper", pts=[(8.70, 5.40), (7.00, 4.20), (6.45, 3.60), (5.60, 3.24), (5.29, 3.24), (4.60, 3.30), (3.40, 3.42), (2.50, 3.42), (1.80, 3.38), (1.40, 2.70), (1.28, 1.85)],
                   via="bedroom2-landing", honest="none", present=None,   # R1 2026-12-08: the bed is behind the headboard wall (hb_b2, x 2.41, y 0.1-3.1) from the D10 stop, so the walk ends facing the balcony doors instead
                   
                   why="landing -> bedroom 2 door centre (5.29, 3.24); R1: through the middle of the 0.69 m gap between the headboard end (y 3.10) and the north wall (y 3.79) at y 3.42, 0.35 m clear of both; clears the landing chairs (x 5.53..6.06, y >= 3.79) and the void (x >= 7.98, y <= 3.84)"),
    "D9-D12": dict(level="upper", pts=[(8.70, 5.40), (9.30, 5.40), (9.20, 6.90), (9.74, 6.93), (11.20, 7.00), (12.67, 7.30)],
                   via="bedroom3-hall", honest="none", present=dict(node="D12", xy=[10.80, 8.875], last_s=2.0, target="bed_b3 centre"),
                   why="landing -> upper hall through the landing/hall opening centre (x 9.2, y 5.6) -> bedroom 3 door centre (9.74, 6.93); hall-side leaf at y 6.5"),
    "D9-D13": dict(level="upper", present=dict(node="D13", xy=[7.40, 11.28], last_s=2.0, target="bed_b4 centre"), pts=[(8.70, 5.40), (9.30, 5.40), (9.25, 6.30), (9.20, 8.96), (8.70, 9.40)],
                   via="bedroom4-hall", honest="none", why="landing -> hall -> open passage (x 8.67..9.74 at y 8.96) -> bedroom 4 between the wardrobes"),
    "D10-D14": dict(level="upper", pts=[(1.28, 1.85), (1.27, 1.20), (1.27, 0.35), (1.27, -0.30), (2.54, -0.64)],
                    via="glaz-bed2-balcony", honest="none", present=None,
                    why="bedroom 2 -> south band (x 1.27, between the wardrobe and the nightstand) -> retracted slider slot (x 0.75-2.25, crossed at x 1.27) -> balcony -> D14; arm chairs moved to the balcony (O-1)"),
    "D0-D2": dict(level="lower", pts=[(4.90, 6.00), (6.00, 4.25), (6.35, 4.20), (7.85, 4.20), (7.85, 3.75), (7.36, 3.31), (8.40, 3.20), (9.50, 2.40), (10.56, 1.87)],
                  via="entry+open", honest="none", pass_nodes=["D1"], why="composite: court -> entry (y 4.20) -> vestibule -> open nook -> living; D1 is passed, not stopped at"),
    "D7-D6": dict(level="lower", pts=[(12.26, 4.75), (13.15, 5.30), (13.15, 6.20), (12.85, 6.80), (11.41, 6.77), (9.30, 6.86), (9.30, 9.60), (8.10, 10.50)],
                  via="open+open", honest="none", pass_nodes=["D5"], why="composite: balcony -> dining (passed, not stopped at) -> kitchen; the reverse of the balcony walk"),
    "D10-D11": dict(level="upper", pts=[(1.28, 1.85), (1.50, 3.00), (2.20, 3.10), (3.42, 3.50), (3.42, 3.79), (3.20, 4.20), (2.93, 4.59)],
                    via="toilet2-bed2", honest="none", present=None, why="bedroom 2 -> toilet 2 through the 0.70 m door, centred at x 3.42 (leaf hinged east, at x 3.77)"),
}
BLOCKED = {}   # D10-D14 is now a walk (O-1 approved); the former block note is kept in FIXES.md
_OLD_BLOCKED = {
    "D10-D14": dict(level="upper", via="glaz-bed2-balcony", status="BLOCKED",
                    why="no walkable route to the balcony: arm chairs (x 0.55..1.95, y 0.07..0.77), nightstand (x 1.92..2.42, y 0.35..0.85) and bed (x 2.48..4.53) fill the south wall; grid reachability check (validator) confirms. Needs the chairs moved (open decision)"),
}

def ease_profile(L):
    """Return (T, s(t)) for a trapezoid with VMAX and ACC over distance L."""
    dacc = VMAX * VMAX / (2 * ACC)
    if L >= 2 * dacc:
        tacc = VMAX / ACC; tcruise = (L - 2 * dacc) / VMAX; T = 2 * tacc + tcruise
    else:
        vpk = math.sqrt(ACC * L); tacc = vpk / ACC; T = 2 * tacc
    def s_of(t):
        if L >= 2 * dacc:
            if t < tacc: return 0.5 * ACC * t * t
            if t < tacc + tcruise: return dacc + VMAX * (t - tacc)
            tt = t - tacc - tcruise; return L - 0.5 * ACC * (tacc - tt) ** 2 if tt < tacc else L
        if t < tacc: return 0.5 * ACC * t * t
        tt = t - tacc; return L / 2 + vpk * tt - 0.5 * ACC * tt * tt if tt < tacc else L
    return T, s_of

def polyline(pts):
    seg = []; cum = [0.0]
    for (ax, ay), (bx, by) in zip(pts[:-1], pts[1:]):
        L = math.hypot(bx - ax, by - ay); seg.append((ax, ay, bx - ax, by - ay, L)); cum.append(cum[-1] + L)
    return seg, cum

def point_at(seg, cum, s):
    s = max(0.0, min(cum[-1], s))
    for k in range(len(seg)):
        if s <= cum[k + 1] + 1e-9 or k == len(seg) - 1:
            ax, ay, dx, dy, L = seg[k]; u = 0 if L == 0 else (s - cum[k]) / L
            u = max(0.0, min(1.0, u)); return ax + dx * u, ay + dy * u
    return seg[-1][0] + seg[-1][2], seg[-1][1] + seg[-1][3]

def lon_of(dx, dy):
    return -math.degrees(math.atan2(dy, dx))

def wrap(a):
    return (a + 180.0) % 360.0 - 180.0

def build_pose(link_id, spec, nodes, tour_level):
    a_id, b_id = link_id.split("-")
    na, nb = nodes[a_id], nodes[b_id]
    inner = [tuple(p) for p in spec["pts"][1:-1]]
    pts = [tuple(na["xy"])] + inner + [tuple(nb["xy"])]
    seg, cum = polyline(pts); L = cum[-1]
    T, s_of = ease_profile(L)
    nwalk = int(math.ceil(T * FPS))
    bed = spec.get("present") is not None
    hold_end = HOLD_BED if bed else HOLD_END
    lon0 = float(na["look_lon"]); end_look = float(nb["look_lon"])
    rate_lim = TURN_MAX / FPS
    # path heading per walk frame (bearing to the point LOOK_AHEAD ahead, clamped at the end)
    walk_xy = []; path_lon = []
    for k in range(nwalk + 1):
        t = k / FPS; sk = s_of(t); x, y = point_at(seg, cum, sk); walk_xy.append((x, y))
        xa, ya = point_at(seg, cum, min(L, sk + LOOK_AHEAD))
        dx, dy = xa - x, ya - y
        if math.hypot(dx, dy) < 1e-6: dx, dy = seg[-1][2], seg[-1][3]
        path_lon.append(lon_of(dx, dy))
    # blend window: the camera turns from the path heading to the destination look over the last Tb seconds
    # (Tb sized to the turn: rate cap 45 deg/s, plus 1 s), so the last frame equals the node look (honest hand-over)
    d_end = wrap(end_look - path_lon[-1])
    Tb = max(2.0, abs(d_end) / TURN_MAX + 1.0) + (1.0 if bed else 0.0)   # bedroom walks: the turn to the bed starts 1 s earlier
    n_walk = len(walk_xy)
    def track(extra):
        """Yaw track for hold_end + extra end-hold frames (rate-limited; the end hold keeps turning to the node look)."""
        he = hold_end + extra; n_total = HOLD_START + n_walk + he
        b0 = HOLD_START + (n_walk - 1) - int(round(Tb * FPS))      # first frame of the blend (global index)
        target = []
        for i in range(n_total):
            if i < HOLD_START: target.append(lon0); continue
            k = i - HOLD_START
            if k >= n_walk: target.append(end_look); continue
            base = path_lon[k]
            if i >= b0:
                w = (i - b0) / max(1, (HOLD_START + n_walk - 1) - b0)
                w = min(1.0, max(0.0, w)); w = w * w * (3 - 2 * w)  # smoothstep
                target.append(base + w * wrap(end_look - base))
            else:
                target.append(base)
        cur = lon0; seq = []
        for i in range(n_total):
            d = wrap(target[i] - cur); cur = cur + max(-rate_lim, min(rate_lim, d)); seq.append(cur)
        return he, seq
    extra = 0
    while True:
        hold_used, lon_seq = track(extra)
        if abs(wrap(end_look - lon_seq[-1])) < 0.5 or extra >= 360: break
        extra += 6
    hold_end = hold_used
    n_total = len(lon_seq)
    # hold at the end: force the last frames to the destination look once the rate limit allows (residual reported)
    frames = []
    for i in range(HOLD_START):
        frames.append(dict(x=pts[0][0], y=pts[0][1], lon=lon_seq[i]))
    for k in range(n_walk):
        frames.append(dict(x=walk_xy[k][0], y=walk_xy[k][1], lon=lon_seq[HOLD_START + k]))
    for k in range(hold_end):
        frames.append(dict(x=pts[-1][0], y=pts[-1][1], lon=lon_seq[HOLD_START + n_walk + k]))
    out = []
    for i, f in enumerate(frames):
        out.append(dict(i=i, t=round(i / FPS, 4), x=round(f["x"], 4), y=round(f["y"], 4), z=EYE, lon=round(f["lon"], 3), lat=0.0, s=None))
    s_run = 0.0
    for i in range(len(out)):
        if i > 0: s_run += math.hypot(out[i]["x"] - out[i - 1]["x"], out[i]["y"] - out[i - 1]["y"])
        out[i]["s"] = round(s_run, 4)
    rate = max((abs(wrap(out[i + 1]["lon"] - out[i]["lon"])) * FPS for i in range(len(out) - 1)), default=0.0)
    residual = wrap(end_look - out[-1]["lon"])
    moving = sum(1 for i in range(1, len(out)) if (out[i]["x"], out[i]["y"]) != (out[i - 1]["x"], out[i - 1]["y"]))
    if abs(residual) >= 0.5: raise SystemExit(f"{link_id}: yaw did not converge to the node look (residual {residual:.2f})")
    return dict(pts=pts, L=L, T=T, poses=out, frames=len(out), heading_start=lon0, heading_end=end_look,
                heading_end_reached=out[-1]["lon"], residual_deg=round(residual, 3), blend_s=round(Tb, 2), end_hold_frames=hold_end,
                yaw_rate_max=round(rate, 2), walk_frames=nwalk + 1, moving=moving)

FRAME_TOTALS = {}

# ---- the scroll journey (P8 journey brief, 2026-12-01). Beats: stop = panorama at a node (look from the node, dwell in seconds);
# walk = a rendered clip (segment id) or an existing stair clip (clip: true); dissolve = match-cut at the hub (no rendered return walk).
JOURNEY = dict(id="duplex-scroll-v1", status="draft (P8 2026-12-01): owner review pending", chapters=[
    dict(id="arrival", label="Arrival and the living room", room="L-arrival-court", beats=[
        dict(kind="stop", node="D0", dwell_s=3.0),
        dict(kind="walk", segment="D0-D2"),
        dict(kind="stop", node="D2", dwell_s=3.0),
        dict(kind="walk", segment="D2-D7"),
        dict(kind="stop", node="D7", dwell_s=2.5),
        dict(kind="walk", segment="D7-D6"),
        dict(kind="stop", node="D6", dwell_s=2.0),
        dict(kind="dissolve", frm="D6", to="D1"),
    ]),
    dict(id="bedroom-1", label="Bedroom 1", room="L-bedroom-1", beats=[
        dict(kind="stop", node="D1", dwell_s=1.5),
        dict(kind="walk", segment="D1-D8"),
        dict(kind="stop", node="D8", dwell_s=3.0),
        dict(kind="dissolve", frm="D8", to="D1"),
    ]),
    dict(id="stairs", label="Up the stair", room="L-stair", beats=[
        dict(kind="stop", node="D1", dwell_s=1.0),
        dict(kind="walk", clip="stair-lower-A", frm="D1", to="D4"),
        dict(kind="walk", clip="stair-upper-A", frm="D4", to="D9"),
        dict(kind="stop", node="D9", dwell_s=2.0),
    ]),
    dict(id="bedroom-2", label="Bedroom 2 and its balcony", room="U-bedroom-2", beats=[
        dict(kind="walk", segment="D9-D10"),
        dict(kind="stop", node="D10", dwell_s=4.0),
        dict(kind="walk", segment="D10-D14"),
        dict(kind="stop", node="D14", dwell_s=2.5),
        dict(kind="dissolve", frm="D14", to="D9"),
    ]),
    dict(id="bedroom-3", label="Bedroom 3", room="U-bedroom-3", beats=[
        dict(kind="stop", node="D9", dwell_s=1.0),
        dict(kind="walk", segment="D9-D12"),
        dict(kind="stop", node="D12", dwell_s=3.5),
        dict(kind="dissolve", frm="D12", to="D9"),
    ]),
    dict(id="bedroom-4", label="Bedroom 4", room="U-bedroom-4", beats=[
        dict(kind="stop", node="D9", dwell_s=1.0),
        dict(kind="walk", segment="D9-D13"),
        dict(kind="stop", node="D13", dwell_s=3.5),
    ]),
])

def journey_out(segs, nodes):
    """The journey with each stop's look from the tour node, and the rendered walks it uses with their frame counts."""
    by = {sg["id"]: sg for sg in segs}
    used = []; chapters = []; stop_look = {}
    for ch in JOURNEY["chapters"]:
        beats = []
        for b in ch["beats"]:
            if b["kind"] == "stop":
                nd = nodes[b["node"]]
                beats.append(dict(kind="stop", node=b["node"], look_lon=nd["look_lon"], dwell_s=b["dwell_s"]))
            elif b["kind"] == "walk" and "segment" in b:
                sg = by[b["segment"]]; used.append(b["segment"])
                beats.append(dict(kind="walk", segment=b["segment"], frames=sg["frames"], moving_frames=sg["frames_moving"],
                                  duration_s=sg["duration_s"]))
            elif b["kind"] == "walk":
                beats.append(dict(kind="walk", clip=b["clip"], frm=b["frm"], to=b["to"], note="existing stair clip; not re-rendered"))
            else:
                beats.append(dict(kind="dissolve", frm=b["frm"], to=b["to"], note="match-cut dissolve at the hub; no rendered walk"))
        chapters.append(dict(id=ch["id"], label=ch["label"], room=ch["room"], beats=beats))
    used = list(dict.fromkeys(used))
    tot_f = sum(by[u]["frames"] for u in used); tot_m = sum(by[u]["frames_moving"] for u in used)
    return dict(id=JOURNEY["id"], status=JOURNEY["status"], chapters=chapters, rendered_segments=used,
                totals=dict(rendered_frames_written=tot_f, rendered_moving_frames=tot_m,
                            rendered_seconds_moving=round(tot_m / FPS, 1), rendered_minutes_at_9_1_s=round(tot_m * 9.1 / 60, 1)))

def sync_tour_waypoints():
    """Writes each tour link's walk_waypoints from ROUTES (both directions). Composite routes are not tour links and are skipped."""
    raw = open(TOUR).read(); t = json.loads(raw)
    nodes = {n["id"]: n for n in t["nodes"]}
    wp = {}
    for lid, sp in ROUTES.items():
        a, b = lid.split("-")
        if a in nodes and b in nodes and any(l["to"] == b for l in nodes[a].get("links", [])):
            wp[(a, b)] = [list(map(float, q)) for q in sp["pts"][1:-1]]
    n_set = 0
    for (a, b), pts in wp.items():
        for src, dst, seq in ((a, b, pts), (b, a, list(reversed(pts)))):
            for l in nodes[src].get("links", []):
                if l["to"] == dst:
                    if seq: l["walk_waypoints"] = seq
                    else: l.pop("walk_waypoints", None)
                    n_set += 1
    open(TOUR, "w").write(json.dumps(t, indent=1, ensure_ascii=False) + "\n")
    print("tour walk_waypoints synced:", n_set, "link entries")

def variant_totals(tour_nodes, hs, he, hb):
    """Frames and moving frames for every route with the given hold lengths (frames of the JSON, before render trimming)."""
    global HOLD_START, HOLD_END, HOLD_BED
    keep = (HOLD_START, HOLD_END, HOLD_BED)
    HOLD_START, HOLD_END, HOLD_BED = hs, he, hb
    try:
        frames = moving = 0
        for lid, spec in ROUTES.items():
            r = build_pose(lid, spec, tour_nodes, spec["level"]); frames += r["frames"]; moving += r["moving"]
    finally:
        HOLD_START, HOLD_END, HOLD_BED = keep
    return frames, moving

def main():
    raise SystemExit("superseded (2026-12-02): this file is a library now (ROUTES, build_pose). Run build_walk.py, the single entry point. "
                     "Nothing is written here, so the tour (duplex2.json) is never touched by this path.")
    tour = json.load(open(TOUR))
    nodes = {n["id"]: n for n in tour["nodes"]}
    os.makedirs(OUT_POSE, exist_ok=True)
    segs = []; rows = []
    for lid, spec in ROUTES.items():
        r = build_pose(lid, spec, nodes, spec["level"])
        json.dump(r["poses"], open(os.path.join(OUT_POSE, f"poses_{lid}.json"), "w"))
        a_id, b_id = lid.split("-")
        xs = [p["x"] for p in r["poses"]]; ys = [p["y"] for p in r["poses"]]
        seg = dict(id=lid, level=spec["level"], **{"from": a_id, "to": b_id}, frames=r["frames"], fps=FPS,
                   length_m=round(r["L"], 3), duration_s=round((r["frames"] - 1) / FPS, 3),
                   walk_s=round(r["T"], 3), speed_profile=f"trapezoid v_max {VMAX} m/s, accel {ACC} m/s2 (P)",
                   waypoints=[[round(x, 3), round(y, 3)] for x, y in r["pts"]],
                   heading_start=round(r["heading_start"], 2), heading_end=round(r["heading_end"], 2),
                   heading_end_reached=round(r["heading_end_reached"], 2), heading_residual_deg=r["residual_deg"],
                   yaw_blend_s=r["blend_s"], yaw_rate_max_dps=r["yaw_rate_max"],
                   frames_moving=r["moving"], frames_stationary=r["frames"] - r["moving"],
                   turn_max_dps=TURN_MAX, bounds=dict(x=[round(min(xs), 3), round(max(xs), 3)], y=[round(min(ys), 3), round(max(ys), 3)]),
                   honest=spec["honest"], via=spec["via"], why=spec["why"], pass_nodes=spec.get("pass_nodes", []),
                   clips=[], poses_ref=os.path.relpath(os.path.join(OUT_POSE, f"poses_{lid}.json"), ROOT),
                   status="path-defined (validate before render)")
        if spec.get("present"):
            seg["present"] = spec["present"]
        segs.append(seg)
        rows.append((lid, spec["level"], spec["via"], r["frames"], round(r["L"], 2), round(r["T"], 2),
                     round(r["heading_start"], 1), round(r["heading_end"], 1), r["yaw_rate_max"],
                     "bed" if spec.get("present") else "", len(spec["pts"]) - 2))
    total = sum(r[3] for r in rows)
    mv = sum(sg["frames_moving"] for sg in segs)
    old_f, old_m = variant_totals(nodes, 12, 12, 60)
    new_f, new_m = variant_totals(nodes, HOLD_START, HOLD_END, HOLD_BED)
    FRAME_TOTALS.update(dict(
        holds_12_12_60=dict(frames=old_f, seconds=round(old_f / FPS, 1), render_moving_only=old_m, render_seconds=round(old_m / FPS, 1)),
        holds_0p25s=dict(frames=new_f, seconds=round(new_f / FPS, 1), render_moving_only=new_m, render_seconds=round(new_m / FPS, 1)),
        written_json=dict(frames=total, moving=mv, stationary=total - mv)))
    doc = dict(version=2, home="duplex", route="12 walkable links; stairs are clips (stair-lower-A, stair-upper-A)",
               status="path-defined (P8 duplex, 2026-12-01); validate with tools/validate_duplex_paths.py before render",
               eye_m=EYE, speed_mps_max=VMAX, accel_mps2=ACC, fps=FPS, vfov_deg=70, turn_max_dps=TURN_MAX, lookahead_m=LOOK_AHEAD,
               reverse="scrubbing backwards plays this clip in reverse; the camera still faces the forward direction",
               blocked=BLOCKED, segments=segs, frame_totals=FRAME_TOTALS, journey=journey_out(segs, nodes),
               notes=["Stairs stay clips (existing renders, not re-rendered here).",
                      "D10-D14 is a walk through the retracted slider (slot x 0.75-2.25); the arm chairs moved to the balcony (O-1 approved).",
                      "Holds are 0.25 s. Stationary frames (holds and turn-in-place tails) are listed but are not rendered: the panorama serves them (O-4).",
                      "Heading at the end of each walk is the destination node look, so the hand-over to its panorama is continuous (honest none)."])
    json.dump(doc, open(OUT_JSON, "w"), indent=1)
    sync_tour_waypoints()
    hdr = "| id | level | via | frames | length m | walk s | heading start | heading end | yaw max dps | presents | waypoints |\n|---|---|---|---|---|---|---|---|---|---|---|\n"
    body = "".join(f"| {r[0]} | {r[1]} | {r[2]} | {r[3]} | {r[4]} | {r[5]} | {r[6]} | {r[7]} | {r[8]} | {r[9]} | {r[10]} |\n" for r in rows)
    md = ("# Duplex walk segments (generated by paths_walkturn_duplex.py)\n\n"
          "Frames at 24 fps; hold 6 frames (0.25 s) at start and end (P8 O-4); stationary frames are not rendered (panorama serves them); "
          "trapezoid speed v_max 0.8 m/s, accel 0.6 m/s2; yaw lookahead 1.6 m, rate cap 45 deg/s (all P).\n\n"
          + hdr + body + f"\nTotal frames: {total} (= {total/FPS:.1f} s of footage at 24 fps).\n\n"
          "D10-D14 is a walk through the retracted slider (O-1 approved).\n")
    os.makedirs(os.path.dirname(OUT_MD), exist_ok=True)
    open(OUT_MD, "w").write(md)
    print(hdr + body + f"total frames {total}")

if __name__ == "__main__":
    main()
