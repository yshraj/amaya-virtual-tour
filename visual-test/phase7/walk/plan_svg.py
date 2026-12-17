"""SVG plan preview for the pilot walk (tour-local metres, y flipped for SVG). Read-only; writes docs/amaya-exec-p7/INT/."""
import json, os, sys, math
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import paths as P, check_arrivals as CA
ROOT = P.ROOT
OUTDOC = os.path.join(ROOT, "docs", "amaya-exec-p7", "INT")
os.makedirs(OUTDOC, exist_ok=True)

def main():
    t = P.tour(); rects = P.wall_rects()
    polys = {}
    import paths_walkturn as PS
    res, poses = PS.build(t, rects)
    polys["S3-S9"] = [(p["x"], p["y"]) for p in poses]
    xs = [v[0] for pl in polys.values() for v in pl] + [w[0] for w in rects] + [w[2] for w in rects]
    ys = [v[1] for pl in polys.values() for v in pl] + [w[1] for w in rects] + [w[3] for w in rects]
    x0, x1, y0, y1 = min(xs) - 0.5, max(xs) + 0.5, min(ys) - 0.5, max(ys) + 0.5
    S = 80.0
    W, H = (x1 - x0) * S, (y1 - y0) * S
    X = lambda x: (x - x0) * S
    Y = lambda y: (y1 - y) * S
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W:.0f}" height="{H:.0f}" viewBox="0 0 {W:.0f} {H:.0f}">',
           '<rect width="100%" height="100%" fill="#fbfaf7"/>',
           '<text x="8" y="16" font-family="sans-serif" font-size="12">Pilot walk S3 to S9 through the vestibule (S1 pass-through, no stop); plan geometry, ASSUMPTION A walls, no furniture</text>']
    for a, b, c, d in rects:
        out.append(f'<rect x="{X(a):.1f}" y="{Y(d):.1f}" width="{(c-a)*S:.1f}" height="{(d-b)*S:.1f}" fill="#8a8a8a" fill-opacity="0.6"/>')
    for sid, pl in polys.items():
        col = "#1f6fb4"
        out.append('<polyline fill="none" stroke="%s" stroke-width="2.5" points="%s"/>' % (col, " ".join(f"{X(x):.1f},{Y(y):.1f}" for x, y in pl)))
    t_nodes = [n for n in t["nodes"] if n["id"] in ("S1", "S3", "S9")]
    for n in t_nodes:
        x, y = n["xy"]
        out.append(f'<circle cx="{X(x):.1f}" cy="{Y(y):.1f}" r="5" fill="#222"/>')
        out.append(f'<text x="{X(x)+7:.1f}" y="{Y(y)-6:.1f}" font-family="sans-serif" font-size="12">{n["id"]} look {n["look_lon"]:g}</text>')
    for k, dd in P.DOORS.items():
        x, y = dd["c"]
        out.append(f'<circle cx="{X(x):.1f}" cy="{Y(y):.1f}" r="3" fill="#2a9d55"/><text x="{X(x)+5:.1f}" y="{Y(y)+12:.1f}" font-family="sans-serif" font-size="10">{k}</text>')
    out.append("</svg>")
    path = os.path.join(OUTDOC, "plan_pilot_S3-S9.svg")
    open(path, "w").write("\n".join(out))
    print("wrote", path)

if __name__ == "__main__":
    main()
