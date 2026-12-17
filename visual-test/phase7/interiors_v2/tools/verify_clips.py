#!/usr/bin/env python3
"""Checks a rendered clip against the node panoramas it starts and ends on.

For the first frame: the source node's panorama, projected to the viewer's landing view (vertical FOV 70, lat -8, the node's look_lon).
For the last frame:  the target node's panorama, same projection. The clip's own frames are rendered at 24 spp with OIDN; the
panoramas are 128 spp 2K/8K equirects, so the numbers are a convergence check, not an identity. The control compares the same frame
with the panorama at heading + 60 degrees (a different view) and with the mirrored heading convention: a correct clip beats both.

  python3 verify_clips.py stair-lower-A --pano-dir out/duplex_2k --tag _t1
Writes out/clips/verify/<id>.json and a side-by-side JPEG per end (frame | panorama view | difference) for a human to look at.
"""
import argparse, json, math, os, sys
import numpy as np
from PIL import Image

HERE = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
sys.path.insert(0, HERE)
import clip_path as CP
Image.MAX_IMAGE_PIXELS = None


def load_pano(path):
    im = Image.open(path).convert("RGB")
    if im.width != 2 * im.height:
        im = im.resize((4096, 2048), Image.LANCZOS)
    return np.asarray(im).astype(np.float32)


def rect_view(pano, lon0, lat0=CP.LAT, vfov=CP.VFOV, W=1920, H=1080, mirror=False):
    """Viewer projection: forward = dir(lon0, lat0); image right = (-sin lon, -cos lon, 0); image up = perpendicular to forward (z-up)."""
    f = math.tan(math.radians(vfov / 2))
    fpx = (H / 2) / f
    lon, lat = math.radians(lon0), math.radians(lat0)
    fw = np.array([math.cos(lat) * math.cos(lon), -math.cos(lat) * math.sin(lon), math.sin(lat)])
    rt = np.array([-math.sin(lon), -math.cos(lon), 0.0])
    up = np.array([-math.sin(lat) * math.cos(lon), math.sin(lat) * math.sin(lon), math.cos(lat)])
    xs = (np.arange(W) + 0.5 - W / 2) / fpx
    ys = -(np.arange(H) + 0.5 - H / 2) / fpx
    X, Y = np.meshgrid(xs, ys)
    D = fw[None, None, :] + X[..., None] * rt[None, None, :] + Y[..., None] * up[None, None, :]
    lo = np.arctan2(-D[..., 1], D[..., 0])
    if mirror:
        lo = -lo
    la = np.arctan2(D[..., 2], np.hypot(D[..., 0], D[..., 1]))
    Hp, Wp, _ = pano.shape
    u = (0.5 + lo / (2 * np.pi)) % 1.0
    v = 0.5 - la / np.pi
    px = np.clip((u * Wp).astype(int), 0, Wp - 1)
    py = np.clip((v * Hp).astype(int), 0, Hp - 1)
    return pano[py, px]


def mad(a, b, k=1):
    if k > 1:
        def ds(x):
            h, w = x.shape[0] // k * k, x.shape[1] // k * k
            return x[:h, :w].reshape(h // k, k, w // k, k, 3).mean(axis=(1, 3))
        a, b = ds(a), ds(b)
    return float(np.mean(np.abs(a - b)))


def side_by_side(frame, view, out):
    diff = np.clip(np.abs(frame - view) * 3, 0, 255)
    im = np.concatenate([frame, view, diff], axis=1).astype(np.uint8)
    Image.fromarray(im).resize((1920, 360), Image.LANCZOS).save(out, quality=88)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("clip")
    ap.add_argument("--pano-dir", default=os.path.join(HERE, "out", "duplex_2k"))
    ap.add_argument("--tag", default="_t1")
    ap.add_argument("--render-dir", default=os.path.join(HERE, "out", "clips"))
    a = ap.parse_args()
    poses, meta = CP.build_clip(a.clip)
    fdir = os.path.join(a.render_dir, a.clip, "frames")
    first = np.asarray(Image.open(os.path.join(fdir, "0000.png")).convert("RGB")).astype(np.float32)
    last = np.asarray(Image.open(os.path.join(fdir, f"{len(poses) - 1:04d}.png")).convert("RGB")).astype(np.float32)
    nodes = CP.load_nodes()
    res = dict(clip=a.clip, pano_dir=os.path.relpath(a.pano_dir, HERE), tag=a.tag, ends={})
    vdir = os.path.join(a.render_dir, "verify"); os.makedirs(vdir, exist_ok=True)
    for tag, frame, nid, lon in (("first", first, meta["src"], nodes[meta["src"]]["look_lon"]),
                                 ("last", last, meta["dst"], nodes[meta["dst"]]["look_lon"])):
        pp = os.path.join(a.pano_dir, f"duplex_{nid}_day{a.tag}.png")
        if not os.path.exists(pp):
            res["ends"][tag] = dict(node=nid, error=f"missing {pp}")
            continue
        pano = load_pano(pp)
        view = rect_view(pano, lon)
        ctrl_turn = rect_view(pano, lon + 60.0)
        ctrl_mirror = rect_view(pano, lon, mirror=True)
        r = dict(node=nid, lon=lon, lat=CP.LAT, vfov=CP.VFOV,
                 mad_full=round(mad(frame, view), 2), mad_quarter=round(mad(frame, view, 4), 2),
                 control_heading_plus60_quarter=round(mad(frame, ctrl_turn, 4), 2),
                 control_mirror_quarter=round(mad(frame, ctrl_mirror, 4), 2),
                 mean_luma_frame=round(float(frame.mean()), 1), mean_luma_pano=round(float(view.mean()), 1))
        r["beats_controls"] = bool(r["mad_quarter"] < min(r["control_heading_plus60_quarter"], r["control_mirror_quarter"]))
        res["ends"][tag] = r
        side_by_side(frame, view, os.path.join(vdir, f"{a.clip}_{tag}.jpg"))
    json.dump(res, open(os.path.join(vdir, f"{a.clip}.json"), "w"), indent=1)
    print(json.dumps(res, indent=1))


if __name__ == "__main__":
    main()
