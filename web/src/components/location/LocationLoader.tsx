"use client";

import dynamic from "next/dynamic";
import { registerMapModule } from "@/lib/location/warm";

// MapLibre loads only when the buyer opens the location mode.
const LocationMap = dynamic(() => import("./LocationMap"), { ssr: false, loading: () => <div className="locmap"><div className="explore-msg">Loading the map…</div></div> });
export default LocationMap;

// P7-A1: lib loads the map module through this registration (lib must not import components).
registerMapModule(() => import("./LocationMap"));

// Re-exported from lib/location/warm (the functions moved; old import paths keep working).
export { mapWorkerUrlNow, warmLocationMap } from "@/lib/location/warm";
