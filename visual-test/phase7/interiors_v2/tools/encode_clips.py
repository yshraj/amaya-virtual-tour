#!/usr/bin/env python3
"""Encodes the rendered clip sequences (out/clips/<id>/frames/NNNN.png) to web/public/media/tour2/duplex/clips/.

Per clip: <id>.mp4 (1920x1080, H.264 High, yuv420p, CRF 18, BT.709 matrix, primaries and transfer, +faststart, 24 fps),
<id>_m.mp4 (1280x720, CRF 20, same colour), <id>.jpg (poster: the first frame, i.e. the source node's view).
The sequence is held: 4 copies of the first frame at the start (so an autoplay start never shows a cut) and 6 copies of the
last frame at the end (the landing view stays up while the 'ended' event fires). Frames are hard-linked into a staging folder.
The colour matrix is set on the scale filter (RGB -> YUV, BT.709); tagging alone would leave swscale on BT.601.
Writes out/clips/<id>/encode.json with sizes, durations and the ffprobe colour tags.
"""
import argparse, json, os, shutil, subprocess, sys

TOOLS = os.path.dirname(os.path.abspath(__file__))
HERE = os.path.abspath(os.path.join(TOOLS, ".."))            # interiors_v2 (clip_path.py, out/)
ROOT = os.path.abspath(os.path.join(TOOLS, "..", "..", "..", ".."))
FFMPEG = "/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg"
FFPROBE = "/opt/homebrew/opt/ffmpeg-full/bin/ffprobe"
CLIPS_OUT = os.path.join(ROOT, "web", "public", "media", "tour2", "duplex", "clips")
RENDER = os.path.join(HERE, "out", "clips")
HOLD_START, HOLD_END = 4, 6
FPS = 24


def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        print(r.stderr[-2000:], file=sys.stderr)
        raise SystemExit(f"command failed: {' '.join(cmd[:4])} ...")
    return r.stdout


def stage(cid, n):
    src = os.path.join(RENDER, cid, "frames")
    st = os.path.join(RENDER, cid, "stage")
    shutil.rmtree(st, ignore_errors=True); os.makedirs(st)
    order = [0] * HOLD_START + list(range(n)) + [n - 1] * HOLD_END
    for k, i in enumerate(order):
        s = os.path.join(src, f"{i:04d}.png"); d = os.path.join(st, f"{k:05d}.png")
        try:
            os.link(s, d)
        except OSError:
            shutil.copy2(s, d)
    return st, len(order)


def probe(path):
    j = json.loads(run([FFPROBE, "-v", "error", "-select_streams", "v:0", "-count_frames", "-show_entries",
                        "stream=codec_name,profile,width,height,pix_fmt,r_frame_rate,nb_read_frames,color_space,color_transfer,color_primaries,color_range",
                        "-show_entries", "format=duration,size", "-of", "json", path]))
    s = j["streams"][0]; f = j["format"]
    return dict(codec=s.get("codec_name"), profile=s.get("profile"), w=s.get("width"), h=s.get("height"), pix_fmt=s.get("pix_fmt"),
                fps=s.get("r_frame_rate"), frames=int(s.get("nb_read_frames", 0)), duration_s=round(float(f["duration"]), 3),
                bytes=int(f["size"]), color=dict(space=s.get("color_space"), transfer=s.get("color_transfer"),
                                                 primaries=s.get("color_primaries"), range=s.get("color_range")))


def encode(cid, only=None):
    cdir = os.path.join(RENDER, cid)
    man = json.load(open(os.path.join(cdir, "manifest.json")))
    n = man["meta"]["frames"]
    have = sorted(f for f in os.listdir(os.path.join(cdir, "frames")) if f.endswith(".png") and ".part" not in f)
    if len(have) != n:
        raise SystemExit(f"{cid}: {len(have)} of {n} frames rendered; not encoding")
    st, total = stage(cid, n)
    os.makedirs(CLIPS_OUT, exist_ok=True)
    base = ["-hide_banner", "-loglevel", "error", "-y", "-framerate", str(FPS), "-i", os.path.join(st, "%05d.png")]
    # the VUI tags must be written by x264 itself (the codec flags alone leave transfer and primaries 'unknown')
    color = ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
             "-x264-params", "colorprim=bt709:transfer=bt709:colormatrix=bt709"]
    out = {}
    desk = os.path.join(CLIPS_OUT, f"{cid}.mp4")
    mob = os.path.join(CLIPS_OUT, f"{cid}_m.mp4")
    poster = os.path.join(CLIPS_OUT, f"{cid}.jpg")
    if only in (None, "desktop"):
        run([FFMPEG] + base + ["-vf", "scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p",
                               "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-profile:v", "high", "-r", str(FPS), "-an",
                               "-movflags", "+faststart"] + color + [desk])
        out["desktop"] = probe(desk)
    if only in (None, "mobile"):
        run([FFMPEG] + base + ["-vf", "scale=1280:720:flags=lanczos+accurate_rnd+full_chroma_int,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
                               "-c:v", "libx264", "-preset", "slow", "-crf", "20", "-profile:v", "high", "-r", str(FPS), "-an",
                               "-movflags", "+faststart"] + color + [mob])
        out["mobile"] = probe(mob)
    run([FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-i", os.path.join(st, "00000.png"), "-q:v", "2", poster])
    out["poster_bytes"] = os.path.getsize(poster)
    out["staged_frames"] = total
    json.dump(out, open(os.path.join(cdir, "encode.json"), "w"), indent=1)
    shutil.rmtree(st, ignore_errors=True)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("clips", nargs="*")
    ap.add_argument("--only", choices=["desktop", "mobile"])
    ap.add_argument("--render-dir", default=None, help="folder of rendered clips (default out/clips); the stair re-render uses out/clips_v4")
    a = ap.parse_args()
    global RENDER
    if a.render_dir:
        RENDER = os.path.abspath(a.render_dir)
    import clip_path as CP
    ids = a.clips or list(CP.CLIPS)
    for cid in ids:
        r = encode(cid, a.only)
        print(cid, json.dumps(r))


if __name__ == "__main__":
    sys.path.insert(0, HERE)
    main()

