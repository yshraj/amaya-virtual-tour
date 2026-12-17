"""P7-A2: camera paths from the camera-transition spec (web/public/data/camera-spec.json). Dry run only: nothing is rendered.

  python3 generate_paths.py check      parity with the shipped path data (phase4/orbit/paths), the ring against the registry, and L
  python3 generate_paths.py dry-run    paths for the to-render edges (OL1/OL2/OL3 -> TOP spokes, retimed ring leg L0), reports and SVG
  python3 generate_paths.py dry-run --fill-L   also writes the computed L into the spec's to-render records (null today)

The maths is NOT rewritten here. Every path is built by the shipped functions in visual-test/phase4/orbit: transitions.fly, transitions.rise,
transitions.canon / aim / elev / frame, and orbit_path.set_camera / segment_frames (ring). The only new maths is the great-circle spoke
(spoke_gc) and the matched-tangent azimuth profile (retime_az), both marked NEW below. Output goes to out_p7/ (new names only; the .gitignore rule visual-test/**/out*/ does not apply to paths_p7).
"""
import json, math, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
ORBIT = os.path.join(ROOT, "visual-test", "phase4", "orbit")
SPEC_PATH = os.path.join(ROOT, "web", "public", "data", "camera-spec.json")
SHIPPED = os.path.join(ORBIT, "paths")
VERT = os.path.join(ORBIT, "paths_vertical")
REG_PATH = os.path.join(ROOT, "visual-test", "phase4", "cameras", "camera_registry.json")
UNITS = os.path.join(ROOT, "web", "public", "data", "amaya_units.json")
OUT = os.path.join(HERE, "paths_p7")
sys.path.insert(0, ORBIT)
import transitions as TR          # shipped: fly, rise, canon, aim, elev, frame, SKY, ease, lerp, angle_lerp
import orbit_path as OP           # shipped: set_camera, segment_frames, STOPS

POS_TOL_M, ANG_TOL_DEG = 0.5, 0.5
YAW_LIMIT_DEG = 3.0
TOWER_B_OFFSET = None

spec = json.load(open(SPEC_PATH))
REG = {s["id"]: s for s in json.load(open(REG_PATH))["web_shots"]}
def stops_of(o):
    return sorted([s for s in REG.values() if s.get("orbitSet") == o and "stop" in s], key=lambda s: s["stop"])

def smooth(t):
    t = min(1.0, max(0.0, t)); return t * t * (3 - 2 * t)
def wrap(a):
    return (a + math.pi) % (2 * math.pi) - math.pi
def hermite_s(t, m0, m1):
    """Cubic Hermite from 0 to 1 with end slopes m0 (at 0) and m1 (at 1), in units of the leg. m0 = m1 = 1 is a constant rate."""
    t2, t3 = t * t, t * t * t
    return (3 * t2 - 2 * t3) + m0 * (t3 - 2 * t2 + t) + m1 * (t3 - t2)

# ---------------------------------------------------------------- NEW maths (marked): matched-tangent azimuth, great-circle spoke

def retime_az(a_deg, b_deg, n, m0, m1):
    """NEW. Azimuths of a ring leg a -> b (shortest way as ordered by the spec: b > a in stop order) sampled at n frames, both ends
    included, with slope m0 at a and m1 at b (in units of the leg). Matched tangents: m = cruise * T / span keeps the speed continuous."""
    span = (b_deg - a_deg) % 360.0
    return [(a_deg + span * hermite_s(i / (n - 1), m0, m1)) % 360.0 for i in range(n)]

def cruise_m(span_deg, frames, cruise_deg_per_s, fps):
    """NEW. Slope (in leg units) that gives the cruise speed at a stop: speed in leg units = cruise_deg_per_s * T / span."""
    return cruise_deg_per_s * (frames / fps) / span_deg

def _unit(v):
    n = math.sqrt(sum(x * x for x in v)); return [x / n for x in v]
