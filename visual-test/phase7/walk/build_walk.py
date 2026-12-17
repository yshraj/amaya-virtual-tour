#!/usr/bin/env python3
"""SINGLE ENTRY POINT for the walkthrough journeys (simplex and duplex). Replaces journey_simplex_v2.py and duplex_journey_to_web.py.

What it writes (and only this):
  web/public/data/walk-simplex.json, web/public/data/walk-duplex.json   journey (chapters of stop/walk beats) + used segments + totals
  visual-test/phase7/walk/simplex_v2/poses_<A>-<B>.json                  pose frames for the simplex walks (the render input)
  visual-test/phase7/walk/out/duplex/poses_<A>-<B>.json                  pose frames for the duplex walks (the render input)
  visual-test/phase7/walk/simplex_v2/segments.json                       pose table (one row per link, with `used`)
  visual-test/phase7/walk/backups-2026-12-02/  (only when a file is about to be replaced and no backup exists yet)
It never writes dissolve beats (the web inserts dissolves itself) and never touches the tours (web/public/data/tours/*.json)
or the shells. Panoramas, Blender and the network are not used. Nothing is written with --check.

Stop looks: the planned look per node (PLANNED below) is the composition look chosen by look_planner.py (evidence in
looks_<home>.json). Where it differs from the tour's look the journey stop carries look_override {tour_look, reason}; the tour is
not edited. Each walk's yaw turns from its start stop's look to its end stop's look (same rule as the duplex generator), so the
stop hand-over is continuous and the film's first and last frames equal the stop looks.

Usage:  nice -n 19 python3 build_walk.py           (writes; prints the render list)
        nice -n 19 python3 build_walk.py --check   (computes and prints everything, writes nothing)
"""
import json, math, os, shutil, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
sys.path.insert(0, HERE)
import paths_simplex_v2 as PS          # simplex links, speed profile, build_clip (tangent yaw; yaw is replaced below)
import paths_walkturn_duplex as PD     # duplex routes and build_pose (already blends yaw to the node look)

TOUR = {"simplex": os.path.join(ROOT, "web/public/data/tours/simplex2.json"), "duplex": os.path.join(ROOT, "web/public/data/tours/duplex2.json")}
WALK_JSON = {"simplex": os.path.join(ROOT, "web/public/data/walk-simplex.json"), "duplex": os.path.join(ROOT, "web/public/data/walk-duplex.json")}
POSE_DIR = {"simplex": os.path.join(HERE, "simplex_v2"), "duplex": os.path.join(HERE, "out", "duplex")}
UNUSED_DIR = {"simplex": os.path.join(HERE, "simplex_v2", "unused"), "duplex": os.path.join(HERE, "out", "duplex", "unused")}
BACKUP = os.path.join(HERE, "backups-2026-12-02")
CLIPS = os.path.join(ROOT, "web/public/media/tour2/duplex/clips")
FPS = 24
TURN_DPS = 45.0
HOLD = 6                  # 0.25 s stationary frames at each end (simplex clip mode)
SEC_PER_FRAME_RENDER = 9.1

# ---- planned stop looks (composition, from look_planner.py at the NEW node positions). Node id -> look_lon.
PLANNED = {
    "simplex": {"S0": -90.0, "S1": 1.4, "S3": 121.1, "S4": -170.0, "S5": 5.2, "S6": -90.0, "S7": 15.3, "S8": -155.0, "S9": -152.5, "S10": -138.5},
    "duplex": {"D0": -93.0, "D1": 105.0, "D2": 6.9, "D4": -86.0, "D5": -90.4, "D6": -91.2, "D7": -30.0, "D8": 90.0, "D9": 90.0,
               "D10": 90.0, "D12": -139.9, "D13": -124.7, "D14": 90.0},
}
OVERRIDE_REASON = {
    "simplex": {
        "S3": "tour look 166.6 looks back through the vestibule arch; the seating group (coffee table, sofa a, TV wall) is at 121.1, clear (c0 4.6 m)",
        "S4": "tour look 69.8 faces the glazing (no dining table); the dining table with its pendant and sideboard is in frame at -170 (owner 2026-12-02: the Dining chapter shows the table; the planner's clearance score rejects it, near fill 21 % within 1 m, c0 0.97 m, accepted for the composition)",
        "S5": "tour look 85 faces south through the arch (no kitchen in frame); the counter run, cooktop and window are straight ahead at 5.2",
        "S8": "tour look 112 faces the WC at 0.8 m (73 % of the frame within 1 m): the node sits in a 2.5 m room; -155 is the clearest view in it (c0 2.0 m, no wall or curtain in frame)",
    },
    "duplex": {
        "D2": "tour look -155 frames the vestibule wall (70 % wall in frame); the coffee table and sofas at 6.9 are clear (c0 2.0 m)",
        "D5": "tour look 0 frames the wall (58 % wall); the dining table at -90.4 is clear (c0 3.5 m)",
        "D6": "tour look 38 frames the wall (42 % wall, 18 % within 1 m); the back counter run at -91.2 is clear (c0 3.2 m, 24 % wall in frame)",
    },
}

