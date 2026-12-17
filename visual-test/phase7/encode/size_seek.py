"""Size and seek table for encoded walk tiers (ffprobe). Usage: size_seek.py <out.json> <files...>
Seek note: bytes per 5 s = file bytes * 5 / duration (average). Keyframe interval from ffprobe packet flags."""
import json, subprocess, sys, os
out, files = sys.argv[1], sys.argv[2:]
rows = []
for f in files:
    pr = json.loads(subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                     "stream=codec_name,width,height,r_frame_rate,nb_frames,pix_fmt,color_space:format=duration,size",
                     "-of", "json", f]))
    st = pr["streams"][0]; fm = pr["format"]
    pk = subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "packet=flags",
                                  "-of", "csv=p=0", f]).decode().split("\n")
    keys = [i for i, l in enumerate(pk) if l.startswith("K")]
    gaps = [b - a for a, b in zip(keys, keys[1:])]
    dur = float(fm["duration"]); size = int(fm["size"])
    rows.append(dict(file=os.path.basename(f), codec=st["codec_name"], size=f'{st["width"]}x{st["height"]}', fps=st["r_frame_rate"],
                     frames=len(pk) - (1 if pk and pk[-1] == "" else 0), duration_s=round(dur, 3), bytes=size,
                     kbps=round(size * 8 / dur / 1000, 1), keyframes=len(keys), keyint_mean=round(sum(gaps) / len(gaps), 2) if gaps else None,
                     bytes_per_5s=round(size * 5 / dur), color_space=st.get("color_space")))
json.dump(rows, open(out, "w"), indent=1)
for r in rows:
    print(r)