def spoke_gc(side, top, n, m0, heading_m0=1.0, sweep=True):
    """NEW. A side camera to the TOP camera, over the towers, with the look target fixed at the tower-group centroid (research 03 s.4).
    The camera's polar angle from the zenith (about the centroid) goes to 0 on a Hermite profile S(t) (slope m0 at the side = cruise,
    rest at the top); radius and altitude follow smoothstep^1.25; the lens log-lerps.
    sweep=True (the spoke as proposed): the azimuth turns with S(t) by the same angle as the heading must turn (yaw = centroid heading
    = -pi/2 - azimuth), so the view rotates while the towers stay centred and the heading meets the TOP heading at the zenith. The path is
    a sphere curve that is NOT a great circle (its azimuth changes).
    sweep=False (strict great circle about the centroid): the azimuth stays fixed; the heading must then turn at the zenith (measured
    in the report; it is the reference that fails the 3 deg/frame limit)."""
    A, B = TR.canon(side), TR.canon(top)
    Ca, Cb = A["C"], B["C"]
    ra, rb = math.sqrt(sum(x * x for x in Ca)), math.sqrt(sum(x * x for x in Cb))
    th_a = math.acos(max(-1.0, min(1.0, Ca[2] / ra)))            # polar angle from the zenith
    phi_a = math.atan2(Ca[1], Ca[0])                              # azimuth
    dyaw = wrap(B["yaw"] - A["yaw"])                              # heading change the spoke must make
    la, lb = math.log(A["lens"]), math.log(B["lens"])
    Cc = TR.CENTRE
    out = []
    for i in range(n):
        t = i / (n - 1)
        S = hermite_s(t, m0 if not sweep else heading_m0, 0.0)
        th = th_a * (1 - S)
        phi = phi_a - dyaw * S if sweep else phi_a
        r = ra + (rb - ra) * smooth(t) ** 1.25
        C = [r * math.sin(th) * math.cos(phi), r * math.sin(th) * math.sin(phi), r * math.cos(th)]
        s = smooth(t)
        d = [Cc[k] - C[k] for k in range(3)]; hd = math.hypot(d[0], d[1])
        e = math.atan2(d[2], hd)
        yaw = math.atan2(d[0], d[1]) if hd > 1e-3 else B["yaw"]          # the look target is the centroid
        if not sweep:
            yaw = TR.angle_lerp(A["yaw"], B["yaw"], hermite_s(t, m0, 0.0))  # strict great circle: heading turns on its own
        k = smooth(t / 0.35)
        pitch = TR.lerp(TR.lerp(A["pitch"], e, k), B["pitch"], s)
        lens = math.exp(la + (lb - la) * s)
        out.append(TR.frame(dict(C=C, yaw=yaw, pitch=pitch, sy=lens * math.tan(e - pitch) / 36.0, lens=lens)))
    out[0], out[-1] = TR.frame(A), TR.frame(B)
    return out

# ---------------------------------------------------------------- measurements

def perceptual_L(frames):
    """Perceptual length in degrees of azimuth-equivalent, as make-move-table computed it (docs/amaya-interior-rethink/09, 5.2)."""
    total, prev = 0.0, None
    for fr in frames:
        x, y, z = fr["C"]
        az = math.degrees(math.atan2(y, x)) % 360
        r = math.hypot(x, y) + 20.0; h = z + 20.0; f = float(fr["lens"])
        if prev is not None:
            pa, pr, ph, pf = prev
            d_az = (az - pa + 180.0) % 360.0 - 180.0 if min(r, pr) > 60.0 else 0.0
            total += math.sqrt((d_az / 90.0) ** 2 + (math.log(h) - math.log(ph)) ** 2 + (math.log(r) - math.log(pr)) ** 2 + (math.log(f) - math.log(pf)) ** 2 / 1.5 ** 2)
        prev = (az, r, h, f)
    return round(90.0 * total, 2)

