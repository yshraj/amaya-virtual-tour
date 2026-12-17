// Audit 2026-12-17: the live walk under failure and repetition. A failed furniture download, a lost GL context, repeated entry and exit.
//   npm run build:test, then AMAYA_OUT=out-test npx playwright test tests/e2e/extended/live-resilience.spec.ts --project=desktop
import { expect, test, type Page } from "@playwright/test";
const HOME0 = "?tower=A&floor=15&unit=A-1503&lift=0&view=tour&walk=live";
const FURN = "**/live3d/simplex_v2_furn_ktx2.glb";
const live = (p: Page) => p.getByTestId("live-walk");
const open = async (page: Page, q: string) => { await page.goto(`/${q}`); await page.waitForSelector('main.app[data-opening="done"]', { timeout: 45_000 }); };
const liveReady = (page: Page) => page.waitForSelector("[data-testid=live-walk][data-phase=live]", { timeout: 60_000 });
test.beforeEach(async ({ page }, info) => {
  test.skip(info.project.name === "phone", "live 3D is the desktop walkthrough");
  await page.goto("/404.html");
  test.skip(!(await page.evaluate(() => !!document.createElement("canvas").getContext("webgl2"))), "WebGL2 is needed");
});
test("a furniture download that keeps failing ends in the photo walkthrough, not in an empty home", async ({ page }) => {
  test.setTimeout(90_000);
  await page.route(FURN, (r) => r.fulfill({ status: 503, body: "no" }));
  await open(page, HOME0);
  await expect(page.getByTestId("tour")).toBeVisible({ timeout: 60_000 });
  await expect(live(page)).toHaveCount(0);
});
test("a furniture download that fails once is tried again and the walk opens furnished", async ({ page }) => {
  test.setTimeout(90_000);
  let hits = 0;
  await page.route(FURN, (r) => (hits++ === 0 ? r.abort("connectionreset") : r.continue()));
  await open(page, HOME0);
  await liveReady(page);
  expect(hits).toBeGreaterThanOrEqual(2);
  expect(await page.evaluate(() => (window as unknown as { __liveWalk: { stats(): { loadState: string } } }).__liveWalk.stats().loadState)).toBe("done");
});
test("a lost GL context rebuilds the walk once; repeated losses fall back to the photo walkthrough", async ({ page }) => {
  test.setTimeout(150_000);
  await open(page, HOME0);
  await liveReady(page);
  const lose = () => page.evaluate(() => { const c = document.querySelector(".lw-stage canvas") as HTMLCanvasElement; const gl = c.getContext("webgl2")!; gl.getExtension("WEBGL_lose_context")!.loseContext(); });
  const rebuilt = async () => { await page.waitForSelector("[data-testid=live-walk][data-phase=loading]", { timeout: 15_000 }); await liveReady(page); };   // a new viewer, new canvas
  await lose();
  await rebuilt();
  await expect(page.locator(".lw-stage canvas")).toHaveCount(1);
  await lose();
  await rebuilt();
  await lose();                                            // third loss within a minute: the device cannot hold the scene
  await expect(page.getByTestId("tour")).toBeVisible({ timeout: 30_000 });
  await expect(live(page)).toHaveCount(0);
});
test("entering and leaving five times leaves one canvas at most and no page errors", async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await open(page, "?tower=A&floor=15&unit=A-1503&lift=0&walk=live");
  await page.locator(".walk-cta-btn").click();
  for (let i = 0; i < 5; i++) {
    await liveReady(page);
    await expect(page.locator(".lw-stage canvas")).toHaveCount(1);
    await page.keyboard.press("Escape"); await page.waitForTimeout(400);
    if (await live(page).count()) await page.keyboard.press("Escape");
    await expect(live(page)).toHaveCount(0, { timeout: 10_000 });
    await expect(page.locator("canvas.lw-canvas, .lw-stage canvas")).toHaveCount(0);
    await page.waitForTimeout(1700);                       // past the 1.5 s release of the warm-up copies
    if (i < 4) await page.locator(".walk-cta-btn").click();
  }
  expect(errors).toEqual([]);
});
test("a refresh while the walk is still loading opens the same walk again", async ({ page }) => {
  test.setTimeout(120_000);
  await page.route(FURN, async (r) => { await new Promise((x) => setTimeout(x, 4000)); await r.continue().catch(() => {}); });   // hold the loader open
  await open(page, HOME0);
  await page.waitForSelector("[data-testid=live-walk-loading]", { timeout: 20_000 });
  await page.reload();
  await page.waitForSelector("[data-testid=live-walk-loading]", { timeout: 30_000 });
  await liveReady(page);
  await expect(page.locator(".lw-stage canvas")).toHaveCount(1);
});
test("the tab going to the background and coming back keeps the walk running", async ({ page, context }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await open(page, HOME0);
  await liveReady(page);
  const cdp = await context.newCDPSession(page);
  await page.keyboard.down("w");                            // a key held while the tab is hidden must not stay held
  await cdp.send("Page.setWebLifecycleState", { state: "frozen" });
  await page.waitForTimeout(1500);
  await cdp.send("Page.setWebLifecycleState", { state: "active" });
  await page.keyboard.up("w");
  await page.waitForTimeout(2500);
  const s = await page.evaluate(() => (window as unknown as { __liveWalk: { state(): { fps: number } } }).__liveWalk.state());
  expect(s.fps).toBeGreaterThan(20);
  await expect(live(page)).toHaveAttribute("data-phase", "live");
  expect(errors).toEqual([]);
});
test("reduced motion: the walk opens without the poster dissolve and leaves cleanly", async ({ page }) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "?tower=A&floor=15&unit=A-1503&lift=0&walk=live");
  await page.locator(".walk-cta-btn").click();
  await liveReady(page);
  await expect(page.locator("[data-testid=live-walk-loading]")).toHaveCount(0);   // no dissolving poster is left over the live view
  await page.keyboard.press("Escape"); await page.waitForTimeout(300);
  if (await live(page).count()) await page.keyboard.press("Escape");
  await expect(live(page)).toHaveCount(0, { timeout: 5_000 });
});
