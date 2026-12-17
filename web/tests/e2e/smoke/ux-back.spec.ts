import { openStory } from "../phone-views";
import { expect, test, type Page } from "@playwright/test";

// WP-U2 (ux/02 §1.5): one Back. Each row starts at a stage, presses Escape (the same function as the Back button) and asserts the URL
// the parent stage gives. The overlay Back buttons are asserted by label. Rows that need a file outside WP-U2's ownership are fixme
// with the handover they wait on (HANDOVERS, WP-U2 rows).

const UNIT_B2101 = "tower=B&floor=21&unit=B-2101";

async function open(page: Page, qs: string) {
  await page.goto(`/?${qs}`);
  await expect(page.locator("main.app")).toHaveAttribute("data-opening", "done", { timeout: 30_000 });
}
const params = (page: Page) => new URL(page.url()).searchParams;
const escape = (page: Page) => page.keyboard.press("Escape");

test.describe("WP-U2 Escape goes to the parent (table, ux/02 §1.5)", () => {
  test("tower -> overview", async ({ page }) => {
    await open(page, "tower=B");
    await escape(page);
    await expect.poll(() => params(page).get("tower")).toBeNull();
  });

  test("floor -> tower", async ({ page }) => {
    await open(page, "tower=B&floor=21");
    await escape(page);
    await expect.poll(() => params(page).get("floor")).toBeNull();
    expect(params(page).get("tower")).toBe("B");
  });

  test("home -> floor, labelled Back to floor 21", async ({ page }) => {
    await open(page, UNIT_B2101);
    await expect(page.getByRole("button", { name: "Back to floor 21" })).toBeVisible();
    await escape(page);
    await expect.poll(() => params(page).get("unit")).toBeNull();
    expect(params(page).get("floor")).toBe("21");
  });

  test("plan -> home of the same unit, labelled Back to B-2101 (first control in the sheet)", async ({ page }, info) => {
    await open(page, `${UNIT_B2101}&view=plan`);
    const back = page.getByTestId("plan-back");
    await expect(back).toContainText("Back to B-2101");
    if (info.project.name === "phone") {
      // WP-U2 AC: at 390 px the plan's Back is the first focusable control in the sheet
      const first = page.locator('[data-testid="plansheet"] button, [data-testid="plansheet"] [tabindex="0"]').first();
      await expect(first).toHaveAttribute("data-testid", "plan-back");
    }
    await escape(page);
    await expect.poll(() => params(page).get("view")).toBeNull();
    expect(params(page).get("unit")).toBe("B-2101");
  });

  test("plan Back button goes to the same place as Escape", async ({ page }) => {
    await open(page, `${UNIT_B2101}&view=plan`);
    await page.getByTestId("plan-back").click();
    await expect.poll(() => params(page).get("view")).toBeNull();
    expect(params(page).get("unit")).toBe("B-2101");
  });

  test("outlook from the plan -> the plan (outlook Back names the plan)", async ({ page }) => {
    await open(page, `${UNIT_B2101}&view=plan`);
    await page.getByRole("button", { name: "Indicative view from this side" }).click();
    await expect.poll(() => params(page).get("view")).toBe("outlook");
    await expect(page.getByTestId("outlook-back")).toHaveText(/Back to the plan/);
    await escape(page);
    await expect.poll(() => params(page).get("view")).toBe("plan");
  });

  test("outlook from the home -> the home (outlook Back names the home)", async ({ page }) => {
    await open(page, `${UNIT_B2101}&view=outlook`);
    await expect(page.getByTestId("outlook-back")).toHaveText(/Back to B-2101/);
    await escape(page);
    await expect.poll(() => params(page).get("view")).toBeNull();
  });

  test("walkthrough -> the plan of the same home (Step inside opens the living room, G-1)", async ({ page }) => {
    await open(page, `${UNIT_B2101}&view=plan`);
    await page.getByRole("button", { name: "Step inside", exact: true }).click();
    await expect.poll(() => params(page).get("view")).toBe("tour");
    expect(params(page).get("room")).toBe("s2");
    await escape(page);
    await expect.poll(() => params(page).get("view")).toBe("plan");
  });

  test("Towers closes a plan, a walkthrough, an outlook and a story (J-15)", async ({ page }) => {
    for (const view of ["plan", "outlook"] as const) {
      await open(page, `${UNIT_B2101}&view=${view}`);
      await expect(page.locator("main.app")).toHaveAttribute("data-overlay", view);
      await page.getByRole("button", { name: /back to the towers/ }).click();
      await expect(page.locator("main.app")).not.toHaveAttribute("data-overlay", /.+/);
    }
    await open(page, `${UNIT_B2101}&view=tour&room=s2`);
    await page.getByRole("button", { name: /back to the towers/ }).click();
    await expect.poll(() => params(page).get("view")).toBeNull();
  });

  test("a room label on the plan opens that room of the walkthrough (Bedroom 2 -> s7)", async ({ page }) => {
    await open(page, `${UNIT_B2101}&view=plan`);
    await page.getByRole("button", { name: "Step inside here: Bedroom 2" }).click();
    await expect.poll(() => params(page).get("view"), { timeout: 5_000 }).toBe("tour");
    expect(params(page).get("room")).toBe("s7");
  });

  test("story from the plan -> the plan, labelled Back to the plan", async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, `${UNIT_B2101}&view=plan`);
    await openStory(page);   // the top bar's Project story is a link (a.mode-story)
    await expect(page.locator("main.app")).toHaveAttribute("data-overlay", "story", { timeout: 60_000 });
    await expect(page.locator(".st-re3d").first()).toHaveText("Back to the plan");   // fix phase (BUG-10): the story has no header of its own; this is its way back
    await escape(page);
    await expect(page.locator("main.app")).toHaveAttribute("data-overlay", "plan", { timeout: 60_000 });
  });

  test("browser Back from the plan returns to the home URL (previous journey step)", async ({ page }) => {
    await open(page, UNIT_B2101);
    await page.getByRole("button", { name: "Open the floor plan" }).click();
    await expect.poll(() => params(page).get("view"), { timeout: 30_000 }).toBe("plan");
    await page.goBack();
    await expect.poll(() => params(page).get("view")).toBeNull();
    expect(params(page).get("unit")).toBe("B-2101");
  });

});
