"""D2 path tool (plan-geometry version). Tour-local metres, +x east, +y north; lon = atan2(-dy, dx) deg.
Pipeline per segment: waypoints (door centrelines with 1.0 m stand-off) -> A* on a 0.1 m grid with
0.3 m wall clearance (door thresholds relaxed to the opening) -> RDP simplify -> centripetal Catmull-Rom
-> arc-length re-parameterisation at 1.2 m/s, 24 fps -> heading = look-ahead (1.6 m) tangent with start and
end blends and a 45 deg/s slew limit -> per-frame pose JSON + checks.
Furniture is NOT in the plan: the 0.3 m clearance is checked against plan walls only (UNVERIFIED for furniture).
"""
import json, math, os, heapq, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import check_arrivals as CA

ROOT = CA.ROOT
OUT = os.path.join(HERE, "out")
os.makedirs(OUT, exist_ok=True)
GRID = 0.10
CLEAR = 0.30
EYE = 1.5
SPEED = 1.2
FPS = 24
LOOK = 1.6
TURN_DPS = 45.0
START_BLEND = 1.0
END_BLEND = 1.5
CENTRAL = 43.0 / 2          # central 43 deg (portrait cone)

# render-basis doors (tour frame). Living<->vestibule: plan opening (openings.json) centre (0.0, 3.64), span y 2.69-4.59.
# Vestibule<->bedroom 1: the scene door (rooms2.py door_bed1, x -1.23..-0.34 at y 2.455); the plan gap is narrower (-0.81..-0.35).
DOORS = {
    "living-vestibule": dict(c=(0.0, 3.64), relax=((-0.6, 0.6), (2.69, 4.59))),
    "vestibule-bed1": dict(c=(-0.79, 2.455), relax=((-1.23, -0.34), (1.85, 3.12))),  # door approach +-0.6 m along the centreline (ASSUMPTION)
}
SEGMENTS = {
    # heading_end None = keep the travel tangent at the last frame (no 180 deg turn at the arrival).
    "S3-S1": dict(frm="S3", to="S1", wp=[(1.0, 3.64), (0.0, 3.64)], doors=["living-vestibule"], honest="none",
                  node_look_end=1.4),
    "S1-S9": dict(frm="S1", to="S9", wp=[(-0.79, 3.455), (-0.79, 2.455), (-0.79, 1.455)], doors=["vestibule-bed1"],
                  honest="cut", node_look_end=-73.0),
}

def tour():
    return json.load(open(os.path.join(ROOT, "web/public/data/tours/simplex2.json")))

def node_xy(t, nid):
    return next(n for n in t["nodes"] if n["id"] == nid)

def wall_rects():
    return CA.walls(CA.load(CA.SETS["simplex"]["plan"]), CA.SETS["simplex"]["off"])

def dist_to_walls(x, y, rects):
    return min(math.hypot(max(x0 - x, 0, x - x1), max(y0 - y, 0, y - y1)) for x0, y0, x1, y1 in rects)

def in_door_relax(x, y):
    for d in DOORS.values():
        (x0, x1), (y0, y1) = d["relax"]
        if x0 <= x <= x1 and y0 <= y <= y1:
            return True
    return False

def grid_for(points, rects, pad=1.0):
    xs = [p[0] for p in points] + [r[0] for r in rects] + [r[2] for r in rects]
    ys = [p[1] for p in points] + [r[1] for r in rects] + [r[3] for r in rects]
    x0, x1 = min(xs) - pad, max(xs) + pad
    y0, y1 = min(ys) - pad, max(ys) + pad
    nx, ny = int(math.ceil((x1 - x0) / GRID)) + 1, int(math.ceil((y1 - y0) / GRID)) + 1
    free = np.zeros((nx, ny), dtype=bool)
    for i in range(nx):
        for j in range(ny):
            x, y = x0 + i * GRID, y0 + j * GRID
            free[i, j] = dist_to_walls(x, y, rects) >= CLEAR or in_door_relax(x, y)
    return x0, y0, free

