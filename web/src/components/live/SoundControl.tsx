"use client";

/*
 * The Sound switch and volume for the live 3D walk (and, later, the presenter bar). Sound is OFF until this is pressed; the press is the user gesture
 * that lets the browser start audio, and nothing is fetched before it. State is in memory only (lib/live3d/audio.ts): a reload starts muted again.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { SOUND_UI } from "@/lib/live3d/soundFlag";
import { setSoundEnabled, setVolume, soundState, soundSupported, subscribeSound, type SoundState } from "@/lib/live3d/audio";

let snap: SoundState = { enabled: false, volume: 0.8, source: "none", ready: false };
const getSnap = () => { const s = soundState(); if (s.enabled !== snap.enabled || s.volume !== snap.volume || s.source !== snap.source || s.ready !== snap.ready) snap = s; return snap; };
const SERVER: SoundState = { enabled: false, volume: 0.8, source: "none", ready: false };

export default function SoundControl({ className }: { className?: string }) {
  const st = useSyncExternalStore(subscribeSound, getSnap, () => SERVER);
  const [ok, setOk] = useState(false);
  useEffect(() => setOk(soundSupported()), []);
  if (!SOUND_UI || !ok) return null;      // hidden until recordings are chosen (lib/live3d/soundFlag.ts)
  const stop = (e: React.KeyboardEvent) => e.stopPropagation();       // the slider's arrow keys must not also walk or turn the camera
  return (
    <span className={`snd${className ? ` ${className}` : ""}`} data-testid="sound-control">
      <button type="button" role="switch" aria-checked={st.enabled} onClick={() => { void setSoundEnabled(!st.enabled); }} data-testid="sound-switch">
        Sound <b aria-hidden="true">{st.enabled ? "on" : "off"}</b>
      </button>
      {st.enabled && (
        <label className="snd-vol">
          <span className="sr-only">Volume</span>
          <input type="range" min={0} max={100} step={5} value={Math.round(st.volume * 100)} onChange={(e) => setVolume(Number(e.target.value) / 100)} onKeyDown={stop} onKeyUp={stop}
            aria-label="Volume" aria-valuetext={`${Math.round(st.volume * 100)} percent`} data-testid="sound-volume" />
        </label>
      )}
    </span>
  );
}