def diff_frames(gen, shipped):
    dp = da = dy = dlens = 0.0
    for g, s in zip(gen, shipped):
        dp = max(dp, math.dist(g["C"], s["C"]))
        dy = max(dy, abs(math.degrees(wrap(g["yaw"] - s["yaw"]))))
        da = max(da, abs(math.degrees(wrap(g["pitch"] - s["pitch"]))))
        dlens = max(dlens, abs(g["lens"] - s["lens"]) / s["lens"])
    return dict(max_pos_m=round(dp, 4), max_yaw_deg=round(dy, 4), max_pitch_deg=round(da, 4), max_lens_rel=round(dlens, 6), frames=len(shipped), gen_frames=len(gen))

def centroid_offset(frames, min_r=20.0):
    """Largest horizontal angle (deg) between the view heading and the direction from the camera to the tower centroid, over the frames
    where the camera is at least min_r metres from the centroid's vertical axis. 0 = the towers stay centred in the frame."""
    worst, at = 0.0, 0
    for i, f in enumerate(frames):
        x, y, z = f["C"]
        if math.hypot(x, y) < min_r:
            continue
        off = abs(math.degrees(wrap(f["yaw"] - math.atan2(-x, -y))))
        if off > worst: worst, at = off, i
    return dict(max_deg=round(worst, 2), at_frame=at)

def yaw_steps(frames):
    worst, at = 0.0, 0
    for i in range(1, len(frames)):
        d = abs(math.degrees(wrap(frames[i]["yaw"] - frames[i - 1]["yaw"])))
        if d > worst: worst, at = d, i
    return dict(max_deg_per_frame=round(worst, 3), at_frame=at, limit=YAW_LIMIT_DEG, ok=worst <= YAW_LIMIT_DEG)

def tower_boxes():
    """Footprint boxes of the three towers (world metres): the unit register's polygons, tower-local + the tower Y offset, plus the margin."""
    units = json.load(open(UNITS))["units"]
    offs = spec["site"]["towerOffsetsY"]
    boxes = {}
    for u in units:
        t = u["tower"]
        for fp in u["footprints"]:
            for x, y in fp["polygon"]:
                b = boxes.setdefault(t, [1e9, 1e9, -1e9, -1e9])
                b[0] = min(b[0], x); b[1] = min(b[1], y + offs[t]); b[2] = max(b[2], x); b[3] = max(b[3], y + offs[t])
    m = spec["site"]["clearanceMarginM"]
    return {t: [b[0] - m, b[1] - m, b[2] + m, b[3] + m] for t, b in boxes.items()}

def clearance(frames, boxes, top):
    """Min horizontal distance (m) from the camera to each tower's expanded footprint while the camera is below the tower top + margin.
    Negative or zero = inside the bounding volume (violation). Frames above the tower top are clear by height."""
    res = {}
    for t, (x0, y0, x1, y1) in boxes.items():
        best, bi = 1e9, None
        for i, f in enumerate(frames):
            x, y, z = f["C"]
            if z >= top + spec["site"]["clearanceMarginM"]:
                continue
            dx = max(x0 - x, 0.0, x - x1); dy = max(y0 - y, 0.0, y - y1)
            dist = math.hypot(dx, dy) if (dx or dy) else -min(x - x0, x1 - x, y - y0, y1 - y)
            if dist < best: best, bi = dist, i
        res[t] = dict(min_horizontal_m=round(best, 2) if best < 1e8 else None, at_frame=bi)
    return res

def path_L_seconds(frames):
    return round(perceptual_L(frames), 2), len(frames)

# ---------------------------------------------------------------- check mode

def shipped_path(name):
    return json.load(open(os.path.join(SHIPPED, name + ".json")))["frames"]

