// Buyer journey on the production route (2026-12-02 product pass): opening -> tower -> floor -> home -> plan -> step inside -> back out.
// A real flow with assertions on the URL state, the place names and the history. Writes no files.
import { chooseTower } from "../phone-views";
import { expect, test } from "@playwright/test";

test.use({ video: { mode: "on", size: { width: 1280, height: 800 } } });

test("buyer journey: tower, floor, home, plan, step inside, back out", async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") errors.push(`console ${m.text()}`); });
  const urls: string[] = [];
  const shot = async (name: string) => { urls.push(`${name} ${new URL(page.url()).search}`); };

  await page.goto("/");
  await page.locator('.app[data-opening="done"]').waitFor({ timeout: 30_000 });
  await shot("01-landing");

  await chooseTower(page, "B");
  await expect(page).toHaveURL(/tower=B/);
  await expect(page.getByRole("navigation", { name: "Where you are" })).toContainText("Tower B");
  await shot("02-tower-b");

  await page.getByRole("button", { name: /^Floor 21\b/ }).first().click();
  await expect(page).toHaveURL(/floor=21/);
  await shot("03-floor-21");

  await page.locator(".home-btn").first().click();
  await expect(page).toHaveURL(/unit=B-/);
  const unit = new URL(page.url()).searchParams.get("unit");
  await shot("04-home");

  await page.getByRole("button", { name: /Open the floor plan/ }).first().click();
  await expect(page).toHaveURL(/view=plan/);
  await page.waitForTimeout(900);
  await shot("05-plan");

  await page.getByRole("button", { name: /^Step inside$/ }).first().click();
  await expect(page).toHaveURL(/view=tour/);
  await page.waitForTimeout(2500);
  await shot("06-step-inside");

  // Back out: the history steps back through the same places (plan, then the home card).
  await page.goBack();
  await expect(page).toHaveURL(/view=plan/);
  await page.goBack();
  await expect(page).not.toHaveURL(/view=/);
  await expect(page).toHaveURL(new RegExp(`unit=${unit}`));
  // Back out returns the view the buyer left (the hero), not the plan's top view (regression, 2026-12-02).
  expect(page.url()).not.toMatch(/shot=TOP/);
  await page.waitForTimeout(600);
  await shot("07-back-to-home");

  expect(errors, errors.join("\n")).toEqual([]);
});
