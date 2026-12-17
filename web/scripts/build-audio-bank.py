#!/usr/bin/env python3
"""Build the recorded sound banks and manifest.json the live walk reads (web/public/live3d/audio/) from the CC0 candidates in research/audio-candidates/2026-12-10/.
Local only: ffmpeg + numpy, no network. Usage: python3 web/scripts/build-audio-bank.py   (run from the repo root; it overwrites web/public/live3d/audio/).
Each source is decoded from the HQ-preview MP3 already on disk, cut at the times below (found with earshot find + an onset detector), faded, peak-normalised, joined into one
AAC/M4A per bank (mono) with the slice offsets in the manifest. The picks, licences and attribution are repeated in CREDITS.txt written beside the banks."""
import json, os, subprocess, sys, tempfile, wave
import numpy as np
ROOT = os.getcwd(); R = f"{ROOT}/research/audio-candidates/2026-12-10"; OUT = f"{ROOT}/web/public/live3d/audio"
SR = 44100; GAP = 0.06
os.makedirs(OUT, exist_ok=True)
def run(*a): subprocess.run(a, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
def load(rel, sr=SR):
    t = tempfile.mktemp(suffix=".wav"); run("ffmpeg", "-y", "-i", f"{R}/{rel}", "-ac", "1", "-ar", str(sr), "-c:a", "pcm_s16le", t)
    w = wave.open(t); a = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768; os.remove(t); return a
def peak_norm(a, db): p = np.max(np.abs(a)) or 1.0; return a * (10 ** (db / 20) / p)
def rms_norm(a, db): r = np.sqrt(np.mean(a * a)) or 1.0; return a * (10 ** (db / 20) / r)
def cut(a, t0, t1, fin=0.004, fout=0.09):
    s = a[int(t0 * SR):int(t1 * SR)].copy(); n = len(s)
    fi, fo = min(n // 4, int(fin * SR)), min(n // 2, int(fout * SR))
    if fi: s[:fi] *= np.linspace(0, 1, fi)
    if fo: s[-fo:] *= np.linspace(1, 0, fo) ** 1.5
    return s
def encode(samples, path, kbps):
    t = tempfile.mktemp(suffix=".wav"); x = (np.clip(samples, -1, 1) * 32767).astype(np.int16)
    with wave.open(t, "wb") as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(x.tobytes())
    run("ffmpeg", "-y", "-i", t, "-c:a", "aac", "-b:a", f"{kbps}k", path); os.remove(t); return os.path.getsize(path)
man = {"version": 1, "banks": {}, "provenance": "recorded: CC0 Freesound previews chosen from research/audio-candidates/2026-12-10 (see CREDITS.txt); no generated audio"}
total = 0
def bank(name, src, cuts, peak_db, gain_db, fout=0.09, kbps=64):
    global total
    a = load(src); parts, slices, t = [], [], 0.0
    for t0, t1 in cuts:
        s = peak_norm(cut(a, t0, t1, fout=fout), peak_db); parts.append(s); slices.append([round(t, 3), round(len(s) / SR, 3)]); t += len(s) / SR + GAP; parts.append(np.zeros(int(GAP * SR), np.float32))
    n = encode(np.concatenate(parts[:-1]), f"{OUT}/{name}.m4a", kbps); total += n
    man["banks"][name] = {"files": [f"{name}.m4a"], "slices": slices, "gainDb": gain_db}; print(f"{name}: {len(cuts)} takes, {n/1024:.0f} KB")
def steps(ts, len_=0.46): return [(max(0, t - 0.012), t + len_) for t in ts]
bank("step_stone", "footsteps/260120_1480854-hq.mp3", steps([0.21, 0.84, 1.46, 2.09, 2.72, 3.39, 4.05, 5.46, 6.11, 6.83]), -6, 0)
bank("step_deck", "footsteps/170506_1480854-hq.mp3", steps([1.0, 1.66, 2.34, 2.96, 3.64, 4.94, 5.58, 6.25, 7.53, 8.15], 0.4), -6, 0)
bank("step_rug", "carpet/260116_1480854-hq.mp3", steps([0.8, 1.45, 3.98, 4.58, 5.25, 5.88, 6.52, 7.13, 7.74], 0.5), -6, -3)
bank("door_open", "doors/608372_2626411-hq.mp3", [(1.50, 3.09), (8.48, 9.74), (14.20, 15.30)], -6, -2, fout=0.25)
bank("door_close", "doors/608372_2626411-hq.mp3", [(5.14, 5.9), (11.84, 12.9)], -6, -2, fout=0.3)
def loop(src, t0, t1, rms_db, name, gain_db, xf=3.0, kbps=48):
    global total
    a = load(src)[int(t0 * SR):int(t1 * SR)]; k = int(xf * SR); head, tail = a[:k].copy(), a[-k:].copy(); w = np.linspace(0, 1, k)
    body = a[k:-k].copy(); mixed = tail * np.cos(w * np.pi / 2) + head * np.sin(w * np.pi / 2)    # the end fades into the start: seamless loop
    out = rms_norm(np.concatenate([mixed, body]), rms_db); out = np.clip(out, -0.95, 0.95)
    n = encode(out, f"{OUT}/{name}.m4a", kbps); total += n
    man["banks"][name] = {"files": [f"{name}.m4a"], "loop": True, "gainDb": gain_db}; print(f"{name}: {len(out)/SR:.1f} s loop, {n/1024:.0f} KB")
# no interior room-tone bed: a constant hum under every room was the one thing owners heard as "a stove on" (pass 6); rooms are silent apart from footsteps and doors
loop("city-balcony/369417_3815968-hq.mp3", 15, 45, -29, "bed_exterior", 0)
json.dump(man, open(f"{OUT}/manifest.json", "w"), indent=1)
open(f"{OUT}/CREDITS.txt", "w").write("""Sound recordings used in the live walk. All are Creative Commons 0 (public domain dedication); no attribution is required, listed here as the record of source.
Sources seen on freesound.org on 2026-12-10 (licence text 'Creative Commons 0'); the HQ preview MP3 of each was used, cut and normalised.
step_stone   : 260120 'Footsteps, Tile, Slippers, Slow Pace' by SpliceSound  https://freesound.org/s/260120/
step_deck    : 170506 'Footsteps, Tile, Male Sneakers, Slow Pace' by SpliceSound  https://freesound.org/s/170506/
step_rug     : 260116 'Footsteps, Rug, Slippers, Slow Pace' by SpliceSound  https://freesound.org/s/260116/
door_open/close : 608372 'Interior Door Opening Closing' by Breezy2000uk  https://freesound.org/s/608372/
bed_exterior : 369417 'cidade_do_17' (distant city) by _vk, heard only on the balcony  https://freesound.org/s/369417/
""")
print(f"total {total/1024:.0f} KB (target 2048, cap 3072)")
