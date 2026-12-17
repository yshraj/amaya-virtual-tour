import { expect, test } from "@playwright/test";

/*
 * Buyer-build checks. These only make sense against the release export (`npm run build:release`, folder out-release), where developer aids
 * are compiled out and unapproved features are hidden. They self-skip on developer/test exports.
 *   npm run test:buyer   (builds nothing: run npm run build first; it serves out/)
 */
test.skip(process.env.AMAYA_BUYER !== "1", "needs the release export (AMAYA_BUYER=1 AMAYA_OUT=out-release)");

test("the site says noindex and robots.txt disallows everything", async ({ page, request }) => {
  await page.goto("/story/");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toMatch(/Disallow:\s*\/\s*$/m);
});

test("developer hooks and variant parameters do nothing", async ({ page }) => {
  const requested: string[] = [];
  page.on("request", (r) => requested.push(r.url()));
  await page.goto("/?tower=B&floor=12&unit=B-1201&view=tour&walk=live&m=v0&t=webp&fx=slow&debug=transitions");
  await page.waitForTimeout(4000);
  expect(await page.evaluate(() => typeof (window as unknown as Record<string, unknown>).__liveWalk)).toBe("undefined");
  expect(requested.some((u) => /simplex_v0|\.webp\?|_v0\./.test(u) && u.includes("/live3d/"))).toBe(false);
});

test("duplex homes show a plan and a pending note, never an unapproved walkthrough", async ({ page }) => {
  await page.goto("/?tower=A&floor=16&unit=A-1601&view=plan");
  await expect(page.getByTestId("tour-pending")).toBeVisible();
  await expect(page.getByRole("button", { name: "Step inside" })).toHaveCount(0);
  await page.goto("/?tower=A&floor=16&unit=A-1601&view=tour");
  await expect(page).not.toHaveURL(/view=tour/);
});

test("desktop opens live 3D (labelled a prototype) by default, and the photo walkthrough is one click away", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "desktop behaviour (phones keep the panorama)");
  await page.goto("/?tower=B&floor=12&unit=B-1201&view=tour");
  await expect(page.getByTestId("live-walk")).toBeVisible({ timeout: 30_000 });
  await page.waitForSelector("[data-testid=live-walk][data-phase=live]", { timeout: 60_000 });
  await expect(page.getByTestId("ctx-tag")).toContainText("prototype");
  await expect(page.getByTestId("live-hint")).toContainText("or arrows to walk");
  await page.getByTestId("live-use-photo").click();
  await expect(page.getByTestId("walk-root")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("live-walk-enter")).toBeVisible();
});

test("the story enquiry keeps what the buyer typed and says nothing was sent", async ({ page }) => {
  await page.goto("/story/");
  const form = page.getByRole("form", { name: "Enquire" });
  await form.getByRole("button", { name: "Prepare my message" }).click();
  await expect(form).toContainText("Enter your name.");
  await form.getByLabel(/name/i).first().fill("Test Buyer");
  await form.getByLabel(/phone|email|contact/i).first().fill("test@example.com");
  await form.getByRole("checkbox").check();
  await form.getByRole("button", { name: "Prepare my message" }).click();
  await expect(page.getByTestId("story-enquiry-pending")).toContainText("nothing has been sent");
  await expect(page.getByText("Test Buyer").first()).toBeVisible();
});

test("an unknown address shows the not-found page", async ({ request }) => {
  expect((await request.get("/definitely-not-a-page/")).status()).toBe(404);
});
