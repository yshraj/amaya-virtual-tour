#!/bin/zsh
# render_walks_simplex.sh - simplex journey clips (2026-12-01, journey v3; NOT RUN: prepared only).
# Renders ONLY the eight forward walks the journey uses (build_walk.py; frames = the pose table, holds included). Panoramas first (render_panos_simplex.sh),
# then one bench frame (render_walk.py --bench, timing and look check) before the full clips.
# Mirrors run_p7_full.sh (P7 pilot chain): render_walk.py at 1920x1080, 20 spp, threshold 0.02, exposure 0.3; grade_walk.py;
# H.264 1080/720 x GOP 12/6 with the same ffmpeg flags; size/seek and luma checks. Output goes to a STAGING folder only
# (walk/out/media_simplex_v5); nothing is written into web/public. walk-simplex.json is NOT changed by this script.
# Time: 9.1 s per 1080p frame at 20 spp (P7 log: 256 frames in 39 min). Total for the default set: see render_plan_simplex.md.
# Refuses to start if any Blender process runs, or if a GPU or Playwright lock exists. Writes a status file.
#
#   zsh render_walks_simplex.sh                       # default priority set
#   SEGMENTS="S0-S7 S4-S10" zsh render_walks_simplex.sh   # a subset, in the order given
set -u
HERE=/Users/yashdarji/finley-re/visual-test/phase7/walk
MAIN=/Users/yashdarji/finley-re
SRCDIR=$HERE/simplex_v2
LOCKS1=$MAIN/docs/amaya-exec-p7/locks
LOCK=$MAIN/docs/amaya-exec-2026-12/GPU_LOCK
BLENDER=/Applications/Blender.app/Contents/MacOS/Blender
ENC=$HERE/../encode
STAGE=$HERE/out/media_simplex_v5
ST=$HERE/out/render_walks_simplex.status
LOG=$HERE/out/render_walks_simplex.log
mkdir -p "$HERE/out" "$STAGE"
say() { local m="$(date '+%Y-%m-%d %H:%M:%S') $*"; echo "$m" | tee -a "$LOG"; echo "$m" >> "$ST"; }
DEFAULT=("S0-S1" "S4-S10" "S1-S9" "S0-S7" "S7-S8" "S1-S3" "S3-S4" "S4-S5")   # 2026-12-02 journey (build_walk.py): 8 walks; S3-S6 is not played (balcony is reached by dissolve)
if [ -n "${SEGMENTS:-}" ]; then SEGS=(${=SEGMENTS}); else SEGS=("${DEFAULT[@]}"); fi
# frames per segment from the pose files (the time estimate is frames x 9.1 s)
TOTAL=0
for s in "${SEGS[@]}"; do
  f=$SRCDIR/poses_${s}.json
  [ -f "$f" ] || { say "REFUSED: missing $f"; exit 5; }
  n=$(python3 -c "import json,sys; print(len(json.load(open(sys.argv[1]))['frames']))" "$f")
  TOTAL=$((TOTAL + n))
done
say "WALKS plan: ${SEGS[*]} frames=$TOTAL est_render=$(( TOTAL * 91 / 10 / 60 )) min at 1080p 20 spp (journey total 1579 frames = about 4.0 h)"

# ---- gate
if pgrep -f "Blender.app/Contents/MacOS/Blender" > /dev/null 2>&1 || pgrep -x Blender > /dev/null 2>&1; then
  say "REFUSED: a Blender process is already running (pgrep). Nothing started."; exit 3
fi
if [ -e "$LOCK" ] || [ -e "$LOCKS1/GPU_LOCK" ] || ls "$LOCKS1" 2>/dev/null | grep -q '^PLAYWRIGHT_ACTIVE_' || ls "$MAIN/docs/amaya-exec-2026-12" 2>/dev/null | grep -q '^PLAYWRIGHT_ACTIVE_'; then
  say "REFUSED: GPU_LOCK or PLAYWRIGHT_ACTIVE present. Nothing started."; exit 4
