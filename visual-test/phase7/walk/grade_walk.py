"""Post-grade for walk frames: the S9 destination's R/B grade (grade_master.py sidecar: R 0.9086, B 1.1006, cap 0.12, luma gain 1.0)
applied with a per-frame ramp (grade_ramp in the pose file: 0 at S3, 1 at S9). S3 and S1 have no recorded grade and stay raw.
Usage: grade_walk.py <poses.json> <frames_in_dir> <frames_out_dir>"""
import json, os, sys
import numpy as np
from PIL import Image
GR, GB = 0.9086, 1.1006
CAP = 0.12
poses = json.load(open(sys.argv[1]))
src, dst = sys.argv[2], sys.argv[3]
os.makedirs(dst, exist_ok=True)
for p in poses:
    i = p["i"]; r = p["grade_ramp"]
    fp = os.path.join(src, f"{i:04d}.png")
    if not os.path.exists(fp):
        continue
    x = np.asarray(Image.open(fp).convert("RGB")).astype(np.float32)
    gR = 1 + (GR - 1) * r; gB = 1 + (GB - 1) * r
    gR = min(1 + CAP, max(1 - CAP, gR)); gB = min(1 + CAP, max(1 - CAP, gB))
    x[..., 0] *= gR; x[..., 2] *= gB
    Image.fromarray(np.clip(x, 0, 255).astype(np.uint8)).save(os.path.join(dst, f"{i:04d}.png"))
print("graded", len(os.listdir(dst)))
