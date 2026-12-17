"""Pilot S3 -> S9, one continuous walk (coordinator decisions; revised after the SVG review, 2026-11-29 13:3x).
Path: S3 -> living/vestibule opening -> S1 (pass-through, no stop) -> bedroom 1 doorway -> S9 (monotonic approach, no overshoot).
Speed (arc length): 1.2 m/s in the hallway; slows to 0.5 m/s 1.0 m before each doorway; 0.45 m/s through the bedroom 1 threshold;
then decelerates to 0 at S9 over the final 1.5 m (v = 0.45*sqrt(remaining/1.5)); 0.5 s stop at S9.
Yaw: look-ahead (1.6 m) tangent, eased from S3's look, anticipation pass pinned to S9's look (-70), rate <= 45 deg/s,
lead over the tangent <= 60 deg where the geometry allows (reported).
Hard checks (build fails): no tangent reversal (>90 deg in 0.3 m), no overshoot of S9 inside the room (distance to S9
non-increasing from the door to the end), min curvature radius >= 0.5 m, min clearance >= 0.4 m (door zones excluded).
"""
import json, math, os, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import paths as P
FPS, EYE, LOOK, TURN = P.FPS, P.EYE, P.LOOK, P.TURN_DPS
V_HALL, V_DOOR, V_END = 1.2, 0.45, 0.45
SLOW_M, END_M, STOP_S = 1.0, 1.5, 0.5
LEAD_MAX = 60.0
DOOR1 = (0.0, 3.64); DOOR2 = (-0.79, 2.455)

