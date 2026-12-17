"""Verify the world-env heading: a synthetic equirect with a red bar at u=0.5 (image centre), green at u=0.75, blue at u=0.25.
Renders with the pano camera (centre = +x) for several env_rot values and prints where the bars land. Usage: -- OUTDIR"""
import bpy, sys, os, math
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import kit2
from kit2 import *
OUT = sys.argv[sys.argv.index("--") + 1]; os.makedirs(OUT, exist_ok=True)
W, H = 1024, 512
img = bpy.data.images.new("envtest", 2048, 1024, float_buffer=False)
px = [0.3, 0.3, 0.3, 1.0] * (2048 * 1024)
def bar(u, col):
    x0 = int(u * 2048) - 20
    for y in range(1024):
        for x in range(x0, x0 + 40):
            i = (y * 2048 + x) * 4; px[i:i + 4] = [*col, 1.0]
bar(0.5, (1, 0, 0)); bar(0.75, (0, 1, 0)); bar(0.25, (0, 0, 1))
img.pixels = px; path = os.path.join(OUT, "envtest.png"); img.filepath_raw = path; img.file_format = "PNG"; img.save()
for rot in (0, 90, 180, 270):
    kit2.reset(); sc = bpy.context.scene
    world(sun_elev=45, sun_az=100, sky_strength=0.5, env=path, env_rot_deg=rot, env_strength=1.0, sun_energy=0.0)
    co = pano_camera("p", 0, 0, 1.5); sc.camera = co
    render_setup(W, H, 8, 0.1, 0.0); sc.cycles.use_denoising = False
    sc.view_settings.view_transform = "Standard"; sc.view_settings.look = "None"
    sc.render.filepath = os.path.join(OUT, f"envtest_rot{rot}.png"); bpy.ops.render.render(write_still=True)
    r = bpy.data.images.load(sc.render.filepath); a = list(r.pixels)
    def find(ch):
        best = None
        for x in range(0, W, 2):
            i = (H // 2 * W + x) * 4
            R, G, B = a[i], a[i + 1], a[i + 2]
            score = {"r": R - max(G, B), "g": G - max(R, B), "b": B - max(R, G)}[ch]
            if best is None or score > best[0]: best = (score, x)
        return best[1] / W
    print("ENVTEST rot", rot, "red(env u=.5) lands at u=", round(find("r"), 3), " green(env .75) at", round(find("g"), 3), " blue(env .25) at", round(find("b"), 3), flush=True)
print("ENVTEST_DONE")
