// Time-of-day control on the exterior: presets cross-fade over the same camera and Day removes them.
import { expect, test, type Page } from "@playwright/test";
import { pickLight } from "../phone-views";
const heroId = (page: Page) => (page.viewportSize()!.width < page.viewportSize()!.height ? "PH2" : "H1d");
test("time of day: Sunset and Night cross-fade over the same camera, Day removes them, night is labelled illustrative", async ({ page }) => {
  const shots = await (await page.request.get("/data/shots.json")).json();
  const tod: string[] = shots.shots.find((s: { id: string }) => s.id === heroId(page))?.tod ?? [];
  expect(tod, "the hero declares sunset and night stills").toEqual(expect.arrayContaining(["sunset", "night"]));
  await page.goto("/");
  await page.waitForSelector('main.app[data-opening="done"]', { timeout: 30_000 });
  await pickLight(page, "Sunset");
  await expect(page).toHaveURL(/light=sunset/);
  await expect(page.locator('.still-tod.is-on[data-light="sunset"]')).toHaveCount(1);
  await expect(page.getByTestId("still")).toHaveAttribute("data-shot", heroId(page));
  await pickLight(page, "Night");
  await expect(page.getByTestId("light-note")).toHaveText("Night lighting is illustrative");
  await pickLight(page, "Day");
  await expect(page).not.toHaveURL(/light=/);
  await expect(page.locator(".still-tod.is-on")).toHaveCount(0);
});