def build(t, rects, write=False):
    a = P.node_xy(t, "S3"); b = P.node_xy(t, "S9"); s1 = tuple(P.node_xy(t, "S1")["xy"])
    # S1 is NOT a control point: routing through it forces a 160 deg cusp back to the bedroom 1 door (hard check).
    # The hallway beat is logged at the arc point nearest S1 (about 0.4 m off the path).
    # rounded corner into the bedroom 1 door: a 0.6 m radius arc (centre (-0.19, 3.04)) from heading W to heading S,
    # so the curvature check holds by construction (no 90 deg corner)
    C = (-0.19, 3.04); R = 0.6
    arc = [(C[0] + R * math.cos(math.radians(a_)), C[1] + R * math.sin(math.radians(a_))) for a_ in range(90, 181, 5)]
    pts = [tuple(a["xy"]), (1.0, 3.64), DOOR1] + arc + [(-0.79, 2.455), tuple(b["xy"])]
    dense = P.catmull_rom(pts, 120)
    seg = np.linalg.norm(np.diff(dense, axis=0), axis=1)
    s_ = np.concatenate([[0], np.cumsum(seg)]); L = s_[-1]
    ds = 0.002
    sg = np.arange(0, L + ds, ds)
    xg = np.interp(sg, s_, dense[:, 0]); yg = np.interp(sg, s_, dense[:, 1])
    def arc_of(p):
        return float(sg[int(np.argmin(np.hypot(xg - p[0], yg - p[1])))])
    sd1 = arc_of(DOOR1); sd2 = arc_of(DOOR2)
    rem = np.maximum(L - sg, 0.0)
    v = np.full_like(sg, V_HALL)
    m1 = (sg > sd1 - SLOW_M) & (sg <= sd1 + 0.6)
    v[m1] = V_DOOR + (V_HALL - V_DOOR) * np.clip(np.abs(sg[m1] - sd1) / (SLOW_M + 0.6), 0, 1) * 0 + 0 * 0  # placeholder replaced below
    v[m1] = np.minimum(V_HALL, np.maximum(V_DOOR, np.interp(sg[m1], [sd1 - SLOW_M, sd1, sd1 + 0.6], [V_DOOR + 0.05, V_DOOR, V_DOOR])))
    m2 = sg > sd1 + 0.6
    v[m2] = np.minimum(V_HALL, np.maximum(V_DOOR, np.where(sg[m2] < sd2, V_HALL, V_DOOR)))
    near_b = sg >= (L - END_M)
    v[near_b] = np.maximum(0.15, V_END * np.sqrt(np.clip(rem[near_b] / END_M, 0, 1)))
    sl = sg > sd2 - 1.2
    v[sl & (sg < sd2)] = np.minimum(v[sl & (sg < sd2)], np.interp(sg[sl & (sg < sd2)], [sd2 - 1.2, sd2], [V_HALL, V_DOOR]))
    tg = np.concatenate([[0], np.cumsum(ds / v[:-1])])
    T_walk = float(tg[-1])
    n_walk = int(round(T_walk * FPS)) + 1
    tk = np.linspace(0, T_walk, n_walk)
    sk = np.interp(tk, tg, sg)
    xs = np.interp(sk, s_, dense[:, 0]); ys = np.interp(sk, s_, dense[:, 1])
    tan = np.zeros(n_walk)
    for k in range(n_walk):
        q = min(L, sk[k] + LOOK)
        qx = np.interp(q, s_, dense[:, 0]); qy = np.interp(q, s_, dense[:, 1])
        dx, dy = qx - xs[k], qy - ys[k]
        tan[k] = tan[k - 1] if (math.hypot(dx, dy) < 1e-3 and k) else math.degrees(math.atan2(-dy, dx))
    unw = np.zeros(n_walk); unw[0] = tan[0]
    for k in range(1, n_walk):
        unw[k] = unw[k - 1] + P.wrap(tan[k] - unw[k - 1])
    start_look = float(a["look_lon"]); end_look = float(b["look_lon"])
    lim = TURN / FPS
    yaw = unw.copy()
    ns = int(1.0 * FPS)
    for k in range(min(ns, n_walk)):
        f = k / ns; f = f * f * (3 - 2 * f)
        yaw[k] = unw[k] + (1 - f) * P.wrap(start_look - unw[k])
    y = yaw.copy()
    for k in range(1, n_walk):
        y[k] = y[k - 1] + max(-lim, min(lim, P.wrap(y[k] - y[k - 1])))
    end_unw = y[-1] + P.wrap(end_look - y[-1])
    y[-1] = end_unw
    for k in range(n_walk - 2, -1, -1):
        y[k] = y[k + 1] - max(-lim, min(lim, y[k + 1] - y[k]))
    for k in range(1, n_walk):
        y[k] = y[k - 1] + max(-lim, min(lim, y[k] - y[k - 1]))
    yaw_walk = y
    lon_walk = np.array([P.wrap(v_) for v_ in yaw_walk])
    residual = P.wrap(end_look - yaw_walk[-1])
    n_stop = int(round(STOP_S * FPS))
    lon = np.concatenate([lon_walk, np.full(n_stop, lon_walk[-1])])
    xs_all = np.concatenate([xs, np.full(n_stop, xs[-1])]); ys_all = np.concatenate([ys, np.full(n_stop, ys[-1])])
    sk_all = np.concatenate([sk, np.full(n_stop, L)])
    N = len(lon)
    # ---- hard checks ----
    # curvature on a 2 cm arc-length resample, measured over 0.1 m windows (a turn radius, not a per-sample artefact)
    cum_d = np.concatenate([[0], np.cumsum(seg)])
    grid = np.arange(0, cum_d[-1], 0.02)
    gx = np.interp(grid, cum_d, dense[:, 0]); gy = np.interp(grid, cum_d, dense[:, 1])
    hd = np.arctan2(np.diff(gy), np.diff(gx))
    hd = np.unwrap(hd)
    w = 5   # 5 x 2 cm = 0.1 m
    dth = np.abs(hd[w:] - hd[:-w]) if len(hd) > w else np.array([0.0])
    kappa = dth / (w * 0.02)
    radius_min = float(1.0 / max(kappa.max(), 1e-9))
    reversal = 0.0
    for i in range(0, len(hd) - w):
        reversal = max(reversal, abs(math.degrees(hd[i + 15] - hd[i])) if i + 15 < len(hd) else 0.0)
    dS9 = np.hypot(xs - b["xy"][0], ys - b["xy"][1])
    idx_door = int(np.argmin(np.abs(sk - sd2)))
    tail = dS9[idx_door:]
    overshoot = float(np.max(np.diff(tail))) if tail.size > 1 else 0.0
    clr = min(P.dist_to_walls(x, y_, rects) for x, y_ in zip(xs, ys) if not P.in_door_relax(x, y_))
    checks = dict(tangent_reversal_max_deg_per_0p3m=round(reversal, 2), min_radius_m=round(radius_min, 3),
                  overshoot_increase_m=round(overshoot, 5), clearance_min_m=round(float(clr), 3))
    if reversal > 90.0 or radius_min < 0.5 or overshoot > 1e-3 or clr < 0.4:
        i_bad = int(np.argmax(kappa))
        raise SystemExit(f"HARD CHECK FAILED {checks} worst curvature near xy={[round(float(gx[i_bad]),3), round(float(gy[i_bad]),3)]}")
    # ---- metrics ----
    rate = np.abs(np.array([P.wrap(lon[k + 1] - lon[k]) for k in range(N - 1)])) * FPS
    lead = np.array([P.wrap(yaw_walk[k] - unw[k]) for k in range(n_walk)])
    spd = np.concatenate([np.interp(sk, sg, v), np.zeros(n_stop)])
    res = dict(id="S3-S9", frames=N, fps=FPS, length_m=round(float(L), 3), walk_s=round(T_walk, 3), stop_s=STOP_S,
               duration_s=round((N - 1) / FPS, 3), heading_start=round(float(lon[0]), 2), heading_end=round(float(lon[-1]), 2),
               heading_target=end_look, residual_deg=round(float(residual), 2),
               yaw_rate_max_dps=round(float(rate.max()), 2), yaw_lead_max_deg=round(float(np.max(np.abs(lead))), 2),
               yaw_lead_gt60_frames=int(np.sum(np.abs(lead) > LEAD_MAX)),
               speed_min_mps=round(float(spd[:n_walk][spd[:n_walk] > 0].min()), 3), speed_max_mps=round(float(spd.max()), 3),
               door2_arc_s=round(float(np.interp(sd2, sk, tk)), 3), hallway_t=round(float(np.interp(arc_of(s1), sk, tk)), 3),
               checks=checks,
               bounds=dict(x=[round(float(xs.min()), 3), round(float(xs.max()), 3)], y=[round(float(ys.min()), 3), round(float(ys.max()), 3)]),
               end_xy=[round(float(xs[-1]), 4), round(float(ys[-1]), 4)])
    poses = [dict(i=k, t=round(k / FPS, 4), x=round(float(xs_all[k]), 4), y=round(float(ys_all[k]), 4), z=EYE,
                  lon=round(float(lon[k]), 3), lat=-8.0, s=round(float(sk_all[k]), 4),
                  speed=round(float(spd[k]), 3), grade_ramp=round(float(np.clip(sk_all[k] / L, 0, 1) ** 2 * (3 - 2 * np.clip(sk_all[k] / L, 0, 1))), 4))
             for k in range(N)]
    if write:
        json.dump(poses, open(os.path.join(HERE, "out", "poses_S3-S9.json"), "w"))
    return res, poses

if __name__ == "__main__":
    t = P.tour(); r = P.wall_rects()
    res, poses = build(t, r, write=True)
    print(json.dumps(res, indent=1, default=float))