# ---- journey definitions (chapters). A chapter's first stop must be in its room (checked below and by the vitest test).
def stop(node, dwell, title=None):
    b = {"kind": "stop", "node": node, "dwell_s": dwell}
    if title: b["title"] = title   # the buyer name of this stop on the rail (else the room name)
    return b
def walk(seg): return {"kind": "walk", "segment": seg}
def chapter(cid, label, room, beats): return {"id": cid, "label": label, "room": room, "beats": beats}

JOURNEY = {
    "simplex": dict(
        id="simplex",
        order_note="Arrival court, entry vestibule, living and dining, dining, kitchen; then bedroom 3, bedroom 1 and bedroom 2; toilet 2; the balcony closes the tour. "
                   "Owner decision 2026-12-02: impressive arrival, reveal the main living spaces, then the bedrooms and bathroom; the balcony closes the tour.",
        chapters=[
            chapter("arrival", "Arrival court", "arrival-court", [stop("S0", 3.0)]),
            chapter("vestibule", "Entry vestibule", "vestibule", [walk("S0-S1"), stop("S1", 2.5)]),
            chapter("living", "Living and dining", "living-dining", [walk("S1-S3"), stop("S3", 4.0)]),
            chapter("dining", "Dining", "living-dining", [walk("S3-S4"), stop("S4", 2.5, title="Dining")]),
            chapter("kitchen", "Kitchen", "kitchen", [walk("S4-S5"), stop("S5", 3.0)]),
            chapter("bedroom-3", "Bedroom 3", "bedroom-3", [walk("S4-S10"), stop("S10", 6.0)]),
            chapter("bedroom-1", "Bedroom 1", "bedroom-1", [walk("S1-S9"), stop("S9", 6.0)]),
            chapter("bedroom-2", "Bedroom 2", "bedroom-2", [walk("S0-S7"), stop("S7", 6.0)]),
            chapter("toilet-2", "Toilet 2", "toilet-2", [walk("S7-S8"), stop("S8", 3.0)]),
            chapter("balcony", "Balcony", "balcony-east", [stop("S6", 4.0)]),
        ]),
    "duplex": dict(
        id="duplex-scroll-v2",
        order_note="Arrival and private lift; vestibule; double-height living room; double-height balcony; dining; kitchen; bedroom 1; up the stair; "
                   "upper landing; bedroom 2; upper balcony; bedroom 3; bedroom 4; down the stair; back to the vestibule. Toilet 2 (upper) is left out: "
                   "no look in its room clears the frame (look_planner.py), so it is not a stop.",
        chapters=[
            chapter("arrival", "Arrival court", "L-arrival-court", [stop("D0", 3.0)]),
            chapter("vestibule", "Entrance vestibule", "L-vestibule", [walk("D0-D1"), stop("D1", 2.0)]),
            chapter("living", "Double-height living room", "L-double-height-living", [walk("D1-D2"), stop("D2", 4.0)]),
            chapter("balcony-lower", "Double-height balcony", "L-double-height-balcony", [walk("D2-D7"), stop("D7", 3.0)]),
            chapter("dining", "Dining", "L-dining", [walk("D7-D5"), stop("D5", 3.0)]),
            chapter("kitchen", "Kitchen", "L-kitchen", [walk("D5-D6"), stop("D6", 3.0)]),
            chapter("bedroom-1", "Bedroom 1", "L-bedroom-1", [walk("D1-D8"), stop("D8", 6.0)]),
            chapter("stair-up", "Staircase", "L-stair", [walk("D1-D4"), stop("D4", 2.0)]),
            chapter("upper-landing", "Upper landing", "U-landing", [walk("D4-D9"), stop("D9", 2.0)]),
            chapter("bedroom-2", "Bedroom 2", "U-bedroom-2", [walk("D9-D10"), stop("D10", 6.0)]),
            chapter("balcony-upper", "Upper balcony", "U-balcony-south", [walk("D10-D14"), stop("D14", 3.0)]),
            chapter("bedroom-3", "Bedroom 3", "U-bedroom-3", [walk("D9-D12"), stop("D12", 6.0)]),
            chapter("bedroom-4", "Bedroom 4", "U-bedroom-4", [walk("D9-D13"), stop("D13", 6.0)]),
            chapter("stair-down", "Staircase", "L-stair", [walk("D9-D4"), stop("D4", 1.5)]),
            chapter("return", "Entrance vestibule", "L-vestibule", [walk("D4-D1"), stop("D1", 3.0)]),
        ]),
}
# segment id -> how it is made. "pose": rendered (poses + frames); "clip": an existing stair clip (no render), with its tour link.
STAIR_SEGS = {"D1-D4": "stair-lower-A.mp4", "D4-D9": "stair-upper-A.mp4", "D9-D4": "stair-upper-A-rev.mp4", "D4-D1": "stair-lower-A-rev.mp4"}


