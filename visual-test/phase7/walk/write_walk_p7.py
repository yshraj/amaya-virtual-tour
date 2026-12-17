"""P7 INT fix: writes web/public/data/walk-simplex.json for the _p7 pilot segment (S3-S9_p7) from paths_walkturn_p7.py.
Schema unchanged (WALK_SCHEMA.md). Segment id S3-S9_p7 so the media names follow the set naming plus _p7.
Usage: write_walk_p7.py <s9_look_lon> [--clips-from-disk]   (also writes out/poses_S3-S9_p7.json)"""
import json, os, sys, copy
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import paths as P, paths_walkturn_p7 as PW, check_arrivals as CA
S9_LOOK = float(sys.argv[1]); DISK = "--clips-from-disk" in sys.argv
SEG = sys.argv[sys.argv.index("--seg") + 1] if "--seg" in sys.argv else "S3-S9_p7b"; MEDIA = "media/walk_p7/pilot"
t0 = P.tour(); r = P.wall_rects()
t = copy.deepcopy(t0)
for n in t["nodes"]:
    if n["id"] == "S9": n["look_lon"] = S9_LOOK
res, poses = PW.build(t, r)
json.dump(poses, open(os.path.join(HERE, "out", f"poses_{SEG}.json"), "w"))
nodes = {n["id"] for n in t["nodes"]}
cfg = CA.SETS["simplex"]; obs = CA.walls(CA.load(cfg["plan"]), cfg["off"])
n9 = P.node_xy(t, "S9"); n3 = P.node_xy(t, "S3")
end_chk = CA.check_node(n9, nodes, obs, lon=res["heading_end"])
start_chk = CA.check_node(n3, nodes, obs, lon=res["heading_start"])
beats = [
    dict(t=0.0, kind="start", label="S3 living and dining; the camera eases from the node look and starts walking", angle_deg=0.0, duration_s=1.0),
    dict(t=res["hallway_t"], kind="hallway", label="Hallway (S1): pass-through, no stop", angle_deg=0.0, duration_s=0.0),
    dict(t=res["door2_arc_s"] - 1.0, kind="door-slow", label="slow to 0.45 m/s at the bedroom 1 threshold", angle_deg=0.0, duration_s=1.0),
    dict(t=res["door2_arc_s"], kind="walk-and-turn", label="step into bedroom 1 at 0.6 m/s; the camera turns to the S9 look (<= 30 deg/s, smooth ramp over the last 2.5 s)", angle_deg=round(S9_LOOK - 103.4, 1), duration_s=round(res["walk_s"] - res["door2_arc_s"], 3)),
    dict(t=res["walk_s"], kind="stop", label="stop at the S9 position (0.5 s); the hand-over is the same position and heading", angle_deg=0.0, duration_s=res["stop_s"]),
]
clips = []
if DISK:
    for tier in (1080, 720):
        for gop in (12, 6):
            p = f"/Users/yashdarji/finley-re/web/public/{MEDIA}/{SEG}.h264_{tier}_g{gop}.mp4"
            if os.path.exists(p):
                clips.append(dict(tier=f"{tier}p-g{gop}", path=f"{MEDIA}/{SEG}.h264_{tier}_g{gop}.mp4", bytes=os.path.getsize(p), keyframe_interval=gop))
seg = dict(id=SEG, **{"from": "S3", "to": "S9"}, frames=res["frames"], fps=24, length_m=res["length_m"],
           duration_s=res["duration_s"], walk_s=res["walk_s"], clips=clips, beats=beats, honest="none",
           honest_note="seamless hand-over at S9: same position and heading as the node look (simplex2.json S9 look_lon = %s); no cut" % S9_LOOK,
           heading_start=res["heading_start"], heading_end=res["heading_end"], heading_target=S9_LOOK,
           residual_deg=res["residual_deg"], yaw_rate_max_dps=res["yaw_rate_max_dps"], yaw_lead_max_deg=res["yaw_lead_max_deg"],
           yaw_lead_gt60_frames=res["yaw_lead_gt60_frames"], speed_min_mps=res["speed_min_mps"], speed_max_mps=res["speed_max_mps"],
           bounds=res["bounds"], poses_ref=f"visual-test/phase7/walk/out/poses_{SEG}.json",
           grade="S9 R/B ramp (grade_master sidecar, per-frame grade_ramp 0 at S3 to 1 at S9); S3 and S1 raw",
           exposure=0.3, exposure_source="visual-test/phase7/interiors_v2/out/simplex_v2/simplex_{S1,S3,S9}_day_v2.json (exposure 0.3); S3 check against simplex_p7_S3 (128 spp, current scene)",
           checks=dict(clearance_min_m=res["checks"]["clearance_min_m"], start_arrival_L=start_chk["verdict_L"], start_arrival_P=start_chk["verdict_P"],
                       end_arrival_L=end_chk["verdict_L"], end_arrival_P=end_chk["verdict_P"], end_links_L=end_chk["links_in_L"], end_links_P=end_chk["links_in_P"],
                       end_centre_m=end_chk["centre"]))
doc = dict(version=1, home="simplex", route="S3-S9 (S1 pass-through)", status="pilot-p7 (media rendered and encoded, see docs/amaya-exec-p7/INT/README.md)",
           eye_m=1.5, speed_mps=1.2, fps=24, vfov_deg=70, cones_deg=dict(landscape=102, portrait=43), turn_max_dps=45,
           lookahead_m=1.6, reverse="scrubbing backwards plays this clip in reverse; the camera still faces the forward direction",
           segments=[seg],
           notes=["S7 out of the pilot (R-7 not adopted; no vestibule door in the render scene).",
                  "Stops only at S3 (start) and S9 (end, 0.5 s). S1 is a pass-through beat.",
                  "P7 INT fix: end look re-aimed to %s (furnished probe, see INT README); room speed 0.6 m/s; end yaw smooth ramp." % S9_LOOK,
                  "Earlier pilot S3-S9 (318 frames, end -70) is kept untouched for comparison."])
json.dump(doc, open(os.path.join(P.ROOT, "web/public/data/walk-simplex.json"), "w"), indent=2)
print(json.dumps(dict(frames=res["frames"], duration=res["duration_s"], walk=res["walk_s"], lead_max=res["yaw_lead_max_deg"], rate_max=res["yaw_rate_max_dps"],
                      speed_min=res["speed_min_mps"], speed_max=res["speed_max_mps"], checks=res["checks"], start=start_chk["verdict_L"], end_L=end_chk["verdict_L"],
                      end_P=end_chk["verdict_P"], centre=end_chk["centre"], clips=len(clips)), indent=1))
