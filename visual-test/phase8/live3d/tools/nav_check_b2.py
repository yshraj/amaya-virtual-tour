"""B2 (2026-12-10): reachability and route widths on a nav.json (numpy only, no three.js). Walker radius 0.22 m, 2 cm grid.
D(x,y) = distance to the nearest obstacle hull (0 inside). Walkable = D >= 0.22 and inside a room rectangle. Bottleneck route clearance between two nodes = the best over all routes of the
smallest D along the route (widest-path Dijkstra); route width = 2 x that.   Usage: python3 nav_check_b2.py nav.json out.json"""
import json, sys, heapq, math, numpy as np
nav = json.load(open(sys.argv[1])); R = 0.22; H = 0.02
xs = np.arange(-10.0, 6.0, H); ys = np.arange(-2.0, 15.0, H); X, Y = np.meshgrid(xs, ys)
D = np.full(X.shape, 9.0, np.float32)
def conv_dist(h, X, Y):
    n = len(h); inside = np.ones(X.shape, bool); best = np.full(X.shape, 9.0, np.float32)
    for i in range(n):
        a = h[i]; b = h[(i + 1) % n]; ex, ey = b[0] - a[0], b[1] - a[1]; l2 = ex * ex + ey * ey or 1e-12
        inside &= (ex * (Y - a[1]) - ey * (X - a[0])) >= 0
        t = np.clip(((X - a[0]) * ex + (Y - a[1]) * ey) / l2, 0, 1); best = np.minimum(best, np.hypot(a[0] + ex * t - X, a[1] + ey * t - Y))
    return np.where(inside, 0.0, best)
for o in nav["obstacles"]:
    h = o["hull"]; x0 = min(p[0] for p in h) - 0.6; x1 = max(p[0] for p in h) + 0.6; y0 = min(p[1] for p in h) - 0.6; y1 = max(p[1] for p in h) + 0.6
    i0, i1 = max(0, int((x0 + 10) / H)), min(len(xs), int((x1 + 10) / H) + 1); j0, j1 = max(0, int((y0 + 2) / H)), min(len(ys), int((y1 + 2) / H) + 1)
    if i1 <= i0 or j1 <= j0: continue
    sub = conv_dist(h, X[j0:j1, i0:i1], Y[j0:j1, i0:i1]); D[j0:j1, i0:i1] = np.minimum(D[j0:j1, i0:i1], sub)
inroom = np.zeros(X.shape, bool)
for r in nav["rooms"]:
    a, b, c, d = r["rect"]; inroom |= (X >= a - 0.16) & (X <= c + 0.16) & (Y >= b - 0.16) & (Y <= d + 0.16)    # 0.16: the door thickness gaps belong to the doorway, not to a room
Dm = np.where(inroom, D, 0.0)
nodes = {n["id"]: n["xy"] for n in nav["nodes"]}
def cell(p): return (int(round((p[1] + 2) / H)), int(round((p[0] + 10) / H)))
def widest(src, dst):
    best = {}; pq = [(-Dm[cell(src)], cell(src))]; seen = {}
    while pq:
        nb, c = heapq.heappop(pq)
        if c in seen: continue
        seen[c] = -nb
        if c == cell(dst): return -nb
        for dj, di in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            q = (c[0] + dj, c[1] + di)
            if 0 <= q[0] < Dm.shape[0] and 0 <= q[1] < Dm.shape[1] and q not in seen and Dm[q] >= R: heapq.heappush(pq, (-min(-nb, Dm[q]), q))
    return 0.0
out = dict(node_clearance={k: round(float(Dm[cell(v)]), 3) for k, v in nodes.items()}, routes={})
for a, b in nav["graph"] + [["S0", "S7"], ["S1", "S7"], ["S1", "S8"], ["S0", "S9"]]:
    w = widest(nodes[a], nodes[b]); out["routes"][f"{a}-{b}"] = round(2 * float(w), 3)
# doorway passage: along each door line, the largest D
DOOR_LINES = {"main door": ((-2.70, 3.78), (-2.70, 4.86)), "bedroom 2 door (vestibule)": ((-2.70, 2.69), (-2.70, 3.58)), "bedroom 2 court door (old)": ((-3.65, 3.705), (-2.8, 3.705)), "toilet 2 door": ((-7.45, 3.705), (-6.6, 3.705)),
              "bedroom 1 door": ((-1.23, 2.455), (-0.3725, 2.455)), "bedroom 3 door": ((0.0, 7.975), (0.875, 7.975)), "en-suite door": ((-1.05, 9.075), (-0.25, 9.075))}
out["doorway_max_clearance"] = {}
for k, (p, q) in DOOR_LINES.items():
    best = 0.0
    for t in np.linspace(0, 1, 60):
        x = p[0] + (q[0] - p[0]) * t; y = p[1] + (q[1] - p[1]) * t; best = max(best, float(D[cell((x, y))]))
    out["doorway_max_clearance"][k] = round(best, 3)
walk = (Dm >= R); lab = np.zeros(X.shape, np.int32)
c0 = cell(nodes["S1"]); stack = [c0]; lab[c0] = 1
while stack:
    c = stack.pop()
    for dj, di in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        q = (c[0] + dj, c[1] + di)
        if 0 <= q[0] < lab.shape[0] and 0 <= q[1] < lab.shape[1] and walk[q] and not lab[q]: lab[q] = 1; stack.append(q)
out["reachable_area_m2"] = round(float(lab.sum()) * H * H, 2); out["nodes_reached"] = {k: bool(lab[cell(v)]) for k, v in nodes.items()}
json.dump(out, open(sys.argv[2], "w"), indent=1); print(json.dumps(out)[:2500])