def check():
    report = {"tolerance": dict(pos_m=POS_TOL_M, ang_deg=ANG_TOL_DEG), "paths": {}, "L": {}, "ring": {}, "problems": []}
    for e in spec["edges"]:
        if e["status"] != "shipped" or e["kind"] in ("turn",):
            continue
        o = e["set"]; stops = stops_of(o)
        if e["kind"] == "spur":
            v = REG[e["b"]]; hub = stops[v["hub"]]
            if e["motion"] == "rise":
                gen = TR.rise(hub, v, e["frames"]); fname = f"fly_{e['clip']}"
            else:
                gen = TR.fly(hub, v, e["frames"], lift=v.get("flyLift", 0.0)); fname = f"fly_{e['clip']}"
            shipped = shipped_path(fname)
        elif e["kind"] == "pullup":
            k = e["stop"]; gen = TR.rise(stops[k], TR.SKY[o], e["frames"]); fname = f"loc_{o}{k}"
            shipped = shipped_path(fname)
        elif e["kind"] == "topsky":
            vert = json.load(open(os.path.join(VERT, f"vert_{o}_topsky.json")))
            report["L"][e["key"]] = dict(spec=e["L"], from_file=perceptual_L(vert["frames"]), frames_spec=e["frames"], frames_file=len(vert["frames"]))
            continue
        else:
            continue
        d = diff_frames(gen, shipped)
        d["file"] = fname + ".json"
        d["ok"] = d["max_pos_m"] <= POS_TOL_M and d["max_yaw_deg"] <= ANG_TOL_DEG and d["max_pitch_deg"] <= ANG_TOL_DEG and d["frames"] == e["frames"]
        report["paths"][e["key"]] = d
        Lf = perceptual_L(shipped)
        report["L"][e["key"]] = dict(spec=e["L"], from_file=Lf, ok=abs(Lf - e["L"]) <= 0.01)
        if not d["ok"]: report["problems"].append(f"{e['key']}: {d}")
        if not report["L"][e["key"]]["ok"]: report["problems"].append(f"{e['key']}: L spec {e['L']} vs file {Lf}")
    # ring: the registry's four stops are set_camera(az) of the stop azimuths (make_orbit_registry.py); H1d is the blend end.
    for o in "LP":
        for s in stops_of(o):
            cam = OP.set_camera(o, OP.STOPS[s["stop"]])
            # set_camera returns C and T (the look target), the registry stores the same pair: compare position and heading from them.
            yaw_cam = math.atan2(cam["T"][0] - cam["C"][0], cam["T"][1] - cam["C"][1])
            yaw_reg = math.atan2(s["T"][0] - s["C"][0], s["T"][1] - s["C"][1])
            d = dict(pos_m=round(math.dist(cam["C"], s["C"]), 4), yaw_deg=round(abs(math.degrees(wrap(yaw_cam - yaw_reg))), 4), stop=s["id"], lens_reg=s["lens"], lens_gen=round(cam["lens"], 3))
            d["ok"] = d["pos_m"] <= POS_TOL_M and d["yaw_deg"] <= ANG_TOL_DEG
            report["ring"][s["id"]] = d
            if not d["ok"]: report["problems"].append(f"ring {s['id']}: {d}")
    report["ok"] = not report["problems"]
    return report

# ---------------------------------------------------------------- dry run mode

