import type { Page } from "@playwright/test";

// WP-M (NEW-11): on a phone the chip row is replaced by one "Views" button that opens the same list (rows .views-row).
// pickView clicks a view by its label on either layout: the chip on desktop, Views then the row on a phone. The assertions stay the same.
export async function pickView(page: Page, label: string) {
  // Sprint 2026-12-04: the site nav has one "Views" menu (phone: "Menu") that holds the exterior views; the legacy chip row and
  // .views-btn remain for the ?p7ui path and are still honoured.
  const menu = page.locator(".sn-menu-btn");
  await page.locator(".sn-menu-btn, .views-btn, .chip").first().waitFor({ timeout: 60_000 });
  if (await menu.isVisible()) {
    if ((await menu.getAttribute("aria-expanded")) !== "true") await menu.click();
    await page.locator(".sn-menu button", { hasText: label }).first().click();
    return;
  }
  const btn = page.locator(".views-btn");
  if (await btn.isVisible()) {
    if ((await btn.getAttribute("aria-expanded")) !== "true") await btn.click();
    await page.locator(".views-row", { hasText: label }).click();
    return;
  }
  await page.locator(".chip", { hasText: label }).click();
}

// WP-M: on a phone the walkthrough room list sits behind a "Rooms" toggle (tour2.css). Opens it when it is shown and closed; no-op on desktop.
export async function openRooms(page: Page) {
  const t = page.locator(".tour-rooms-toggle");
  await t.waitFor({ state: "attached", timeout: 20_000 }).catch(() => {});
  if ((await t.isVisible()) && (await t.getAttribute("aria-expanded")) !== "true") await t.click();
}

/** A walkthrough room by its visible name: opens the phone room list first, then clicks. */
export async function pickRoom(page: Page, label: string) {
  await openRooms(page);
  await page.locator(".tour-room", { hasText: label }).click();
}

/** Time of day (Sprint 2026-12-04): the presets are a row inside the Views menu. Opens it and picks one by its label. */
export async function pickLight(page: Page, label: string) {
  const menu = page.locator(".sn-menu-btn");
  if ((await menu.getAttribute("aria-expanded")) !== "true") await menu.click();
  await page.locator(".sn-menu-row button", { hasText: new RegExp(`^${label}$`) }).click();
}

/** Story (Sprint 2026-12-04): a top-row link on desktop, inside the Menu on a phone. */
export async function openStory(page: Page) {
  const link = page.locator(".sn-links").getByRole("button", { name: "Story", exact: true });
  if (await link.isVisible().catch(() => false)) { await link.click(); return; }
  await page.locator(".sn-menu-btn").click();
  await page.locator(".sn-menu").getByRole("button", { name: "Story", exact: true }).click();
}

/** Location map (Sprint 2026-12-04): an item of the Views menu. */
export async function openLocation(page: Page) {
  const menu = page.locator(".sn-menu-btn");
  if ((await menu.getAttribute("aria-expanded")) !== "true") await menu.click();
  await page.locator(".sn-menu button", { hasText: "Location map" }).click();
}

/** Choose a tower from the list. Redesign 2026-12-03: on desktop the list is not on screen by default, so the Towers link opens it first; a phone keeps its sheet. */
export async function chooseTower(page: Page, id: string) {
  const btn = page.locator(".tower-btn", { hasText: `Tower ${id}` });
  if (!(await btn.isVisible().catch(() => false))) await page.getByRole("button", { name: "Towers", exact: true }).first().click();
  await btn.click();
}
