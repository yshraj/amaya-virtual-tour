import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { FrameStore } from "../../../src/live/views/FrameStore";

/** A WebGL2 stand-in: texture calls are no-ops; the store only needs createTexture/texStorage2D and friends. */
function fakeGl() {
  const noop = () => undefined;
  return new Proxy({ createTexture: () => ({}), TEXTURE_2D: 1, RGBA8: 2, LINEAR: 3, TEXTURE_MIN_FILTER: 4, TEXTURE_MAG_FILTER: 5, TEXTURE_WRAP_S: 6, TEXTURE_WRAP_T: 7, CLAMP_TO_EDGE: 8 } as Record<string, unknown>, {
    get: (t, k) => (k in t ? t[k as string] : noop),
  }) as unknown as WebGL2RenderingContext;
}

const SIZE = 1_000_000; // 1 MB per fake frame

describe("FrameStore compressed-blob budget", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => ({ ok: true, blob: async () => new Blob([new Uint8Array(SIZE)]) })));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("never holds more than the budget, and drops the least recently used first", async () => {
    const s = new FrameStore(fakeGl(), 4, 4, 2, (k) => `/f/${k}.jpg`, 8, 24, 3.5e6);
    for (let i = 0; i < 6; i++) await s.blob(`/f/${i}.jpg`);
    const st = s.stats();
    expect(st.blobBytes).toBeLessThanOrEqual(3.5e6);
    expect(st.blobs).toBe(3);
    expect(st.blobEvictions).toBe(3);
    // the three newest survive; re-reading an old one fetches it again
    const before = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.length;
    await s.blob("/f/0.jpg");
    expect((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.length).toBe(before + 1);
  });

  it("touching a blob keeps it: the untouched one goes first", async () => {
    const s = new FrameStore(fakeGl(), 4, 4, 2, (k) => `/f/${k}.jpg`, 8, 24, 2.5e6);
    await s.blob("/f/a.jpg");
    await s.blob("/f/b.jpg");
    await s.blob("/f/a.jpg"); // a is now the most recent
    await s.blob("/f/c.jpg"); // over budget: b goes, a stays
    const calls = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.length;
    await s.blob("/f/a.jpg");
    expect((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.length).toBe(calls);
  });

  it("dispose empties the blob cache", async () => {
    const s = new FrameStore(fakeGl(), 4, 4, 2, (k) => `/f/${k}.jpg`, 8, 24, 10e6);
    await s.blob("/f/x.jpg");
    s.dispose();
    expect(s.stats().blobs).toBe(0);
    expect(s.stats().blobBytes).toBe(0);
  });
});
