import { describe, expect, it, vi, beforeEach } from "vitest";

// 2026-12-11: warm-only clip fetches can be cancelled when the live walk opens; a clip somebody needs is never cancelled.
describe("warm clip fetches", () => {
  beforeEach(() => { vi.resetModules(); (URL as unknown as { createObjectURL: () => string }).createObjectURL = () => "blob:x"; });
  const pending = () => {
    const signals: Record<string, AbortSignal | undefined> = {};
    vi.stubGlobal("fetch", (u: string, init?: RequestInit) => { signals[u] = init?.signal ?? undefined; return new Promise((_res, rej) => init?.signal?.addEventListener("abort", () => rej(new Error("aborted")))); });
    return signals;
  };
  it("aborts a warm fetch and lets the next call fetch again", async () => {
    const sig = pending();
    const o = await import("@/lib/hero/orbit");
    const p = o.warmClip("/a.mp4"); p.catch(() => {});
    expect(sig["/a.mp4"]?.aborted).toBe(false);
    o.abortWarmClips();
    expect(sig["/a.mp4"]?.aborted).toBe(true);
    await expect(p).rejects.toThrow();
    vi.stubGlobal("fetch", () => Promise.resolve(new Response(new Blob(["x"]))));
    await expect(o.loadClip("/a.mp4")).resolves.toBe("blob:x");   // the failed entry was dropped, so a real request refetches
  });
  it("a real request takes over an in-flight warm fetch: not cancelled", async () => {
    const sig = pending();
    const o = await import("@/lib/hero/orbit");
    o.warmClip("/b.mp4").catch(() => {});
    o.loadClip("/b.mp4").catch(() => {});
    o.abortWarmClips();
    expect(sig["/b.mp4"]?.aborted).toBe(false);
  });
});
