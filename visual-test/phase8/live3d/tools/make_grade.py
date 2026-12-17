"""Per-node colour balance for the live view, from measured captures (grade disabled, ?grade=0) against the panorama crops at the same viewpoints.
Same rule as the stills' own grade (tools/grade_master.py): symmetric R/B gain s = sqrt(target_RB / measured_RB), clamped to 1 +/- 0.12, G untouched.
Usage: LIVE=<capture dir> python3 make_grade.py [damping=1.0]  -> writes web/public/live3d/grade.json"""
import sys, os, json, numpy as np
damp = float(sys.argv[1]) if len(sys.argv) > 1 else 1.0
src = open("tools/colour_stats.py").read(); import io, contextlib
buf = io.StringIO(); sys.argv = ["x"]
with contextlib.redirect_stdout(buf): exec(src, {"__name__": "__main__"})
res = {}
for line in buf.getvalue().splitlines():
    if "pano med" not in line: continue
    nid = line.split()[0]; pr = float(line.split("pano med")[1].split("R/B")[1].split()[0]); lr = float(line.split("live med")[1].split("R/B")[1].split()[0])
    s = (pr / lr) ** 0.5; s = float(np.clip(1 + (s - 1) * damp, 0.88, 1.12)); res[nid] = [round(s, 4), 1.0, round(1 / s, 4)]
res["S2"] = [1.0, 1.0, 1.0]
json.dump(res, open("/Users/yashdarji/finley-re/web/public/live3d/grade.json", "w"), indent=1); print(json.dumps(res))
