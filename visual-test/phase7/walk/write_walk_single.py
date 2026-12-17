"""Writes web/public/data/walk-simplex.json for the single continuous pilot segment S3-S9 (paths_walkturn.py).
Does NOT rewrite the pose file (the render job reads it). Seamless hand-over: the walk ends at S9's position and look."""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import paths as P, paths_walkturn as PW, check_arrivals as CA
t = P.tour(); r = P.wall_rects()
res, poses = PW.build(t, r)
nodes = {n["id"] for n in t["nodes"]}
cfg = CA.SETS["simplex"]; obs = CA.walls(CA.load(cfg["plan"]), cfg["off"])
n9 = P.node_xy(t, "S9"); n3 = P.node_xy(t, "S3")
end_chk = CA.check_node(n9, nodes, obs, lon=res["heading_end"])
start_chk = CA.check_node(n3, nodes, obs, lon=res["heading_start"])
beats = [
    dict(t=0.0, kind="start", label="S3 living and dining; the camera eases from the node look and starts walking", angle_deg=round(res["heading_start"] - 166.6, 1), duration_s=1.0),
    dict(t=res["hallway_t"], kind="hallway", label="Hallway (S1): pass-through, no stop; the path passes about 0.4 m from the S1 node", angle_deg=0.0, duration_s=0.0),
    dict(t=res["door2_arc_s"] - 1.0, kind="door-slow", label="slow to 0.5 m/s before the bedroom 1 doorway, 0.45 m/s through it", angle_deg=0.0, duration_s=1.0),
    dict(t=res["door2_arc_s"], kind="walk-and-turn", label="step into bedroom 1 and decelerate to S9 while the camera turns to the S9 look (<= 45 deg/s)", angle_deg=round(float(res["heading_target"]) - 103.4, 1), duration_s=round(res["walk_s"] - res["door2_arc_s"], 3)),
    dict(t=res["walk_s"], kind="stop", label="stop at the S9 position (0.5 s); the hand-over is the same position and heading", angle_deg=0.0, duration_s=res["stop_s"]),
]
seg = dict(id="S3-S9", **{"from": "S3", "to": "S9"}, frames=res["frames"], fps=24, length_m=res["length_m"],
           duration_s=res["duration_s"], walk_s=res["walk_s"], clips=[], beats=beats, honest="none",
           honest_note="seamless hand-over at S9: same position and heading as the node look; no cut",
           heading_start=res["heading_start"], heading_end=res["heading_end"], heading_target=res["heading_target"],
           residual_deg=res["residual_deg"], yaw_rate_max_dps=res["yaw_rate_max_dps"], yaw_lead_max_deg=res["yaw_lead_max_deg"],
           yaw_lead_gt60_frames=res["yaw_lead_gt60_frames"], speed_min_mps=res["speed_min_mps"], speed_max_mps=res["speed_max_mps"],
           bounds=res["bounds"], poses_ref="visual-test/phase7/walk/out/poses_S3-S9.json",
           grade="S9 R/B ramp (grade_master sidecar, per-frame ramp 0 at S3 to 1 at S9); S3 and S1 raw",
           exposure=0.3, exposure_source="visual-test/phase7/interiors_v2/out/simplex_v2/simplex_{S1,S3,S9}_day_v2.json (exposure 0.3, 128 spp, thr 0.01)",
           checks=dict(clearance_min_m=res["checks"]["clearance_min_m"],
                       start_arrival_L=start_chk["verdict_L"], start_arrival_P=start_chk["verdict_P"],
                       end_arrival_L=end_chk["verdict_L"], end_arrival_P=end_chk["verdict_P"],
                       end_links_L=end_chk["links_in_L"], end_links_P=end_chk["links_in_P"], end_centre_m=end_chk["centre"]))
doc = dict(version=1, home="simplex", route="S3-S9 (S1 pass-through)", status="pilot (render job pending, see docs/amaya-exec-p7/INT/README.md)",
           eye_m=1.5, speed_mps=1.2, fps=24, vfov_deg=70, cones_deg=dict(landscape=102, portrait=43), turn_max_dps=45,
           lookahead_m=1.6, reverse="scrubbing backwards plays this clip in reverse; the camera still faces the forward direction",
           segments=[seg],
           notes=["S7 out of the pilot (R-7 not adopted; no vestibule door in the render scene).",
                  "Stops only at S3 (start) and S9 (end, 0.5 s). S1 is a pass-through beat.",
                  "S9 look re-aimed -73 -> -70 (D1 follow-up): both cones GOOD, centre 6.25 m (was 3.8 m at -73), S1 link in view.",
                  "Path: monotonic S-curve through the living-vestibule opening and the bed1 door (0.6 m corner arc); hard checks: no reversal, radius >= 0.5 m, no overshoot, clearance >= 0.4 m outside door approach zones."])
json.dump(doc, open(os.path.join(P.ROOT, "web/public/data/walk-simplex.json"), "w"), indent=2)
print(json.dumps(dict(end=end_chk["verdict_L"], end_P=end_chk["verdict_P"], centre=end_chk["centre"], start=start_chk["verdict_L"],
                      start_P=start_chk["verdict_P"], residual=res["residual_deg"], yaw_max=res["yaw_rate_max_dps"], lead_max=res["yaw_lead_max_deg"],
                      frames=res["frames"], duration=res["duration_s"], length=res["length_m"], checks=res["checks"]), indent=1))
