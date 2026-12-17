#!/bin/zsh
# AMAYA simplex live-3D bake pipeline, reconstructed 2026-12-10 (B3). Night-safe: every stage is resumable (skips outputs that exist unless FORCE=1), logs to $W/logs/<stage>.log,
# ONE headless Blender at a time (the script refuses to start if another Blender.app process is running), never saves blend/simplex_source.blend, never writes web/public/ unless STAGE=stage CONFIRM_PUBLIC=1.
#
# Usage:   STAGE=<stage> [RUN=test|final] [FORCE=1] tools/bake_pipeline_2026-12-10.sh
# Stages (run them in this order):
#   prep     1. bake_prep.py (BakeUV + AlbedoUV on a COPY) -> blend/baked_uv.blend ; 2. remap_bakeuv.py (final atlas layout: light x0.737, heavy furniture into the 0.43 box) -> blend/baked_uv2.blend
#   uvcheck  UV density / island size / overlap / gutter reports for the modified meshes (no render)
#   test     RUN=test  : Cycles LM 4096 atlas at 24 spp (no AO) + slab pass + marble albedo 16 spp -> denoise -> lm_process (median 3x3, gaussian 3x3, 24-step dilate, P99.9 scale) -> grade_alb
#   final    RUN=final : the shipped quality: LM 4096 @128 spp (~35 min), slab pass, ALB 4096 @64 spp (~2 min), same processing
#   export   export_glb_v1.py on baked_uv2.blend (UV0 = marble atlas / source UV, UV1 = BakeUV; heavy furniture has no UV1) -> fix_alpha.mjs -> split_glb.mjs (shell = has TEXCOORD_1, furn = the rest)
#   build    build_model.sh for shell and furn (tex policy -> optimise -> ETC1S/UASTC KTX2 -> meshopt), lightmap KTX2 (lm2_etc1s, lm2_uastc), lm2.json, shipped grade.json/env_multi.jpg/rug.json copied -> $W/$RUN/out/
#   stage    copies $W/$RUN/out/* into $STAGING (default docs/.../implementation/staging/<RUN>_bake) and writes MD5.txt; copies into web/public/live3d ONLY with CONFIRM_PUBLIC=1 (lead's decision, after review)
#
# Chain that produced the shipped v2 set (reverse engineered from the tools, BAKE_KTX2_REPORT.md, FINAL_SIMPLEX_REPORT.md and the shipped files' KTX headers):
#   lm2_etc1s.ktx2 = `ktx create --format R8G8B8_SRGB --encode basis-lz --clevel 4 --qlevel 200` (KTXwriterScParams "--clevel 4 --qlevel 200"), 4096^2, 13 mips
#   lm2_uastc.ktx2 = `ktx create --format R8G8B8_SRGB --encode uastc --uastc-quality 2 --zstd 18`, 4096^2, 13 mips
#   lm2.json       = lm_process.py output {scale (P99.9 of the valid texels), size, valid_fraction, lum_mean}; viewer lightMapIntensity = pi * scale
#   grade.json     = per-node R/B gain from make_grade.py (needs live captures vs panoramas); it is a VIEWER-side colour balance, not part of the bake: the bake keeps the shipped file unless GRADE_REMAKE=1
#   env_multi.jpg  = make_env.py (window outlook composite); unchanged by the bake: the shipped file is reused
#   shell/furn     = export -> fix_alpha -> split_glb -> build_model.sh <dir> shell | furn  (defaults furn base 1024, normal 512, orm 256; architecture normals 1024) -> renamed simplex_v2_{shell,furn}_ktx2.glb
set -e
STAGE=${STAGE:?set STAGE=prep|uvcheck|test|final|export|build|stage}
ROOT=/Users/yashdarji/finley-re
L=$ROOT/visual-test/phase8/live3d
W=${W:-$L/bake_2026-12-10}
B=/Applications/Blender.app/Contents/MacOS/Blender
IMPL=$ROOT/docs/amaya-audit-2026-12-10/implementation
RUN=${RUN:-final}; [[ $STAGE == test ]] && RUN=test; [[ $STAGE == final ]] && RUN=final
STAGING=${STAGING:-$IMPL/staging/${RUN}_bake}
SRC=$L/blend/simplex_source.blend
SRC_SHA=f32860fde8e84e66884062bed2dab67eba513b7142012e3dadaa271de82a57ab
export PATH=$L/tools/ktx-bin:$PATH
case $RUN in test) LM_SPP=${LM_SPP:-24}; ALB_SPP=${ALB_SPP:-16};; final) LM_SPP=${LM_SPP:-128}; ALB_SPP=${ALB_SPP:-64};; esac
R=$W/$RUN; mkdir -p $W/logs $W/blend $R/bake/out $R/raw $R/out
LOG=$W/logs/${STAGE}_${RUN}.log
exec > >(tee -a $LOG) 2>&1
echo "=== $(date '+%F %T') STAGE=$STAGE RUN=$RUN W=$W"
blender_free() { if pgrep -fl Blender.app >/dev/null; then echo "ABORT: another Blender process is running"; pgrep -fl Blender.app; exit 3; fi; }
bl() { blender_free; "$B" -b --factory-startup "$@"; }          # factory-startup: no MCP add-on, no user prefs
skip() { [[ -z $FORCE && -s $1 ]] && { echo "skip (exists): $1"; return 0; } || return 1; }
tm() { local t0=$SECONDS; "$@"; echo "TIME $(( SECONDS - t0 )) s :: ${*[1,4]}"; }

