#!/bin/zsh
# render_panos_simplex.sh - simplex panoramas re-render for the 2026-12-01 interior fixes (NOT RUN: prepared only).
# Mirrors docs/amaya-exec-2026-12 NIGHT_V3 (visual-test/phase7/interiors_v2/out/NIGHT_V3_SIMPLEX.sh): one headless Blender per node,
# 8192 px, 128 spp, threshold 0.01, exposure 0.3 (S5: 1.3 per the NIGHT3 ledger), 2400 s watchdog, 2 attempts, skip-if-present,
# then CPU-only grade (tools/grade_master.py, R/B to 1.20, cap 0.12) and tiling (tools/make_tiles.py) into a STAGING folder.
# It does NOT write into web/public (copy the tiles by hand after review). It does NOT run build_tour_data.py (that regenerates
# tour JSON from shell look_at values and would change approved looks; and it also rebuilds the duplex file).
# Refuses to start if any Blender process runs, or if a GPU or Playwright lock exists.
#
#   zsh render_panos_simplex.sh            # day nodes S0 S1 S2 S3 S4 S5 S6 S7 S8 S9 S10
#   EVENING=1 zsh render_panos_simplex.sh  # also the evening variants S2 S3 S4 (optional, ~27 min)
set -u
HERE=/Users/yashdarji/finley-re/visual-test/phase7/interiors_v2
REPO=/Users/yashdarji/finley-re
BL=/Applications/Blender.app/Contents/MacOS/Blender
OUT=$HERE/out/simplex_v5; OUTE=$HERE/out/simplex_eve_v5; STAGE=$HERE/out/tiles_v5
STATUS=$HERE/out/render_panos_simplex.status
LOG=$HERE/out/render_panos_simplex.log
LOCK=$REPO/docs/amaya-exec-2026-12/GPU_LOCK
SPP=128; THR=0.01; LIMIT=${LIMIT:-2400}
# Order: largest visual change first (critique 2026-12-01, so the owner can review the early ones).
#   S0  arrival moved into the private lift lobby, faces the lift door (new position and look)
#   S8  toilet 2 stop moved into the room (was facing a marble wall); toilet door widened
#   S10 bedroom 3 stop moved to a corner framing the bed (was cropped)
#   S9  bedroom 1 stop beside the window (moved earlier; TV unit moved 1.1 m)
#   S7  bedroom 2: court and toilet doors changed (toilet door now open)
#   S1..S6 furniture moves only (sofa A/B, side table, dining chairs), door leaves 90 deg
DAY_NODES=(${=NODES:-S0 S8 S10 S9 S7 S1 S2 S3 S4 S5 S6})   # NODES="S8" overrides (benchmark)
EVE_NODES=(S2 S3 S4)
mkdir -p "$OUT" "$OUTE" "$STAGE" "$HERE/out"
say() { local m="$(date '+%Y-%m-%d %H:%M:%S') $*"; echo "$m" | tee -a "$LOG"; echo "$m" >> "$STATUS"; }

# ---- gate: no other Blender, no locks
if pgrep -f "Blender.app/Contents/MacOS/Blender" > /dev/null 2>&1 || pgrep -x Blender > /dev/null 2>&1; then
  say "REFUSED: a Blender process is already running (pgrep). Nothing started."; exit 3
fi
if [ -e "$LOCK" ] || ls "$REPO/docs/amaya-exec-2026-12" 2>/dev/null | grep -q '^PLAYWRIGHT_ACTIVE_' || ls "$REPO/docs/amaya-exec-p7/locks" 2>/dev/null | grep -q '^PLAYWRIGHT_ACTIVE_\|^GPU_LOCK'; then
  say "REFUSED: GPU_LOCK or PLAYWRIGHT_ACTIVE present. Nothing started."; exit 4
