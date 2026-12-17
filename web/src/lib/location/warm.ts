/*
 * Map warm-up (P7-A1: moved here from components/location/LocationLoader so lib no longer imports components).
 * The map module itself stays a component: its loader is registered by LocationLoader.tsx (registerMapModule) when that module loads.
 * A warm-up requested before the registration is queued and fires on registration, so nothing is lost.
 */

const WORKER_FILE = "/vendor/maplibre-gl-worker-6.19.0.mjs";
let workerBlob: string | null = null;
let workerFetch: Promise<void> | null = null;

/** WP-L: fetch the map worker ahead of the map and keep it as a same-origin blob URL, so the map does not wait for it after the clip. */
function warmWorker(): void {
  if (workerFetch || typeof window === "undefined") return;
  workerFetch = fetch(WORKER_FILE)
    .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.blob(); })
    .then((b) => { workerBlob = URL.createObjectURL(new Blob([b], { type: "text/javascript" })); })
    .catch(() => { workerFetch = null; });
}

/** The worker URL to give maplibre now: the warmed blob if there is one, otherwise the file (same behaviour, one download). */
export const mapWorkerUrlNow = (): string => workerBlob ?? WORKER_FILE;

let mapLoader: (() => Promise<unknown>) | null = null;
let mapWanted = false;

/** Called once by the map component's module (LocationLoader.tsx): how to load the map module. */
export function registerMapModule(loader: () => Promise<unknown>): void {
  mapLoader = loader;
  if (mapWanted) { mapWanted = false; void loader().catch(() => {}); }
}

/** Starts loading the map module (the chunk is fetched once). Queued until the loader is registered. */
export function loadMapModule(): void {
  if (!mapLoader) { mapWanted = true; return; }
  void mapLoader().catch(() => {});
}

/** WP-L: start the map code and its worker early (deep link, or while the camera rests on a view). The map module is fetched once. */
export const warmLocationMap = () => { loadMapModule(); warmWorker(); };
