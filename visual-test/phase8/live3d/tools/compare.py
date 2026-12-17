"""Side-by-side: the existing panorama (rectilinear crop at the node's planned look, 1440x900 like the live view, 94 deg horizontal)
next to the live 3D capture. Reads only; writes shots/compare/*.jpg."""
import sys, os, numpy as np
from PIL import Image, ImageDraw, ImageFont
Image.MAX_IMAGE_PIXELS = None
ROOT = "/Users/yashdarji/finley-re"; PAN = ROOT + "/web/public/media/tour2/simplex"
SH = ROOT + "/visual-test/phase8/live3d/shots"; OUT = SH + "/" + (sys.argv[2] if len(sys.argv) > 2 else "compare"); os.makedirs(OUT, exist_ok=True)
LOOK = {"S0": -90, "S1": 1.4, "S3": 121.1, "S4": -170, "S5": 5.2, "S10": -138.5, "S9": -152.5, "S7": 15.3, "S8": -155, "S6": -90}
FOV_V = 68.0
def crop(path, lon0, w=1440, h=900):
    im = np.asarray(Image.open(path).convert("RGB").resize((4096, 2048), Image.LANCZOS)).astype(np.float32); H, W, _ = im.shape
    fy = (h / 2) / np.tan(np.radians(FOV_V) / 2)
    xs = (np.arange(w) - w / 2 + .5) / fy; ys = -(np.arange(h) - h / 2 + .5) / fy; X, Y = np.meshgrid(xs, ys)
    a = np.radians(lon0); fwd = np.array([np.cos(a), -np.sin(a), 0]); rv = np.array([-np.sin(a), -np.cos(a), 0]); up = np.array([0, 0, 1])
    D = fwd[None, None, :] + X[..., None] * rv[None, None, :] + Y[..., None] * up[None, None, :]
    lon = np.arctan2(-D[..., 1], D[..., 0]); lat = np.arctan2(D[..., 2], np.hypot(D[..., 0], D[..., 1]))
    u = (0.5 + lon / (2 * np.pi)) % 1.0; v = 0.5 - lat / np.pi
    return Image.fromarray(im[np.clip((v * H).astype(int), 0, H - 1), np.clip((u * W).astype(int), 0, W - 1)].astype(np.uint8))
font = ImageFont.load_default(); LIVE_DIR = sys.argv[1] if len(sys.argv) > 1 else "rooms"
for nid, lon in LOOK.items():
    d = f"{PAN}/{nid}"
    if not os.path.isdir(d): print("no pano for", nid); continue
    f = sorted(x for x in os.listdir(d) if x.endswith(".webp") and "_" not in x.split(".")[0][1:])  # full-size master
    f = [x for x in os.listdir(d) if x.endswith(".webp")]; f.sort(key=lambda x: -os.path.getsize(f"{d}/{x}"))
    pano = crop(f"{d}/{f[0]}", lon)
    live = Image.open(f"{SH}/{LIVE_DIR}/live_{nid}.png").convert("RGB").resize((1440, 900), Image.LANCZOS)
    sheet = Image.new("RGB", (2900, 940), (20, 20, 22)); sheet.paste(pano, (0, 40)); sheet.paste(live, (1460, 40))
    dr = ImageDraw.Draw(sheet); dr.text((10, 12), f"{nid}  panorama (Blender render, rectilinear crop)  {f[0]}", fill=(255, 255, 255), font=font); dr.text((1470, 12), "live 3D (browser, " + (sys.argv[3] if len(sys.argv) > 3 else "v0") + ")", fill=(255, 255, 255), font=font)
    sheet.resize((1450, 470), Image.LANCZOS).save(f"{OUT}/{nid}.jpg", quality=88); print("ok", nid, f[0])