def dry_run(fill_L):
    os.makedirs(OUT, exist_ok=True)
    boxes = tower_boxes()
    top = spec["site"]["towerTopM"]
    cruise = spec["motionStyles"]["turn-retime"]["cruiseDegPerSec"]   # the same cruise for the spokes (spoke-gc.cruiseDegPerSec)
    rows, outs = [], {}
    fps = spec["fps"]
    for e in spec["edges"]:
        if e["status"] != "to-render":
            continue
        o = e["set"]
        if e["kind"] == "spoke-new":
            side = REG[e["a"]]; top_reg = REG[e["b"]]
            span_deg = math.degrees(math.acos(max(-1, min(1, sum(x * y for x, y in zip(_unit(TR.canon(side)["C"]), _unit(TR.canon(top_reg)["C"])))))))
            m0 = cruise_m(span_deg, e["frames"], cruise, fps)
            frames = spoke_gc(side, top_reg, e["frames"], m0, heading_m0=spec["motionStyles"]["spoke-gc"]["headingM0"], sweep=True)
            meta = dict(span_deg=round(span_deg, 2), m0=round(m0, 4), heading_turn_deg=round(math.degrees(abs(wrap(TR.canon(top_reg)["yaw"] - TR.canon(side)["yaw"]))), 2), look_target="centroid")
        elif e["kind"] == "turn-retime":
            stops = stops_of(o)
            a_deg, b_deg = OP.STOPS[e["stop"]], OP.STOPS[(e["stop"] + 1) % 4]
            span = (b_deg - a_deg) % 360.0
            m = cruise_m(span, e["frames"], cruise, fps)
            az = retime_az(a_deg, b_deg, e["frames"], m, m)
            # set_camera gives C, T, lens (the registry's level camera): canon turns it into yaw, pitch 0 and the lens shift, as for the stills.
            frames = [TR.frame(TR.canon(dict(C=c["C"], T=c["T"], lens=c["lens"], level=True))) for c in (OP.set_camera(o, a) for a in az)]
            meta = dict(span_deg=span, m=round(m, 4), azimuth_first=round(az[0], 3), azimuth_last=round(az[-1], 3))
        else:
            continue
        # L follows the shipped convention: a ring leg's L is its stop span (orbit_path.STOPS), a fly's is the perceptual length of its frames.
        Lnew = (span if e["kind"] == "turn-retime" else perceptual_L(frames))
        if e["kind"] == "turn-retime": meta["L_perceptual_check"] = perceptual_L(frames)
        clear = clearance(frames, boxes, top)
        ys = yaw_steps(frames)
        out = dict(key=e["key"], clip=e["clip"], dir=e["dir"], status=e["status"], set=o, frames=len(frames), seconds=round(len(frames) / fps, 4),
                   L=Lnew, L_spec=e["L"], meta=meta, yaw=ys, centroid_offset=centroid_offset(frames), clearance=clear, size=[1280, 720] if o == "L" else [540, 1170], fps=fps,
                   camera=[dict(C=f["C"], yaw=f["yaw"], pitch=f["pitch"], sy=f["sy"], lens=f["lens"]) for f in frames])
        outs[e["key"]] = out
        json.dump(out, open(os.path.join(OUT, e["clip"] + ".json"), "w"), indent=0)
        clear_ok = all(v["min_horizontal_m"] is None or v["min_horizontal_m"] > 0 for v in clear.values())
        rows.append((e["key"], e["clip"], len(frames), round(len(frames) / fps, 3), Lnew, ys["max_deg_per_frame"], ys["at_frame"], clear, clear_ok, centroid_offset(frames)["max_deg"]))
        if fill_L:
            e["L"] = Lnew
    if fill_L:
        json.dump(spec, open(SPEC_PATH, "w"), indent=2); open(SPEC_PATH, "a").write("\n")
    return rows, outs, boxes

def write_table(rows, path):
    lines = ["# P7-A2 camera path table (dry run, nothing rendered)", "",
             "Limits: yaw step <= 3 deg/frame; centroid offset = angle between the heading and the direction to the tower centroid (0 = centred);",
             "clearance = horizontal distance from the camera to each tower footprint (+2 m), below 121 m. Set L: spec value after --fill-L.", "",
             "| key | clip | frames | seconds | L (deg) | max yaw step (deg/frame) | at frame | centroid offset (deg) | min clearance (m) per tower | clear |",
             "|---|---|---|---|---|---|---|---|---|---|"]
    for key, clip, n, sec, L, ym, at, clear, ok, off in rows:
        cl = ", ".join(f"{t} {v['min_horizontal_m']}" for t, v in sorted(clear.items()))
        lines.append(f"| {key} | {clip} | {n} | {sec:.3f} | {L:.2f} | {ym:.3f} | {at} | {off:.2f} | {cl} | {'yes' if ok else 'NO'} |")
    open(path, "w").write("\n".join(lines) + "\n")

