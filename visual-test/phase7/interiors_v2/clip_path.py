"""AMAYA duplex signature clips (I-5): camera paths for the stair walkthrough and the front-door arrival.

Pure maths (no bpy), so it runs in plain python3 for the dry checks and inside Blender for the renders.

Frame: local metres, +x east, +y north, +z up (the same frame as home_duplex.py and duplex.json).
Viewer heading contract (web/src/lib/tour2/geometry.ts): lon = atan2(-dy, dx) in degrees, lat = atan2(dz, hypot(dx, dy)).
Look direction of (lon, lat): (cos lat cos lon, -cos lat sin lon, sin lat).

Each clip starts at its source node's position and look heading and ends at its target node's position (eye height
included) and look heading, at lat -8 (the viewer's jump() pitch), vertical FOV 70 (the viewer's default fov).
"""
import json, math, os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
SHELL = os.path.join(ROOT, "docs", "amaya-interior-v2", "shell", "duplex.json")

FPS = 24
EYE = 1.5
LAT = -8.0          # viewer jump() pitch (landscape)
VFOV = 70.0         # viewer default fov (three.js fov is vertical)
LOOKAHEAD = 1.6     # m: heading leads the path by this much
START_BLEND_S = 1.0  # s: source heading -> path heading
END_BLEND_S = 2.0    # s: path heading -> target node heading (the turn settles before the end)
STAIR_TURN_CAP = 40.0  # deg/s: peak look rate of a stair clip's turn (the walks are capped at 45; 40 leaves margin)
STAIR_TURN_RAMP_S = 0.6  # s: ease-in and ease-out of that turn (each side); the turn starts and stops at zero rate
STEP_HZ = 1.8        # stride rate for the sway
SWAY_M = 0.010       # 1 cm vertical sway, enveloped to zero at both ends

# stair (rooms_duplex.py: STAIR, N_RISERS=18, UP_Z=3.445, STAIR_LAND_Z = 9 * UP_Z / 18); build_clips() asserts these against the scene
UP_Z = 3.445
LAND_Z = 9 * UP_Z / 18
Y_FOOT, Y_LAND = 2.74, 0.31          # flight y limits (flight_y1 / flight_y0)
EAST_X = (6.95, 8.00)                # east flight (foot north, climbs south)
WEST_X = (5.33, 6.38)                # west flight (starts at the landing, climbs north)
LAND_RECT = (5.33, -0.69, 8.00, 0.31)

# clip id -> (source node, target node, waypoints between them (local xy), duration s)
# The first and last points are replaced by the node xy from duplex.json, so the clip starts and ends on the nodes.
CLIPS = {
    "stair-lower-A": dict(src="D1", dst="D4", via=[(7.475, 2.55), (7.475, 0.31)], T=5.0, kind="stair"),
    "stair-lower-A-rev": dict(src="D4", dst="D1", via=[(7.475, 0.31), (7.475, 2.55)], T=5.0, kind="stair"),
    "stair-upper-A": dict(src="D4", dst="D9", via=[(5.855, 0.45), (5.855, 2.85)], T=182 / 24, kind="stair"),
    "stair-upper-A-rev": dict(src="D9", dst="D4", via=[(5.855, 2.85), (5.855, 0.45)], T=182 / 24, kind="stair"),
    # arrival: court -> open entry door (hinge south end, leaf swings east to ~(7.37, 3.89)) -> round the free end -> D1
    "entry": dict(src="D0", dst="D1", via=[(5.70, 5.00), (6.35, 4.40), (7.10, 4.35), (7.62, 3.92)], T=4.5, kind="door"),
}
NODE_OF_LINK = {("D1", "D4"): "stair-lower-A", ("D4", "D1"): "stair-lower-A-rev",
                ("D4", "D9"): "stair-upper-A", ("D9", "D4"): "stair-upper-A-rev", ("D0", "D1"): "entry"}


def load_nodes():
    d = json.load(open(SHELL))
    out = {}
    for n in d["nodes"]:
        nid = n["id"]
        zf = LAND_Z if nid == "D4" else n["z_floor_m"]
        out[nid] = dict(xy=(float(n["xy"][0]), float(n["xy"][1])), z_floor=float(zf), eye_z=float(zf) + EYE, look_lon=float(n["look_lon"]))
    return out


