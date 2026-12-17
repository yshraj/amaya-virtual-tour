"""Chooses duplex stop vantages (P8 journey, 2026-12-01). Pure Python; reads the validator's scene model (real rooms_duplex
geometry under stubs; furniture footprints are the approximations described in validate_duplex_paths.py).

Rules (what a buyer should see at a stop): the nearest solid straight ahead at least 1.2 m (glass and rails see-through),
no solid within 25 deg closer than 0.9 m, no furniture footprint within 25 deg closer than 1.0 m, and for bedrooms the bed
centre 2.0-3.2 m away and within 15 deg of the view centre.
  nice -n 19 python3 choose_views_duplex.py            (prints the chosen looks and positions; writes nothing)
"""
import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import validate_duplex_paths as V

BED = {"D10": (3.50, 1.49), "D12": (10.80, 8.875), "D13": (7.40, 11.28)}   # scene bed centres (rooms_duplex.py placements)

def score_view(m, lv, x, y, lon):
    c, n25, _ = V.framing_at(m, lv, x, y, lon)
    f25 = V.footprint_near(m, lv, x, y, lon)
    ok = c >= 1.2 and n25 >= 0.9 and f25 >= 1.0
    return ok, min(c, 4.0) + min(n25, 2.0) + min(f25, 2.0)

def best_look(m, lv, x, y, step=5):
    best = None
    for lon in range(-180, 180, step):
        ok, sc = score_view(m, lv, x, y, lon)
        if ok and (best is None or sc > best[1]): best = (float(lon), sc)
    return best

def main():
    m = V.Model(V.SHELL, V.TOUR, "views")
    nodes = m.nodes
    print("KEEP-POSITION stops: best look with the same clearance rules")
    for nid in ("D1", "D2", "D5", "D6", "D7", "D8", "D9", "D14", "D3"):
        n = nodes[nid]; lv = "upper" if n["level"] == 1 else "lower"
        b = best_look(m, lv, n["xy"][0], n["xy"][1])
        cur = score_view(m, lv, n["xy"][0], n["xy"][1], n["look_lon"])
        print(f"  {nid} xy {n['xy']} current look {n['look_lon']} ok={cur[0]} -> best look {b}")
    print("BEDROOM vantages (search 0.25 m grid inside the room, 0.6 m from walls):")
    room_of = {"D10": "U-bedroom-2", "D12": "U-bedroom-3", "D13": "U-bedroom-4"}
    for nid, room in room_of.items():
        rect = [r for r in m.shell["rooms"] if r["id"] == room][0]["rect"]
        bx, by = BED[nid]; lv = "upper"
        results = []
        x = rect[0] + 0.6
        while x <= rect[2] - 0.6 + 1e-9:
            y = rect[1] + 0.6
            while y <= rect[3] - 0.6 + 1e-9:
                if m.walkable(lv, x, y) and min(V.dist_point_poly(x, y, bl["poly"]) for bl in m.blockers if bl["level"] == lv and bl["z1"] >= 0.3 and bl["z0"] <= 1.9) >= 0.6:
                    d = math.hypot(bx - x, by - y)
                    lon = -math.degrees(math.atan2(by - y, bx - x))
                    if 2.0 <= d <= 3.2:
                        ok, sc = score_view(m, lv, x, y, lon)
                        if ok: results.append((sc - abs(d - 2.6), round(x, 2), round(y, 2), round(lon, 1), round(d, 2)))
                y += 0.25
            x += 0.25
        results.sort(reverse=True)
        print(f"  {nid} ({room}): top 5 = {[(round(r[0],2), r[1], r[2], r[3], r[4]) for r in results[:5]]}")

if __name__ == "__main__":
    main()
