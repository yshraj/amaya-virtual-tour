import { expect, test, type Page } from "@playwright/test";

// WP-M (phone launch blockers, ux/03_MOBILE_REVIEW.md NEW-8..NEW-13, HANDOVERS U1-T2 / U2-H8 / U3 phone notes).
// Phone project only (Pixel 7 device, viewport set here to the brief's 390x844). Desktop has its own specs.

const UNIT_B2101 = "tower=B&floor=21&unit=B-2101";
const UNIT_B1201 = "tower=B&floor=12&unit=B-1201";

async function open(page: Page, qs: string) {
  await page.goto(`/?${qs}`);
  await expect(page.locator("main.app")).toHaveAttribute("data-opening", "done", { timeout: 40_000 });
}

test.describe("WP-M phone (390x844)", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test.beforeEach(async ({}, info) => {
    test.skip(info.project.name !== "phone", "phone project only");
  });

  test("landing: no horizontal overflow; Views opens 44 px rows; a row changes the view", async ({ page }) => {
    await open(page, "");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await expect(page.locator(".shots")).toHaveCount(0);            // the chip row is replaced on a phone
    await expect(page.locator(".keyplan-svg")).toHaveCount(0);      // and so is the key plan
    const views = page.locator(".sn-menu-btn");
    await expect(views).toBeVisible();
    await expect(views).toHaveAttribute("aria-expanded", "false");
    await views.click();
    const rows = page.locator(".sn-menu-sec", { has: page.locator("h2", { hasText: "View the towers from" }) }).locator("button");
    await expect(rows).toHaveCount(6);
    for (const r of await rows.all()) {
      const box = await r.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
    const before = new URL(page.url()).searchParams.get("shot");
    await rows.nth(1).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("shot"), { timeout: 20_000 }).not.toBe(before);
  });

  test("home sheet: Open the floor plan is visible without scrolling the sheet", async ({ page }) => {
    await open(page, UNIT_B2101);
    const btn = page.getByRole("button", { name: "Open the floor plan" });
    await expect(btn).toBeVisible();
    const box = await btn.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y + box!.height).toBeLessThanOrEqual(844);
  });

  test("plan: Step inside and Enquire are in the sticky bar at load; Back is the first focusable control", async ({ page }) => {
    await open(page, `${UNIT_B2101}&view=plan`);
    const bar = page.locator(".ps-primary");
    await expect(bar).toBeVisible();
    const box = await bar.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y + box!.height).toBeLessThanOrEqual(844);
    await expect(bar.getByRole("button", { name: "Step inside", exact: true })).toBeInViewport();
    await expect(page.getByRole("button", { name: "Enquire", exact: true })).toBeInViewport();
    const first = page.locator('[data-testid="plansheet"] button, [data-testid="plansheet"] [tabindex="0"]').first();
    await expect(first).toHaveAttribute("data-testid", "plan-back");
  });

  test("Location, Story, Outlook and Enquire open and close on a phone", async ({ page }) => {
    await open(page, "view=location");
    await page.getByRole("button", { name: /back to the towers/ }).click();
    await expect(page.locator("main.app")).toHaveAttribute("data-mode", "hero", { timeout: 20_000 });

    await open(page, "view=story");
    await expect(page.locator(".story-scroll")).toBeVisible();
    await page.locator(".st-re3d").click();   // the story's way back ("Back to the images"), now in its footer (BUG-10: no header of its own)
    await expect(page.locator(".story-scroll")).toHaveCount(0, { timeout: 20_000 });

    await open(page, `${UNIT_B2101}&view=outlook`);
    await page.locator(".ol-back").click();
    await expect.poll(() => new URL(page.url()).searchParams.get("view"), { timeout: 20_000 }).toBeNull();

    await open(page, UNIT_B2101);
    await page.getByRole("button", { name: "Enquire", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  });

  // WP-M target scan (ux/03 "touch targets"): every visible interactive element is at least 44x44, except a named allowlist.
  // Allowlist (reasons in HANDOVERS WP-M): map markers and MapLibre controls (the place list is the touch route), plan SVG room labels
  // (Step inside and the room list are the route), the walkthrough Next links (36 px; growing them covers the note), the consent
  // checkbox (its label is the target). Off-screen controls are not scanned (the filter below). Story card links and tabs are below the fold.
  const ALLOW = ".maplibregl-marker, .maplibregl-ctrl, .map-lm, .pd-room, .tour2-next-btn, .st-check input";
  const tooSmall = (page: Page) => page.evaluate((allow) => {
    const out: string[] = [];
    document.querySelectorAll('button, a[href], [role="button"], input, select, textarea, [tabindex="0"]').forEach((el) => {
      const h = el as HTMLElement, r = h.getBoundingClientRect(), cs = getComputedStyle(h);
      if (r.width === 0 || r.height === 0 || cs.visibility === "hidden" || cs.display === "none") return;
      if (r.bottom < 0 || r.top > innerHeight) return;               // off screen: a list row or a closed sheet
      if (h.closest(allow)) return;
      if (r.width < 44 || r.height < 44) out.push(`${(h.textContent || h.getAttribute("aria-label") || h.className.toString()).trim().slice(0, 30)} ${Math.round(r.width)}x${Math.round(r.height)}`);
    });
    return out;
  }, ALLOW);
  test("touch targets: every visible control is 44 px, except the named exceptions", async ({ page }) => {
    const pages = [
      ["landing", ""], ["home", UNIT_B2101], ["plan", `${UNIT_B2101}&view=plan`], ["walkthrough", `${UNIT_B1201}&view=tour`],
      ["outlook", `${UNIT_B2101}&view=outlook`], ["location", "view=location"], ["story", "view=story"],
    ] as const;
    const failures: Record<string, string[]> = {};
    for (const [name, qs] of pages) {
      await open(page, qs);
      if (name === "walkthrough") await page.locator(".tour-rooms-toggle").waitFor({ timeout: 20_000 }).catch(() => {});
      await shot(page, `${name}_390x844`);
      const bad = await tooSmall(page);
      if (bad.length) failures[name] = bad;
    }
    expect(failures).toEqual({});
  });

});

test.describe("WP-M phone 360x740", () => {
  test.use({ viewport: { width: 360, height: 740 } });
  test.beforeEach(async ({}, info) => {
    test.skip(info.project.name !== "phone", "phone project only");
  });

  test("360x740: the plan drawing clears the top bar; the sticky actions and the home action are on screen", async ({ page }) => {
    await open(page, `${UNIT_B2101}&view=plan`);
    const bar = await page.locator(".topbar").boundingBox();
    const drawing = await page.locator(".ps-drawing").first().boundingBox();
    expect(bar).not.toBeNull();
    expect(drawing).not.toBeNull();
    expect(drawing!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height - 1);       // U2-H8: the drawing is below the bar
    await expect(page.locator(".ps-primary")).toBeInViewport();
    await shot(page, "plan_360x740");
    await open(page, UNIT_B2101);
    const home = await page.getByRole("button", { name: "Open the floor plan" }).boundingBox();
    expect(home).not.toBeNull();
    expect(home!.y + home!.height).toBeLessThanOrEqual(740);
  });
});

// Screenshots for review: only when WPM_SHOTS names a folder (no path is committed here).
async function shot(page: Page, name: string) {
  const dir = process.env.WPM_SHOTS;
  if (!dir) return;
  await page.screenshot({ path: `${dir}/${name}.png` });
}
