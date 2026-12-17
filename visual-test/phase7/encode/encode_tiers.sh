#!/bin/bash
# usage: encode_tiers.sh <frames_dir> <fps> <out_prefix>   e.g. .../frames 24 .../media/walk_p7/pilot/S3-S1
# Candidate tiers: H.264 g6 and g12 at 1080p and 720p; all-intra 720p as reference; AV1 g12 720p optional (AV1=1).
set -euo pipefail
SRC="$1"; FPS="$2"; OUT="$3"
mkdir -p "$(dirname "$OUT")"
IN="$SRC/%04d.png"
enc() { # name scale gop codec-args...
  local name="$1" scale="$2" gop="$3"; shift 3
  ffmpeg -hide_banner -loglevel error -y -framerate "$FPS" -i "$IN" -vf "scale=$scale:flags=lanczos,format=yuv420p" \
    -c:v libx264 -preset slow -crf 20 -g "$gop" -keyint_min "$gop" -sc_threshold 0 -bf 0 -movflags +faststart \
    -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv "$OUT.$name.mp4"
}
enc h264_1080_g6  1920:1080 6
enc h264_1080_g12 1920:1080 12
enc h264_720_g6   1280:720 6
enc h264_720_g12  1280:720 12
ffmpeg -hide_banner -loglevel error -y -framerate "$FPS" -i "$IN" -vf "scale=1280:720:flags=lanczos,format=yuv420p" \
  -c:v libx264 -preset slow -crf 18 -g 1 -keyint_min 1 -sc_threshold 0 -bf 0 -movflags +faststart "$OUT.intra_720.mp4"
if [ "${AV1:-0}" = "1" ]; then
  ffmpeg -hide_banner -loglevel error -y -framerate "$FPS" -i "$IN" -vf "scale=1280:720:flags=lanczos,format=yuv420p" \
    -c:v libsvtav1 -preset 8 -crf 34 -g 12 "$OUT.av1_720_g12.mp4"
fi
ls -l "$OUT".*.mp4
