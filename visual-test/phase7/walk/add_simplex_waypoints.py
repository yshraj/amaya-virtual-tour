"""Adds `walk_waypoints` to every link of web/public/data/tours/simplex2.json, from simplex_v2/segments.json.

Pure python, deterministic. Only the added keys change: the file is re-dumped in its own format (indent=1, ensure_ascii=False,
no trailing newline; a self-check proves that the original text is reproduced when the keys are removed again).
Waypoints are [x, y] in tour coordinates. The segment annotations ("door", "dwell") are dropped: the tour schema has no dwell.
Both directions are written: the reverse link gets the reversed list. Endpoints are not included (the glide starts and ends at the nodes);
the script checks that the first and last pose of each segment's pose file lie within 2 cm of the two node positions.

Usage: python3 visual-test/phase7/walk/add_simplex_waypoints.py  (writes the tour file in place).
Never run build_tour_data.py for simplex: it would overwrite approved looks.
"""
import json
import math
import sys
from pathlib import Path

ROOT = Path("/Users/yashdarji/finley-re")
TOUR = ROOT / "web/public/data/tours/simplex2.json"
SEG_DIR = ROOT / "visual-test/phase7/walk/simplex_v2"
TOL_M = 0.02


def dump(obj):
    return json.dumps(obj, indent=1, ensure_ascii=False)


def plain_waypoints(seg):
    out = []
    for w in seg["waypoints"]:
        out.append([float(w[0]), float(w[1])])
    return out


def main():
    raw = TOUR.read_text(encoding="utf-8")
    tour = json.loads(raw)
    segs = {s["link"]: s for s in json.load(open(SEG_DIR / "segments.json", encoding="utf-8")) if " pilot" not in s["link"]}
    xy = {n["id"]: n["xy"] for n in tour["nodes"]}
    problems = []
    added = 0
    for node in tour["nodes"]:
        a = node["id"]
        for link in node["links"]:
            b = link["to"]
            if f"{a}-{b}" in segs:
                seg, rev = segs[f"{a}-{b}"], False
            elif f"{b}-{a}" in segs:
                seg, rev = segs[f"{b}-{a}"], True
            else:
                problems.append(f"no segment for {a}->{b}")
                continue
            wps = plain_waypoints(seg)
            if rev:
                wps = wps[::-1]
            # the pose file of the segment: its first and last frame must be at the two nodes
            pose_file = SEG_DIR / f"poses_{seg['link']}.json"
            frames = json.load(open(pose_file, encoding="utf-8"))["frames"]
            first, last = frames[0], frames[-1]
            near = (first, last) if not rev else (last, first)
            for key, pose in (("start", near[0]), ("end", near[1])):
                node_id = a if key == "start" else b
                d = math.hypot(pose["x"] - xy[node_id][0], pose["y"] - xy[node_id][1])
                if d > TOL_M:
                    problems.append(f"{seg['link']} {key} pose {d:.3f} m from node {node_id}")
            link["walk_waypoints"] = wps
            added += 1
    if problems:
        print("\n".join(problems), file=sys.stderr)
        sys.exit(1)
    out = dump(tour)
    # self-check: removing the added keys gives back the original text exactly
    check = json.loads(out)
    for node in check["nodes"]:
        for link in node["links"]:
            link.pop("walk_waypoints", None)
    if dump(check) != raw:
        print("self-check failed: the re-dump does not reproduce the original text", file=sys.stderr)
        sys.exit(2)
    TOUR.write_text(out, encoding="utf-8")
    print(f"added walk_waypoints to {added} link entries in {TOUR}")


if __name__ == "__main__":
    main()
