// Cold-start fix (2026-12-17): "Step inside" must show the AMAYA loading screen at once, also while the shell model is still downloading.
// Before the fix the loader stayed hidden (and the old building view stayed on screen) until the cab was ready, up to the 8 s "slow" message.
//   npm run build:test, then AMAYA_OUT=out-test npx playwright test tests/e2e/smoke/cold-entry.spec.ts --project=desktop
import { expect, test } from "@playwright/test";
const HOME = "/?tower=A&floor=15&unit=A-1503";
test.beforeEach(async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "live 3D is the desktop walkthrough");
  await page.goto("/404.html");
  test.skip(!(await page.evaluate(() => !!document.createElement("canvas").getContext("webgl2"))), "WebGL2 is needed");
});
test("Step inside shows the loading screen within 100 ms, on a slow link, and the page stays responsive", async ({ page, context }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    const w = window as unknown as { __c: number; __l: number };
    addEventListener("click", () => { w.__c ??= performance.now(); }, true);
    new MutationObserver(() => { if (w.__c && !w.__l && document.querySelector("[data-testid=live-walk-loading]")) w.__l = performance.now(); }).observe(document, { subtree: true, childList: true });
  });
  await page.goto(HOME);
  await page.waitForSelector('main.app[data-opening="done"]', { timeout: 45_000 });
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 40, downloadThroughput: (6 * 1e6) / 8, uploadThroughput: (6 * 1e6) / 8 });   // 6 Mbit/s: the shell takes many seconds
  await page.locator(".walk-cta-btn").click();
  await expect(page.getByTestId("live-walk-loading")).toBeVisible({ timeout: 1000 });
  const ms = await page.evaluate(() => { const w = window as unknown as { __c: number; __l: number }; return w.__l - w.__c; });
  console.log(`click to loading screen: ${Math.round(ms)} ms`);
  expect(ms).toBeLessThan(100);
  await expect(page.getByTestId("live-walk")).toHaveAttribute("data-phase", "loading");   // still downloading: the loader, not the old view, is what the buyer sees
  await expect(page.getByTestId("live-walk-photo")).toBeEnabled();   // an honest way out is there from the first frame
  expect(await page.evaluate(() => new Promise<number>((r) => { const t = performance.now(); setTimeout(() => r(performance.now() - t), 0); }))).toBeLessThan(200);   // the main thread is free
  await page.waitForSelector("[data-testid=live-walk][data-phase=lift], [data-testid=live-walk][data-phase=live]", { timeout: 90_000 });   // and it does get there
});