def svg_preview(outs, boxes, path):
    """Plan (x east, y north, one uniform scale) on the left and elevation (distance from the centroid vs height) on the right, for the dry-run
    paths, with the tower footprints. Nothing is rendered; this is a check of the geometry only."""
    W, H = 900, 480
    PX0, PY0, PW, PH = 20, 50, 420, 400            # plan panel
    EX0, EY0, EW, EH = 480, 90, 370, 360           # elevation panel (below the subtitle)
    pts_xy = [(f["C"][0], f["C"][1]) for o in outs.values() for f in o["camera"]]
    for b in boxes.values():
        pts_xy += [(b[0], b[1]), (b[2], b[3])]
    cx = (min(p[0] for p in pts_xy) + max(p[0] for p in pts_xy)) / 2
    cy = (min(p[1] for p in pts_xy) + max(p[1] for p in pts_xy)) / 2
    half = max(max(abs(p[0] - cx), abs(p[1] - cy)) for p in pts_xy) * 1.1
    k = (PW / 2) / half                             # metres -> px, the same in x and y
    def plan(x, y):
        return PX0 + PW / 2 + (x - cx) * k, PY0 + PH / 2 - (y - cy) * k
    rmax = max(math.hypot(f["C"][0], f["C"][1]) for o in outs.values() for f in o["camera"]) * 1.05
    zmax = max([f["C"][2] for o in outs.values() for f in o["camera"]] + [spec["site"]["towerTopM"]]) * 1.05
    def elev(r, z):
        return EX0 + (r / rmax) * EW, EY0 + EH - (z / zmax) * EH
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" font-family="sans-serif" font-size="11">',
             '<rect width="100%" height="100%" fill="#fff"/>',
             '<text x="20" y="22" font-size="13">P7-A2 dry run, nothing rendered. Left: plan (uniform scale, north up). Right: height against distance from the centroid.</text>',
             '<text x="20" y="40" fill="#555">Grey: tower footprints plus 2 m margin, 0 to 121 m. Each line is one proposed clip; the label is its name.</text>']
    for t, b in boxes.items():
        a = plan(b[0], b[3]); c = plan(b[2], b[1])
        parts.append(f'<rect x="{a[0]:.1f}" y="{a[1]:.1f}" width="{c[0]-a[0]:.1f}" height="{c[1]-a[1]:.1f}" fill="#ddd" stroke="#999"/>'
                     f'<text x="{a[0]+3:.1f}" y="{a[1]+12:.1f}" fill="#333">{t}</text>')
    palette = ["#1f77b4", "#d62728", "#2ca02c", "#9467bd", "#ff7f0e", "#8c564b"]
    parts.append(f'<line x1="{EX0}" y1="{EY0+EH}" x2="{EX0+EW}" y2="{EY0+EH}" stroke="#999"/>'
                 f'<line x1="{EX0}" y1="{EY0}" x2="{EX0}" y2="{EY0+EH}" stroke="#999"/>')
    parts.append(f'<line x1="{EX0}" y1="{elev(0, spec["site"]["towerTopM"])[1]:.1f}" x2="{EX0+EW}" y2="{elev(0, spec["site"]["towerTopM"])[1]:.1f}" stroke="#bbb" stroke-dasharray="4 3"/>'
                 f'<text x="{EX0+4}" y="{elev(0, spec["site"]["towerTopM"])[1]-4:.1f}" fill="#777">tower top 121 m</text>')
    for i, (key, o) in enumerate(sorted(outs.items())):
        col = palette[i % len(palette)]
        pl_pts = " ".join("%.1f,%.1f" % plan(f["C"][0], f["C"][1]) for f in o["camera"])
        parts.append(f'<polyline points="{pl_pts}" fill="none" stroke="{col}" stroke-width="2"/>')
        ex, ey = plan(o["camera"][-1]["C"][0], o["camera"][-1]["C"][1])
        parts.append(f'<text x="{ex+6:.1f}" y="{ey+12+14*i:.1f}" fill="{col}">{o["clip"]}</text>')
        el_pts = " ".join("%.1f,%.1f" % elev(math.hypot(f["C"][0], f["C"][1]), f["C"][2]) for f in o["camera"])
        parts.append(f'<polyline points="{el_pts}" fill="none" stroke="{col}" stroke-width="2"/>')
        lx, ly = elev(math.hypot(o["camera"][-1]["C"][0], o["camera"][-1]["C"][1]), o["camera"][-1]["C"][2])
        parts.append(f'<text x="{lx+6:.1f}" y="{ly-6-12*i:.1f}" fill="{col}">{o["clip"]}</text>')
    parts.append(f'<text x="{EX0}" y="{EY0+EH+16}" fill="#555">x: distance from the centroid (0 to {rmax:.0f} m)   y: height (0 to {zmax:.0f} m)</text>')
    parts.append('</svg>')
    open(path, "w").write("\n".join(parts) + "\n")