def wrap(a):
    return ((a + 180.0) % 360.0 + 360.0) % 360.0 - 180.0


def look_dir(lon, lat):
    cl = math.cos(math.radians(lat))
    return (cl * math.cos(math.radians(lon)), -cl * math.sin(math.radians(lon)), math.sin(math.radians(lat)))


def lon_of(dx, dy):
    return math.degrees(math.atan2(-dy, dx))


def in_flight(x, y):
    if not (Y_LAND <= y <= Y_FOOT):
        return None
    if EAST_X[0] <= x <= EAST_X[1]:
        return "east"
    if WEST_X[0] <= x <= WEST_X[1]:
        return "west"
    return None


def in_land(x, y):
    x0, y0, x1, y1 = LAND_RECT
    return x0 <= x <= x1 and y0 <= y <= y1


def stair_floor(x, y, kind):
    if kind == "east":
        return LAND_Z * (Y_FOOT - y) / (Y_FOOT - Y_LAND)
    return LAND_Z + (UP_Z - LAND_Z) * (y - Y_LAND) / (Y_FOOT - Y_LAND)


def smoothstep(x):
    x = min(1.0, max(0.0, x))
    return x * x * (3 - 2 * x)


def polyline(pts):
    seg = [math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) for i in range(len(pts) - 1)]
    cum = [0.0]
    for s in seg:
        cum.append(cum[-1] + s)
    return cum


def at_s(pts, cum, s):
    s = min(max(s, 0.0), cum[-1])
    for i in range(len(pts) - 1):
        if s <= cum[i + 1] or i == len(pts) - 2:
            L = cum[i + 1] - cum[i]
            f = 0.0 if L <= 0 else (s - cum[i]) / L
            return (pts[i][0] + f * (pts[i + 1][0] - pts[i][0]), pts[i][1] + f * (pts[i + 1][1] - pts[i][1]))
    return pts[-1]


def stair_look(l0, l1, T, N):
    """Look heading of a stair clip: hold the source look, then ONE eased turn along the shortest arc to the target look.

    The turn peaks at STAIR_TURN_CAP deg/s (smoothstep ramps of STAIR_TURN_RAMP_S on each side, zero rate at both ends) and
    ends exactly at T, so the last frames hold the target look. Its duration is W = |delta| / cap + ramp, so the peak rate
    is exactly the cap. Returns N headings (degrees, unwrapped from l0 by delta)."""
    delta = wrap(l1 - l0)
    r = STAIR_TURN_RAMP_S
    W = abs(delta) / STAIR_TURN_CAP + r
    t0 = T - W
    if t0 < 0:
        raise ValueError(f"stair turn of {delta:.1f} deg needs {W:.2f} s; the clip is {T:.2f} s")

    def g(tau):
        if tau <= 0 or tau >= W:
            return 0.0
        if tau < r:
            return smoothstep(tau / r)
        if tau > W - r:
            return smoothstep((W - tau) / r)
        return 1.0

    K = 4000
    cum = [0.0]
    for k in range(K):
        a, b = W * k / K, W * (k + 1) / K
        cum.append(cum[-1] + 0.5 * (g(a) + g(b)) * (W / K))
    tot = cum[-1]
    out = []
    for i in range(N):
        t = T * i / (N - 1)
        tau = min(W, max(0.0, t - t0))
        f = tau / W * K
        j = min(K - 1, max(0, int(f)))
        fr = min(1.0, max(0.0, f - j))
        out.append(l0 + delta * (cum[j] + fr * (cum[j + 1] - cum[j])) / tot)
    return out


