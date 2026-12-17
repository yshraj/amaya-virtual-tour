// Flicker regression (2026-12): z-fighting in the live walk. window.__liveWalk.depthTies() draws the view twice in opposite draw orders and counts the pixels
// where two surfaces tie in depth and also differ in colour (the pixels that flip as the camera moves). Needs a test-hooks build (out-test).
//   npm run build:test, then npm run test:smoke (or: AMAYA_OUT=out-test npx playwright test <this file> --project=desktop)
import { expect, test } from "@playwright/test";
type Ties = { ties: number; seen: number; pairs: { a: string; b: string; px: number; seen: number }[] };
test.beforeEach(async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "desktop behaviour");
  await page.goto("/404.html");
  test.skip(!(await page.evaluate(() => !!document.createElement("canvas").getContext("webgl2"))), "WebGL2 is needed");
});
test("no visible depth ties between the patch pieces and the surfaces they sit beside (vestibule ceiling, en-suite wall above the wardrobe)", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/?tower=A&floor=15&unit=A-1503&walk=live&lift=0");
  await page.waitForSelector('main.app[data-opening="done"]', { timeout: 45_000 });
  await page.locator(".walk-cta-btn").click();
  await page.waitForSelector("[data-testid=live-walk][data-phase=live]", { timeout: 90_000 });
  await page.waitForFunction(() => (window as unknown as { __liveWalk: { stats(): { loadState: string } } }).__liveWalk.stats().loadState === "done", null, { timeout: 90_000 });
  // the two views that showed the worst ties before the fix (S1 looking up at the vestibule ceiling, S10 looking up at the wardrobe wall)
  const views = [[-1.2, 3.7, 240, 30], [-1.2, 3.7, 90, 30], [0.2, 10, 150, 30], [0.2, 10, 120, 30], [0.95, 2.3, 90, 30]];
  for (const [x, y, yaw, pitch] of views) {
    const r = await page.evaluate(({ x, y, yaw, pitch }) => {
      const V = (window as unknown as { __liveWalk: { teleport(xy: number[], yaw: number): void; setYaw(y: number, p: number): void; depthTies(s: number): Ties } }).__liveWalk;
      V.teleport([x!, y!], yaw!); V.setYaw(yaw!, pitch!); return V.depthTies(1);
    }, { x, y, yaw, pitch });
    const patch = r.pairs.filter((q) => /sheetfix_(ceiling_rest|ensuite_wall)/.test(q.a + q.b));
    expect(patch.reduce((s, q) => s + q.seen, 0), `patch ties at ${x},${y} yaw ${yaw}`).toBeLessThan(30);
    expect(r.seen, `visible ties at ${x},${y} yaw ${yaw}`).toBeLessThan(150);
  }
});
// 2026-12-15: copies of one wall face inside one mesh (b1_head_s) tied in depth and flickered as bands on the vestibule column and Bedroom 1 walls.
// Micro-jitter: the camera moves by amounts too small to move the picture (0.0005 deg, 0.1 mm); a pixel whose colour still changes is z-fighting.
// The wall copies are trimmed at load (dedupe.ts trimCoveredByLater); without the trim this view had 17-22 thousand such pixels on the column.
test("micro camera moves leave the vestibule column and the Bedroom 1 walls steady (no wall copies fighting in depth)", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/?tower=A&floor=15&unit=A-1503&walk=live&lift=0");
  await page.waitForSelector('main.app[data-opening="done"]', { timeout: 45_000 });
  await page.locator(".walk-cta-btn").click();
  await page.waitForSelector("[data-testid=live-walk][data-phase=live]", { timeout: 90_000 });
  await page.waitForFunction(() => (window as unknown as { __liveWalk: { stats(): { loadState: string } } }).__liveWalk.stats().loadState === "done", null, { timeout: 90_000 });
  for (const [x, y, yaw, pitch, max] of [[-1.2, 3.7, 255, 0, 4000], [-1.2, 3.7, 180, 0, 4000], [-1.05, -0.4, 90, 0, 4000]] as const) {
    const r = await page.evaluate(async ({ x, y, yaw, pitch }) => {
      type V = { teleport(xy: number[], yaw: number): void; setYaw(y: number, p: number): void; probeDebug(): { b1: number }; pick(nx: number, ny: number): { mesh: string } | null };
      const V = (window as unknown as { __liveWalk: V }).__liveWalk, cv = document.querySelector("canvas")!, W = cv.width, H = cv.height;
      const c2 = document.createElement("canvas"); c2.width = W; c2.height = H; const g = c2.getContext("2d", { willReadFrequently: true })!;
      const raf = () => new Promise((r) => requestAnimationFrame(r));
      const shot = async (dx: number, dy: number, dyaw: number) => { V.teleport([x + dx, y + dy], yaw + dyaw); V.setYaw(yaw + dyaw, pitch); await raf(); await raf(); g.drawImage(cv, 0, 0); return g.getImageData(0, 0, W, H).data; };
      V.teleport([x, y], yaw); V.setYaw(yaw, pitch); await raf(); await raf(); for (let k = 0; k < 120 && V.probeDebug().b1 >= 0; k++) await raf();
      const base = await shot(0, 0, 0), hit = new Uint8Array(W * H);
      for (const [dx, dy, dyaw] of [[0, 0, 0.0005], [0, 0, -0.0005], [0.0001, 0, 0], [0, 0.0001, 0]] as const) {
        const d = await shot(dx, dy, dyaw);
        for (let i = 0; i < W * H; i++) { const j = i * 4; if (Math.max(Math.abs(d[j]! - base[j]!), Math.abs(d[j + 1]! - base[j + 1]!), Math.abs(d[j + 2]! - base[j + 2]!)) > 6) hit[i] = 1; }
      }
      // count only pixels on the walls (plaster of b1_head_s), sampled on a 6 px grid so the pick stays cheap
      let wall = 0;
      for (let yy = 0; yy < H; yy += 6) for (let xx = 0; xx < W; xx += 6) { let n = 0; for (let a = 0; a < 6; a++) for (let b = 0; b < 6; b++) n += hit[(yy + a) * W + xx + b] ?? 0; if (n && V.pick((xx + 3) / W, (yy + 3) / H)?.mesh === "b1_head_s") wall += n; }
      return wall;
    }, { x, y, yaw, pitch });
    expect(r, `wall flicker pixels at ${x},${y} yaw ${yaw}`).toBeLessThan(max);
  }
});
