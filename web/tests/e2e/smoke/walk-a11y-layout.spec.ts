// 2026-12-14: what is behind the walk must not take the keyboard (Tab or arrows), and the walk's own controls must not cover each other in
// narrower desktop windows.
//   npm run build:test, then npm run test:smoke (or: AMAYA_OUT=out-test npx playwright test <this file> --project=desktop)
import { expect, test, type Page } from "@playwright/test";

const HOME = "?tower=A&floor=15&unit=A-1503&lift=0";
const search = (page: Page) => new URL(page.url()).search;

async function openWalk(page: Page) {
  await page.goto(`/${HOME}&walk=live`);
  await page.waitForSelector('main.app[data-opening="done"]', { timeout: 45_000 });
  await page.locator(".walk-cta-btn").click();
  await page.waitForSelector('[data-testid=live-walk][data-phase=live]', { timeout: 60_000 });
}

test.beforeEach(async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "a desktop keyboard and desktop widths");
  await page.goto("/404.html");
  const gl2 = await page.evaluate(() => !!document.createElement("canvas").getContext("webgl2"));
  test.skip(!gl2, "WebGL2 is needed to test the live walk");
});

test("Tab reaches only controls that can be seen; the home card returns to the Tab order on leaving", async ({ page }) => {
  await openWalk(page);
  const seen: string[] = [], bad: string[] = [];
  for (let i = 0; i < 45; i++) {
    await page.keyboard.press("Tab");
    const r = await page.evaluate(() => {
      const e = document.activeElement as HTMLElement | null;
      if (!e || e === document.body) return null;
      let opacity = 1, hidden = false;
      for (let n: Element | null = e; n; n = n.parentElement) { const s = getComputedStyle(n); opacity *= Number(s.opacity); if (s.visibility === "hidden") hidden = true; }
      const b = e.getBoundingClientRect(), hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
      const covered = !(hit && (e === hit || e.contains(hit) || hit.contains(e)));
      return { name: (e.getAttribute("aria-label") || e.innerText || e.tagName).trim().slice(0, 40), card: !!e.closest("#amaya-panel"), ok: !hidden && opacity > 0.05 && !covered };
    });
    if (!r) continue;
    seen.push(r.name);
    if (!r.ok || r.card) bad.push(r.name);
  }
  expect(bad).toEqual([]);
  expect(seen).toEqual(expect.arrayContaining(["Replay the lift", "Photo walkthrough", "Balcony"]));
  await page.getByTestId("live-go-S4").focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => search(page), { timeout: 20_000 }).toContain("room=s4");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  if (await page.getByTestId("live-walk").count()) await page.keyboard.press("Escape");
  await expect(page.getByTestId("live-walk")).toHaveCount(0);
  await expect(page.locator(".walk-cta-btn")).toBeFocused();
  await expect(page.locator("#amaya-panel")).toHaveCSS("visibility", "visible");
});

test("arrow keys walk; they do not turn the towers behind the walk", async ({ page }) => {
  await openWalk(page);
  for (const k of ["ArrowLeft", "ArrowRight", "ArrowRight"]) { await page.keyboard.down(k); await page.waitForTimeout(250); await page.keyboard.up(k); await page.waitForTimeout(300); }
  await page.waitForTimeout(1000);
  expect(search(page)).not.toContain("shot=");
  await expect(page.locator("body")).not.toContainText(/Going to the .* side/);
});

test("the room card, mini-plan, key hints, Controls button and room buttons do not cover each other", async ({ page }) => {
  await openWalk(page);
  const overlaps = () => page.evaluate(() => {
    const boxes = [".lw-hint", ".lw-help", ".lw-where", ".lw-map", ".lw-rooms", ".lw-mode"].flatMap((s) => { const e = document.querySelector(s); return e ? [{ s, r: e.getBoundingClientRect() }] : []; });
    const hits: string[] = [];
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => { if (Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 1 && Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 1) hits.push(`${a.s} x ${b.s}`); }));
    return hits;
  });
  for (const width of [900, 960, 1024, 1100, 1200, 1280]) {
    await page.setViewportSize({ width, height: 720 });
    const help = page.getByTestId("live-help");
    if (await help.count()) await help.click();
    await expect(page.getByTestId("live-hint")).toBeVisible();
    await page.waitForTimeout(400);
    expect(await overlaps(), `hints open at ${width}`).toEqual([]);
  }
  await page.keyboard.press("q");                       // walking or turning closes the hints
  await expect(page.getByTestId("live-help")).toBeVisible({ timeout: 15_000 });
  for (const width of [900, 960, 1024, 1100, 1200, 1280]) {
    await page.setViewportSize({ width, height: 720 });
    await page.waitForTimeout(400);
    expect(await overlaps(), `hints closed at ${width}`).toEqual([]);
  }
});