def wrap(a): return (a + 180.0) % 360.0 - 180.0


LOWER_FLOOR_Z = 0.0       # shell levels (docs/amaya-interior-v2/shell/duplex.json): lower z_floor_m 0.0
UPPER_FLOOR_Z = 3.445     # upper z_floor_m 3.445 (measured floor-to-floor)
VIEW_PITCH = -8.0         # the viewer's stop pitch (web/src/components/walk/JourneyScroll.tsx PITCH) and the simplex poses' lat


def poses_level(spec):
    return spec["level"]


def load_tour(home):
    t = json.load(open(TOUR[home]))
    return t, {n["id"]: n for n in t["nodes"]}


def used_segments(journey):
    ids = []
    for c in journey["chapters"]:
        for b in c["beats"]:
            if b["kind"] == "walk" and b["segment"] not in ids:
                ids.append(b["segment"])
    return ids


def stair_frames(clip):
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=nb_frames",
                          "-of", "default=nw=1:nk=1", os.path.join(CLIPS, clip)], capture_output=True, text=True).stdout.strip()
    return int(out)


def blend_simplex(frames, look_from, look_to):
    """Simplex yaw: start at look_from (stationary), follow the path tangent, turn to look_to over the last Tb s (the duplex rule),
    at most TURN_DPS, then keep turning at the end (extra stationary frames) until the residual is under 0.5 degrees."""
    N = len(frames)
    path = [f["lon"] for f in frames]
    mid_end = N - HOLD
    rl = TURN_DPS / FPS
    Tb = max(2.0, abs(wrap(look_to - path[mid_end - 1])) / TURN_DPS + 1.0)
    b0 = (mid_end - 1) - int(round(Tb * FPS))
    target = []
    for i in range(N):
        if i < HOLD:
            target.append(look_from)
        elif i < mid_end:
            base = path[i]
            if i >= b0:
                w = min(1.0, max(0.0, (i - b0) / max(1, (mid_end - 1) - b0))); w = w * w * (3 - 2 * w)
                base = base + w * wrap(look_to - base)
            target.append(base)
        else:
            target.append(look_to)
    cur = look_from; seq = []
    for i in range(N):
        cur += max(-rl, min(rl, wrap(target[i] - cur))); seq.append(cur)
    extra = 0
    while abs(wrap(look_to - cur)) >= 0.5:
        cur += max(-rl, min(rl, wrap(look_to - cur))); seq.append(cur); extra += 1
        if extra > 400: raise SystemExit("simplex yaw did not converge")
    last = frames[-1]
    out = []
    for i, lon in enumerate(seq):
        f = frames[i] if i < N else dict(x=last["x"], y=last["y"], speed=0.0, s=last["s"], grade_ramp=0.0)
        out.append(dict(i=i, t=round(i / FPS, 4), x=f["x"], y=f["y"], z=1.5, lon=round(wrap(lon), 3), lat=-8.0, s=f["s"],
                        speed=f.get("speed", 0.0), grade_ramp=0.0))
    return out, dict(start_lon=round(seq[0], 3), end_lon=round(seq[-1], 3), residual=round(wrap(look_to - seq[-1]), 3),
                     yaw_rate_max_dps=round(max(abs(wrap(out[i + 1]["lon"] - out[i]["lon"])) * FPS for i in range(len(out) - 1)), 2),
                     extra_end_frames=extra)


