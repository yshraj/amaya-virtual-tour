import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// Audit 2026-12-17: the WebGL2 capability probe must not create a GL context per call.
describe("webgl2Available", () => {
  let made: number, lost: number;
  const stub = (ok: boolean) => vi.stubGlobal("document", { createElement: () => ({ getContext: () => { made++; return ok ? { getExtension: () => ({ loseContext: () => { lost++; } }) } : null; } }) });
  beforeEach(() => { vi.resetModules(); made = 0; lost = 0; });
  afterEach(() => vi.unstubAllGlobals());
  it("creates one context however often it is asked, and releases it", async () => {
    stub(true);
    const { webgl2Available } = await import("@/lib/live3d/support");
    expect([webgl2Available(), webgl2Available(), webgl2Available()]).toEqual([true, true, true]);
    expect(made).toBe(1); expect(lost).toBe(1);
  });
  it("reports false without WebGL2 and does not probe again", async () => {
    stub(false);
    const { webgl2Available } = await import("@/lib/live3d/support");
    expect(webgl2Available()).toBe(false); expect(webgl2Available()).toBe(false);
    expect(made).toBe(1);
  });
});