def build_clip(clip_id, nodes=None):
    """Returns (poses, meta). poses[i] = dict(i, t, x, y, z, lon, lat). Frame i is at u = i/(N-1); the last frame is the target pose."""
    nodes = nodes or load_nodes()
    spec = CLIPS[clip_id]
    src, dst = nodes[spec["src"]], nodes[spec["dst"]]
    pts = [src["xy"]] + list(spec["via"]) + [dst["xy"]]
    cum = polyline(pts)
    D = cum[-1]
    T = float(spec["T"])
    N = int(round(T * FPS)) + 1
    # dense path: arc length -> xy and floor (stair ramp inside the flights and on the landing; before/after base outside)
    M = 4000
    dense_s = [D * k / M for k in range(M + 1)]
    dxy = [at_s(pts, cum, s) for s in dense_s]
    stair_idx = [k for k, (x, y) in enumerate(dxy) if in_land(x, y) or in_flight(x, y)]
    if stair_idx:
        k0, k1 = stair_idx[0], stair_idx[-1]
    else:
        k0 = k1 = -1
    base_src, base_dst = src["z_floor"], dst["z_floor"]
    dfloor = []
    for k, (x, y) in enumerate(dxy):
        fl = in_flight(x, y)
        if fl:
            dfloor.append(stair_floor(x, y, fl))
        elif in_land(x, y):
            dfloor.append(LAND_Z)
        else:
            dfloor.append(base_src if (k0 < 0 or k < k0) else base_dst)
    # speed: smooth start and stop (velocity ramps over ta seconds), total distance D
    ta = min(1.0, T / 3.0)
    G = 4000
    tg = [T * j / G for j in range(G + 1)]
    v = [smoothstep(t / ta) * smoothstep((T - t) / ta) for t in tg]
    cumv = [0.0]
    for j in range(G):
        cumv.append(cumv[-1] + 0.5 * (v[j] + v[j + 1]) * (T / G))
    I = cumv[-1]
    vmax = D / I
    def s_of_t(t):
        j = min(G, max(0, int(round(t / T * G))))
        return vmax * cumv[j]
    # per-frame arc length, xy, floor
    ss = []
    for i in range(N):
        t = T * i / (N - 1)
        ss.append(min(D, max(0.0, s_of_t(t))))
    ss[0], ss[-1] = 0.0, D
    fl_at = lambda s: dfloor[min(M, max(0, int(round(s / D * M))))]
    xy = [at_s(pts, cum, s) for s in ss]
    floor = [fl_at(s) for s in ss]
    # gentle smoothing of the eye height (moving average, edge-clamped; the endpoints are flat so they stay exact)
    W = 4
    zf = []
    for i in range(N):
        a, b = max(0, i - W), min(N - 1, i + W)
        zf.append(sum(floor[a:b + 1]) / (b - a + 1))
    zf[0], zf[-1] = floor[0], floor[-1]
    # heading: look ahead along the path, unwrapped and smoothed; start and end blends to the node looks
    look = []
    last = None
    for i, s in enumerate(ss):
        s2 = min(D, s + LOOKAHEAD)
        p = xy[i]; q = at_s(pts, cum, s2)
        dx, dy = q[0] - p[0], q[1] - p[1]
        if math.hypot(dx, dy) < 0.05:
            look.append(last if last is not None else lon_of(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]))
            continue
        last = lon_of(dx, dy)
        look.append(last)
    # unwrap and smooth
    unw = [look[0]]
    for a in look[1:]:
        unw.append(unw[-1] + wrap(a - unw[-1]))
    sm = []
    for i in range(N):
        a, b = max(0, i - W), min(N - 1, i + W)
        sm.append(sum(unw[a:b + 1]) / (b - a + 1))
    lon = []
    for i in range(N):
        t = T * i / (N - 1)
        h = sm[i]
        ws = smoothstep(t / START_BLEND_S)
        h = h + (1 - ws) * wrap(src["look_lon"] - h)
        we = smoothstep((t - (T - END_BLEND_S)) / END_BLEND_S)
        h = h + we * wrap(dst["look_lon"] - h)
        lon.append(h)
    extra = {}
    if spec["kind"] == "stair":
        # stairs: one capped, eased look turn (see stair_look); the path heading is not used for the look
        lon = stair_look(src["look_lon"], dst["look_lon"], T, N)
        W = abs(wrap(dst["look_lon"] - src["look_lon"])) / STAIR_TURN_CAP + STAIR_TURN_RAMP_S
        extra = dict(turn_deg=round(wrap(dst["look_lon"] - src["look_lon"]), 3), turn_start_s=round(T - W, 4), turn_s=round(W, 4),
                     turn_cap_deg_s=STAIR_TURN_CAP, turn_ramp_s=STAIR_TURN_RAMP_S)
    poses = []
    for i in range(N):
        t = T * i / (N - 1)
        u = i / (N - 1)
        sway = SWAY_M * math.sin(math.pi * u) * math.sin(2 * math.pi * STEP_HZ * t)
        poses.append(dict(i=i, t=round(t, 4), x=xy[i][0], y=xy[i][1], z=zf[i] + EYE + sway, lon=lon[i], lat=LAT, s=ss[i]))
    # the two end poses are exact: node xy, node eye height, node look
    poses[0].update(x=src["xy"][0], y=src["xy"][1], z=src["eye_z"], lon=src["look_lon"])
    poses[-1].update(x=dst["xy"][0], y=dst["xy"][1], z=dst["eye_z"], lon=dst["look_lon"])
    meta = dict(clip=clip_id, src=spec["src"], dst=spec["dst"], T=T, frames=N, fps=FPS, length_m=round(D, 3), peak_speed_mps=round(vmax, 3),
                mean_speed_mps=round(D / T, 3), vfov=VFOV, hfov_16x9=round(2 * math.degrees(math.atan(math.tan(math.radians(VFOV / 2)) * 16 / 9)), 2),
                lat=LAT, kind=spec["kind"], lookahead_m=LOOKAHEAD, start=src, end=dst, **extra)
    return poses, meta


