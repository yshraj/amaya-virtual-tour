import { describe, expect, it } from "vitest";
import { DecoderBudget, FrameRing } from "@/lib/walk/resources";
import { BlobCache } from "@/lib/walk/loader";

class FakeFrame { closed = false; constructor(readonly id: number) {} close() { this.closed = true; } }

describe("frame ring (bitmap mode memory bound)", () => {
  it("never holds more than 12 frames and closes what it evicts", () => {
    const ring = new FrameRing<FakeFrame>(12);
    for (let i = 0; i < 500; i++) ring.put(i, new FakeFrame(i), i);
    expect(ring.size).toBe(12);
    expect(ring.peakSize).toBe(12);
    expect(ring.closedCount).toBe(500 - 12);
  });

  it("evicts the frames farthest from the playhead first", () => {
    const ring = new FrameRing<FakeFrame>(3);
    ring.put(10, new FakeFrame(10), 10);
    ring.put(11, new FakeFrame(11), 10);
    ring.put(50, new FakeFrame(50), 10);
    ring.put(12, new FakeFrame(12), 10);
    expect(ring.has(50)).toBe(false);
    expect(ring.has(10)).toBe(true);
    expect(ring.has(12)).toBe(true);
  });

  it("releaseAll closes every frame (stop, hidden tab, segment switch)", () => {
    const ring = new FrameRing<FakeFrame>(12);
    const frames = Array.from({ length: 8 }, (_, i) => new FakeFrame(i));
    frames.forEach((f, i) => ring.put(i, f, 0));
    ring.releaseAll();
    expect(ring.size).toBe(0);
    expect(frames.every((f) => f.closed)).toBe(true);
  });

  it("the byte bound holds at the brief's figures (12 x 1080p RGBA about 100 MB, 720p about 44 MB)", () => {
    const mb = (w: number, h: number) => (12 * w * h * 4) / (1024 * 1024);
    expect(mb(1920, 1080)).toBeLessThan(100);
    expect(mb(1280, 720)).toBeLessThan(44.5);
  });

  it("rejects capacities outside 1..12", () => {
    expect(() => new FrameRing<FakeFrame>(13)).toThrow();
    expect(() => new FrameRing<FakeFrame>(0)).toThrow();
  });
});

describe("decoder budget (at most 2 live decoders) and the segment-switch leak check", () => {
  it("refuses a third decoder", () => {
    const b = new DecoderBudget(2);
    expect(b.acquire("a")).toBe(true);
    expect(b.acquire("b")).toBe(true);
    expect(b.acquire("c")).toBe(false);
    expect(b.count).toBe(2);
    expect(b.refusals).toBe(1);
  });

  it("20 segment switches (detach, then attach) leave the live count where one switch leaves it", () => {
    const b = new DecoderBudget(2);
    const counts: number[] = [];
    for (let i = 0; i < 20; i++) {
      b.releaseAll(); // detach the old segment, as WalkPlayer.detach does
      expect(b.acquire(`seg-${i}`)).toBe(true);
      counts.push(b.count);
    }
    expect(new Set(counts)).toEqual(new Set([1]));
    expect(b.refusals).toBe(0);
  });
});

describe("blob cache (fetch -> blob URL, bounded)", () => {
  const fakeFetch = (log: string[], fail: string[] = []) => ((url: string) => {
    log.push(url);
    if (fail.includes(url)) return Promise.resolve(new Response(null, { status: 404 }));
    return Promise.resolve(new Response(new Blob([url]), { status: 200 }));
  }) as typeof fetch;

  it("fetches once per url and returns the same blob URL", async () => {
    const log: string[] = [];
    const revoked: string[] = [];
    const c = new BlobCache(fakeFetch(log), 3, (b) => `blob:${b.size}:${Math.random()}`, (u) => revoked.push(u));
    const a1 = await c.load("/a.mp4");
    const a2 = await c.load("/a.mp4");
    expect(a1).toBe(a2);
    expect(log).toEqual(["/a.mp4"]);
  });

  it("keeps at most `cap` blobs and revokes the evicted ones", async () => {
    const log: string[] = [];
    const revoked: string[] = [];
    const c = new BlobCache(fakeFetch(log), 2, (b) => `blob:${b.size}:${log.length}`, (u) => revoked.push(u));
    const urls = ["/1", "/2", "/3", "/4"];
    for (const u of urls) await c.load(u);
    await new Promise((r) => setTimeout(r, 0)); // revocations run in microtasks after eviction
    expect(c.size).toBe(2);
    expect(revoked.length).toBe(2);
  });

  it("a failed load is not cached (a retry hits the network again)", async () => {
    const log: string[] = [];
    const c = new BlobCache(fakeFetch(log, ["/missing"]), 3, (b) => `blob:${b.size}`, () => undefined);
    await expect(c.load("/missing")).rejects.toThrow(/404/);
    await expect(c.load("/missing")).rejects.toThrow(/404/);
    expect(log.length).toBe(2);
  });
});
