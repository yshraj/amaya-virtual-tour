/*
 * Sprint 1 (A): warm the live 3D model while the buyer reads the plan, so "Step inside" finds most of it already on the device.
 *
 * Only the two glTF files (shell and furniture, about 12.8 MB) are fetched. The light maps are left alone on purpose: KTX2Loader hands its
 * buffer to a worker and detaches it, so a cached copy could not be used twice. Files go into three's own Cache (the key GLTFLoader reads), which
 * works whatever the host's HTTP cache headers say (the local static server sends no-store for media).
 *
 * The cache is dropped as soon as the viewer has what it needs (releasePrefetch), so the walk does not hold 13 MB twice. A buyer who never
 * steps inside only pays this one download, and only on a desktop-class device where live 3D is the default walkthrough.
 */
import { LIVE3D_BASE } from "./base";

const FILES = ["simplex_v2_shell_ktx2.glb", "simplex_v2_furn_ktx2.glb"];
let started = false;
let held: Promise<unknown> | null = null;

/** Start the download once. Safe to call again; does nothing where the live walk is not the walkthrough or the connection asks for less data. */
export function prefetchLiveWalk(opts: { base?: string } = {}): void {
  if (started || typeof window === "undefined") return;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (conn?.saveData || /(^|-)2g$/.test(conn?.effectiveType ?? "")) return;
  started = true;
  const base = opts.base ?? LIVE3D_BASE;
  held = (async () => {
    const { Cache, FileLoader } = await import("three");
    Cache.enabled = true;
    // one after the other: the shell first (it is what the buyer sees first), and never two big downloads fighting the plan's own images
    for (const f of FILES) {
      await new Promise<void>((done) => {
        const l = new FileLoader();
        l.setResponseType("arraybuffer");
        l.load(`${base}${f}`, () => done(), undefined, () => done());
      });
    }
  })().catch(() => { /* an optional warm-up: the viewer loads what it needs by itself */ });
}

/** The viewer has loaded its files: drop the cached copies and let three's cache go back to off. */
export async function releasePrefetch(): Promise<void> {
  if (!held) return;
  try { await held; const { Cache } = await import("three"); Cache.clear(); Cache.enabled = false; } catch { /* nothing held */ }
  held = null; started = false;
}
