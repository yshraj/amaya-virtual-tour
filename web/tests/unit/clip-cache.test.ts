import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// Audit 2026-12-17: the clip cache is bounded and revokes what it drops; a stale failure never removes a newer entry;
// the settled warm-up runs in rank order, one tier at a time, and stops when the buyer has moved on.
const mkResponse = () => Promise.resolve(new Response(new Blob(["x"])));
describe("clip cache", () => {
  let revoked: string[]; let n: number;
  beforeEach(() => {
    vi.resetModules(); vi.useFakeTimers(); revoked = []; n = 0;
    (URL as unknown as { createObjectURL: () => string }).createObjectURL = () => `blob:${++n}`;
    (URL as unknown as { revokeObjectURL: (u: string) => void }).revokeObjectURL = (u) => { revoked.push(u); };
    vi.stubGlobal("fetch", () => mkResponse());
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  it("keeps at most CLIP_CACHE_MAX clips once they are no longer recent, and revokes the evicted blob URLs", async () => {
    const o = await import("@/lib/hero/orbit");
    for (let i = 0; i < 20; i++) { await o.loadClip(`/c${i}.mp4`); vi.advanceTimersByTime(40_000); }
    expect(o.clipCacheSize()).toBeLessThanOrEqual(o.CLIP_CACHE_MAX);
    expect(revoked.length).toBeGreaterThanOrEqual(20 - o.CLIP_CACHE_MAX);
    expect(revoked).toContain("blob:1");      // the oldest went first
    expect(revoked).not.toContain("blob:20"); // the newest is kept
  });
  it("never revokes a clip asked for in the last 30 s (it may be playing)", async () => {
    const o = await import("@/lib/hero/orbit");
    for (let i = 0; i < 20; i++) await o.loadClip(`/c${i}.mp4`);   // all within one instant
    expect(revoked).toEqual([]);
  });
  it("a re-used clip is the last to go", async () => {
    const o = await import("@/lib/hero/orbit");
    const keep = await o.loadClip("/keep.mp4"); vi.advanceTimersByTime(40_000);
    for (let i = 0; i < 20; i++) { await o.loadClip("/keep.mp4"); await o.loadClip(`/c${i}.mp4`); vi.advanceTimersByTime(40_000); }
    expect(revoked).not.toContain(keep);
  });
  it("a failed download is dropped and retried; a late failure of an old fetch does not remove the newer entry", async () => {
    const rejects: ((e: Error) => void)[] = [];
    vi.stubGlobal("fetch", (_u: string, init?: RequestInit) => new Promise((_res, rej) => { rejects.push(rej); init?.signal?.addEventListener("abort", () => rej(new Error("aborted"))); }));
    const o = await import("@/lib/hero/orbit");
    const old = o.warmClip("/a.mp4"); old.catch(() => {});
    o.abortWarmClips();
    vi.stubGlobal("fetch", () => mkResponse());
    const fresh = o.loadClip("/a.mp4");               // refetched at once, before the old rejection has been handled
    await expect(old).rejects.toThrow();
    await expect(fresh).resolves.toMatch(/^blob:/);
    expect(await o.loadClip("/a.mp4")).toBe(await fresh);   // still cached
  });
});
describe("settled warm-up order", () => {
  beforeEach(() => { vi.resetModules(); (URL as unknown as { createObjectURL: () => string }).createObjectURL = () => "blob:x"; });
  afterEach(() => vi.unstubAllGlobals());
  const stops = [0, 1, 2, 3].map((i) => ({ id: `s${i}`, stop: i, orbitSet: "L", role: "primary" })) as never[];
  const data = { shots: [...stops, { id: "BALC", role: "secondary", orbitSet: "L", hub: 0 }, { id: "TOP", role: "secondary", orbitSet: "L", hub: 0 }] } as never;
  async function run(tier: "none" | "adjacent" | "full", stale: () => boolean = () => false) {
    const log: string[] = []; const inflight = { n: 0, max: 0 };
    vi.doMock("@/lib/data/location", () => ({ warmLocation: () => {} }));
    vi.doMock("@/lib/location/warm", () => ({ warmLocationMap: () => {}, loadMapModule: () => Promise.resolve() }));
    vi.doMock("@/lib/data/useAmaya", () => ({ loadSidecar: () => Promise.reject(new Error("n/a")) }));
    vi.doMock("@/lib/hero/assets", () => ({ maskFor: () => Promise.resolve(null) }));
    vi.stubGlobal("fetch", async (u: string) => { log.push(u.replace("/media/", "")); inflight.n++; inflight.max = Math.max(inflight.max, inflight.n); await new Promise((r) => setTimeout(r, 2)); inflight.n--; return new Response(new Blob(["x"])); });
    const { warmSettled } = await import("@/lib/hero/preload");
    await warmSettled({ data, shotObj: stops[0]!, curStop: stops[0]!, stops, tier, stale });
    return { log, inflight };
  }
  it("full: neighbours, then the Location pull-up, then the second hop, then the gallery clips, one at a time after the neighbours", async () => {
    const { log, inflight } = await run("full");
    expect(new Set(log.slice(0, 2))).toEqual(new Set(["orbit/L0_fwd.mp4", "orbit/L3_rev.mp4"]));
    expect(log.slice(2)).toEqual(["fly/L_loc0_fwd.mp4", "orbit/L1_fwd.mp4", "orbit/L2_rev.mp4", "fly/L_BALC_fwd.mp4", "fly/L_TOP_fwd.mp4"]);
    expect(inflight.max).toBe(2);   // only the two neighbours ever overlap
  });
  it("adjacent (3G or low memory): neighbours only", async () => {
    expect((await run("adjacent")).log.sort()).toEqual(["orbit/L0_fwd.mp4", "orbit/L3_rev.mp4"]);
  });
  it("none: nothing is fetched", async () => { expect((await run("none")).log).toEqual([]); });
  it("stops starting new downloads once the buyer has moved on", async () => {
    let calls = 0;
    const { log } = await run("full", () => ++calls > 2);   // the third check (before the second hop) says the buyer moved on
    expect(log).toEqual(expect.arrayContaining(["fly/L_loc0_fwd.mp4"]));
    expect(log).not.toContain("orbit/L1_fwd.mp4");
  });
});
describe("prefetchTier", () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.unstubAllGlobals());
  const tier = async (nav: object) => { vi.stubGlobal("navigator", nav); return (await import("@/lib/hero/preload")).prefetchTier(); };
  it("full on a good link, adjacent on 3G or a small-memory device, none on Save-Data and 2G", async () => {
    expect(await tier({ connection: { effectiveType: "4g" }, deviceMemory: 8 })).toBe("full");
    expect(await tier({ connection: { effectiveType: "3g" } })).toBe("adjacent");
    expect(await tier({ deviceMemory: 4 })).toBe("adjacent");
    expect(await tier({ connection: { saveData: true } })).toBe("none");
    expect(await tier({ connection: { effectiveType: "2g" } })).toBe("none");
  });
});
