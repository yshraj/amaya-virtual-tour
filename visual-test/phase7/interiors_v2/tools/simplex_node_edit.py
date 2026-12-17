#!/usr/bin/env python3
"""Source-of-truth edits for simplex nodes (docs shell = source; public media shell = synced copy).
Edits xy and look_at (look_at is a point 3 m along the wanted look_lon, so build_tour_data's
atan2(-(ly-y), lx-x) reproduces the wanted look exactly). Usage: python3 simplex_node_edit.py [--apply]
"""
import json, math, re, sys
DOCS = "/Users/yashdarji/finley-re/docs/amaya-interior-v2/shell/simplex.json"
PUB = "/Users/yashdarji/finley-re/web/public/media/tour2/simplex/shell.json"
# node: (xy, look_lon) ; look_at derived. S9 and S8 move (room-read and wall-clearance fixes).
NEW = {
    "S0": ((-4.3, 8.6), -90.0),     # F23 (critique): stop in the private lift lobby, facing the lift door (was (-5.2, 6.6) facing the console)
    "S5": (None, 85.0), "S7": (None, 15.3),
    "S8": ((-7.6, 4.75), 112.0),    # F24: inside the room, 0.35 m from the WC front, facing WC and vanity (was 0.45 m from the marble wall)
    "S9": ((-1.05, -0.40), None),
    "S10": ((0.2, 10.0), -138.5),   # F25: corner by the pocket, framing the whole bed (was the far end of the room, bed cropped)
}
BED1 = (-2.78, 0.5)
def look_point(xy, lon):
    a = math.radians(lon); return (round(xy[0] + 3 * math.cos(a), 4), round(xy[1] - 3 * math.sin(a), 4))
def arr_text(vals, indent):
    inner = ",\n".join(f"{indent}  {repr(v) if isinstance(v, float) else v}" for v in vals)
    return "[\n" + inner + f"\n{indent}]"
def set_arr(text, nid, key, vals):
    i = text.index(f'"id": "{nid}"')
    j = text.index(f'"{key}": [', i)
    k = text.index("]", j)
    line_start = text.rfind("\n", 0, j) + 1
    indent = re.match(r"\s*", text[line_start:j]).group(0)
    return text[:j] + f'"{key}": ' + arr_text(vals, indent) + text[k + 1:]
def apply(path, changes):
    t = open(path).read()
    for nid, key, vals in changes:
        t = set_arr(t, nid, key, vals)
    json.loads(t); open(path, "w").write(t)
if __name__ == "__main__":
    apply_ = "--apply" in sys.argv
    docs = json.load(open(DOCS))
    nodes = {n["id"]: n for n in docs["nodes"]}
    changes = []
    for nid, (xy, lon) in NEW.items():
        n = nodes[nid]
        if xy is None: xy = tuple(n["xy"])
        if nid == "S9": lat = None
        if lon is None:       # S9: point at the bed centre
            look = BED1
        else:
            look = look_point(xy, lon)
        if xy != tuple(n["xy"]): changes.append((nid, "xy", list(xy)))
        if list(look) != n["look_at"]: changes.append((nid, "look_at", list(look)))
        print(nid, "xy", xy, "look_at", look, "look_lon ->", round(math.degrees(math.atan2(-(look[1]-xy[1]), look[0]-xy[0])), 2))
    if apply_:
        apply(DOCS, changes)
        # public copy: all nodes' xy and look_at synced from the docs source
        pub = json.load(open(PUB)); pnodes = {n["id"]: n for n in pub["nodes"]}
        pchanges = []
        for nid, n in nodes.items():
            for key in ("xy", "look_at"):
                if n[key] != pnodes[nid][key]: pchanges.append((nid, key, n[key]))
        apply(PUB, pchanges)
        print("applied", len(changes), "docs changes;", len(pchanges), "public sync changes")
