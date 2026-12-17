import { expect, test, type Page } from "@playwright/test";
import { useClassicWalk } from "../classic";
useClassicWalk(test);

// WP-X1 (final refinement, mobile and buyer polish). Each spec pins one fix from the NIGHT3 pass; nothing here weakens an earlier spec.
// Local build only: the Playwright server is 127.0.0.1 and nothing leaves the machine.

const SIMPLEX_OVERVIEW = "/?tower=B&floor=12&unit=B-1201&view=tour";

async function open(page: Page, url: string) {
  await page.goto(url);
  await page.waitForSelector('main.app[data-opening="done"]', { timeout: 40_000 });
}



// ---------------------------------------------------------------------------------------------------------------------
// WP-X1 Task 4 (phone deep pass): 360x740, 412x915 and landscape 844x390. Each spec pins one finding from the audit
// (docs/amaya-exec-2026-12/NIGHT3/WP-X1/phone_audit*, audit.json). Touch targets are measured on the element box.

const PHONE_SIZES = [
  { width: 360, height: 740 },
  { width: 412, height: 915 },
  { width: 844, height: 390 },
];
const PAGES_X1 = [
  { name: "landing", url: "/" },
  { name: "tower", url: "/?tower=B" },
  { name: "floor", url: "/?tower=B&floor=12" },
  { name: "story", url: "/?view=story" },
];

// No horizontal scrolling on any page at the three sizes (the page never scrolls sideways).
for (const vp of PHONE_SIZES) {
  test(`no horizontal overflow at ${vp.width}x${vp.height} (landing, tower, floor, story)`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize(vp);
    for (const pg of PAGES_X1) {
      await open(page, pg.url);
      await page.waitForTimeout(400);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      expect.soft(overflow, `${pg.name} at ${vp.width}x${vp.height}`).toBeLessThanOrEqual(0);
    }
  });
}

// Landscape phone: the view dock's buttons are at least 44 px high on a touch device (redesign: the dock replaced the key plan's dots).
test("view dock buttons have a 44 px touch area at 844x390", async ({ page }) => {
  test.setTimeout(120_000);
  test.skip(test.info().project.name !== "phone", "touch rules apply to the touch device (phone project)");
  await page.setViewportSize({ width: 844, height: 390 });
  await open(page, "/");
  const btns = page.locator('[data-testid="view-dock"] .dock-btn');
  await expect(btns.first()).toBeAttached({ timeout: 20_000 });
  const n = await btns.count();
  expect(n).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) {
    const box = await btns.nth(i).boundingBox();
    expect(box, `dock button ${i}`).not.toBeNull();
    expect(box!.height, `dock button height ${i}`).toBeGreaterThanOrEqual(43.5);
  }
});


// Enquiry (phone): the dialog fits the screen and has no text field, so the on-screen keyboard can never cover an input.
// Measured: the dialog holds one copy button and Close; nothing is sent.
for (const vp of [{ width: 360, height: 740 }, { width: 844, height: 390 }]) {
  test(`enquiry dialog fits and has no text field at ${vp.width}x${vp.height}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(vp);
    await open(page, "/?tower=B&floor=12&unit=B-1201");
    await page.getByRole("button", { name: "Enquire", exact: true }).click();
    const dlg = page.locator(".dialog").first();
    await expect(dlg).toBeVisible();
    const b = await dlg.boundingBox();
    expect(b!.y).toBeGreaterThanOrEqual(0);
    expect(b!.y + b!.height).toBeLessThanOrEqual(vp.height);
    expect(await dlg.locator("input, textarea, select").count()).toBe(0);
  });
}

// WP-X1 (reduced motion on the phone views touched in this pass): the landing, the Location view and the enquiry open with no
// page errors and no motion-dependent layout; the landscape panel still clears the context row.
test.describe("reduced motion, phone views touched by WP-X1", () => {
  test.use({ reducedMotion: "reduce", viewport: { width: 844, height: 390 } });
  test("landing, location and enquiry load with reduced motion and no page errors", async ({ page }) => {
    test.setTimeout(150_000);
    test.skip(test.info().project.name !== "phone", "touch device (phone project)");
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await open(page, "/");
    await open(page, "/?view=location");
    await expect(page.getByTestId("location")).toBeVisible({ timeout: 30_000 });
    await open(page, "/?tower=B&floor=12&unit=B-1201");
    await page.getByRole("button", { name: "Enquire", exact: true }).click();
    await expect(page.locator(".dialog").first()).toBeVisible();
    expect(errors, "page errors with reduced motion").toEqual([]);
  });
});
