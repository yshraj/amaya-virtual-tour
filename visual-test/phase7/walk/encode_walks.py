#!/usr/bin/env python3
"""Grade and encode the rendered walk frames for the web (local only; no Blender, no network). Sprint 2026-12-04, INT-A5.

  python3 encode_walks.py [--home simplex|duplex] [--seg S0-S1 ...] [--web /path/to/web] [--no-json] [--src DIR] [--graded DIR]

For each walk segment of web/public/data/walk-<home>.json that has rendered frames:
  1. GRADE  each frame with the per-node panorama grade (R/B gains from the `_g.json` sidecar of the start node and of the end node),
            ramped from the start node's gains to the end node's gains over the walk (smoothstep). The first frame then matches the
            graded panorama the viewer shows at the start stop, and the last frame the one at the end stop (the walk is a join between them).
            Frames go to out/graded_p8int/<home>/<seg>/ (staging, outside web/public).
  2. ENCODE web/public/media/tour2/<home>/walk/<seg>_1080p-g12.mp4 and <seg>_720p-g12.mp4:
            H.264 High, yuv420p, CRF 20, GOP 12 (keyint 12, no scenecut, no B-frames: every seek lands within 12 frames), BT.709 matrix on the
            scale filter (tagging alone would leave swscale on BT.601), tv range, +faststart, 24 fps.
  3. CHECK  frame count == walk JSON frames (the player's track length is frames / fps), size, GOP, colour of the first and last frame
            against the graded source, and write out/graded_p8int/<home>/encode_report.json.
  4. JSON   fill `clips` of each segment: [{tier: "1080p-g12", path}, {tier: "720p-g12", path}] (paths relative to web/public).
Source frames: out/render_simplex_v5/<seg>/frames and out/duplex_walk/<seg>/frames. Nothing is rendered or overwritten there.
"""
import json, os, shutil, subprocess, sys
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
opt = lambda k, d=None: sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d
WEB = opt("--web", os.path.join(ROOT, "web"))
FFMPEG = "/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg"
FFPROBE = "/opt/homebrew/opt/ffmpeg-full/bin/ffprobe"
INT = os.path.join(ROOT, "visual-test", "phase7", "interiors_v2", "out")
SRC = {"simplex": os.path.join(HERE, "out", "render_simplex_v5"), "duplex": os.path.join(HERE, "out", "duplex_walk")}
# R-1 (2026-12-08): --src DIR reads the duplex frames from another render folder (out/duplex_walk_r1) and --graded DIR keeps the graded frames and
# the report outside out/graded_p8int, so a staging run (with --web <stage>) leaves the earlier graded frames, clips and report untouched.
if opt("--src"): SRC["duplex"] = os.path.abspath(opt("--src"))
GRADED = os.path.abspath(opt("--graded")) if opt("--graded") else os.path.join(HERE, "out", "graded_p8int")
SIDE = {"simplex": lambda n: os.path.join(INT, "simplex_v5", f"simplex_{n}_day_v5_g.json"),
        "duplex": lambda n: os.path.join(INT, "duplex_p8", f"duplex_{n}_day_p8_g.json")}
STAIRS = {"D1-D4", "D4-D9", "D9-D4", "D4-D1"}     # the four stair clips are encoded by interiors_v2/tools/encode_clips.py, not here
TIERS = [("1080p-g12", "1920:1080"), ("720p-g12", "1280:720")]
GOP = 12


def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        print(r.stderr[-1500:], file=sys.stderr); raise SystemExit("command failed: " + " ".join(cmd[:3]))
    return r.stdout


def gains(home, node):
    p = SIDE[home](node)
    if not os.path.exists(p): return (1.0, 1.0)
    g = json.load(open(p))["gains"]; return (g["R"], g["B"])


def ease(t): return t * t * (3 - 2 * t)


def grade(home, seg, a, b, n, out_dir):
    ga, gb = gains(home, a), gains(home, b)
    shutil.rmtree(out_dir, ignore_errors=True); os.makedirs(out_dir)
    src = os.path.join(SRC[home], seg, "frames")
    for i in range(n):
        t = ease(i / (n - 1)) if n > 1 else 0.0
        gr = ga[0] + (gb[0] - ga[0]) * t; gbl = ga[1] + (gb[1] - ga[1]) * t
        x = np.asarray(Image.open(os.path.join(src, f"{i:04d}.png")).convert("RGB")).astype(np.float32)
        x[..., 0] *= gr; x[..., 2] *= gbl
        Image.fromarray(np.clip(x + 0.5, 0, 255).astype(np.uint8)).save(os.path.join(out_dir, f"{i:04d}.png"))
    return ga, gb


