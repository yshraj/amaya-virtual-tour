import { expect, test } from "@playwright/test";

/* Owner decision 2026-12-08: live 3D is the desktop walkthrough; a phone (touch, coarse pointer) keeps the panorama walkthrough and is never
   offered the WASD walk. Phone project only. */
test.skip(({ isMobile }) => !isMobile, "phone behaviour");

test("a phone opens the panorama walkthrough, with no live 3D and no Walk in 3D entry", async ({ page }) => {
  await page.goto("/?tower=B&floor=12&unit=B-1201&view=tour");
  await expect(page.getByTestId("walk-root")).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId("live-walk")).toHaveCount(0);
  await expect(page.getByTestId("live-walk-enter")).toHaveCount(0);
});
