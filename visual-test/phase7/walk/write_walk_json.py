"""Writes web/public/data/walk-simplex.json (data contract; schema in docs/amaya-exec-p7/INT/WALK_SCHEMA.md)."""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import paths as P, check_arrivals as CA
ROOT = P.ROOT
def main():
    t = P.tour(); rects = P.wall_rects(); nodes = {n["id"] for n in t["nodes"]}
    cfg = CA.SETS["simplex"]; obs = CA.walls(CA.load(cfg["plan"]), cfg["off"])
    segs = []
    for sid in P.SEGMENTS:
        res, poses = P.build(sid, t, rects)
        res.pop("dense", None)
        end_chk = CA.check_node(P.node_xy(t, res["to"]), nodes, obs, lon=res["heading_end"])
        beats = [dict(t=b["t"], kind=b["kind"], angle_deg=float(b["angle_deg"]), duration_s=float(b["duration_s"]),
                      label=("door turn into the bedroom 1 doorway" if b["kind"] == "door-turn" else
                             "turn to the node look at the destination, camera stops (<=45 deg/s)")) for b in res["beats"] if b["kind"] == "end-turn-hold" or b["duration_s"] > 0]
        segs.append(dict(
            id=sid, **{"from": res["frm"], "to": res["to"]}, frames=res["frames"], fps=res["fps"], length_m=res["length_m"],
            duration_s=res["duration_s"], path_frames=res["path_frames"], hold_frames=res["hold_frames"], clips=[], beats=beats,
            honest=res["honest"], heading_target=res["heading_end_target"],
            heading_start=res["heading_start"], heading_end=res["heading_end"],
            bounds=res["bounds"], turn_max_dps=res["turn_max_dps"], straight_lag_max_deg=res["straight_lag_max_deg"],
            straight_frac_lag_le35=res["straight_frac_lag_le35"],
            poses_ref=f"visual-test/phase7/walk/out/poses_{sid}.json",
            checks=dict(clearance_min_m=res["clearance_min_m"], end_arrival_verdict_L=end_chk["verdict_L"],
                        end_arrival_verdict_P=end_chk["verdict_P"], end_cone_links_L=end_chk["links_in_L"],
                        end_cone_links_P=end_chk["links_in_P"])))
    doc = dict(version=1, home="simplex", route="S3-S1-S9", status="pilot-draft (poses and plan checks done; D3 render and encode pending)",
               eye_m=1.5, speed_mps=1.2, fps=24, vfov_deg=70, cones_deg=dict(landscape=102, portrait=43), turn_max_dps=45,
               lookahead_m=1.6, segments=segs,
               notes=["S7 is not in the pilot: the render scene has no vestibule door to bedroom 2 (rooms2.py), see README.",
                      "S1-S9 heading_end is the travel tangent, not node look_lon (-73), to avoid a 163 deg turn at arrival.",
                      "S1-S9 central-cone fraction is below 0.80; see README."])
    json.dump(doc, open(os.path.join(ROOT, "web/public/data/walk-simplex.json"), "w"), indent=2)
    print(json.dumps([{k: s[k] for k in ("id", "frames", "path_frames", "hold_frames", "length_m", "heading_end", "straight_lag_max_deg", "straight_frac_lag_le35", "beats", "checks")} for s in segs], indent=1))
if __name__ == "__main__":
    main()
