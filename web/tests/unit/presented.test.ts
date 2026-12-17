import { describe, expect, it, vi } from "vitest";
import { frameWatch } from "@/lib/hero/presented";

// A stand-in <video> whose presented frames the test drives (requestVideoFrameCallback is one-shot, as in browsers).
function fakeVideo(supported = true) {
  let cbs: Array<(now: number, md: { mediaTime: number }) => void> = [];
  const v = supported ? { requestVideoFrameCallback: (cb: (n: number, md: { mediaTime: number }) => void) => { cbs.push(cb); return cbs.length; }, cancelVideoFrameCallback: () => {} } : {};
  const present = (t: number) => { const now = cbs; cbs = []; now.forEach((cb) => cb(0, { mediaTime: t })); };
  return { v: v as unknown as HTMLVideoElement, present };
}
const fb = () => {};

describe("frameWatch: a clip layer is shown only once its frame is on screen", () => {
  it("waits for the first presented frame", () => {
    const { v, present } = fakeVideo(); const w = frameWatch(v); const f = vi.fn();
    w.when(f, { fallback: fb });
    expect(f).not.toHaveBeenCalled();
    present(0);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("does not miss a frame presented before anyone asked (a paused clip presents no other)", () => {
    const { v, present } = fakeVideo(); const w = frameWatch(v); const f = vi.fn();
    present(0);
    w.when(f, { fallback: fb });
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("after a seek, waits for the frame at the wanted time, not the old one", () => {
    const { v, present } = fakeVideo(); const w = frameWatch(v); const f = vi.fn();
    present(0);
    w.when(f, { at: 1.23, fallback: fb });
    present(0);
    expect(f).not.toHaveBeenCalled();
    present(1.2083);                    // the frame whose time is just below 1.23 at 24 fps
    expect(f).toHaveBeenCalledTimes(1);
    present(1.25);
    expect(f).toHaveBeenCalledTimes(1);  // once only
  });
  it("uses the fallback without requestVideoFrameCallback", () => {
    const { v } = fakeVideo(false); const w = frameWatch(v); const f = vi.fn();
    w.when(f, { fallback: (go) => go() });
    expect(w.supported).toBe(false);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("never waits for ever: the safety timer hands over", () => {
    vi.useFakeTimers();
    const { v } = fakeVideo(); const w = frameWatch(v); const f = vi.fn();
    w.when(f, { maxMs: 3000, fallback: fb });
    vi.advanceTimersByTime(2999); expect(f).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1); expect(f).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
  it("a cancelled wait never fires", () => {
    const { v, present } = fakeVideo(); const w = frameWatch(v); const f = vi.fn();
    const cancel = w.when(f, { fallback: fb }); cancel(); present(0);
    expect(f).not.toHaveBeenCalled();
  });
});
