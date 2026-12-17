"""D1 data corrections (text-level edits so the hand-formatted JSON keeps its layout).
Re-aims are chosen from check_arrivals.py suggest() (midpoint of the both-cone GOOD run that contains a link).
Run from the worktree root. Idempotence: refuses to run if a needs_replacement key already exists."""
import json, re, sys, os
ROOT = os.getcwd()
SIMPLEX = "web/public/data/tours/simplex2.json"
DUPLEX = "web/public/data/tours/duplex2.json"
SHELL_S = "web/public/media/tour2/simplex/shell.json"
SHELL_D = "web/public/media/tour2/duplex/shell.json"

REAIM = {SIMPLEX: {"S0": 30.0, "S5": 85.0, "S7": -53.0, "S9": -73.0},
         DUPLEX: {"D6": 38.0}}
NEEDS = {SIMPLEX: {
            "S4": "no data heading passes both cones (landscape AWKWARD, phone DEAD); needs a panorama re-render (D8, held)",
            "S6": "no data heading passes both cones; balcony arrival needs re-placement (D8, held)",
            "S8": "node 0.03 m from the wall; re-place into the room centre and face the S7 door (D8)",
            "S10": "node 0.15 m from the wall; re-place about 1.5 m off the wall (D8, held; not an S9 route)"},
         DUPLEX: {
            "D1": "no data heading passes both cones; camera 0.2 m from the wall (D8)",
            "D12": "no data heading passes both cones (landscape DEAD); re-place (D8)",
            "D14": "node 0.04 m from the wall; re-place (D8)"}}
WALK_CUT_VIA = {"toilet2-bed2", "glaz-bed2-balcony"}

def edit_nodes(path):
    s = open(os.path.join(ROOT, path)).read()
    assert "needs_replacement" not in s, "already applied"
    lines = s.split("\n")
    for nid, lon in REAIM.get(path, {}).items():
        i = next(k for k, l in enumerate(lines) if l.strip() == f'"id": "{nid}",')
        j = next(k for k in range(i, i + 40) if lines[k].strip().startswith('"look_lon"'))
        lines[j] = re.sub(r'"look_lon": [-0-9.]+', f'"look_lon": {lon:g}', lines[j])
    for nid, reason in NEEDS.get(path, {}).items():
        i = next(k for k, l in enumerate(lines) if l.strip() == f'"id": "{nid}",')
        j = next(k for k in range(i, i + 40) if lines[k].strip().startswith('"look_lon"'))
        ind = re.match(r"\s*", lines[j]).group(0)
        lines[j + 1:j + 1] = [f'{ind}"needs_replacement": {json.dumps(reason)},']
    s = "\n".join(lines)
    # walk: cut on duplex links that have no walkable path (D10<->D11, D10<->D14)
    if path == DUPLEX:
        def cut(m):
            return m.group(0) + ',\n     "walk": "cut"' if m.group(1) in WALK_CUT_VIA else m.group(0)
        s = re.sub(r'"via": "([a-z0-9-]+)"(?=\n)', cut, s)
    open(os.path.join(ROOT, path), "w").write(s)

def edit_shell(path):
    s = open(os.path.join(ROOT, path)).read()
    assert '"walk_graph"' not in s
    stub = {"status": "stub from D1; filled by D2 (see docs/amaya-exec-p7/INT/WALK_SCHEMA.md)",
            "segments": [], "honest_transitions": {"dissolve": [], "cut": [], "none": []}}
    body = s.rstrip()
    body = body[:body.rfind("}")].rstrip()
    new = body + ',\n  "walk_graph": ' + json.dumps(stub, indent=2).replace("\n", "\n  ") + "\n}\n"
    open(os.path.join(ROOT, path), "w").write(new)
    json.loads(new)

if __name__ == "__main__":
    for p in (SIMPLEX, DUPLEX):
        edit_nodes(p)
    edit_shell(SHELL_S); edit_shell(SHELL_D)
    for p in (SIMPLEX, DUPLEX, SHELL_S, SHELL_D):
        json.load(open(os.path.join(ROOT, p)))
    print("ok")
