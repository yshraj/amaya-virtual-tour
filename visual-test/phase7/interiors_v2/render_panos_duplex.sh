#!/bin/zsh
# DUPLEX panorama re-render (P8, 2026-12-01). DO NOT RUN without owner approval (see docs/amaya-p8/interior/duplex/render_plan_duplex.md).
# Mirrors out/NIGHT_V3_DUPLEX.sh: same Blender command, spp 128, thr 0.01, exposure 0.3, 8192 width, per-node process, watchdog, GPU lock.
# Usage:  zsh render_panos_duplex.sh [NODE ...]
#   no NODE  -> the P8 re-render set (14, critique C1-C3 added D0 D8): D9 (puja partition notch), D10 D12 D13 (moved vantages), D14 (chairs, slider),
#               D11 (sees the partition), D1 D2 D5 D7 (look), D3 D6 (sofa_L):
#               D10 D14 (chairs, slider), D2 D3 D7 D1 D5 D6 (sofa_L). Nodes move: none. Order = list order.
#   NODE ... -> renders those nodes only.
# Refuses to start if any other Blender process runs (pgrep -x Blender), or if a PLAYWRIGHT_ACTIVE marker is present (waits 30 min).
set -u
HERE=/Users/yashdarji/finley-re/visual-test/phase7/interiors_v2
REPO=/Users/yashdarji/finley-re
BL=/Applications/Blender.app/Contents/MacOS/Blender
OUT=$HERE/out/duplex_p8
LOG=$OUT/render_panos_p8.log
STATUS=$REPO/docs/amaya-p8/interior/duplex/status_panos.txt
LOCK=$REPO/docs/amaya-exec-2026-12/GPU_LOCK
SPP=128; THR=0.01; EXPO=0.3
LIMIT=${LIMIT:-2400}          # watchdog per attempt, seconds
TAG=_p8
mkdir -p "$OUT" "$(dirname "$STATUS")"
say() { local m="$(date '+%Y-%m-%d %H:%M:%S') $*"; echo "$m" | tee -a "$LOG" >> "$STATUS"; echo "$m"; }
say "PANOS_DUPLEX start"

if (( $# == 0 )); then set -- D9 D8 D0 D10 D12 D13 D14 D11 D2 D7 D1 D5 D6 D3 D4; say "default P8 set: $*"; fi

if pgrep -x Blender > /dev/null; then say "ABORT another Blender process is running (pgrep -x Blender); not started"; exit 3; fi
waited=0
while ls "$REPO"/docs/amaya-exec-2026-12/PLAYWRIGHT_ACTIVE_* >/dev/null 2>&1; do
  if (( waited >= 1800 )); then say "ABORT PLAYWRIGHT_ACTIVE persisted over 30 min; not started"; exit 2; fi
  sleep 30; waited=$((waited+30))
done
free_gb=$(df -g "$REPO" | awk 'NR==2{print $4}')
if (( ${free_gb:-0} < 20 )); then say "ABORT only ${free_gb} GB free (need 20)"; exit 4; fi

printf 'WP=P8-duplex panos start=%s\n' "$(date '+%Y-%m-%d %H:%M:%S')" > "$LOCK"
trap 'rm -f "$LOCK"; say "GPU_LOCK released"' EXIT
cd "$HERE" || exit 1

run_watched() {   # $1 = log file, rest = home_duplex.py arguments
  local L="$1"; shift
  HUNG=0
  "$BL" -b --factory-startup --python home_duplex.py -- "$@" > "$L" 2>&1 &
  local pid=$! t0; t0=$(date +%s)
  while kill -0 "$pid" 2>/dev/null; do
    if (( $(date +%s) - t0 >= LIMIT )); then say "WATCHDOG kill pid $pid after ${LIMIT}s (log $L)"; kill -9 "$pid" 2>/dev/null; HUNG=1; break; fi
    sleep 10
  done
  wait "$pid" 2>/dev/null; RC=$?
}
for n in "$@"; do
  stem="duplex_${n}_day${TAG}"
  if [[ -f "$OUT/$stem.png" && -f "$OUT/$stem.json" ]]; then say "PRESENT $n (skipped)"; continue; fi
  ok=0
  for a in 1 2; do
    t0=$(date +%s); say "START $n attempt $a"
    run_watched "$OUT/run_${n}_$a.log" --nodes "$n" --size 8192 --spp $SPP --thr $THR --exposure $EXPO --out out/duplex_p8 --tag $TAG
    t1=$(date +%s)
    grep -h "V2_RENDER\|V2_DONE\|V2_SKIP" "$OUT/run_${n}_$a.log" >> "$LOG"
    if [[ -f "$OUT/$stem.png" ]] && grep -q "V2_DONE" "$OUT/run_${n}_$a.log"; then say "OK $n wall=$((t1-t0))s"; ok=1; break; fi
    say "FAILED $n attempt $a rc=$RC hung=$HUNG wall=$((t1-t0))s"; sleep 5
  done
  (( ok == 1 )) || say "GAVE_UP $n (no output; the tour keeps its previous panorama; flag to owner)"
done
say "NEXT (manual, writes web media; not run by this script): python3 tools/build_tour_data.py duplex --masters out/duplex_p8 --tag _p8"
say "PANOS_DUPLEX end"
