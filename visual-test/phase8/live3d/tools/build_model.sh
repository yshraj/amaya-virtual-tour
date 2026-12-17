#!/bin/zsh
# Build one model part (shell or furn) from its raw split: texture policy -> optimise (no compression) -> KTX2 -> meshopt. Usage: build_model.sh DIR NAME [FB FN FO]
set -e
D=$1; N=$2; FB=${3:-1024}; FN=${4:-512}; FO=${5:-256}; AN=${6:-1024}
HERE=/Users/yashdarji/finley-re/visual-test/phase8/live3d; G=$HERE/../../../web/node_modules/.bin/gltf-transform; export PATH=$HERE/tools/ktx-bin:$PATH
cd $D
node $HERE/tools/tex_policy.mjs ${N}_raw.glb ${N}_pol.glb $FB $FN $FO $AN > ${N}_policy.log
$G optimize ${N}_pol.glb ${N}_o1.glb --compress quantize --texture-compress auto --texture-size 4096 --simplify false --instance false --join true --palette false --prune-attributes false > ${N}_o1.log 2>&1
cp ${N}_o1.glb ${N}_webp_in.glb
# KTX2: marble atlas gets the better ETC1S quality, other colour maps standard
$G etc1s ${N}_o1.glb ${N}_k1.glb --pattern "alb_*" --quality 200 --compression 2 --jobs 8 >> ${N}_o1.log 2>&1 || true
$G etc1s ${N}_k1.glb ${N}_k2.glb --slots "{baseColorTexture,emissiveTexture}" --quality 128 --jobs 8 >> ${N}_o1.log 2>&1
if [ $N = shell ]; then $G uastc ${N}_k2.glb ${N}_k2b.glb --slots "normalTexture" --level 2 --rdo --jobs 8 >> ${N}_o1.log 2>&1; $G etc1s ${N}_k2b.glb ${N}_k3.glb --slots "{metallicRoughnessTexture,occlusionTexture}" --quality 140 --jobs 8 >> ${N}_o1.log 2>&1
else $G etc1s ${N}_k2.glb ${N}_k3.glb --slots "{normalTexture,metallicRoughnessTexture,occlusionTexture}" --quality 140 --jobs 8 >> ${N}_o1.log 2>&1; fi
$G meshopt ${N}_k3.glb ${N}_ktx2.glb --level high >> ${N}_o1.log 2>&1
# WebP variant for comparison (same policy)
$G webp ${N}_o1.glb ${N}_w1.glb --quality 85 >> ${N}_o1.log 2>&1
$G meshopt ${N}_w1.glb ${N}_webp.glb --level high >> ${N}_o1.log 2>&1
ls -la ${N}_ktx2.glb ${N}_webp.glb | awk '{print $5, $9}'
