#!/usr/bin/env python3
"""WP-V3 (NIGHT3) per-node view grade on an existing 8K master. Local only. Does NOT touch materials or the source file.

  python3 grade_master.py SRC.png DST.png --target-rb 1.20 [--luma-gain G] [--cap 0.12]

Colour: R/B ratio of the whole frame is moved toward --target-rb by a symmetric R/B gain (R*s, B/s with s=sqrt(target/ratio)),
each channel clamped to 1 +/- cap. Optional --luma-gain multiplies all channels (clamped to 1 +/- cap). G is untouched.
Writes DST and a JSON sidecar with the measured before/after numbers and the gains used.
"""
import sys, json, numpy as np
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
args = [a for a in sys.argv[1:] if not a.startswith("--")]
src, dst = args[0], args[1]
opt = lambda k, d: float(sys.argv[sys.argv.index(k) + 1]) if k in sys.argv else d
TARGET = opt("--target-rb", 1.20); CAP = opt("--cap", 0.12); LG = opt("--luma-gain", 1.0)
a = np.asarray(Image.open(src).convert("RGB")).astype(np.float32)
def stats(x):
    r, g, b = x[..., 0].mean(), x[..., 1].mean(), x[..., 2].mean()
    return dict(rb=round(float(r / b), 4), luma=round(float(x.mean()), 2), clip_hi=round(float((x >= 250).mean()), 5))
before = stats(a)
ratio = before["rb"]
s = (TARGET / ratio) ** 0.5
gR = float(np.clip(s, 1 - CAP, 1 + CAP)); gB = float(np.clip(1 / s, 1 - CAP, 1 + CAP))
gL = float(np.clip(LG, 1 - CAP, 1 + CAP))
gains = np.array([gR * gL, gL, gB * gL], dtype=np.float32)
out = np.clip(a * gains, 0, 255)
after = stats(out)
Image.fromarray(out.round().astype(np.uint8)).save(dst)
side = dict(src=src, dst=dst, target_rb=TARGET, cap=CAP, gains=dict(R=round(gR * gL, 4), G=round(gL, 4), B=round(gB * gL, 4)),
            before=before, after=after)
json.dump(side, open(dst.rsplit(".", 1)[0] + ".json", "w"), indent=1)
print(json.dumps(side))
