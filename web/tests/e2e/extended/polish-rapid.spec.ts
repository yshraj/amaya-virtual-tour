import { expect, test, type Page } from "@playwright/test";
import { usePanoWalk } from "../classic";

// owner decision 2026-12-08: desktop opens live 3D by default; this spec covers the panorama walkthrough, so it pins ?walk=pano
usePanoWalk(test);

/*
 * Polish 2026-12-08: regressions for the rapid-interaction and transition-state fixes (docs/amaya-frontend-polish-2026-12-08).
 *   D1 plan -> walkthrough: the bridge is in the same paint as the plan leaving (no frame of bare exterior between them)
 *   D2 the status line names the destination in plain words and is empty once the camera has arrived (also on the location map)
 *   D4 the dock shows the buyer's last press while the camera travels, not the side being left
 *   D5 three fast "Next room" presses move three rooms
 * Desktop only (the dock and the bridge are desktop surfaces).
 */
test.skip(({ viewport }) => (viewport?.width ?? 0) < 1200, "desktop surfaces");

async function landed(page: Page) {
  await page.goto("/");
  await expect(page.locator("main.app")).toHaveAttribute("data-opening", "done", { timeout: 40_000 });
  await page.waitForTimeout(600);
}
const pressed = (page: Page) => page.locator(".dock-btn[aria-pressed=true]");

test("D4: the dock highlight follows the last press during the move, and lands there", async ({ page }) => {
  await landed(page);
  await expect(pressed(page)).toHaveText("East");
  // read on the same task as the press (no waiting): the highlight must already be on the side just asked for
  const pressAndRead = (name: string) => page.evaluate((n) => {
    const b = [...document.querySelectorAll<HTMLButtonElement>(".dock-btn")].find((x) => x.textContent === n)!;
    b.click();
    return new Promise<string>((r) => requestAnimationFrame(() => r(document.querySelector(".dock-btn[aria-pressed=true]")?.textContent ?? "")));
  }, name);
  expect(await pressAndRead("West")).toBe("West");
  await page.waitForTimeout(150);
  expect(await pressAndRead("North-east")).toBe("North-east");
  await expect(page.locator("main.app")).not.toHaveAttribute("data-moving", "1", { timeout: 20_000 });
  await expect(pressed(page)).toHaveText("North-east");
  await expect(page).toHaveURL(/shot=OL1/);
});

test("D2: the status line names where the camera is going, and clears on the map", async ({ page }) => {
  await landed(page);
  const status = page.getByTestId("move-status");
  const seen = new Set<string>();
  await page.locator(".sn-menu-btn").first().click();
  await page.getByRole("button", { name: /location map/i }).first().click();
  for (let i = 0; i < 40 && !(await page.locator('main.app[data-mode="location"]').count()); i++) { seen.add((await status.textContent()) ?? ""); await page.waitForTimeout(150); }
  await expect(page.locator("main.app")).toHaveAttribute("data-mode", "location", { timeout: 20_000 });
  for (const s of seen) expect(s, "never a caption after 'Going to'").not.toMatch(/Going to From|Loading From/);
  expect([...seen].some((s) => /the location map/.test(s))).toBe(true);
  await expect(status).toHaveText("", { timeout: 8_000 });
});

test("D5: three fast Next room presses move three rooms", async ({ page }) => {
  await page.goto("/?view=tour&tower=B&floor=12&unit=B-1201");
  const next = page.getByTestId("walk-next");
  await next.waitFor({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  const root = page.getByTestId("walk-root");
  const start = await root.getAttribute("data-walk-chapter");
  const order: string[] = [];
  for (let i = 0; i < 3; i++) { await next.click(); await page.waitForTimeout(120); }
  // the chapters it passes, until it rests
  for (let i = 0; i < 60; i++) { const c = (await root.getAttribute("data-walk-chapter")) ?? ""; if (order[order.length - 1] !== c) order.push(c); await page.waitForTimeout(150); }
  const rooms = order.filter((c) => c !== start);
  expect(rooms.length, `rooms passed: ${order.join(" > ")}`).toBe(3);
});

test("D1: Step inside from the plan never paints the bare exterior between the plan and the bridge", async ({ page }) => {
  await page.goto("/?view=plan&tower=B&floor=12&unit=B-1201");
  const step = page.getByRole("button", { name: /step inside/i }).first();
  await step.waitFor({ timeout: 20_000 });
  await page.waitForTimeout(1200);
  // click, then sample the next animation frames: the plan sheet or the bridge must cover every one
  const gaps = await page.evaluate(async () => {
    const b = [...document.querySelectorAll("button")].find((x) => /step inside/i.test(x.textContent ?? ""))!;
    b.click();
    const bad: number[] = [];
    for (let f = 0; f < 6; f++) {
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const plan = document.querySelector(".plansheet");
      const bridge = document.querySelector('[data-testid="walk-bridge"]');
      // the exterior's home card must not show through the bridge layer (it is transparent until its picture paints)
      const card = document.querySelector<HTMLElement>("#amaya-panel");
      const cardShown = !!card && getComputedStyle(card).display !== "none" && Number(getComputedStyle(card).opacity) > 0.05;
      if (!plan && (!bridge || cardShown)) bad.push(f);
    }
    return bad;
  });
  expect(gaps, "frames where the plan is gone and the exterior card shows (or no bridge)").toEqual([]);
  await expect(page).toHaveURL(/view=tour/);
});

/*
 * Polish pass 2 regressions:
 *   P2-1 the /story/ page scrolls (the app's fixed, overflow-hidden document had locked it)
 *   P2-2 PageDown in the walkthrough glides to the next room (it used to nudge the scroll by a fraction of a room)
 *   P2-3 the Credits dialog opens at its top (focus on its last button used to scroll it to the bottom)
 */
test("P2-1: the story page scrolls", async ({ page }) => {
  await page.goto("/story/");
  await page.waitForTimeout(1500);
  await page.mouse.move(700, 500);
  await page.mouse.wheel(0, 1200);
  await expect.poll(() => page.evaluate(() => document.scrollingElement?.scrollTop ?? 0)).toBeGreaterThan(400);
});

test("P2-2: PageDown in the walkthrough moves to the next room", async ({ page }) => {
  await page.goto("/?view=tour&tower=B&floor=12&unit=B-1201");
  await page.getByTestId("walk-next").waitFor();
  await page.waitForTimeout(1500);
  const root = page.getByTestId("walk-root");
  const first = await root.getAttribute("data-walk-chapter");
  await page.keyboard.press("PageDown");
  await expect.poll(() => root.getAttribute("data-walk-chapter"), { timeout: 8000 }).not.toBe(first);
});

test("P2-3: the Credits dialog opens at its top", async ({ page }) => {
  await landed(page);
  await page.getByRole("button", { name: "Credits" }).first().click();
  const dlg = page.getByRole("dialog", { name: "Credits" });
  await expect(dlg).toBeVisible();
  await page.waitForTimeout(400);
  expect(await dlg.evaluate((el) => el.scrollTop)).toBe(0);
});