def encode(frames_dir, out, scale):
    os.makedirs(os.path.dirname(out), exist_ok=True)
    run([FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-framerate", "24", "-i", os.path.join(frames_dir, "%04d.png"),
         "-vf", f"scale={scale}:flags=lanczos:out_color_matrix=bt709:out_range=tv,format=yuv420p",
         "-c:v", "libx264", "-preset", "slow", "-crf", "20", "-g", str(GOP), "-keyint_min", str(GOP), "-sc_threshold", "0", "-bf", "0",
         "-movflags", "+faststart", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", out])


def probe(path):
    j = json.loads(run([FFPROBE, "-v", "error", "-select_streams", "v:0", "-count_frames", "-show_entries",
                        "stream=codec_name,profile,width,height,pix_fmt,r_frame_rate,nb_read_frames,color_space,color_range",
                        "-show_entries", "format=duration,size", "-of", "json", path]))
    pk = run([FFPROBE, "-v", "error", "-select_streams", "v:0", "-show_entries", "packet=flags", "-of", "csv=p=0", path]).split()
    keys = [i for i, f in enumerate(pk) if f.startswith("K")]
    gaps = [b - a for a, b in zip(keys, keys[1:])]
    s, f = j["streams"][0], j["format"]
    return dict(codec=s["codec_name"], profile=s.get("profile"), size=f'{s["width"]}x{s["height"]}', pix_fmt=s["pix_fmt"], fps=s["r_frame_rate"],
                frames=int(s["nb_read_frames"]), duration_s=round(float(f["duration"]), 3), bytes=int(f["size"]), color_space=s.get("color_space"),
                color_range=s.get("color_range"), max_gop=max(gaps) if gaps else None, keyframes=len(keys))


def decoded_rgb(path, frame_index):
    """Mean RGB of one decoded frame (1-based select by index), to compare with the graded source."""
    out = subprocess.run([FFMPEG, "-hide_banner", "-loglevel", "error", "-i", path, "-vf", f"select=eq(n\\,{frame_index}),scale=in_color_matrix=bt709:in_range=tv,format=rgb24",
                          "-frames:v", "1", "-f", "rawvideo", "-"], capture_output=True).stdout
    return None if not out else np.frombuffer(out, np.uint8).reshape(-1, 3).mean(0)


def main():
    homes = [opt("--home")] if opt("--home") else ["simplex", "duplex"]
    only = [sys.argv[i + 1] for i, a in enumerate(sys.argv) if a == "--seg"]
    for home in homes:
        wp = os.path.join(WEB, "public", "data", f"walk-{home}.json")
        walk = json.load(open(wp)); report = []
        for seg in walk["segments"]:
            sid = seg["id"]
            if sid in STAIRS or (only and sid not in only): continue
            fdir = os.path.join(SRC[home], sid, "frames")
            if not os.path.isdir(fdir): print("skip (no frames)", sid); continue
            n = seg["frames"]; have = len([f for f in os.listdir(fdir) if f.endswith(".png")])
            if have != n: raise SystemExit(f"{home} {sid}: {have} frames on disk, walk JSON says {n}")
            gdir = os.path.join(GRADED, home, sid)
            ga, gb = grade(home, sid, seg["from"], seg["to"], n, gdir)
            row = dict(segment=sid, frames=n, gains_start=dict(R=ga[0], B=ga[1]), gains_end=dict(R=gb[0], B=gb[1]), tiers={})
            clips = []
            for tier, scale in TIERS:
                rel = f"media/tour2/{home}/walk/{sid}_{tier}.mp4"
                encode(gdir, os.path.join(WEB, "public", rel), scale)
                pr = probe(os.path.join(WEB, "public", rel)); pr["frames_match_json"] = pr["frames"] == n
                pr["max_gop_ok"] = (pr["max_gop"] or 0) <= GOP
                row["tiers"][tier] = pr; clips.append({"tier": tier, "path": rel})
                if not pr["frames_match_json"]: print("  !! frame count", sid, tier, pr["frames"], "!=", n)
            # colour check of the first and last frame of the 1080 tier against the graded source (mean RGB difference, 0-255 scale)
            p1080 = os.path.join(WEB, "public", clips[0]["path"])
            for label, idx in (("first", 0), ("last", n - 1)):
                d = decoded_rgb(p1080, idx)
                s = np.asarray(Image.open(os.path.join(gdir, f"{idx:04d}.png")).convert("RGB")).reshape(-1, 3).mean(0)
                row[f"mean_rgb_delta_{label}"] = None if d is None else [round(float(v), 2) for v in (d - s)]
            seg["clips"] = clips; report.append(row)
            print(f"{home} {sid}: {n} frames, {', '.join(t + ' ' + str(round(r['bytes'] / 1e6, 2)) + ' MB' for t, r in row['tiers'].items())}, "
                  f"deltaRGB first {row['mean_rgb_delta_first']} last {row['mean_rgb_delta_last']}")
        if "--no-json" not in sys.argv and report:
            json.dump(walk, open(wp, "w"), indent=1)
        os.makedirs(os.path.join(GRADED, home), exist_ok=True)
        json.dump(report, open(os.path.join(GRADED, home, "encode_report.json"), "w"), indent=1)


if __name__ == "__main__":
    main()