fi
printf 'WP=FIX-simplex-walks-2026-12-01 script=render_walks_simplex.sh start=%s\n' "$(date '+%Y-%m-%d %H:%M:%S')" > "$LOCK"
trap 'rm -f "$LOCK"; say "GPU_LOCK released"' EXIT
cd "$HERE" || exit 1
# bench frame first: one frame of the first clip (S0-S1, the arrival), timed, so a wrong setting is caught before 4 h of renders
FIRST="${SEGS[1]}"
cp "$SRCDIR/poses_${FIRST}.json" "$HERE/out/poses_${FIRST}.json"
say "BENCH $FIRST one frame"
"$BLENDER" -b --factory-startup --python render_walk.py -- --seg "$FIRST" --bench --spp 20 --thr 0.02 --exposure 0.3 --out "$HERE/out/render_simplex_bench" > "$HERE/out/render_simplex_bench.log" 2>&1
say "BENCH rc=$? (see out/render_simplex_bench.log for the per-frame time)"
for SEG in "${SEGS[@]}"; do
  n=$(python3 -c "import json,sys; print(len(json.load(open(sys.argv[1]))['frames']))" "$SRCDIR/poses_${SEG}.json")
  cp "$SRCDIR/poses_${SEG}.json" "$HERE/out/poses_${SEG}.json"          # render_walk.py reads out/poses_<seg>.json
  say "BLENDER $SEG frames=$n start"
  t0=$(date +%s)
  "$BLENDER" -b --factory-startup --python render_walk.py -- --seg "$SEG" --size 1920x1080 --spp 20 --thr 0.02 --exposure 0.3 --out "$HERE/out/render_simplex_v5" > "$HERE/out/render_simplex_v5_${SEG}.log" 2>&1
  rc=$?
  got=$(ls "$HERE/out/render_simplex_v5/$SEG/frames" 2>/dev/null | grep -c '^[0-9]')
  say "BLENDER $SEG rc=$rc frames=$got/$n wall=$(( $(date +%s) - t0 ))s"
  [ "$got" -eq "$n" ] || { say "INCOMPLETE $SEG: rerun the same command (render_walk.py is resumable)"; continue; }
  say "GRADE $SEG"
  python3 grade_walk.py "$HERE/out/poses_${SEG}.json" "$HERE/out/render_simplex_v5/$SEG/frames" "$HERE/out/graded_simplex_v5/$SEG" >> "$ST" 2>&1
  say "ENCODE $SEG (staging)"
  mkdir -p "$STAGE/$SEG"
  for cfg in "1920:1080 1080" "1280:720 720"; do
    scale=${cfg% *}; tier=${cfg#* }
    for gop in 12 6; do
      ffmpeg -hide_banner -loglevel error -y -framerate 24 -i "$HERE/out/graded_simplex_v5/$SEG/%04d.png" -vf "scale=$scale:flags=lanczos,format=yuv420p" \
        -c:v libx264 -preset slow -crf 20 -g $gop -keyint_min $gop -sc_threshold 0 -bf 0 -movflags +faststart \
        -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv "$STAGE/$SEG/$SEG.h264_${tier}_g${gop}.mp4" >> "$ST" 2>&1
    done
  done
  if [ -f "$ENC/size_seek.py" ]; then python3 "$ENC/size_seek.py" "$STAGE/$SEG/size_seek.json" "$STAGE/$SEG"/*.mp4 >> "$ST" 2>&1; fi
  if [ -f "$ENC/luma_check.py" ]; then python3 "$ENC/luma_check.py" "$STAGE/$SEG/$SEG.h264_1080_g12.mp4" "$STAGE/$SEG/luma_1080_g12.json" >> "$ST" 2>&1; fi
  say "DONE $SEG (staging $STAGE/$SEG; the web clip and walk-simplex.json are untouched)"
done
say "WALKS_END"
