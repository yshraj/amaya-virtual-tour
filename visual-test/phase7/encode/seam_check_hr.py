"""Resolution-matched seam check (P7 INT fix). Same metric and convention as seam_check.py (gaussian SSIM 11 px sigma 1.5 on
luma, central 60 % and full frame; PSNR), but the panorama is sampled at FULL source resolution with bilinear interpolation
(seam_check.py shrinks an 8K equirect to 2K and samples nearest-neighbour, which blurs the reference at 1080p).
Usage: seam_check_hr.py <frame.png> <pano.(png|webp|jpg)> <lon_deg> <lat_deg> <out.json> [--vfov 70]
Writes <out>.json and <out>_ab.jpg (frame | reference, 960 px wide each for review)."""
import sys, json, math
import numpy as np
from PIL import Image
HERE = __import__("os").path.dirname(__import__("os").path.abspath(__file__)); sys.path.insert(0, HERE)
from seam_check import ssim  # same SSIM definition as the existing check

def directions(W, H, lon, lat, vfov):
    f = (H / 2) / math.tan(math.radians(vfov / 2))
    xs = (np.arange(W) + 0.5 - W / 2); ys = (np.arange(H) + 0.5 - H / 2)
    X, Y = np.meshgrid(xs, -ys)
    d = np.stack([np.full_like(X, f), X, Y], -1)
    d /= np.linalg.norm(d, axis=-1, keepdims=True)
    L, B = math.radians(lon), math.radians(lat)
    fwd = np.array([math.cos(B) * math.cos(L), -math.cos(B) * math.sin(L), math.sin(B)])
    right = np.array([fwd[1], -fwd[0], 0.0]); right /= np.linalg.norm(right[:2])
    up = np.cross(right, fwd)
    return d[..., 0:1] * fwd + d[..., 1:2] * right + d[..., 2:3] * up

def sample_bilinear(pano, dirs):
    ph, pw = pano.shape[:2]
    lon_s = np.degrees(np.arctan2(-dirs[..., 1], dirs[..., 0]))
    lat_s = np.degrees(np.arcsin(np.clip(dirs[..., 2], -1, 1)))
    u = ((lon_s / 360.0 + 0.5) % 1.0) * pw - 0.5          # pixel-centre convention
    v = np.clip((0.5 - lat_s / 180.0) * ph - 0.5, 0, ph - 1.000001)
    x0 = np.floor(u).astype(int); fx = (u - x0)[..., None]; x0m = x0 % pw; x1m = (x0 + 1) % pw
    y0 = np.floor(v).astype(int); fy = (v - y0)[..., None]; y1 = np.minimum(y0 + 1, ph - 1)
    top = pano[y0, x0m] * (1 - fx) + pano[y0, x1m] * fx
    bot = pano[y1, x0m] * (1 - fx) + pano[y1, x1m] * fx
    return top * (1 - fy) + bot * fy

def main():
    frame_p, pano_p, lon, lat, out = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4]), sys.argv[5]
    vfov = float(sys.argv[sys.argv.index("--vfov") + 1]) if "--vfov" in sys.argv else 70.0
    fr = np.asarray(Image.open(frame_p).convert("RGB")).astype(np.float32)
    H, W = fr.shape[:2]
    pano = np.asarray(Image.open(pano_p).convert("RGB")).astype(np.float32)
    ref = sample_bilinear(pano, directions(W, H, lon, lat, vfov))
    la = fr @ np.array([0.299, 0.587, 0.114], np.float32); lb = ref @ np.array([0.299, 0.587, 0.114], np.float32)
    m = ssim(la.astype(np.float64), lb.astype(np.float64))
    y0, y1, x0, x1 = int(H * 0.2), int(H * 0.8), int(W * 0.2), int(W * 0.8)
    res = dict(method="bilinear, full source resolution", frame=frame_p, pano=pano_p, pano_size=list(pano.shape[1::-1]), lon=lon, lat=lat,
               vfov=vfov, size=[W, H], ssim_full=round(float(m.mean()), 4), ssim_central60=round(float(m[y0:y1, x0:x1].mean()), 4),
               psnr_db=round(float(10 * math.log10(255 ** 2 / max(((fr - ref) ** 2).mean(), 1e-9))), 2),
               luma_ratio=round(float(la.mean() / max(lb.mean(), 1e-9)), 4))
    json.dump(res, open(out, "w"), indent=1)
    both = np.concatenate([fr, ref], 1).clip(0, 255).astype(np.uint8)
    Image.fromarray(both).resize((1920, 540), Image.LANCZOS).save(out.replace(".json", "_ab.jpg"), quality=85)
    print(json.dumps(res))

if __name__ == "__main__":
    main()
