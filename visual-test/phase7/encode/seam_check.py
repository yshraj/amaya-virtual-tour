"""Seam check: the last (or first) walk frame vs the destination 360 panorama reprojected to the same heading and FOV.
Reprojection is a rectilinear crop of the equirect tile at lon/lat (vertical FOV 70, 16:9), resampled to the frame size.
Metrics: SSIM (gaussian 11 px, sigma 1.5, on luma), PSNR (dB), on the central 60 % of the frame and the whole frame.
Usage: seam_check.py <frame.png> <pano.(png|webp|jpg)> <lon_deg> <lat_deg> <out.json> [--vfov 70]
Panorama convention: equirect u=0.5 is east (+x); lon = (u-0.5)*360 with lon>0 to the right; v=0 top (north pole).
"""
import sys, json, math
import numpy as np
from PIL import Image

def ssim(a, b):
    from math import exp
    k = np.arange(-5, 6); g = np.exp(-(k ** 2) / (2 * 1.5 ** 2)); g /= g.sum()
    def blur(x):
        x = np.apply_along_axis(lambda r: np.convolve(r, g, mode="same"), 1, x)
        return np.apply_along_axis(lambda c: np.convolve(c, g, mode="same"), 0, x)
    C1, C2 = (0.01 * 255) ** 2, (0.03 * 255) ** 2
    mu_a, mu_b = blur(a), blur(b)
    saa = blur(a * a) - mu_a ** 2; sbb = blur(b * b) - mu_b ** 2; sab = blur(a * b) - mu_a * mu_b
    m = ((2 * mu_a * mu_b + C1) * (2 * sab + C2)) / ((mu_a ** 2 + mu_b ** 2 + C1) * (saa + sbb + C2))
    return m

def reproject(pano, lon, lat, W, H, vfov):
    ph, pw = pano.shape[:2]
    f = (H / 2) / math.tan(math.radians(vfov / 2))
    xs = (np.arange(W) + 0.5 - W / 2); ys = (np.arange(H) + 0.5 - H / 2)
    X, Y = np.meshgrid(xs, -ys)               # camera: +x right, +y up
    d = np.stack([np.full_like(X, f), X, Y], -1)  # forward = +x in camera space
    d /= np.linalg.norm(d, axis=-1, keepdims=True)
    # rotate by lat (pitch) then lon (yaw). Viewer: look(lon,lat) = (cos lat cos lon, -cos lat sin lon, sin lat)
    L, B = math.radians(lon), math.radians(lat)
    fwd = np.array([math.cos(B) * math.cos(L), -math.cos(B) * math.sin(L), math.sin(B)])
    right = np.array([fwd[1], -fwd[0], 0.0]); right /= np.linalg.norm(right[:2])   # fwd x world-up: the viewer's right
    up = np.cross(right, fwd)
    dirs = d[..., 0:1] * fwd + d[..., 1:2] * right + d[..., 2:3] * up
    lon_s = np.degrees(np.arctan2(-dirs[..., 1], dirs[..., 0]))
    lat_s = np.degrees(np.arcsin(np.clip(dirs[..., 2], -1, 1)))
    u = (lon_s / 360.0 + 0.5) % 1.0
    v = (0.5 - lat_s / 180.0)
    px = (u * pw).astype(int) % pw; py = np.clip((v * ph).astype(int), 0, ph - 1)
    return pano[py, px]

def main():
    frame_p, pano_p, lon, lat, out = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4]), sys.argv[5]
    vfov = float(sys.argv[sys.argv.index("--vfov") + 1]) if "--vfov" in sys.argv else 70.0
    fr = np.asarray(Image.open(frame_p).convert("RGB")).astype(np.float64)
    H, W = fr.shape[:2]
    im = Image.open(pano_p).convert("RGB")
    if im.size[0] > 2048:
        im = im.resize((2048, 1024), Image.LANCZOS)     # 8K equirect is too large for float maths; 2K keeps the seam check honest at 1080p
    pano = np.asarray(im).astype(np.float64)
    ref = reproject(pano, lon, lat, W, H, vfov)
    la = fr @ np.array([0.299, 0.587, 0.114]); lb = ref @ np.array([0.299, 0.587, 0.114])
    m = ssim(la, lb)
    y0, y1, x0, x1 = int(H * 0.2), int(H * 0.8), int(W * 0.2), int(W * 0.8)
    res = dict(frame=frame_p, pano=pano_p, lon=lon, lat=lat, vfov=vfov, size=[W, H],
               ssim_full=round(float(m.mean()), 4), ssim_central60=round(float(m[y0:y1, x0:x1].mean()), 4),
               psnr_db=round(float(10 * math.log10(255 ** 2 / max(((fr - ref) ** 2).mean(), 1e-9))), 2))
    json.dump(res, open(out, "w"), indent=1)
    Image.fromarray(np.concatenate([fr, ref], 1).astype(np.uint8)).save(out.replace(".json", "_ab.jpg"), quality=85)
    print(res)

if __name__ == "__main__":
    main()