def simplex_segment(seg_id, nodes_planned):
    a, b = seg_id.split("-")
    frames = PS.build_clip(seg_id, nodes_planned)["frames"]
    look_from = nodes_planned[a]["look_lon"]; look_to = nodes_planned[b]["look_lon"]
    out, yaw = blend_simplex(frames, look_from, look_to)
    moving = sum(1 for i in range(1, len(out)) if (out[i]["x"], out[i]["y"]) != (out[i - 1]["x"], out[i - 1]["y"]))
    meta = dict(link=seg_id, frames=len(out), fps=FPS, moving_frames=moving, node_look_from=look_from, node_look_to=look_to,
                **yaw)
    return dict(id=seg_id, fps=FPS, frames=out, dwell=[], meta=meta), dict(from_=a, to=b, frames=len(out), moving=moving, yaw=yaw)


def duplex_segment(seg_id, nodes_planned):
    a, b = seg_id.split("-")
    spec = PD.ROUTES[seg_id]
    level = spec["level"]
    poses = PD.build_pose(seg_id, spec, nodes_planned, level)
    out = poses["poses"]
    # 2026-12-02 fixes: upper-level walks were written at z = 1.5 (ground floor eye height), and the duplex poses were at lat 0.
    # Eye height = the level's floor + 1.5 m (shell levels: lower 0.0, upper 3.445), pitch = the viewer's stop pitch (JourneyScroll PITCH -8).
    floor_z = UPPER_FLOOR_Z if poses_level(spec) == "upper" else LOWER_FLOOR_Z
    for f in out:
        f["lon"] = round(wrap(f["lon"]), 3)
        f["z"] = round(floor_z + PD.EYE, 4)
        f["lat"] = VIEW_PITCH
    moving = sum(1 for i in range(1, len(out)) if (out[i]["x"], out[i]["y"]) != (out[i - 1]["x"], out[i - 1]["y"]))
    yaw = dict(start_lon=round(out[0]["lon"], 3), end_lon=round(out[-1]["lon"], 3), residual=poses["residual_deg"], yaw_rate_max_dps=poses["yaw_rate_max"])
    return out, dict(level=level, frames=len(out), moving=moving, yaw=yaw)