def astar(free, x0, y0, a, b):
    def idx(p):
        return (int(round((p[0] - x0) / GRID)), int(round((p[1] - y0) / GRID)))
    s, g = idx(a), idx(b)
    nx, ny = free.shape
    for c in (s, g):
        if not (0 <= c[0] < nx and 0 <= c[1] < ny):
            raise ValueError("outside grid")
    # snap to nearest free cell if an endpoint sits in a wall clearance band (stand-offs are checked after)
    def snap(c):
        if free[c]:
            return c
        best = None
        for r in range(1, 8):
            for dx in range(-r, r + 1):
                for dy in range(-r, r + 1):
                    cc = (c[0] + dx, c[1] + dy)
                    if 0 <= cc[0] < nx and 0 <= cc[1] < ny and free[cc]:
                        d = math.hypot(dx, dy)
                        if best is None or d < best[0]:
                            best = (d, cc)
            if best:
                return best[1]
        raise ValueError("no free cell near endpoint")
    s, g = snap(s), snap(g)
    openset = [(0.0, s)]
    came, gs = {}, {s: 0.0}
    while openset:
        _, c = heapq.heappop(openset)
        if c == g:
            path = [c]
            while c in came:
                c = came[c]; path.append(c)
            path.reverse()
            return [(x0 + i * GRID, y0 + j * GRID) for i, j in path]
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                if dx == 0 and dy == 0:
                    continue
                n = (c[0] + dx, c[1] + dy)
                if not (0 <= n[0] < nx and 0 <= n[1] < ny) or not free[n]:
                    continue
                ng = gs[c] + math.hypot(dx, dy) * GRID
                if ng < gs.get(n, 1e18):
                    gs[n] = ng; came[n] = c
                    h = math.hypot(n[0] - g[0], n[1] - g[1]) * GRID
                    heapq.heappush(openset, (ng + h, n))
    raise ValueError("no path")

def rdp(pts, eps):
    if len(pts) < 3:
        return pts
    a, b = np.array(pts[0]), np.array(pts[-1])
    d = [] 
    ab = b - a; L = np.linalg.norm(ab) or 1e-9
    dists = [abs(ab[0] * (np.array(p) - a)[1] - ab[1] * (np.array(p) - a)[0]) / L for p in pts]
    k = int(np.argmax(dists))
    if dists[k] > eps:
        return rdp(pts[:k + 1], eps)[:-1] + rdp(pts[k:], eps)
    return [pts[0], pts[-1]]

def catmull_rom(P, n_per=60):
    """Centripetal Catmull-Rom through P (list of (x,y)); returns dense polyline."""
    P = [np.array(p, float) for p in P]
    P = [2 * P[0] - P[1]] + P + [2 * P[-1] - P[-2]]
    out = []
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = P[i - 1], P[i], P[i + 1], P[i + 2]
        def tj(ti, pi, pj):
            return ti + max(np.linalg.norm(pj - pi), 1e-6) ** 0.5
        t0 = 0.0; t1 = tj(t0, p0, p1); t2 = tj(t1, p1, p2); t3 = tj(t2, p2, p3)
        for t in np.linspace(t1, t2, n_per, endpoint=False):
            A1 = (t1 - t) / (t1 - t0) * p0 + (t - t0) / (t1 - t0) * p1
            A2 = (t2 - t) / (t2 - t1) * p1 + (t - t1) / (t2 - t1) * p2
            A3 = (t3 - t) / (t3 - t2) * p2 + (t - t2) / (t3 - t2) * p3
            B1 = (t2 - t) / (t2 - t0) * A1 + (t - t0) / (t2 - t0) * A2
            B2 = (t3 - t) / (t3 - t1) * A2 + (t - t1) / (t3 - t1) * A3
            out.append((t2 - t) / (t2 - t1) * B1 + (t - t1) / (t2 - t1) * B2)
    out.append(P[-2])
    return np.array(out)

