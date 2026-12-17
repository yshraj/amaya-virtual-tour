#!/bin/bash
# P7 INT fix: full S3-S9_p7 segment (277 frames, 20 spp), grade, H.264 encodes, size/seek, seam checks.
# Holds GPU_LOCK for the whole chain (Blender, then ffmpeg) and PLAYWRIGHT_ACTIVE_INT during the encodes (RULES).
# Waits for any other PLAYWRIGHT_ACTIVE_* / GPU_LOCK / Blender before starting. Both locks removed on exit.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
MAIN=/Users/yashdarji/finley-re
LOCKS="$MAIN/docs/amaya-exec-p7/locks"
BLENDER=/Applications/Blender.app/Contents/MacOS/Blender
ENC="$HERE/../encode"
INT="$MAIN/work/p7-int/docs/amaya-exec-p7/INT"
MEDIA="$MAIN/web/public/media/walk_p7/pilot"
ST="$HERE/out/status_p7.txt"
SEG=${SEG:-S3-S9_p7b}
mkdir -p "$HERE/out" "$MEDIA" "$INT"
status() { echo "$(date +%H:%M:%S) $*" >> "$ST"; }
cleanup() { rm -f "$LOCKS/GPU_LOCK" "$LOCKS/PLAYWRIGHT_ACTIVE_INT"; status "locks removed (exit trap)"; }
trap cleanup EXIT
: > "$ST"
for i in $(seq 1 90); do
  if ls "$LOCKS" | grep -q '^PLAYWRIGHT_ACTIVE_' || [ -e "$LOCKS/GPU_LOCK" ] || pgrep -x Blender >/dev/null; then sleep 30; else break; fi
done
if ls "$LOCKS" | grep -q '^PLAYWRIGHT_ACTIVE_' || [ -e "$LOCKS/GPU_LOCK" ] || pgrep -x Blender >/dev/null; then status "ABORT busy"; exit 2; fi
echo "int $(date +%H:%M:%S)" > "$LOCKS/GPU_LOCK"
status "GPU_LOCK taken"
cd "$HERE"
status "blender: full $SEG at 20 spp"
"$BLENDER" -b --factory-startup --python render_walk.py -- --seg $SEG --spp 20 --thr 0.02 --exposure 0.3 --out "$HERE/out/render" > "$HERE/out/render_${SEG}.log" 2>&1
status "render exit $? frames=$(ls "$HERE/out/render/$SEG/frames" | grep -c '^[0-9]')"
status "grading"
python3 "$HERE/grade_walk.py" "$HERE/out/poses_$SEG.json" "$HERE/out/render/$SEG/frames" "$HERE/out/graded/$SEG" >> "$ST" 2>&1
echo "PLAYWRIGHT_ACTIVE_INT" > /dev/null
echo "int $(date +%H:%M:%S)" > "$LOCKS/PLAYWRIGHT_ACTIVE_INT"
status "encoding H.264 1080/720 x g12/g6"
SRC="$HERE/out/graded/$SEG"
for cfg in "1920:1080 1080" "1280:720 720"; do
  scale=${cfg% *}; tier=${cfg#* }
  for gop in 12 6; do
    ffmpeg -hide_banner -loglevel error -y -framerate 24 -i "$SRC/%04d.png" -vf "scale=$scale:flags=lanczos,format=yuv420p" \
      -c:v libx264 -preset slow -crf 20 -g $gop -keyint_min $gop -sc_threshold 0 -bf 0 -movflags +faststart \
      -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv "$MEDIA/$SEG.h264_${tier}_g${gop}.mp4" >> "$ST" 2>&1
  done
done
python3 "$ENC/size_seek.py" "$INT/size_seek_$SEG.json" "$MEDIA/$SEG".*.mp4 >> "$ST" 2>&1
status "per-frame luma (720 g12 and 1080 g12)"
python3 "$ENC/luma_check.py" "$MEDIA/$SEG.h264_720_g12.mp4" "$INT/luma_$SEG.720_g12.json" >> "$ST" 2>&1
python3 "$ENC/luma_check.py" "$MEDIA/$SEG.h264_1080_g12.mp4" "$INT/luma_$SEG.1080_g12.json" >> "$ST" 2>&1
status "seam checks (hi-res)"
python3 "$ENC/seam_check_hr.py" "$SRC/$(printf %04d 0).png" "$HERE/../interiors_v2/out/simplex_p7_S3/simplex_S3_day_p7.png" 166.6 -8 "$INT/seam_start_S3_${SEG}_hr.json" >> "$ST" 2>&1
python3 - "$HERE" "$SRC" "$INT" "$SEG" >> "$ST" 2>&1 <<'PY'
import json, subprocess, sys
here, src, intd, seg = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
poses = json.load(open(f"{here}/out/poses_{seg}.json")); last = poses[-1]
pano = "/Users/yashdarji/finley-re/visual-test/phase7/interiors_v2/out/simplex_v4/simplex_S9_day_v4.png"
subprocess.run(["python3", f"{here}/../encode/seam_check_hr.py", f"{src}/{last['i']:04d}.png", pano, str(last["lon"]), str(last["lat"]), f"{intd}/seam_end_S9_{seg}_hr.json"], check=False)
PY
status "JOB DONE"
