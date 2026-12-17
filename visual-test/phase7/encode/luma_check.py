"""Per-frame luma check on an encoded walk clip (P7 INT). Decodes the mp4 to 8-bit gray with ffmpeg and reports, per frame,
the mean luma (0-255). Pass criteria: min frame mean >= DARK (20) and no run of 2 or more consecutive dark frames.
Usage: luma_check.py <clip.mp4> <out.json> [--dark 20]"""
import sys, json, subprocess, re
import numpy as np
clip, out = sys.argv[1], sys.argv[2]
dark = float(sys.argv[sys.argv.index("--dark") + 1]) if "--dark" in sys.argv else 20.0
probe = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,nb_frames",
                        "-of", "json", clip], capture_output=True, text=True).stdout
st = json.loads(probe)["streams"][0]; W, H = int(st["width"]), int(st["height"])
p = subprocess.Popen(["ffmpeg", "-hide_banner", "-loglevel", "error", "-i", clip, "-f", "rawvideo", "-pix_fmt", "gray", "-"],
                     stdout=subprocess.PIPE)
means = []
n = W * H
while True:
    buf = p.stdout.read(n)
    if len(buf) < n: break
    means.append(float(np.frombuffer(buf, np.uint8).mean()))
p.wait()
m = np.array(means)
runs, cur = [], []
for i, v in enumerate(m):
    if v < dark: cur.append(i)
    else:
        if len(cur) >= 2: runs.append((cur[0], cur[-1]))
        cur = []
if len(cur) >= 2: runs.append((cur[0], cur[-1]))
res = dict(clip=clip, size=[W, H], frames=len(m), mean_min=round(float(m.min()), 2), mean_min_frame=int(m.argmin()),
           mean_max=round(float(m.max()), 2), dark_threshold=dark, dark_frames=[int(i) for i in np.where(m < dark)[0]],
           dark_runs_ge2=runs, pass_no_dark_run=(len(runs) == 0 and float(m.min()) >= dark),
           per_frame_mean=[round(v, 1) for v in m])
json.dump(res, open(out, "w"), indent=1)
print(json.dumps({k: v for k, v in res.items() if k != "per_frame_mean"}))
