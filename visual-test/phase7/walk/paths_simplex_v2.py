"""Simplex walk clips, 2026-12-01 journey set (clip mode).

Every tour link has one path (both directions share it). A walk clip plays one forward direction; a reverse is never rendered.
Clip mode: 24 fps; speed 1.0 m/s in rooms, 0.8 m/s within 0.5 m of a doorway, ramp-in over 0.5 m, stop over the last 0.8 m;
0.25 s hold (6 frames) at each end; yaw = look-ahead (1.6 m) tangent of the path, smoothed (2 s), capped at 45 deg/s, no pans
inside the clip (the web turns the view at each stop to the node look_lon). The walk starts and ends at the node positions
of the tour (read from web/public/data/tours/simplex2.json, which is synced from the shell source).

Outputs (visual-test/phase7/walk/simplex_v2/): poses_<link>.json (frames), segments.json (meta incl. waypoints).
Then visual-test/phase7/walk/add_simplex_waypoints.py writes walk_waypoints into the tour links; the journey is written by
journey_simplex_v2.py. Run:  nice -n 19 python3 paths_simplex_v2.py
"""
import json, math, os, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import paths as P

OUT = os.path.join(HERE, "simplex_v2"); os.makedirs(OUT, exist_ok=True)
FPS = 24; EYE = 1.5
V_ROOM, V_DOOR = 1.0, 0.8
DOOR_ZONE = 0.5
RAMP_IN = 0.5; RAMP_OUT = 0.8
LOOK = 1.6; TURN_DPS = 45.0; HOLD_FR = 6
D = "door"
LINKS = {   # name: (from, to, waypoints; (x, y, 'door') marks a doorway centre)
    "S0-S1": ("S0", "S1", [(-4.3, 6.2), (-4.3, 4.5), (-3.4, 4.2), (-2.70, 4.0, D), (-2.0, 3.85)]),   # passes west of the entry leaf end, then approaches the opening from the south   # starts in the lift lobby (S0 at (-4.3, 8.6))
    "S0-S7": ("S0", "S7", [(-4.5, 6.2), (-4.6, 4.4), (-3.9, 4.2), (-3.225, 4.1), (-3.225, 3.705, D), (-3.2, 3.15), (-4.6, 2.95), (-6.0, 2.75)]),
    "S1-S9": ("S1", "S9", [(-0.9, 3.2), (-0.67, 2.455, D), (-0.67, 2.15), (-0.67, 1.8), (-1.05, 1.3), (-1.2, 0.6)]),
    "S1-S3": ("S1", "S3", [(0.0, 3.8, D), (1.0, 3.95), (2.0, 3.95)]),
    "S2-S3": ("S2", "S3", [(1.0, 3.2), (1.15, 3.95), (2.0, 3.97)]),
    "S2-S6": ("S2", "S6", [(1.0, 3.2), (1.15, 3.95), (2.6, 3.95), (3.5, 3.95), (3.915, 3.6), (3.915, 2.9), (4.2, 2.6, D), (4.6, 2.1)]),
    "S3-S4": ("S3", "S4", []),
    "S3-S6": ("S3", "S6", [(3.6, 3.95), (3.915, 3.6), (3.915, 2.9), (4.2, 2.6, D), (4.6, 2.1)]),
    "S4-S5": ("S4", "S5", [(3.3, 4.1), (2.0, 4.1), (0.71, 4.1), (0.71, 5.0), (0.71, 5.9), (0.71, 6.72), (1.25, 6.72), (1.85, 6.72), (2.1, 7.6), (2.6, 8.2)]),
    "S4-S10": ("S4", "S10", [(3.3, 4.1), (2.0, 4.1), (0.71, 4.1), (0.71, 5.0), (0.71, 5.9), (0.71, 6.4), (0.52, 7.05), (0.44, 7.975, D), (0.44, 8.5), (0.3, 9.3)]),
    "S7-S8": ("S7", "S8", [(-7.0, 2.9), (-7.025, 3.70, D), (-7.05, 4.3)]),
}
JOURNEY_SEGMENTS = ["S0-S7", "S7-S8", "S0-S1", "S1-S9", "S1-S3", "S3-S6", "S3-S4", "S4-S5", "S4-S10"]


def wrap(a): return (a + 180.0) % 360.0 - 180.0


