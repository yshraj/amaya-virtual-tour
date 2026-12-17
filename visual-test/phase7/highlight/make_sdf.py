"""P7-B3: per-still distance field from the exact Blender ID pass.

For every still listed in web/public/data/cameras/*.json (image.id), write an 8-bit grey PNG at mask resolution:
  value = clamp(d - 0.5, 0, 8) / 8 * 255, where d is the distance (mask px) from the pixel centre to the nearest pixel
  whose slot differs. Decode in the browser: d_px = value / 255 * 8. The slot key follows lib/hero/idMask.ts exactly
  (blue > 0 -> tower architecture; otherwise R + 256 G), so the field agrees with the pick mask.

Outputs (new names only, nothing approved is overwritten):
  web/public/media/highlight_p7/sdf/<basename>_sdf.png
  web/public/media/highlight_p7/sdf/manifest.json

Run: python3 -B visual-test/phase7/highlight/make_sdf.py [--only NAME]
Offline and CPU only (numpy + PIL). No network, no downloads.
"""
import glob
import json
import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
WEB = os.path.join(ROOT, "web")
CAMS = os.path.join(WEB, "public", "data", "cameras")
OUT = os.path.join(WEB, "public", "media", "highlight_p7", "sdf")
RMAX = 8  # mask px, clamp (03b 3.2)
ARCH = 1_000_000  # key offset for tower architecture (keys never collide with R + 256 G, which is < 65536)


def slot_key(rgb):
    r = rgb[..., 0].astype(np.int64)
    g = rgb[..., 1].astype(np.int64)
    b = rgb[..., 2].astype(np.int64)
    return np.where(b > 0, ARCH + b, r + 256 * g)


def sdf(key):
    h, w = key.shape
    pad = RMAX
    kp = np.pad(key, pad, mode="edge")
    dist = np.full((h, w), RMAX + 1.0, dtype=np.float32)
    offs = []
    for dy in range(-RMAX, RMAX + 1):
        for dx in range(-RMAX, RMAX + 1):
            r = (dy * dy + dx * dx) ** 0.5
            if 0 < r <= RMAX:
                offs.append((r, dy, dx))
    offs.sort()
    for r, dy, dx in offs:
        sh = kp[pad + dy: pad + dy + h, pad + dx: pad + dx + w]
        hit = (sh != key) & (dist > r)
        dist[hit] = r
    v = np.clip(dist - 0.5, 0.0, RMAX) / RMAX * 255.0
    return np.round(v).astype(np.uint8)


def main(argv):
    only = None
    if "--only" in argv:
        only = argv[argv.index("--only") + 1]
    os.makedirs(OUT, exist_ok=True)
    manifest = {"rmaxPx": RMAX, "encoding": "value/255*8 = distance in mask px (centre-to-nearest-other-slot minus 0.5)", "stills": {}}
    for cam in sorted(glob.glob(os.path.join(CAMS, "*.json"))):
        meta = json.load(open(cam))
        rel = (meta.get("image") or {}).get("id")
        if not rel:
            continue
        name = os.path.splitext(os.path.basename(rel))[0]  # e.g. H1d_id
        if only and only != name:
            continue
        src = os.path.join(WEB, "public", rel)
        im = Image.open(src).convert("RGB")
        rgb = np.asarray(im)
        d = sdf(slot_key(rgb))
        out_name = f"{name}_sdf.png"
        Image.fromarray(d).save(os.path.join(OUT, out_name), optimize=True)
        manifest["stills"][name] = {"file": out_name, "width": im.width, "height": im.height,
                                    "mask": rel}
        print(f"{name}: {im.width}x{im.height} -> {out_name}", flush=True)
    with open(os.path.join(OUT, "manifest.json"), "w") as f:
        json.dump(manifest, f, indent=2, sort_keys=True)
    print(f"stills: {len(manifest['stills'])}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
