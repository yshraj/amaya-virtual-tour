"use client";
// P8-J2: loads the journey of a home (public/data/walk-<home>.json) with the tour's node ids and stair clips. `none` when the file has
// no journey (the pilot route is shown instead, as before); `error` is logged (walk.journey-error) and is also the pilot fallback.
import { useEffect, useState } from "react";
import { parseWalkJourney, stairClipsOf, type LoadedJourney, type RawWalkFile } from "@/lib/walk/journey";
import { dbgEvent } from "@/lib/debug/transitions";
import type { Tour } from "@/lib/tour2/model";
import { roomName } from "@/lib/tour2/names";

export type JourneyState = { status: "loading" } | { status: "none" } | { status: "error" } | { status: "ready"; loaded: LoadedJourney };

export function useWalkJourney(home: "simplex" | "duplex", tour: Tour | null): JourneyState {
  const [state, setState] = useState<JourneyState>({ status: "loading" });
  useEffect(() => {
    if (!tour) { setState({ status: "loading" }); return; }
    let live = true;
    void (async () => {
      try {
        const r = await fetch(`/data/walk-${home}.json`);
        if (!r.ok) { if (live) setState({ status: "none" }); return; }
        const raw = (await r.json()) as RawWalkFile;
        if (!raw || raw.journey === undefined) { if (live) setState({ status: "none" }); return; }
        // the buyer name of each node's room: the title on screen (a stop) and the destination of a walk
        const nodeNames = Object.fromEntries(tour.nodes.map((n) => [n.id, roomName(tour, n.room)]));
        const loaded = parseWalkJourney(raw, { nodes: new Set(tour.nodes.map((n) => n.id)), stairClips: stairClipsOf(tour.nodes), nodeNames });
        dbgEvent("walk.journey-ready", { journey: loaded.id, chapters: loaded.chapters.length, spans: loaded.spans.length, seconds: Math.round(loaded.seconds) });
        if (live) setState({ status: "ready", loaded });
      } catch (e) {
        dbgEvent("walk.journey-error", { home, error: e instanceof Error ? e.message : String(e), stack: e instanceof Error ? (e.stack ?? "").split("\n").slice(0, 4).join(" | ") : "" });
        if (live) setState({ status: "error" });
      }
    })();
    return () => { live = false; };
  }, [home, tour]);
  return state;
}
