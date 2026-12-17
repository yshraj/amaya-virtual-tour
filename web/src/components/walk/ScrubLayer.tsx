"use client";
// P7-D4: reusable scrub layer. D5 mounts it inside its sticky stage and feeds `progress` from the scroll track.
// The component owns the <video>/<canvas> and one WalkPlayer. Callbacks are read through refs, so the player is only
// recreated when the segments, mode, tier or gop change.
import { useEffect, useRef, useState } from "react";
import { WalkPlayer } from "@/lib/walk/player";
import { probeEnv, type Probe } from "@/lib/walk/metrics";
import type { FrameMode, Degradation } from "@/lib/walk/modes";
import type { Gop, Tier, WalkSegment } from "@/lib/walk/schema";
import type { MetricsState } from "@/lib/walk/metrics";
import type { ScrubTick } from "@/lib/walk/scrub";

export interface ScrubLayerProps {
  segments: WalkSegment[];
  segmentIndex: number;
  /** Scroll progress source, 0..1 over the segment. Read every animation frame. */
  progress: () => number;
  mode: FrameMode;
  tier: Tier;
  gop: Gop;
  /** Optional node panoramas for dissolve mode (start and end of the segment). */
  dissolveFrom?: string;
  dissolveTo?: string;
  onBeat?: (index: number, label: string) => void;
  onStop?: (time: number) => void;
  onHealth?: (m: MetricsState) => void;
  onDegrade?: (d: Degradation) => void;
  onError?: (message: string) => void;
  /** Called once per attached clip when the picture is first on screen (a seek or the first frame). The host keeps its
   *  still (the panorama at the stop) until then, so the stage is never black while the clip loads (walk audit A1). */
  onFirstFrame?: () => void;
  onTick?: (t: ScrubTick, mode: FrameMode) => void;
  /** Called with the probe once it is known (the dev page shows it in the metrics overlay). */
  onProbe?: (p: Probe) => void;
  className?: string;
  /** Mounts the player; the page decides whether it should exist (e.g. not while hidden). */
  active?: boolean;
  /** Overrides probed capabilities (dev page: reduced=1, phone profile). */
  probeOverride?: Partial<Probe>;
  playerRef?: { current: WalkPlayer | null };
  /** false: the health ladder never steps the mode down (dev page ladder=0). */
  ladder?: boolean;
}

export default function ScrubLayer(props: ScrubLayerProps) {
  const { segments, segmentIndex, mode, tier, gop, active = true } = props;
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fromRef = useRef<HTMLImageElement>(null);
  const toRef = useRef<HTMLImageElement>(null);
  const cb = useRef(props);
  cb.current = props;
  const playerRef = useRef<WalkPlayer | null>(null);
  // The layer shows what the player is actually doing. A health step-down (bitmap -> native, ...) changes the layer too;
  // before P7-SF the layer followed the prop only, so a degrade left the last bitmap on screen (frozen picture).
  const [liveMode, setLiveMode] = useState<FrameMode>(mode);
  useEffect(() => { setLiveMode(mode); }, [mode, segments, tier, gop]);

  // Build the player once per (segments, mode, tier, gop). Segment changes go through setSegment below.
  useEffect(() => {
    if (!active || !videoRef.current) return;
    const probe = { ...probeEnv(), ...(cb.current.probeOverride ?? {}) };
    cb.current.onProbe?.(probe);
    const p = new WalkPlayer({
      video: videoRef.current,
      canvas: canvasRef.current,
      segments,
      segmentIndex: cb.current.segmentIndex,
      mode,
      tier,
      gop,
      probe,
      progress: () => cb.current.progress(),
      ladder: cb.current.ladder,
      onTick: (t, m) => {
        cb.current.onTick?.(t, m);
        if (m === "dissolve") {
          const toEnd = t.progress >= 0.5;
          if (fromRef.current) fromRef.current.style.opacity = toEnd ? "0" : "1";
          if (toRef.current) toRef.current.style.opacity = toEnd ? "1" : "0";
        }
      },
      onBeat: (i, l) => cb.current.onBeat?.(i, l),
      onStop: (t) => cb.current.onStop?.(t),
      onDegrade: (d) => { setLiveMode(d.to); cb.current.onDegrade?.(d); },
      onHealth: (m: MetricsState) => cb.current.onHealth?.(m),
      onError: (e) => cb.current.onError?.(e),
    });
    playerRef.current = p;
    setLiveMode(p.currentMode);
    if (props.playerRef) props.playerRef.current = p;
    return () => {
      p.dispose();
      playerRef.current = null;
      if (props.playerRef) props.playerRef.current = null;
    };
    // segments identity is the caller's responsibility (memoise it); the player is rebuilt only on these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [segments, mode, tier, gop, active, props.probeOverride?.reducedMotion, props.probeOverride?.phone]);

  // First picture: the clip's first frame or the first completed seek, whichever the browser reports first.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const fire = () => cb.current.onFirstFrame?.();
    v.addEventListener("loadeddata", fire);
    v.addEventListener("seeked", fire);
    return () => { v.removeEventListener("loadeddata", fire); v.removeEventListener("seeked", fire); };
  }, []);

  // Segment switch without rebuilding the player.
  useEffect(() => {
    playerRef.current?.setSegment(segmentIndex);
  }, [segmentIndex]);

  const isDissolve = liveMode === "dissolve";
  return (
    <div className={props.className ?? "walk-stage"} data-walk-mode={liveMode} style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }}>
      <video
        ref={videoRef}
        data-walk="video"
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", opacity: liveMode === "bitmap" ? 0 : 1 }}
        muted
        playsInline
        preload="auto"
        aria-hidden="true"
      />
      <canvas
        ref={canvasRef}
        data-walk="canvas"
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", opacity: liveMode === "bitmap" ? 1 : 0 }}
        aria-hidden="true"
      />
      {isDissolve && props.dissolveFrom ? (
        <img ref={fromRef} src={props.dissolveFrom} alt="" data-walk="dissolve-from"
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", transition: "opacity 200ms linear", opacity: 1 }} />
      ) : null}
      {isDissolve && props.dissolveTo ? (
        <img ref={toRef} src={props.dissolveTo} alt="" data-walk="dissolve-to"
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", transition: "opacity 200ms linear", opacity: 0 }} />
      ) : null}
    </div>
  );
}