def check_clip(clip_id, nodes=None):
    """Numbers for the report: start and end pose against the node pose, and the largest per-frame step."""
    nodes = nodes or load_nodes()
    poses, meta = build_clip(clip_id, nodes)
    a, b = poses[0], poses[-1]
    src, dst = nodes[meta["src"]], nodes[meta["dst"]]
    res = dict(clip=clip_id, frames=meta["frames"], T=meta["T"], length_m=meta["length_m"], peak_speed_mps=meta["peak_speed_mps"],
               start_err=dict(dxy=round(math.hypot(a["x"] - src["xy"][0], a["y"] - src["xy"][1]), 6), dz=round(a["z"] - src["eye_z"], 6),
                              dlon=round(wrap(a["lon"] - src["look_lon"]), 6), dlat=round(a["lat"] - LAT, 6)),
               end_err=dict(dxy=round(math.hypot(b["x"] - dst["xy"][0], b["y"] - dst["xy"][1]), 6), dz=round(b["z"] - dst["eye_z"], 6),
                            dlon=round(wrap(b["lon"] - dst["look_lon"]), 6), dlat=round(b["lat"] - LAT, 6)))
    steps = [math.dist((poses[i]["x"], poses[i]["y"], poses[i]["z"]), (poses[i + 1]["x"], poses[i + 1]["y"], poses[i + 1]["z"]))
             for i in range(len(poses) - 1)]
    lons = [abs(wrap(poses[i + 1]["lon"] - poses[i]["lon"])) for i in range(len(poses) - 1)]
    res.update(max_step_m=round(max(steps), 4), max_turn_deg_per_frame=round(max(lons), 3), max_yaw_deg_s=round(max(lons) * FPS, 2),
               z_min=round(min(p["z"] for p in poses), 3), z_max=round(max(p["z"] for p in poses), 3))
    return res


def write_tables(out_dir, ids=None, nodes=None):
    """Writes out_dir/<clip>/poses.json = {meta, poses} (the pose table the clip renderer reads). Pure python, no images."""
    nodes = nodes or load_nodes()
    for cid in ids or list(CLIPS):
        poses, meta = build_clip(cid, nodes)
        d = os.path.join(out_dir, cid)
        os.makedirs(d, exist_ok=True)
        with open(os.path.join(d, "poses.json"), "w") as fh:
            json.dump(dict(meta=meta, poses=poses), fh, indent=1)


if __name__ == "__main__":
    import sys
    argv = sys.argv[1:]
    if "--write" in argv:
        k = argv.index("--write")
        out_dir = argv[k + 1]
        ids = argv[k + 2:] or None
        write_tables(out_dir, ids)
        print("wrote pose tables to", out_dir, ids or list(CLIPS))
        raise SystemExit(0)
    ids = argv or list(CLIPS)
    nodes = load_nodes()
    for cid in ids:
        r = check_clip(cid, nodes)
        print(json.dumps(r, indent=1))