if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "check"
    if cmd == "check":
        rep = check()
        os.makedirs(OUT, exist_ok=True)
        json.dump(rep, open(os.path.join(OUT, "parity_report.json"), "w"), indent=1)
        for k, v in rep["paths"].items(): print("path", k, v)
        for k, v in rep["L"].items(): print("L", k, v)
        for k, v in rep["ring"].items(): print("ring", k, v)
        print("PARITY", "OK" if rep["ok"] else "FAILED", len(rep["problems"]), "problem(s)")
        sys.exit(0 if rep["ok"] else 1)
    if cmd == "dry-run":
        rows, outs, boxes = dry_run(fill_L="--fill-L" in sys.argv)
        write_table(rows, os.path.join(OUT, "path_table.md"))
        svg_preview(outs, boxes, os.path.join(OUT, "preview.svg"))
        # Reference: the strict great circle (azimuth fixed, heading turns on its own), measured for the report, not used.
        strict = {}
        for e in spec["edges"]:
            if e["status"] != "to-render" or e["kind"] != "spoke-new":
                continue
            side = REG[e["a"]]; top_reg = REG[e["b"]]
            fr = spoke_gc(side, top_reg, e["frames"], 1.0, heading_m0=1.0, sweep=False)
            strict[e["key"]] = dict(yaw=yaw_steps(fr), centroid_offset=centroid_offset(fr), clearance=clearance(fr, boxes, spec["site"]["towerTopM"]))
        # Reference: the shipped fly and pull-up paths on the same checks (not changed, reported only).
        ref = {}
        for e in spec["edges"]:
            if e["status"] != "shipped" or e["kind"] not in ("spur", "pullup"):
                continue
            fname = f"fly_{e['clip']}" if e["kind"] == "spur" else f"loc_{e['set']}{e['stop']}"
            fr = shipped_path(fname)
            ref[e["key"]] = dict(file=fname + ".json", yaw=yaw_steps(fr), centroid_offset=centroid_offset(fr), clearance=clearance(fr, boxes, spec["site"]["towerTopM"]))
        json.dump(dict(generated={k: dict(yaw=v["yaw"], centroid_offset=v["centroid_offset"], meta=v["meta"], clearance=v["clearance"], L=v["L"], L_spec=v["L_spec"]) for k, v in outs.items()},
                       shipped_reference=ref, strict_great_circle_reference=strict, limit_deg_per_frame=YAW_LIMIT_DEG, tower_boxes=boxes,
                       tower_top_m=spec["site"]["towerTopM"]),
                  open(os.path.join(OUT, "yaw_clearance_report.json"), "w"), indent=1)
        for r in rows: print(r[:7], r[8], r[9])
        sys.exit(0)
    print("usage: generate_paths.py check | dry-run [--fill-L]")
    sys.exit(2)
