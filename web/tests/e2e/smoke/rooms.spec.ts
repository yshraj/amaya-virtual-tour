// Buyer walk through the live 3D home: room chips take the buyer to the living room, the balcony and the bedroom, and W walks. One model load for the whole test.
// Needs a test-hooks build (window.__liveWalk): AMAYA_OUT=out-test npm run test:smoke
import { expect, test, type Page } from "@playwright/test";
type LW = { __liveWalk: { state(): { x: number; y: number; room: string | null; walking: boolean }; stats(): { loadState: string } } };
const st = (p: Page) => p.evaluate(() => (window as unknown as LW).__liveWalk.state());
const settled = (p: Page) => p.waitForFunction(() => !(window as unknown as LW).__liveWalk.state().walking, null, { timeout: 40_000 });
test.beforeEach(async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "live 3D is the desktop default");
  await page.goto("/404.html");
  test.skip(!(await page.evaluate(() => !!document.createElement("canvas").getContext("webgl2"))), "WebGL2 is needed");
});
test("room chips reach the living room, the balcony and Bedroom 1; W walks forward", async ({ page }) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto("/?tower=A&floor=15&unit=A-1503&walk=live&lift=0");
  await page.waitForSelector('main.app[data-opening="done"]', { timeout: 45_000 });
  await page.locator(".walk-cta-btn").click();
  await page.waitForSelector("[data-testid=live-walk][data-phase=live]", { timeout: 90_000 });
  await page.waitForFunction(() => (window as unknown as LW).__liveWalk.stats().loadState === "done", null, { timeout: 60_000 });
  for (const [chip, room, param] of [["S3", "living-dining", "s3"], ["S6", "balcony-east", "s6"], ["S9", "bedroom-1", "s9"]] as const) {
    await page.getByTestId(`live-go-${chip}`).click();
    await page.waitForFunction((r) => (window as unknown as LW).__liveWalk.state().room === r, room, { timeout: 40_000 });
    await settled(page);
    expect(new URL(page.url()).search, `the address names ${chip}`).toContain(`room=${param}`);
  }
  const before = await st(page);
  await page.keyboard.down("w"); await page.waitForTimeout(700); await page.keyboard.up("w");
  const after = await st(page);
  expect(Math.hypot(after.x - before.x, after.y - before.y), "W moved the walker").toBeGreaterThan(0.2);
  expect(errors, "no console or page errors").toEqual([]);
});
