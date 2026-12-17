#!/usr/bin/env python3
"""Writes the signature-clip fields into web/public/data/tours/duplex2.json (re-runnable: run it again after build_tour_data.py rewrites the file).

Per directed link (the viewer plays a clip per directed link, on a stair link):
  D1 -> D4  (stair-lower-A)       clip stair-lower-A
  D4 -> D1  (stair-lower-A)       clip stair-lower-A-rev   (its own walk down, rendered; not a reversed video)
  D4 -> D9  (stair-upper-A)       clip stair-upper-A
  D9 -> D4  (stair-upper-A)       clip stair-upper-A-rev
  D0 -> D1  (entry)               clip entry               (the viewer plays clips on stair links only; see the report)
Fields per link: clip (desktop, media/tour2/duplex/clips/<id>.mp4), clip_m (1280 wide, <id>_m.mp4), poster (<id>.jpg).
Paths have no leading slash: the engine prepends "/". A clip is written only when its files exist (--require, the default);
--dry prints the changes and writes nothing. Existing clip fields on other links are removed (they point at nothing).
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
TOUR = os.path.join(ROOT, "web", "public", "data", "tours", "duplex2.json")
CLIPS_DIR = os.path.join(ROOT, "web", "public", "media", "tour2", "duplex", "clips")
REL = "media/tour2/duplex/clips"

LINK_CLIP = {("D1", "D4"): "stair-lower-A", ("D4", "D1"): "stair-lower-A-rev",
             ("D4", "D9"): "stair-upper-A", ("D9", "D4"): "stair-upper-A-rev",
             ("D0", "D1"): "entry"}
FIELDS = ("clip", "clip_m", "poster")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry", action="store_true", help="print the changes, write nothing")
    ap.add_argument("--no-require", action="store_true", help="write the fields even if the files are missing (not for shipping)")
    ap.add_argument("--tour", default=TOUR)
    a = ap.parse_args()
    raw = open(a.tour, encoding="utf-8").read()
    data = json.loads(raw)
    changes = []
    for n in data["nodes"]:
        for l in n["links"]:
            key = (n["id"], l["to"])
            want = LINK_CLIP.get(key)
            before = {k: l[k] for k in FIELDS if k in l}
            for k in FIELDS:
                l.pop(k, None)
            if want is None:
                if before:
                    changes.append((key, "removed", before))
                continue
            files = {"clip": f"{want}.mp4", "clip_m": f"{want}_m.mp4", "poster": f"{want}.jpg"}
            missing = [f for f in files.values() if not os.path.exists(os.path.join(CLIPS_DIR, f))]
            if missing and not a.no_require:
                print(f"skip {key[0]}->{key[1]}: missing {missing}", file=sys.stderr)
                if before:
                    l.update(before)   # keep what was there rather than dropping a working clip
                continue
            l["clip"] = f"{REL}/{files['clip']}"
            l["clip_m"] = f"{REL}/{files['clip_m']}"
            l["poster"] = f"{REL}/{files['poster']}"
            changes.append((key, "set", {k: l[k] for k in FIELDS}))
    out = json.dumps(data, indent=1, ensure_ascii=False)    # the builder's layout (round trip is byte-identical, no final newline)
    for key, what, val in changes:
        print(f"{key[0]}->{key[1]} {what}: {val}")
    if a.dry:
        print("dry run: nothing written")
        return
    if out != raw:
        with open(a.tour, "w", encoding="utf-8") as f:
            f.write(out)
        print(f"wrote {a.tour}")
    else:
        print("no change")


if __name__ == "__main__":
    main()
