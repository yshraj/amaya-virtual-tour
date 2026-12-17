#!/bin/zsh
# R-1 (2026-12-08, owner-approved): re-render the three duplex walks whose end looked at the back of the headboard wall.
#   D9-D10 (Bedroom 2), D1-D8 (Bedroom 1), D10-D14 (starts from the D10 look). Same Blender command and settings as render_walks_duplex.sh,
#   but frames go to out/duplex_walk_r1 so the earlier renders in out/duplex_walk stay untouched. Resumable (existing frames are kept).
# Usage: zsh render_walks_duplex_r1.sh [SEG ...]     default: D9-D10 D1-D8 D10-D14
set -u
HERE=/Users/yashdarji/finley-re/visual-test/phase7/interiors_v2
WALK=/Users/yashdarji/finley-re/visual-test/phase7/walk
REPO=/Users/yashdarji/finley-re
BL=/Applications/Blender.app/Contents/MacOS/Blender
OUT=$WALK/out/duplex_walk_r1
LOG=$OUT/render_r1.log
LOCK=$REPO/docs/amaya-exec-2026-12/GPU_LOCK
LIMIT=${LIMIT:-5400}
(( $# )) || set -- D9-D10 D1-D8 D10-D14
mkdir -p "$OUT"
say() { local m="$(date '+%Y-%m-%d %H:%M:%S') $*"; echo "$m" | tee -a "$LOG"; }
if pgrep -x Blender >/dev/null; then say "ABORT another Blender process is running"; exit 3; fi
if ls "$REPO"/docs/amaya-exec-2026-12/PLAYWRIGHT_ACTIVE_* >/dev/null 2>&1; then say "ABORT PLAYWRIGHT_ACTIVE present"; exit 2; fi
printf 'WP=R1 walks start=%s\n' "$(date '+%F %T')" > "$LOCK"
trap 'rm -f "$LOCK"; say "GPU_LOCK released"' EXIT
cd "$WALK" || exit 1
for s in "$@"; do
  n=$(python3 -c "import json;print(len(json.load(open('out/duplex/poses_$s.json'))))")
  for a in 1 2 3; do
    have=$(ls "$OUT/$s/frames" 2>/dev/null | grep -vc part)
    (( have >= n )) && break
    say "START $s attempt $a ($have/$n frames present)"
    t0=$(date +%s)
    "$BL" -b --factory-startup --python render_walk_duplex.py -- --seg "$s" --size 1920x1080 --spp 20 --thr 0.02 --exposure 0.3 --out out/duplex_walk_r1 > "$OUT/run_${s}_$a.log" 2>&1 &
    pid=$!
    while kill -0 $pid 2>/dev/null; do
      if (( $(date +%s) - t0 >= LIMIT )); then say "WATCHDOG kill $s"; kill -9 $pid 2>/dev/null; break; fi
      sleep 10
    done
    wait $pid 2>/dev/null
    say "END $s attempt $a wall=$(( $(date +%s) - t0 ))s"
  done
  have=$(ls "$OUT/$s/frames" 2>/dev/null | grep -vc part)
  (( have >= n )) && say "OK $s $have/$n" || say "GAVE_UP $s $have/$n"
done
say "R1_WALKS end"
