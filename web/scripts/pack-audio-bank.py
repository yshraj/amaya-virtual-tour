#!/usr/bin/env python3
"""Pack a folder of staged WAV takes into the compressed banks and manifest.json the live walk reads (public/live3d/audio/). Local only, no network.
Usage: python3 scripts/pack-audio-bank.py <staging dir> <out dir>   (staging dir holds step_stone_N.wav, step_deck_N.wav, door_open_N.wav, door_close_N.wav, bed_interior.wav, bed_exterior.wav)
The takes to use are listed in PICK below: each is trimmed, faded and joined into one file per bank, with the slice offsets written to the manifest. AAC/M4A is the baseline (WebKit
decodes Opus unreliably); the loops are mono, the one-shots mono. Total size is printed against the 2 MB target and 3 MB cap."""
import json, os, subprocess, sys, tempfile, wave
src, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
GAP = 0.05
# bank -> (takes, trim seconds, fade-out seconds)
PICK = {
  "step_stone": ([1, 2, 4, 5, 6], 0.45, 0.08), "step_deck": ([2, 3, 4, 5, 6], 0.45, 0.08),
  "door_open": ([1, 2], 1.2, 0.2), "door_close": ([1, 2], 1.6, 0.3),
}
def run(*a): subprocess.run(a, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
man = {"version": 1, "banks": {}, "provenance": "generated locally with earshot make (models learned from public-domain recordings); staged, not yet owner-approved"}
total = 0
for bank, (takes, trim, fade) in PICK.items():
    tmp = tempfile.mkdtemp(); parts = []; slices = []; t = 0.0
    for n in takes:
        p = f"{tmp}/{n}.wav"
        run("ffmpeg", "-y", "-i", f"{src}/{bank}_{n}.wav", "-t", str(trim), "-af", f"afade=t=out:st={max(0, trim - fade)}:d={fade},aresample=44100", "-ac", "1", p)
        with wave.open(p) as w: d = w.getnframes() / w.getframerate()
        slices.append([round(t, 3), round(d, 3)]); parts.append(p); t += d + GAP
    lst = f"{tmp}/l.txt"; sil = f"{tmp}/sil.wav"
    run("ffmpeg", "-y", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono", "-t", str(GAP), sil)
    with open(lst, "w") as f:
        for i, p in enumerate(parts): f.write(f"file '{p}'\n" + (f"file '{sil}'\n" if i < len(parts) - 1 else ""))
    f_out = f"{out}/{bank}.m4a"; run("ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", lst, "-c:a", "aac", "-b:a", "80k", f_out)
    total += os.path.getsize(f_out); man["banks"][bank] = {"files": [f"{bank}.m4a"], "slices": slices}
for bed in ("bed_interior", "bed_exterior"):
    f_out = f"{out}/{bed}.m4a"; run("ffmpeg", "-y", "-i", f"{src}/{bed}.wav", "-ac", "1", "-c:a", "aac", "-b:a", "48k", f_out)
    total += os.path.getsize(f_out); man["banks"][bed] = {"files": [f"{bed}.m4a"], "loop": True, "gainDb": -6}
json.dump(man, open(f"{out}/manifest.json", "w"), indent=1)
print(f"packed {len(man['banks'])} banks, {total/1024:.0f} KB (target 2048 KB, cap 3072 KB)")