fi
printf 'WP=FIX-simplex-2026-12-01 script=render_panos_simplex.sh start=%s\n' "$(date '+%Y-%m-%d %H:%M:%S')" > "$LOCK"
trap 'rm -f "$LOCK"; say "GPU_LOCK released"' EXIT
say "PANOS_START spp=$SPP thr=$THR limit=${LIMIT}s day=${DAY_NODES[*]} evening=${EVE_NODES[*]} (EVENING=${EVENING:-0})"

cd "$HERE" || exit 1
HUNG=0; RC=0
run_watched() {
  local L="$1"; shift; HUNG=0
  "$BL" -b --factory-startup --python home_simplex.py -- "$@" > "$L" 2>&1 &
  local pid=$! t0; t0=$(date +%s)
  while kill -0 "$pid" 2>/dev/null; do
    if [ $(( $(date +%s) - t0 )) -ge "$LIMIT" ]; then say "WATCHDOG kill pid $pid after ${LIMIT}s (log $L)"; kill -9 "$pid" 2>/dev/null; HUNG=1; break; fi
    sleep 10
  done
  wait "$pid" 2>/dev/null; RC=$?
}
exposure_for() { case "$1" in S5) echo 1.3;; S8) echo 0.1;; *) echo 0.3;; esac; }   # S8: marble highlights clip at 0.3 (top-left of the 2026 panorama), so 0.1 (UNVERIFIED until rendered)
stage_node() {   # $1 master png, $2 node id, $3 tag, $4 grade (1 day, 0 evening: NIGHT3 graded day nodes only)
  local master="$1" id="$2" tag="$3" dograde="${4:-1}"
  local graded="${master%.png}_g.png"
  local src="$master"
  if [ "$dograde" = "1" ]; then
    python3 tools/grade_master.py "$master" "$graded" --target-rb 1.20 >> "$LOG" 2>&1 && say "GRADE $id ok" || say "GRADE $id FAILED (tiles from the raw master)"
    [ -f "$graded" ] && src="$graded"
  fi
  python3 tools/make_tiles.py "$src" "$STAGE/$id$tag" >> "$LOG" 2>&1 && say "TILES $id -> $STAGE/$id$tag" || say "TILES $id FAILED"
}
run_job() {   # $1 id, $2 expected png, $3 exposure, $4 mode, $5 out dir, $6 tag
  local jid="$1" png="$2" expo="$3" mode="$4" odir="$5" tag="$6"
  local node="${jid%-eve}" dograde=1; [ "$mode" = "evening" ] && dograde=0
  if [ -f "$png" ] && [ -f "${png%.png}.json" ]; then say "PRESENT $jid (skipped)"; stage_node "$png" "$jid" "$tag" "$dograde"; return 0; fi
  for a in 1 2; do
    local L=$HERE/out/run_v5_${jid}_$a.log t0 t1
    t0=$(date +%s); say "START $jid attempt $a mode=$mode exposure=$expo"
    run_watched "$L" --mode "$mode" --nodes "$node" --size 8192 --spp $SPP --thr $THR --exposure $expo --out "$odir" --tag "$tag"
    t1=$(date +%s)
    grep -h "V2_RENDER\|V2_DONE\|V2_SKIP" "$L" >> "$LOG"
    if [ -f "$png" ] && grep -q "V2_DONE" "$L"; then say "OK $jid wall=$((t1-t0))s rc=$RC"; stage_node "$png" "$jid" "$tag" "$dograde"; return 0; fi
    say "FAILED $jid attempt $a rc=$RC hung=$HUNG wall=$((t1-t0))s"; sleep 5
  done
  say "GAVE_UP $jid"; return 1
}
for n in $DAY_NODES; do
  run_job "$n" "$OUT/simplex_${n}_day_v5.png" "$(exposure_for $n)" day "out/simplex_v5" "_v5"
done
if [ "${EVENING:-0}" = "1" ]; then
  for n in $EVE_NODES; do
    run_job "$n-eve" "$OUTE/simplex_${n}_evening_v5.png" 0.3 evening "out/simplex_eve_v5" "_v5"
  done
fi
say "PANOS_END (tiles are in $STAGE; copy to web/public/media/tour2/simplex/<node>/ only after review)"