def build_clip(name, nodes):
    fr, to, wps = LINKS[name]
    A, B = nodes[fr], nodes[to]
    pts = [tuple(A["xy"])] + [tuple(w[:2]) for w in wps] + [tuple(B["xy"])]
    dense = P.catmull_rom(pts, 80)
    seg = np.linalg.norm(np.diff(dense, axis=0), axis=1)
    s_ = np.concatenate([[0], np.cumsum(seg)]); L = float(s_[-1])
    ds = 0.002
    sg = np.arange(0, L + ds, ds)
    xg = np.interp(sg, s_, dense[:, 0]); yg = np.interp(sg, s_, dense[:, 1])
    door_s = []
    for w in wps:
        if len(w) > 2 and w[2] == D:
            d = np.hypot(dense[:, 0] - w[0], dense[:, 1] - w[1]); door_s.append(float(s_[int(np.argmin(d))]))
    v = np.full_like(sg, V_ROOM)
    for dsd in door_s:
        v = np.where(np.abs(sg - dsd) <= DOOR_ZONE, V_DOOR, v)
    v = np.where(sg < RAMP_IN, np.maximum(0.05, V_ROOM * np.sqrt(np.clip(sg / RAMP_IN, 0, 1))), v)
    rem = np.maximum(L - sg, 0.0)
    v = np.where(rem < RAMP_OUT, np.maximum(0.05, V_ROOM * np.sqrt(np.clip(rem / RAMP_OUT, 0, 1))), v)
    win = int(round(0.5 / ds)); ker = np.ones(win) / win
    v = np.maximum(np.convolve(np.pad(v, (win // 2, win // 2), mode="edge"), ker, mode="valid")[: len(v)], 0.05)
    # integrate: walking frames
    s_list = [0.0]; v_list = [0.0]; cur = 0.0
    while cur < L - 1e-9:
        vv = float(np.interp(cur, sg, v))
        cur = min(L, cur + vv / FPS)
        s_list.append(cur); v_list.append(vv)
        if len(s_list) > 20000: raise SystemExit("runaway " + name)
    s_arr = np.array(s_list); spd = np.array(v_list)
    # holds: HOLD_FR frames at each end
    s_all = np.concatenate([np.zeros(HOLD_FR), s_arr, np.full(HOLD_FR, L)])
    sp_all = np.concatenate([np.zeros(HOLD_FR), spd, np.zeros(HOLD_FR)])
    N = len(s_all)
    xs = np.interp(s_all, s_, dense[:, 0]); ys = np.interp(s_all, s_, dense[:, 1])
    tan = np.zeros(N); last = 0.0
    for k in range(N):
        q = min(L, s_all[k] + LOOK)
        qx = np.interp(q, s_, dense[:, 0]); qy = np.interp(q, s_, dense[:, 1])
        dx, dy = qx - xs[k], qy - ys[k]
        if math.hypot(dx, dy) < 1e-3: tan[k] = last
        else: tan[k] = math.degrees(math.atan2(-dy, dx)); last = tan[k]
    unw = np.zeros(N); unw[0] = tan[0]
    for k in range(1, N): unw[k] = unw[k - 1] + wrap(tan[k] - unw[k - 1])
    wy = int(round(2.0 * FPS)) | 1; kern = np.ones(wy) / wy
    yaw = np.convolve(np.pad(unw, (wy // 2, wy // 2), mode="edge"), kern, mode="valid")[:N]
    lim = TURN_DPS / FPS
    y = yaw.copy()
    for _ in range(2):
        for k in range(1, N): y[k] = y[k - 1] + max(-lim, min(lim, y[k] - y[k - 1]))
        for k in range(N - 2, -1, -1): y[k] = y[k + 1] - max(-lim, min(lim, y[k + 1] - y[k]))
    lon = np.array([wrap(v_) for v_ in y])
    rate = np.abs(np.array([wrap(lon[k + 1] - lon[k]) for k in range(N - 1)])) * FPS
    frames = [dict(i=k, t=round(k / FPS, 4), x=round(float(xs[k]), 4), y=round(float(ys[k]), 4), z=EYE, lon=round(float(lon[k]), 3),
                   lat=-8.0, s=round(float(s_all[k]), 4), speed=round(float(sp_all[k]), 4), grade_ramp=0.0) for k in range(N)]
    walk_frames = int(np.sum(sp_all > 0))
    meta = dict(link=name, frames=N, fps=FPS, duration_s=round((N - 1) / FPS, 3), walk_s=round(walk_frames / FPS, 3),
                length_m=round(L, 3), speed_room_mps=V_ROOM, speed_door_mps=V_DOOR, door_zones=len(door_s),
                speed_max_mps=round(float(sp_all.max()), 3), yaw_rate_max_dps=round(float(rate.max()), 2),
                start_lon=round(float(lon[0]), 2), end_lon=round(float(lon[-1]), 2),
                node_look_from=float(A["look_lon"]), node_look_to=float(B["look_lon"]),
                turn_in_at_from_deg=round(float(wrap(A["look_lon"] - lon[0])), 1),
                turn_in_at_to_deg=round(float(wrap(B["look_lon"] - lon[-1])), 1),
                waypoints=[list(w) for w in wps])
    return dict(frames=frames, meta=meta)


def main():
    tour = P.tour()
    nodes = {n["id"]: n for n in tour["nodes"]}
    table = []
    for name in LINKS:
        out = build_clip(name, nodes)
        json.dump(dict(id=name, fps=FPS, frames=out["frames"], dwell=[], meta=out["meta"]), open(os.path.join(OUT, f"poses_{name}.json"), "w"))
        table.append(out["meta"])
        m = out["meta"]
        print(f"{name:8} frames {m['frames']:4d} walk {m['walk_s']:6.2f}s len {m['length_m']:6.3f} yaw_max {m['yaw_rate_max_dps']:6.2f} "
              f"turn_in from {m['turn_in_at_from_deg']:7.1f} to {m['turn_in_at_to_deg']:7.1f}")
    json.dump(table, open(os.path.join(OUT, "segments.json"), "w"), indent=1)


if __name__ == "__main__":
    main()