case $STAGE in
prep)
  [[ $(shasum -a 256 $SRC | cut -d' ' -f1) == $SRC_SHA ]] || { echo "ABORT: simplex_source.blend is not the G2 bake start state"; exit 2; }
  skip $W/blend/baked_uv.blend || { blender_free; tm "$B" -b --factory-startup $SRC --python $L/tools/bake_prep.py -- $W/blend/baked_uv.blend; }
  skip $W/blend/baked_uv2.blend || tm bl $W/blend/baked_uv.blend --python $L/tools/remap_bakeuv.py -- $W/blend/baked_uv2.blend ;;
uvcheck)
  D=${D:-$IMPL/data_b3}; mkdir -p $D
  bl $W/blend/baked_uv.blend --python $L/tools/uv_density_report.py -- $D/uv_report_b3.json 4096 "flute,tv,b1_tv,b2_tv,b3_tv,hob,oven1,oven2,bal_soffit,slab_edge,glaze_top,pocket,thr_brass,floor_thr,door_entry,door_bed2,fceil,ens3_ceiling,t2_ceiling,v_shoe,hood"
  bl $W/blend/baked_uv.blend --python $L/tools/g1_uv_dump.py -- $D/uv_dump_b3.npz
  python3 $L/tools/g1_uv_overlap.py $D/uv_dump_b3.npz $D/uv_overlap_b3.json $D/uv_overlap_b3.png 4096
  bl $W/blend/baked_uv.blend --python $L/tools/g1_dump_objects.py -- $D/objects_b3.json ;;
test|final)
  # bake_run.py runs on the REMAPPED copy; its slab pass (--only slab) lights the ceiling slab in the free band v >= 0.80 (export_glb_v1.py recreates the same slab UV deterministically)
  O=$R/bake/out
  skip $O/lm_4096_${LM_SPP}.exr   || tm bl $W/blend/baked_uv2.blend --python $L/tools/bake_run.py -- LM 4096 $LM_SPP $O
  skip $O/lm_4096_${LM_SPP}_slab.exr || tm bl $W/blend/baked_uv2.blend --python $L/tools/bake_run.py -- LM 4096 $LM_SPP $O --only slab --tag _slab
  skip $O/alb_4096_${ALB_SPP}.png || tm bl $W/blend/baked_uv2.blend --python $L/tools/bake_run.py -- ALB 4096 $ALB_SPP $O
  skip $O/lm_dn.exr      || tm bl --python $L/tools/lm_denoise.py -- $O/lm_4096_${LM_SPP}.exr $O/lm_dn.exr
  skip $O/lm_slab_dn.exr || tm bl --python $L/tools/lm_denoise.py -- $O/lm_4096_${LM_SPP}_slab.exr $O/lm_slab_dn.exr
  skip $O/lm2.png        || { tm bl --python $L/tools/lm_process.py -- $O/lm_dn.exr $O/lm2.png $O/lm_slab_dn.exr; cat $O/lm2.json; }
  # marble albedo grade: grade_alb.py reads bake/out/alb_4096_64.png (fixed name) and writes bake/out/alb_graded.png, relative to the cwd
  [[ $ALB_SPP != 64 ]] && cp $O/alb_4096_${ALB_SPP}.png $O/alb_4096_64.png
  skip $O/alb_graded.png || (cd $R && python3 $L/tools/grade_alb.py 1.8 1.12 20) ;;
export)
  # cwd must contain bake/out/alb_graded.png (export_glb_v1.py reads it relative to the cwd)
  skip $R/raw/simplex_v1_raw.glb || { cd $R && tm bl $W/blend/baked_uv2.blend --python $L/tools/export_glb_v1.py -- $R/raw; }
  skip $R/raw/fixed.glb || node $L/tools/fix_alpha.mjs $R/raw/simplex_v1_raw.glb $R/raw/fixed.glb $R/raw/export_report.json
  skip $R/raw/shell_raw.glb || node $L/tools/split_glb.mjs $R/raw/fixed.glb $R/raw/shell_raw.glb $R/raw/furn_raw.glb ;;
build)
  zsh $L/tools/build_model.sh $R/raw shell 1024 512 256 ${AN:-1024}      # AN = architecture normal cap (shipped shell had 384x512 normals; the re-downloaded 2k set gives +2 MB at 1024: AN=512 recommended)
  zsh $L/tools/build_model.sh $R/raw furn
  cp $R/raw/shell_ktx2.glb $R/out/simplex_v2_shell_ktx2.glb; cp $R/raw/furn_ktx2.glb $R/out/simplex_v2_furn_ktx2.glb
  O=$R/bake/out
  ktx create --format R8G8B8_SRGB --encode basis-lz --clevel 4 --qlevel 200 --generate-mipmap $O/lm2.png $R/out/lm2_etc1s.ktx2
  ktx create --format R8G8B8_SRGB --encode uastc --uastc-quality 2 --zstd 18 --generate-mipmap $O/lm2.png $R/out/lm2_uastc.ktx2
  cp $O/lm2.json $R/out/lm2.json
  P=$ROOT/web/public/live3d; BK=$IMPL/backup_pre_bake            # unchanged-by-the-bake files come from the verified backup, not from public
  [[ -n $GRADE_REMAKE ]] || cp $BK/grade.json $R/out/grade.json
  cp $BK/env_multi.jpg $R/out/env_multi.jpg; cp $BK/rug.json $R/out/rug.json
  ls -l $R/out ;;
stage)
  mkdir -p $STAGING; cp $R/out/* $STAGING/; (cd $STAGING && md5 -r * > MD5.txt)
  if [[ -n $CONFIRM_PUBLIC ]]; then cp $R/out/*.glb $R/out/*.ktx2 $R/out/lm2.json $R/out/grade.json $ROOT/web/public/live3d/; echo "copied to web/public/live3d (CONFIRM_PUBLIC)"; fi ;;
*) echo "unknown STAGE"; exit 1 ;;
esac
echo "=== done $(date '+%F %T') STAGE=$STAGE"
