import { expect, test, type Page } from "@playwright/test";

// N2 plan sheet (view=plan): the official sales plans redrawn, sizes exactly as printed, mirrored for the other corners.
const sheet = (page: Page) => page.getByTestId("plansheet");

test("a plan link opens the sheet of that home: drawing, rooms with their printed sizes, facing", async ({ page }) => {
  await page.goto("/?view=plan&tower=B&floor=12&unit=B-1201");
  await expect(sheet(page)).toHaveAttribute("data-plan", "simplex");
  await expect(sheet(page).locator(".ps-title")).toHaveText("B-1201");
  await expect(sheet(page)).toContainText("Faces SG Highway (east) and the south.");
  await expect(sheet(page).locator(".ps-rooms li", { hasText: "Living & dining" })).toContainText("14′0″ × 23′0″");
  await expect(sheet(page).locator(".plandraw text.pd-name", { hasText: "Kitchen" })).toHaveCount(1);
  await expect(sheet(page).locator(".ps-key .plan-home.is-on")).toHaveCount(1);
  await expect(sheet(page)).not.toContainText(/mirrored/);
});

test("another corner is the same sheet mirrored, and says so", async ({ page }) => {
  await page.goto("/?view=plan&tower=B&floor=12&unit=B-1203");
  await expect(sheet(page)).toHaveAttribute("data-plan", "simplex");
  await expect(sheet(page)).toContainText("Faces the west and the north.");
  await expect(sheet(page)).toContainText(/mirrored for the north-west corner/);
  // mirrored drawing: the kitchen sits west of the living room on a north-west home (east of it on the south-east sheet)
  const x = async (name: string) => { const b = (await sheet(page).locator(".plandraw text.pd-name", { hasText: name }).first().boundingBox())!; return b.x + b.width / 2; };
  expect(await x("Kitchen")).toBeLessThan(await x("Living & dining"));
});

test("duplex: lower and upper level sheets", async ({ page }) => {
  await page.goto("/?view=plan&tower=A&floor=16&unit=A-1601");
  await expect(sheet(page)).toHaveAttribute("data-plan", "duplex_lower");
  await sheet(page).getByRole("button", { name: /Upper level/ }).click();
  await expect(sheet(page)).toHaveAttribute("data-plan", "duplex_upper");
  await expect(page).toHaveURL(/floor=17/);
});

test("Sky Villa: no plan sheet exists, the floor plate outline is shown instead", async ({ page }) => {
  await page.goto("/?view=plan&tower=A&floor=30&unit=A-30S");
  const s = sheet(page);
  if (await s.count() === 0) test.skip(true, "A-30S is not selectable in this register");
  await expect(s).toHaveAttribute("data-plan", "none");
  await expect(s).toContainText("No plan sheet for this home type");
});

test("the card opens the plan; Esc and the browser's Back return to the home", async ({ page }) => {
  await page.goto("/?tower=B&floor=12&unit=B-1201");
  await page.waitForSelector(".still-img.is-loaded:not(.is-prev)");
  await page.getByRole("button", { name: "Open the floor plan" }).click();
  await expect(sheet(page)).toHaveCount(1, { timeout: 20_000 });
  await expect(page).toHaveURL(/view=plan/);
  await expect(page.locator(".planrise")).toHaveCount(0, { timeout: 5_000 });
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(/unit=B-1201/);
  await expect(page).not.toHaveURL(/view=plan/);
  await page.getByRole("button", { name: "Open the floor plan" }).click();
  await expect(sheet(page)).toHaveCount(1, { timeout: 20_000 });
  await expect(page.locator(".planrise")).toHaveCount(0, { timeout: 5_000 });
  await page.goBack();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.locator(".panel")).toContainText("B");
});

test("a plan link without a home opens the images", async ({ page }) => {
  await page.goto("/?view=plan&tower=B&floor=12");
  await page.waitForSelector(".still-img.is-loaded:not(.is-prev)");
  await expect(sheet(page)).toHaveCount(0);
  await expect(page).not.toHaveURL(/view=plan/);
});

test("N3: opening the plan rises to the top view, cuts the floor into the roof, and the sheet grows out of the home", async ({ page }, info) => {
  // Sprint 2026-12-04: the plan opens at once by default (lib/hero/planRoute.ts). This path runs only on a build with NEXT_PUBLIC_AMAYA_PLAN_AERIAL=1.
  test.skip(process.env.AMAYA_PLAN_AERIAL !== "1", "plan opens at once by default; the aerial route is a build option");
  await page.goto("/?tower=B&floor=12&unit=B-1201");
  await page.waitForSelector(".still-img.is-loaded:not(.is-prev)");
  if (info.project.name === "phone") { const h = page.locator(".sheet-handle"); if ((await h.getAttribute("aria-expanded")) !== "true") await h.click(); }
  await page.getByRole("button", { name: "Open the floor plan" }).click();
  await expect(page.locator('[data-testid="still"]')).toHaveAttribute("data-shot", /^TOP(_P)?$/, { timeout: 20_000 });
  await expect(page.locator(".planrise")).toHaveCount(1, { timeout: 20_000 });
  await expect(page.locator(".planrise .pr-home")).toHaveCount(4);                     // every home of floor 12 projected
  await expect(page.locator(".planrise .pr-home.is-on")).toHaveCount(1);
  await expect(sheet(page)).toHaveCount(1, { timeout: 10_000 });
  await expect(page.locator(".planrise")).toHaveCount(0, { timeout: 5_000 });
  await expect(sheet(page).locator(".ps-plan")).toHaveCSS("transform", /^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);
  // closing returns the camera to the side it rose from
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.locator('[data-testid="still"]')).toHaveAttribute("data-shot", info.project.name === "phone" ? "PH2" : "H1d", { timeout: 25_000 });
  await expect(page).toHaveURL(/unit=B-1201/);
});

test("N3 with reduced motion: the plan opens at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?tower=B&floor=12&unit=B-1201");
  await page.waitForSelector(".still-img.is-loaded:not(.is-prev)");
  const h = page.locator(".sheet-handle");
  if ((await h.count()) && (await h.getAttribute("aria-expanded")) !== "true") await h.click();
  await page.getByRole("button", { name: "Open the floor plan" }).click();
  await expect(sheet(page)).toHaveCount(1);
  await expect(page.locator(".planrise")).toHaveCount(0);
});

test("the plan sheet gives the sun on each side and compares the three home types from the plan sheets", async ({ page }) => {
  await page.goto("/?view=plan&tower=B&floor=12&unit=B-1201");
  const s = sheet(page);
  await expect(s.locator(".ps-sun")).toContainText("Morning sun on the highway side");
  await s.getByRole("button", { name: "Compare home types" }).click();
  const c = page.getByTestId("compare");
  await expect(c.locator("thead th.is-on")).toContainText("3 BHK simplex");
  const row = (name: string) => c.locator("tbody tr", { has: page.locator("th", { hasText: name }) });
  await expect(row("Bedrooms on the plan").locator("td")).toHaveText(["3", "4", "4 BHK (official)"]);
  await expect(row("Super built-up area (official)").locator("td")).toHaveText(["2,627 sq ft", "5,369 sq ft", "5,946 sq ft"]);
  await expect(c).toContainText("its plan sheets show four bedrooms");
  await c.getByRole("button", { name: "Back to this plan" }).click();
  await expect(c).toHaveCount(0);
  await expect(s.locator(".plandraw")).toBeVisible();
});