def wrap(a):
    return (a + 180.0) % 360.0 - 180.0

def build(seg_id, t, rects):
    """Path frames (1.2 m/s) followed by a HOLD at the destination in which the yaw turns to the node look
    (the D1 re-aimed look) at <= 45 deg/s, so the arrival frame is the node pose. Metrics: straight-portion lag,
    door-turn beat (logged), end-turn hold (logged)."""
    cfg = SEGMENTS[seg_id]
    a = node_xy(t, cfg["frm"]); b = node_xy(t, cfg["to"])
    start = tuple(a["xy"]); end = tuple(b["xy"])
    wps = [start] + cfg["wp"] + [end]
    x0, y0, free = grid_for(wps, rects)
    cells = []
    for p_, q_ in zip(wps[:-1], wps[1:]):
        leg = astar(free, x0, y0, p_, q_)
        cells += leg if not cells else leg[1:]
    simp = rdp(cells, 0.10)
    dense = catmull_rom([start] + list(cfg["wp"]) + [end], 80)
    seg = np.linalg.norm(np.diff(dense, axis=0), axis=1)
    s_ = np.concatenate([[0], np.cumsum(seg)])
    L = s_[-1]
    NP = int(round(L / SPEED * FPS)) + 1
    su = np.linspace(0, L, NP)
    xs = np.interp(su, s_, dense[:, 0]); ys = np.interp(su, s_, dense[:, 1])
    tan = []
    for k in range(NP):
        qx = np.interp(min(L, su[k] + LOOK), s_, dense[:, 0]); qy = np.interp(min(L, su[k] + LOOK), s_, dense[:, 1])
        dx, dy = qx - xs[k], qy - ys[k]
        if math.hypot(dx, dy) < 1e-3:
            tan.append(tan[-1] if tan else 0.0); continue
        tan.append(math.degrees(math.atan2(-dy, dx)))
    unw = [tan[0]]
    for v in tan[1:]:
        unw.append(unw[-1] + wrap(v - unw[-1]))
    unw = np.array(unw)
    dtime = 1.0 / FPS
    lim = TURN_DPS * dtime
    start_look = float(a["look_lon"]); end_look = float(cfg["node_look_end"])
    # path yaw: anticipates the path by the look-ahead; starts from the start node look (start blend)
    lon_p = unw.copy()
    nb = int(START_BLEND * FPS)
    for k in range(min(nb, NP)):
        f = k / nb; f = f * f * (3 - 2 * f)
        lon_p[k] = unw[k] + (1 - f) * wrap(start_look - unw[k])
    for k in range(1, NP):
        lon_p[k] = lon_p[k - 1] + max(-lim, min(lim, lon_p[k] - lon_p[k - 1]))
    # HOLD: stop at the destination and turn to the node look at <= 45 deg/s, then 0.5 s settle
    d_end = wrap(end_look - lon_p[-1])
    n_turn = int(math.ceil(1.5 * abs(d_end) / TURN_DPS * FPS))   # smoothstep peak speed is 1.5x the mean
    n_hold = n_turn + int(0.5 * FPS)
    hold_yaw = []
    for k in range(1, n_hold + 1):
        if k <= n_turn:
            f = k / max(1, n_turn); f = f * f * (3 - 2 * f)
            hold_yaw.append(lon_p[-1] + f * d_end)
        else:
            hold_yaw.append(lon_p[-1] + d_end)
    lon_all = np.concatenate([lon_p, np.array(hold_yaw)])
    # slew check across the whole segment (must be <= 45 deg/s)
    dif = np.array([wrap(v) for v in np.diff(lon_all)])
    turn_max = float(np.max(np.abs(dif))) * FPS
    NT = len(lon_all)
    xs_all = np.concatenate([xs, np.full(len(hold_yaw), xs[-1])])
    ys_all = np.concatenate([ys, np.full(len(hold_yaw), ys[-1])])
    su_all = np.concatenate([su, np.full(len(hold_yaw), L)])
    # metrics: straight portions (|tangent rate| < 20 deg/s) lag <= 35 deg; door-turn beat = path frames with rate >= 20 deg/s
    rate = np.abs(np.array([wrap(v) for v in np.diff(unw)])) * FPS
    lag = np.array([abs(wrap(lon_p[k] - unw[k])) for k in range(NP)])
    straight = np.zeros(NP, bool); straight[:-1] = rate < 20.0; straight[-1] = straight[-2]
    straight[:nb] = False
    turning = rate >= 20.0
    near = np.zeros(NP, bool)
    for k in np.where(np.append(turning, False))[0]:
        near[max(0, k - FPS):min(NP, k + FPS + 1)] = True
    straight &= ~near
    straight_lag_max = float(lag[straight].max()) if straight.any() else 0.0
    straight_frac_ok = float((lag[straight] <= 35.0).mean()) if straight.any() else 1.0
    turn_idx = np.where(rate >= 20.0)[0]
    door_turn_deg = float(np.sum(np.abs([wrap(v) for v in np.diff(unw)]))) if NP > 1 else 0.0
    door_turn_span = float(sum(abs(wrap(unw[min(k + 1, NP - 1)] - unw[k])) for k in turn_idx))
    beat_dur = round(len(turn_idx) / FPS, 3)
    clr = min(dist_to_walls(x, y, rects) for x, y in zip(xs, ys) if not in_door_relax(x, y))
    poses = [dict(i=k, t=round(k / FPS, 4), x=round(float(xs_all[k]), 4), y=round(float(ys_all[k]), 4), z=EYE,
                  lon=round(float(wrap(lon_all[k])), 3), lat=-8.0, s=round(float(su_all[k]), 4)) for k in range(NT)]
    beats = [dict(t=round(float(turn_idx[0]) / FPS, 3) if len(turn_idx) else None, kind="door-turn",
                  angle_deg=round(door_turn_deg, 1), duration_s=beat_dur, tangent_turn_span_deg=round(door_turn_span, 1)),
             dict(t=round(NP / FPS, 3), kind="end-turn-hold", angle_deg=round(abs(d_end), 1), duration_s=round(len(hold_yaw) / FPS, 3))]
    res = dict(id=seg_id, frm=cfg["frm"], to=cfg["to"], frames=NT, fps=FPS, path_frames=NP, hold_frames=len(hold_yaw),
               length_m=round(float(L), 3), duration_s=round((NT - 1) / FPS, 3),
               heading_start=round(float(wrap(lon_all[0])), 2), heading_end=round(float(wrap(lon_all[-1])), 2),
               heading_end_target=end_look,
               bounds=dict(x=[round(float(xs.min()), 3), round(float(xs.max()), 3)], y=[round(float(ys.min()), 3), round(float(ys.max()), 3)]),
               turn_max_dps=round(turn_max, 2), straight_lag_max_deg=round(straight_lag_max, 2),
               straight_frac_lag_le35=round(straight_frac_ok, 3), beats=beats,
               clearance_min_m=round(float(clr), 3), honest=cfg["honest"], waypoints=cfg["wp"], doors=cfg["doors"],
               end_err_deg=round(float(wrap(lon_all[-1] - end_look)), 4), simplified=len(simp))
    return res, poses

def main():
    t = tour(); rects = wall_rects()
    summary = {}
    for sid in SEGMENTS:
        res, poses = build(sid, t, rects)
        dense = res.pop("dense")
        json.dump(poses, open(os.path.join(OUT, f"poses_{sid}.json"), "w"))
        summary[sid] = res
        print(sid, {k: res[k] for k in ("frames", "length_m", "duration_s", "heading_start", "heading_end",
                                         "turn_max_dps", "frac_in_central_cone", "clearance_min_m", "start_err_deg", "end_err_deg", "simplified")})
    json.dump(summary, open(os.path.join(OUT, "segments_summary.json"), "w"), indent=1)
    return summary

if __name__ == "__main__":
    main()
