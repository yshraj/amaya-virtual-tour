import { expect, test, type Page } from "@playwright/test";
import { pickView, chooseTower } from "../phone-views";
import AxeBuilder from "@axe-core/playwright";

// M3: clickable hero. Journey tower -> floor -> home from the panel AND from the image, URL state, Esc/back, honesty rules.
type Pt = { x: number; y: number } | null;
const pointFor = (page: Page, want: { home?: string; tower?: string }) =>
  page.evaluate((w) => (window as unknown as { __amayaStill: { pointFor: (w: unknown) => Pt } }).__amayaStill.pointFor(w), want);
const ready = async (page: Page, url = "/") => {
  const external: string[] = [];
  page.on("request", (r) => { const u = r.url(); if (!u.startsWith("http://127.0.0.1") && !u.startsWith("data:") && !u.startsWith("blob:")) external.push(u); });
  await page.goto(url);
  await page.waitForSelector(".still-img.is-loaded");
  // a plain visit plays the arrival first; a tap during it only speeds it up (15 §15.5, playbook L-52)
  await page.waitForSelector('main.app[data-opening="done"]', { timeout: 30_000 });
  await page.waitForFunction(() => !!(window as unknown as { __amayaStill?: unknown }).__amayaStill);
  return external;
};

test("journey from the panel: tower -> floor -> home, Esc and Back step back", async ({ page }) => {
  const external = await ready(page);
  await expect(page.locator(".tower-btn")).toHaveCount(3);
  await chooseTower(page, "B");
  await expect(page).toHaveURL(/tower=B/);
  await expect(page.locator(".floor-cell")).toHaveCount(30);
  await page.locator(".floor-cell", { hasText: /^12$/ }).click();
  await expect(page.locator(".home-btn")).toHaveCount(4);
  await page.locator(".home-btn").first().click();
  await expect(page).toHaveURL(/unit=B-1201/);
  await expect(page.locator(".panel .title")).toHaveText(/^(North|South)(-(east|west))? 3 BHK$/);   // fix phase (BUG-08): the corner name, as in the home list
  // F4: no area, price or availability values anywhere in the panel (the disclaimer sentence itself is allowed).
  await expect(page.locator(".panel")).not.toContainText(/\d\s*(m2|m²|sq\.? ?ft)|₹|\bRs\.?\s*\d|\b(sold|booked|available now)\b/i);
  await expect(page.locator(".panel")).not.toContainText(/₹|\brs\.?\s?\d|\d\s?(sq\.?\s?(ft|m)|sqft|carpet)|available now/i);   // the facts table was removed in the redesign; the honesty rule stands for the whole card
  await page.keyboard.press("Escape");
  await expect(page).not.toHaveURL(/unit=/);
  await page.goBack();
  await expect(page).toHaveURL(/unit=B-1201/);
  expect(external).toEqual([]);
});

test("journey from the image: click a tower, then a home in the still", async ({ page }) => {
  await ready(page);
  const pt = await pointFor(page, { tower: "C" });
  expect(pt).not.toBeNull();
  await page.mouse.click(pt!.x, pt!.y);
  await expect(page).toHaveURL(/tower=C/);
  await page.waitForTimeout(100);
  const home = await pointFor(page, { home: "C-2203" });
  if (home) {
    await page.mouse.click(home.x, home.y);
    await expect(page).toHaveURL(/unit=C-2203/);
  } else {
    test.info().annotations.push({ type: "note", description: "C-2203 not visible in this shot/viewport" });
  }
});

test("deep links: excluded home is not selectable and says why; provisional home is flagged", async ({ page }) => {
  await ready(page, "/?tower=A&floor=18&unit=A-1801");
  await expect(page).not.toHaveURL(/unit=A-1801/);
  await expect(page).toHaveURL(/tower=A/);
  await expect(page.locator(".toast")).toContainText(/being confirmed/i);
  await page.goto("/?unit=B-30N");
  await page.waitForSelector(".still-img.is-loaded");
  await expect(page.locator(".panel .note")).toContainText(/provisional/i);
  await expect(page.locator(".panel")).toContainText(/interpreted/i);
});

test("shots switch and are restored from the URL (gallery views open as the screen's own pair)", async ({ page }, info) => {
  const P = info.project.name === "phone" ? "_P" : "";
  await ready(page, "/?shot=NBHD");
  await expect(page.locator('[data-testid="still"]')).toHaveAttribute("data-shot", `NBHD${P}`);
  await pickView(page, "Balconies");                 // travels: back to the side, round, out
  await expect(page).toHaveURL(new RegExp(`shot=BALC${P}(&|$)`), { timeout: 45_000 });
  await expect(page.locator('[data-testid="still"]')).toHaveAttribute("data-shot", `BALC${P}`, { timeout: 45_000 });
  await expect(page.locator('[data-testid="turn"]')).toHaveCount(0, { timeout: 20_000 });
  await page.reload();
  await expect(page.locator('[data-testid="still"]')).toHaveAttribute("data-shot", `BALC${P}`, { timeout: 20_000 });
});

test("accessibility: no serious or critical axe violations on the hero, tower and home views", async ({ page }) => {
  for (const url of ["/", "/?tower=B", "/?tower=B&floor=12&unit=B-1201"]) {
    await ready(page, url);
    await page.waitForTimeout(1400);   // the UI layer fades in over 0.9 s after the arrival; axe must sample the resting colours
    const r = await new AxeBuilder({ page }).analyze();
    const bad = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(bad.map((v) => `${v.id}: ${v.help} ${v.nodes.map((n) => n.target.join(" ") + " " + JSON.stringify(n.any[0]?.data ?? {}).slice(0, 160)).join(" | ")}`), url).toEqual([]);
  }
});