def build(home, check):
    tour, nodes = load_tour(home)
    jr = JOURNEY[home]
    planned = PLANNED[home]
    # the nodes the paths use: tour xy and room, with the planned look (the tour file is not changed)
    nodes_planned = {}
    for nid, n in nodes.items():
        m = dict(n)
        if nid in planned:
            m["look_lon"] = planned[nid]
        nodes_planned[nid] = m
    # the journey
    used = used_segments(jr)
    for c in jr["chapters"]:
        for b in c["beats"]:
            if b["kind"] == "stop" and b["node"] not in nodes:
                raise SystemExit(f"{home}: stop {b['node']} is not a tour node")
    stops_out = {}
    chapters_out = []
    for c in jr["chapters"]:
        beats = []
        for b in c["beats"]:
            if b["kind"] == "stop":
                n = nodes[b["node"]]
                look = planned.get(b["node"], n["look_lon"])
                sb = {"kind": "stop", "node": b["node"], "look_lon": look, "dwell_s": b["dwell_s"]}
                if b.get("title"): sb["title"] = b["title"]
                if abs(look - n["look_lon"]) > 1e-9:
                    sb["look_override"] = {"tour_look": n["look_lon"], "reason": OVERRIDE_REASON[home][b["node"]]}
                beats.append(sb)
            else:
                beats.append({"kind": "walk", "segment": b["segment"]})
        first_stop = next(b for b in c["beats"] if b["kind"] == "stop")
        if nodes[first_stop["node"]]["room"] != c["room"]:
            raise SystemExit(f"{home}: chapter {c['id']} first stop {first_stop['node']} is in {nodes[first_stop['node']]['room']}, not {c['room']}")
        chapters_out.append({"id": c["id"], "label": c["label"], "room": c["room"], "beats": beats})
    segments, pose_out, table = [], {}, {}
    for sid in used:
        a, b = sid.split("-")
        if sid in STAIR_SEGS:
            clip = STAIR_SEGS[sid]
            fr = stair_frames(clip)
            segments.append(dict(id=sid, level=nodes[a]["room"][0] == "U" and "upper" or "lower", **{"from": a}, to=b, frames=fr, fps=FPS,
                                 moving_frames=fr, clip_source=f"tour link {a}>{b} clip ({clip}); existing, not re-rendered",
                                 heading_start=planned.get(a, nodes[a]["look_lon"]), heading_end=planned.get(b, nodes[b]["look_lon"]), clips=None))
            continue
        if home == "simplex":
            pose, info = simplex_segment(sid, nodes_planned)
            fr = info["frames"]
            pose_out[sid] = pose
            heading_start, heading_end = pose["meta"]["node_look_from"], pose["meta"]["node_look_to"]
            level = "lower"
            ref = os.path.join("visual-test/phase7/walk/simplex_v2", f"poses_{sid}.json")
            moving = info["moving"]
        else:
            frames_list, info = duplex_segment(sid, nodes_planned)
            fr = info["frames"]
            pose_out[sid] = frames_list
            heading_start, heading_end = nodes_planned[a]["look_lon"], nodes_planned[b]["look_lon"]
            level = info["level"]
            ref = os.path.join("visual-test/phase7/walk/out/duplex", f"poses_{sid}.json")
            moving = info["moving"]
        segments.append(dict(id=sid, level=level, **{"from": a}, to=b, frames=fr, fps=FPS, moving_frames=moving,
                             duration_s=round(fr / FPS, 3), clips=None, heading_start=round(heading_start, 2), heading_end=round(heading_end, 2),
                             poses_ref=ref))
        table[sid] = info
    rendered = [s for s in segments if "poses_ref" in s]
    totals = dict(segments=len(segments), rendered_walks=len(rendered), rendered_frames=sum(s["frames"] for s in rendered),
                  rendered_moving_frames=sum(s["moving_frames"] for s in rendered),
                  stair_clip_frames=sum(s["frames"] for s in segments if "poses_ref" not in s),
                  render_hours_at_9_1_s=round(sum(s["frames"] for s in rendered) * SEC_PER_FRAME_RENDER / 3600, 2),
                  track_frames_all=sum(s["frames"] for s in segments))
    return dict(chapters=chapters_out, journey_id=jr["id"], order_note=jr["order_note"], segments=segments, pose_out=pose_out,
                table=table, totals=totals, nodes=nodes, planned=planned)


def write_walk_json(home, res):
    p = WALK_JSON[home]
    d = json.load(open(p))
    d["journey"] = {"id": res["journey_id"], "order_note": res["order_note"], "chapters": res["chapters"]}
    d["segments"] = res["segments"]
    if home == "simplex":
        d["status"] = ("BUILT 2026-12-02 by visual-test/phase7/walk/build_walk.py: journey, segments and pose frames regenerated from the tour "
                       "(planned stop looks, overrides with reasons) and the pose tables; walk clips were rendered and encoded afterwards (2026-12-03, written into the segments by encode_walks.py; files under media/tour2/simplex/walk). Stair clips: none.")
        d["totals"] = res["totals"]
    else:
        d["status"] = ("BUILT 2026-12-02 by visual-test/phase7/walk/build_walk.py: journey v2 (15 chapters), 14 used segments (4 existing stair clips), "
                       "10 pose walks, rendered and encoded afterwards (2026-12-03, files under media/tour2/duplex/walk). Unused segments removed.")
        d["frame_totals"] = res["totals"]
    json.dump(d, open(p, "w"), indent=1)


