import { expect, test, type Page } from "@playwright/test";

// The first-visit arrival (docs/amaya-next-phase/03_LOADING_EXPERIENCE.md, 15_STATE_AND_LINKS.md §15.5). Written before the arrival
// itself (N1), against today's opening, so the arrival is held to the same rules from its first build:
//   - once the picture is up, the view never goes dark or see-through again (the dark title before it is by design);
//   - no clip layer is visible without a decoded frame;
//   - a key or tap finishes it quickly by speeding it up, never by cutting;
//   - deep links skip it.
// A recorder installed before the app loads checks every animation frame, from the first one.

const RECORDER = () => {
  const w = window as unknown as { __arr: { faults: string[]; covered: boolean; frames: number; maxStep: number; lastOp: number } };
  w.__arr = { faults: [], covered: false, frames: 0, maxStep: 0, lastOp: -1 };
  const seen = new WeakMap<HTMLVideoElement, { pf: number }>();
  const watch = (v: HTMLVideoElement) => {
    if (seen.has(v)) return;
    const st = { pf: 0 }; seen.set(v, st);
    const cb = (_n: number, md: { presentedFrames: number }) => { st.pf = md.presentedFrames; v.requestVideoFrameCallback(cb); };
    v.requestVideoFrameCallback(cb);
  };
  const op = (el: Element) => { let o = 1; for (let e: Element | null = el; e && e !== document.body; e = e.parentElement) o *= +getComputedStyle(e).opacity; return o; };
  const tick = () => {
    const a = w.__arr, main = document.querySelector<HTMLElement>("main.app");
    if (main && main.dataset.mode === "hero") {
      a.frames++;
      let clear = 1;
      const still = document.querySelector('[data-testid="still"]');
      const imgs = still ? [...still.querySelectorAll<HTMLImageElement>("img")] : [];
      for (const i of imgs) if (i.naturalWidth > 0) clear *= 1 - op(i);
      for (const t of document.querySelectorAll<HTMLElement>(".turn")) {
        const v = t.querySelector("video");
        if (!v) continue;
        watch(v);
        const o = op(t), pf = seen.get(v)?.pf ?? 0;
        if (o > 0.02 && pf === 0) a.faults.push(`undecoded ${t.dataset.state}`);
        if (pf > 0) clear *= 1 - o;
      }
      const cov = 1 - clear;
      if (cov >= 0.97) a.covered = true;
      else if (a.covered) a.faults.push(`dark again ${cov.toFixed(2)}`);
      // a cut: the picture's visibility jumping by more than half in one frame
      if (a.lastOp >= 0) a.maxStep = Math.max(a.maxStep, Math.abs(cov - a.lastOp));
      a.lastOp = cov;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  new MutationObserver(() => document.querySelectorAll("video").forEach(watch)).observe(document, { subtree: true, childList: true });
};
const rec = (page: Page) => page.evaluate(() => (window as unknown as { __arr: { faults: string[]; covered: boolean; frames: number; maxStep: number } }).__arr);
const state = (page: Page) => page.locator("main.app");

async function begin(page: Page, cpu: number) {
  await page.addInitScript(RECORDER);
  if (cpu > 1) await (await page.context().newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: cpu });
  await page.goto("/");
}

for (const cpu of [1, 6]) {
  const tag = cpu > 1 ? ` (CPU slowed ${cpu}x)` : "";

  test(`arrival plays through with no input: never dark once the picture is up, no clip without a frame${tag}`, async ({ page }) => {
    test.slow(cpu > 1);
    await begin(page, cpu);
    await expect(state(page)).toHaveAttribute("data-opening", "done", { timeout: 45_000 });
    await page.waitForTimeout(1000);
    const r = await rec(page);
    expect(r.covered, "the picture was fully shown").toBe(true);
    expect(r.faults.slice(0, 5)).toEqual([]);
    expect(r.frames).toBeGreaterThan(20);
  });

  test(`a key press during the arrival finishes it quickly by speeding it up, never a cut${tag}`, async ({ page }) => {
    test.slow(cpu > 1);
    await begin(page, cpu);
    await expect(state(page)).toHaveAttribute("data-opening", "run", { timeout: 45_000 });
    await page.waitForTimeout(250);
    const t0 = Date.now();
    await page.keyboard.press("Space");
    await expect(state(page)).toHaveAttribute("data-opening", "done", { timeout: 5_000 });
    const took = Date.now() - t0;
    await page.waitForTimeout(600);
    const r = await rec(page);
    expect(r.faults.slice(0, 5)).toEqual([]);
    expect(took, "finished within about a second").toBeLessThan(cpu > 1 ? 3000 : 1200);
    expect(r.maxStep, "no jump cut in the picture's visibility").toBeLessThan(0.5);
  });
}

test("deep links skip the arrival", async ({ page }) => {
  await page.addInitScript(RECORDER);
  await page.goto("/?tower=B");
  await expect(state(page)).toHaveAttribute("data-opening", "done", { timeout: 20_000 });
  await expect(page.locator(".opening-mark")).toHaveCount(0);
});
