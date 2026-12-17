import { test, expect, type Page } from "@playwright/test";
import { pickView } from "../phone-views";

// WP-U1 (ux/02 §1.1, §1.2, §1.4, §2.1, §2.3, §2.4, §2.5, §2.11): context bar, tab order, light row, dimmed floors, home cards, home panel.

async function ready(page: Page, url = "/") {
  await page.goto(url);
  await page.keyboard.press("Shift").catch(() => {});      // skip the opening (a deep link skips it too)
  await page.waitForSelector("main[data-opening=done]", { timeout: 60_000 });
  await page.waitForSelector(".sn-menu-btn, .views-btn, .chip", { timeout: 60_000 });   // WP-M: the phone has the Views button, not the chip row
}

const settled = (page: Page) => expect(page.locator("main")).not.toHaveAttribute("data-moving", /.*/, { timeout: 30_000 });

test.describe("WP-U1 context bar", () => {
  test("the context bar names each stage; the current crumb carries aria-current", async ({ page }, info) => {
    test.skip(info.project.name === "phone", "phone collapses the bar: see the phone test");
    await ready(page, "/");
    const ctx = page.getByTestId("context");
    await expect(ctx.locator("[aria-current=page]")).toHaveText("AMAYA");
    await page.goto("/?tower=B");
    await ready(page, "/?tower=B");
    await expect(page.getByTestId("context")).toHaveText(/AMAYA\s*›\s*Tower B/);
    await expect(page.getByTestId("context").locator("[aria-current=page]")).toHaveText("Tower B");
    await ready(page, "/?tower=B&floor=21");
    await expect(page.getByTestId("context").locator("[aria-current=page]")).toHaveText("Floor 21");
    await ready(page, "/?tower=B&floor=21&unit=B-2101");
    await expect(page.getByTestId("context")).toHaveText(/AMAYA\s*›\s*Tower B\s*›\s*Floor 21\s*›\s*B-2101/);
    await expect(page.getByTestId("context").locator("[aria-current=page]")).toHaveText("B-2101");
  });

  test("the panel no longer carries its own breadcrumb (one breadcrumb only)", async ({ page }) => {
    await ready(page, "/?tower=B&floor=21");
    await expect(page.locator(".panel .crumbs")).toHaveCount(0);
  });

  test("phone: the context bar collapses to ‹ Parent · Current", async ({ page }, info) => {
    test.skip(info.project.name !== "phone", "phone only");
    await ready(page, "/?tower=B&floor=21");
    await expect(page.getByTestId("context")).toContainText("‹ Tower B");
    await expect(page.getByTestId("context").locator("[aria-current=page]")).toHaveText("Floor 21");
  });

  test("a crumb is a button that goes to its level", async ({ page }, info) => {
    test.skip(info.project.name === "phone", "desktop crumbs");
    await ready(page, "/?tower=B&floor=21&unit=B-2101");
    await page.getByTestId("context").getByRole("button", { name: "Floor 21", exact: true }).click();
    await expect(page).toHaveURL(/tower=B/);
    await expect(page).toHaveURL(/floor=21/);
    await expect(page).not.toHaveURL(/unit=/);
  });
});

test.describe("WP-U1 tab order and the key plan", () => {
  test("tab order runs brand, places, Views, Enquire; the key-plan dots are not tab stops", async ({ page }, info) => {
    test.skip(info.project.name === "phone", "desktop tab order");
    await ready(page, "/?tower=B&floor=21");
    await page.locator("body").click({ position: { x: 5, y: 5 } }).catch(() => {});
    const seq: string[] = [];
    for (let i = 0; i < 14; i++) {
      await page.keyboard.press("Tab");
      seq.push(await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el) return "none";
        if (el.classList.contains("sn-brand")) return "brand";
        if (el.closest(".sn-links")) return "place";
        if (el.classList.contains("sn-menu-btn")) return "views";
        if (el.classList.contains("sn-enquire")) return "enquire";
        if (el.closest(".ctx")) return "ctx";
        if (el.closest(".keyplan")) return "keyplan";
        return el.tagName + "." + el.className;
      }));
    }
    expect(seq).not.toContain("keyplan");
    const first = (k: string) => seq.indexOf(k);
    expect(first("brand")).toBeGreaterThanOrEqual(0);
    expect(first("place")).toBeGreaterThan(first("brand"));
    expect(first("views")).toBeGreaterThan(first("place"));
    expect(first("enquire")).toBeGreaterThan(first("views"));
    // redesign: the key plan is gone on desktop; the view dock's sides are real buttons (in the tab order, unlike the old plan dots)
    await expect(page.locator(".keyplan-svg")).toHaveCount(0);
    expect(await page.locator('[data-testid="view-dock"] button.dock-btn').count()).toBeGreaterThan(0);
  });
});

test.describe("WP-U1 light row", () => {
  // Sprint 2026-12-04: the light row is the "Time of day" section of the Views menu; a view without renders shows the reason in its place.
  const labelsOf = async (page: import("@playwright/test").Page) => {
    await page.locator(".sn-menu-btn").click();
    const labels = await page.locator(".sn-menu-sec", { has: page.locator("h2", { hasText: "View the towers from" }) }).locator("button").allTextContents();
    await page.keyboard.press("Escape");
    return labels;
  };
  test("after each view settles the time-of-day row is present; views without renders say why", async ({ page }, info) => {
    test.skip(info.project.name === "phone", "desktop menu");
    await ready(page, "/");
    const labels = await labelsOf(page);
    expect(labels.length).toBeGreaterThanOrEqual(4);
    for (const label of labels) {
      await pickView(page, label);
      await settled(page);
      await page.locator(".sn-menu-btn").click();
      const rows = await page.locator(".sn-menu-row button").count();
      // fix phase (BUG-04, D3): where no renders exist the row is simply absent, with no explanatory note
      if (rows === 0) await expect(page.locator(".sn-menu-note")).toHaveCount(0);
      else await expect(page.locator(".sn-menu-row button").first()).toBeVisible();
      await page.keyboard.press("Escape");
    }
  });

  test("a view without renders shows no time-of-day row and no note about it", async ({ page }, info) => {
    test.skip(info.project.name === "phone", "desktop menu");
    await ready(page, "/");
    await pickView(page, "Balconies");
    await settled(page);
    await page.locator(".sn-menu-btn").click();
    await expect(page.locator(".sn-menu-note")).toHaveCount(0);
    await expect(page.locator(".sn-menu-row button")).toHaveCount(0);
  });
});
