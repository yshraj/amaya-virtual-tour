#!/bin/bash
# Unattended interior-lane render job (Phase 7 D3, route S3-S9). Waits for PLAYWRIGHT_ACTIVE_* (max 90 min), holds GPU_LOCK,
# runs headless Blender (end-frame check, full segment at 20 spp, 128 spp A/B with denoise on and off), grades, encodes,
# writes size/seek and seam results. GPU_LOCK is removed on any exit (trap). Status: out/status.txt.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
MAIN=/Users/yashdarji/finley-re
LOCKS="$MAIN/docs/amaya-exec-p7/locks"
BLENDER=/Applications/Blender.app/Contents/MacOS/Blender
ENC="$HERE/../encode"
INT="$HERE/../../../../docs/amaya-exec-p7/INT"
MEDIA="$MAIN/web/public/media/walk_p7/pilot"
PANO_DIR="$HERE/../interiors_v2/out"
ST="$HERE/out/status.txt"
mkdir -p "$HERE/out" "$MEDIA" "$INT"
status() { echo "$(date +%H:%M:%S) $*" >> "$ST"; }
cleanup() { rm -f "$LOCKS/GPU_LOCK"; status "GPU_LOCK removed (exit trap); blender running: $(pgrep -x Blender >/dev/null && echo yes || echo no)"; }
trap cleanup EXIT
: > "$ST"
status "waiting for PLAYWRIGHT_ACTIVE_* (max 90 min)"
for i in $(seq 1 180); do
  if ls "$LOCKS" | grep -q '^PLAYWRIGHT_ACTIVE_'; then sleep 30; else break; fi
done
if ls "$LOCKS" | grep -q '^PLAYWRIGHT_ACTIVE_'; then status "ABORT: PLAYWRIGHT_ACTIVE still present after 90 min"; exit 2; fi
if pgrep -x Blender >/dev/null; then status "ABORT: a Blender process is running"; exit 3; fi
echo "int $(date +%H:%M:%S)" > "$LOCKS/GPU_LOCK"
status "GPU_LOCK taken"
cd "$HERE"
NLAST=$(python3 -c "import json;print(len(json.load(open('$HERE/out/poses_S3-S9.json')))-1)")
RB() { "$BLENDER" -b --factory-startup --python render_walk.py -- "$@"; }
# 1. end-frame check (last frame, the S9 hand-over) at 20 spp
status "blender: end-frame check"
RB --seg S3-S9 --frames $(( NLAST )):$(( NLAST + 1 )) --spp 20 --thr 0.02 --exposure 0.3 --out "$HERE/out/render" > "$HERE/out/render/check_end.log" 2>&1
status "end-frame check exit $? ($(grep -c WALK_FRAME "$HERE/out/render/check_end.log") frame)"
# 2. full segment at 20 spp (resumable)
status "blender: full segment S3-S9 at 20 spp"
RB --seg S3-S9 --spp 20 --thr 0.02 --exposure 0.3 --out "$HERE/out/render" > "$HERE/out/render/S3-S9_full.log" 2>&1
status "full segment exit $? frames=$(ls "$HERE/out/render/S3-S9/frames" | grep -c '^[0-9]')"
# 3. 128 spp A/B at mid frame: denoise on and off, timed
status "blender: 128 spp A/B mid frame (denoise on)"
RB --seg S3-S9 --bench --spp 128 --thr 0.01 --exposure 0.3 --out "$HERE/out/render_ab128_on" > "$HERE/out/render/ab128_on.log" 2>&1
status "A/B on exit $?"
status "blender: 128 spp A/B mid frame (denoise off)"
RB --seg S3-S9 --bench --spp 128 --thr 0.01 --exposure 0.3 --no-denoise --out "$HERE/out/render_ab128_off" > "$HERE/out/render/ab128_off.log" 2>&1
status "A/B off exit $?"
# 4. grade (S9 R/B ramp), encode on REAL graded frames
status "grading frames"
python3 "$HERE/grade_walk.py" "$HERE/out/poses_S3-S9.json" "$HERE/out/render/S3-S9/frames" "$HERE/out/graded/S3-S9" >> "$ST" 2>&1
status "encoding tiers"
AV1=1 bash "$ENC/encode_tiers.sh" "$HERE/out/graded/S3-S9" 24 "$MEDIA/S3-S9" >> "$ST" 2>&1
python3 "$ENC/size_seek.py" "$INT/size_seek_S3-S9.json" "$MEDIA"/S3-S9.*.mp4 >> "$ST" 2>&1
# 5. seam checks: S3 start vs the S3 v2 panorama (raw, no grade); S9 end vs the S9 v4 panorama (graded), both at the frame heading
python3 - "$HERE" "$PANO_DIR" "$INT" >> "$ST" 2>&1 <<'PY'
import json, subprocess, sys
here, pano_dir, intd = sys.argv[1], sys.argv[2], sys.argv[3]
poses = json.load(open(f"{here}/out/poses_S3-S9.json"))
first, last = poses[0], poses[-1]
f0 = f"{here}/out/graded/S3-S9/0000.png"; fN = f"{here}/out/graded/S3-S9/{last['i']:04d}.png"
subprocess.run(["python3", f"{here}/../encode/seam_check.py", f0, f"{pano_dir}/simplex_v2/simplex_S3_day_v2.png",
                str(first["lon"]), str(first["lat"]), f"{intd}/seam_start_S3.json"], check=False)
subprocess.run(["python3", f"{here}/../encode/seam_check.py", fN, f"{pano_dir}/simplex_v4/simplex_S9_day_v4.png",
                str(last["lon"]), str(last["lat"]), f"{intd}/seam_end_S9.json"], check=False)
PY
status "seam checks done"
status "JOB DONE"