def move_unused(home, res):
    """Unused pose files (links the journey does not play) move to UNUSED_DIR so no render list picks them up."""
    used = {s["id"] for s in res["segments"] if "poses_ref" in s}
    moved = []
    for name in sorted(os.listdir(POSE_DIR[home])):
        if not (name.startswith("poses_") and name.endswith(".json")):
            continue
        sid = name[len("poses_"):-len(".json")]
        if "_" in sid or sid in used:
            continue
        if sid.count("-") != 1:
            continue
        os.makedirs(UNUSED_DIR[home], exist_ok=True)
        shutil.move(os.path.join(POSE_DIR[home], name), os.path.join(UNUSED_DIR[home], name))
        moved.append(sid)
    return moved


def write_poses(home, res):
    for sid, data in res["pose_out"].items():
        path = os.path.join(POSE_DIR[home], f"poses_{sid}.json")
        if home == "simplex":
            json.dump(dict(id=sid, fps=FPS, frames=data["frames"], dwell=[], meta=data["meta"]), open(path, "w"))
        else:
            json.dump(data, open(path, "w"))


def backup_once(path, tag):
    os.makedirs(BACKUP, exist_ok=True)
    dst = os.path.join(BACKUP, tag + "_" + os.path.basename(path))
    if os.path.exists(path) and not os.path.exists(dst):
        shutil.copy2(path, dst)


def main():
    check = "--check" in sys.argv
    results = {}
    for home in ("simplex", "duplex"):
        res = build(home, check)
        results[home] = res
        print(f"== {home}: {len(res['chapters'])} chapters, {len(res['segments'])} segments")
        for c in res["chapters"]:
            print("   ", c["id"].ljust(16), c["room"].ljust(24), [b.get("node") or b.get("segment") for b in c["beats"]])
        for s in res["segments"]:
            tag = "POSE " if "poses_ref" in s else "CLIP "
            print(f"    {tag}{s['id']:8s} frames {s['frames']:4d} heading {s['heading_start']:8.2f} -> {s['heading_end']:8.2f}")
        print("   totals", json.dumps(res["totals"]))
    if check:
        print("--check: nothing written")
        return
    for home, res in results.items():
        # backups before any existing file is replaced
        backup_once(WALK_JSON[home], "walk")
        for sid in res["pose_out"]:
            backup_once(os.path.join(POSE_DIR[home], f"poses_{sid}.json"), f"poses_{home}")
        if home == "simplex":
            backup_once(os.path.join(POSE_DIR[home], "segments.json"), f"poses_{home}")
        write_poses(home, res)
        write_walk_json(home, res)
        if home == "duplex":
            print(f"duplex: unused pose files moved to {UNUSED_DIR[home]}: {move_unused(home, res)}")
        else:
            # simplex: the validator walks every tour link, so unused link poses stay in place; they are marked unused in the table
            used = {s["id"] for s in res["segments"] if "poses_ref" in s}
            links = sorted(f[len("poses_"):-len(".json")] for f in os.listdir(POSE_DIR[home])
                           if f.startswith("poses_S") and f.endswith(".json") and "_" not in f[len("poses_"):])
            table = [dict(link=l, frames=len(json.load(open(os.path.join(POSE_DIR[home], f"poses_{l}.json")))["frames"]), used=l in used) for l in links]
            json.dump(table, open(os.path.join(POSE_DIR[home], "segments.json"), "w"), indent=1)
    print("written: walk-simplex.json, walk-duplex.json, pose frames (simplex_v2, out/duplex); backups in", BACKUP)


if __name__ == "__main__":
    main()
