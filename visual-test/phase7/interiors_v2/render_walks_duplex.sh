#!/bin/zsh
# DUPLEX walk renders (P8, updated 2026-12-02 for the 15-chapter journey). DO NOT RUN without owner approval (Night 2, see docs/amaya-p8/NIGHT2_MANIFEST.md).
# Renders the 10 duplex walks of the journey (walk-duplex.json, build_walk.py) with visual-test/phase7/walk/render_walk_duplex.py.
# EVERY frame of each walk is rendered, holds included (owner decision 2026-12-02): clip frames == pose frames (the scrub contract).
# The four stair clips (D1-D4, D4-D9, D9-D4, D4-D1) are existing media and are NOT rendered here (see the manifest, stair section).
#   Blender -b --factory-startup --python render_walk_duplex.py -- --seg SEG --size 1920x1080 --spp 20 --thr 0.02 --exposure 0.3 --out out/duplex_walk
# Gates: other Blender running -> refuse (pgrep -x Blender); validator must report "pass / 0 fail" first; GPU lock.
# Order: a one-frame benchmark on D9-D10, then the segments with the bedrooms first.
# Usage: zsh render_walks_duplex.sh [bench|all]   (default bench = benchmark only, then stop)
set -u
HERE=/Users/yashdarji/finley-re/visual-test/phase7/interiors_v2
WALK=/Users/yashdarji/finley-re/visual-test/phase7/walk
REPO=/Users/yashdarji/finley-re
BL=/Applications/Blender.app/Contents/MacOS/Blender
OUT=$WALK/out/duplex_walk
LOG=$OUT/render_walks_p8.log
STATUS=$REPO/docs/amaya-p8/interior/duplex/status_walks.txt
LOCK=$REPO/docs/amaya-exec-2026-12/GPU_LOCK
MODE=${1:-bench}
LIMIT=${LIMIT:-5400}          # watchdog per segment attempt, seconds
# the 10 duplex walks, bedrooms first (owner order 2026-12-02); D9-D10 is also the one-frame benchmark
SEGS=(D9-D10 D9-D12 D9-D13 D10-D14 D1-D8 D0-D1 D1-D2 D2-D7 D7-D5 D5-D6)
mkdir -p "$OUT" "$(dirname "$STATUS")"
say() { local m="$(date '+%Y-%m-%d %H:%M:%S') $*"; echo "$m" | tee -a "$LOG" >> "$STATUS"; echo "$m"; }
say "WALKS_DUPLEX start mode=$MODE"
# frames per walk from the pose tables (all frames, holds included); the same numbers as walk-duplex.json
for s in "${SEGS[@]}"; do [ -f "$WALK/out/duplex/poses_${s}.json" ] || { say "ABORT missing pose table for $s"; exit 7; }; done

if pgrep -x Blender > /dev/null; then say "ABORT another Blender process is running (pgrep -x Blender); not started"; exit 3; fi
gate=$(cd "$REPO" && nice -n 19 python3 "$HERE/tools/validate_duplex_paths.py" --label gate --walk "$REPO/web/public/data/walk-duplex.json" 2>&1 | grep "SUMMARY segments")
if [[ "$gate" != *"pass / 0 fail"* ]]; then say "ABORT validator gate failed: $gate"; exit 5; fi
say "gate ok: $gate"
waited=0
while ls "$REPO"/docs/amaya-exec-2026-12/PLAYWRIGHT_ACTIVE_* >/dev/null 2>&1; do
  if (( waited >= 1800 )); then say "ABORT PLAYWRIGHT_ACTIVE persisted over 30 min; not started"; exit 2; fi
  sleep 30; waited=$((waited+30))
done
free_gb=$(df -g "$REPO" | awk 'NR==2{print $4}')
if (( ${free_gb:-0} < 20 )); then say "ABORT only ${free_gb} GB free (need 20)"; exit 4; fi

printf 'WP=P8-duplex walks start=%s mode=%s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$MODE" > "$LOCK"
trap 'rm -f "$LOCK"; say "GPU_LOCK released"' EXIT
cd "$WALK" || exit 1

run_seg() {   # $1 = segment id, $2 = extra args (e.g. --bench)
  local seg="$1"; shift
  local L="$OUT/run_${seg}_$(date +%H%M%S).log"
  "$BL" -b --factory-startup --python render_walk_duplex.py -- --seg "$seg" --size 1920x1080 --spp 20 --thr 0.02 --exposure 0.3 --out out/duplex_walk "$@" > "$L" 2>&1 &
  local pid=$! t0; t0=$(date +%s)
  while kill -0 "$pid" 2>/dev/null; do
    if (( $(date +%s) - t0 >= LIMIT )); then say "WATCHDOG kill pid $pid after ${LIMIT}s ($seg, log $L)"; kill -9 "$pid" 2>/dev/null; break; fi
    sleep 10
  done
  wait "$pid" 2>/dev/null; local rc=$?
  say "seg $seg rc=$rc wall=$(( $(date +%s) - t0 ))s log=$L"
  return $rc
}
# benchmark: one middle frame of the first bedroom segment, timings go to out/duplex_walk/_bench/D9-D10/timing.jsonl
run_seg D9-D10 --bench || { say "BENCH FAILED; stop"; exit 6; }
say "bench done: read $OUT/_bench/D9-D10/timing.jsonl and multiply the frame time by the frame counts in walk-duplex.json"
[[ "$MODE" == "all" ]] || { say "WALKS_DUPLEX stop after bench (run with 'all' after the owner approves the time)"; exit 0; }
for seg in "${SEGS[@]}"; do
  run_seg "$seg" || say "seg $seg did not finish; rerun this script (finished frames are kept)"
done
say "WALKS_DUPLEX end"
