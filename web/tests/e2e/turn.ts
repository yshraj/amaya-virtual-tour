import type { Page } from "@playwright/test";

const pending = new WeakMap<Page, { to: number; at: number }>();

/**
 * Turn the view to the next or previous side. Redesign 2026-12-03: on desktop the turn arrows are replaced by the view dock (ViewDock.tsx),
 * whose first four buttons are the sides in order; a phone keeps the arrows. Both call the same move engine, so specs that drove the arrows
 * drive the dock through this helper and exercise the same moves.
 */
export async function turn(page: Page, dir: 1 | -1) {
  const arrows = page.locator(".orbit-btn");
  if (await arrows.count()) { await arrows.nth(dir === 1 ? 1 : 0).click(); return; }
  const sides = page.locator('[data-testid="view-dock"] .dock-btn:not(.dock-rule)');
  const names = await sides.evaluateAll((els) => els.slice(0, 4).map((e) => e.getAttribute("aria-pressed")));
  let i = names.indexOf("true"); if (i < 0) i = 0;
  // The arrows turned relative to the side being headed for; the dock marks the side on screen, so rapid presses chain from the last requested side.
  const last = pending.get(page);
  if (last && Date.now() - last.at < 8000) i = last.to;
  const to = (i + dir + 4) % 4;
  pending.set(page, { to, at: Date.now() });
  await sides.nth(to).click();
}
export const turnRight = (page: Page) => turn(page, 1);
export const turnLeft = (page: Page) => turn(page, -1);
