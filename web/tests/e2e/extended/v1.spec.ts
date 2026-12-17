import { expect, test, type Page } from "@playwright/test";
import { pickView, chooseTower } from "../phone-views";
import AxeBuilder from "@axe-core/playwright";

// V1: orientation-aware hero, opening, card / sheet, plans, demo enquiry, local location mode (the live 3D viewer was removed). Every test also asserts that nothing is requested outside 127.0.0.1 (F7).
type Pt = { x: number; y: number } | null;
const watch = (page: Page) => {
  const external: string[] = [], posts: string[] = [], errors: string[] = [];
  page.on("request", (r) => {
    const u = r.url();
    if (!u.startsWith("http://127.0.0.1") && !u.startsWith("data:") && !u.startsWith("blob:")) external.push(u);
    if (r.method() !== "GET") posts.push(`${r.method()} ${u}`);
  });
  page.on("pageerror", (e) => errors.push(e.message));
  return { external, posts, errors };
};
const stillReady = (page: Page) => page.waitForSelector(".still-img.is-loaded:not(.is-prev)");

test("hero matches the screen orientation (H1d landscape, PH2 portrait) and keeps the URL clean", async ({ page }, info) => {
  const w = watch(page);
  await page.goto("/");
  await stillReady(page);
  const want = info.project.name === "phone" ? "PH2" : "H1d";
  await expect(page.locator('[data-testid="still"]')).toHaveAttribute("data-shot", want);
  expect(page.url()).not.toContain("shot=");
  await expect(page.locator(".panel")).toContainText(/330 homes in three towers, counted from the official plans/i);
  expect(w.errors).toEqual([]); expect(w.external).toEqual([]);
});

test("opening plays once on a plain visit and a key press skips it", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".opening-mark")).toHaveCount(1);
  await stillReady(page);
  await page.keyboard.press("Shift");
  await expect(page.locator(".opening-mark")).toHaveCount(0);
  await page.goto("/?tower=B");
  await stillReady(page);
  await expect(page.locator(".opening-mark")).toHaveCount(0);   // deep links skip the opening
});

test("desktop card moves away from the chosen tower", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "desktop layout");
  await page.goto("/?tower=A&floor=20");
  await stillReady(page);
  await expect(page.locator(".app")).toHaveAttribute("data-side", "right");
  await page.goto("/?tower=C&floor=20");
  await stillReady(page);
  await expect(page.locator(".app")).not.toHaveAttribute("data-side", "right");
});

test("phone sheet: peek on the overview, full after choosing a tower, handle toggles", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone layout");
  await page.goto("/");
  await stillReady(page);
  await expect(page.locator(".app")).toHaveAttribute("data-sheet", "peek");
  await chooseTower(page, "B");
  await expect(page.locator(".app")).toHaveAttribute("data-sheet", "full");
  await page.locator(".sheet-handle").click();
  await expect(page.locator(".app")).toHaveAttribute("data-sheet", "peek");
});

test("home: plan highlights the home, no area figures, duplex levels switch", async ({ page }) => {
  await page.goto("/?tower=B&floor=12&unit=B-1201");
  await stillReady(page);
  await expect(page.locator(".panel .plan .plan-home.is-on")).toHaveCount(1);
  await expect(page.locator(".panel")).not.toContainText(/\d\s*(m2|m²|sq\.? ?ft)|carpet area is|₹/i);
  await page.goto("/?unit=A-1601");
  await stillReady(page);
  await expect(page.locator(".seg-btn")).toHaveCount(2);
  await page.locator(".seg-btn", { hasText: "Upper" }).click();
  await expect(page).toHaveURL(/floor=17/);
  await expect(page.locator(".panel .plan .plan-home.is-on")).toHaveCount(1);
});

test("floor picks a home from the list", async ({ page }) => {
  // WP-U1 (ux/02 §2.4): the tower view no longer shows the floor-plan thumbnail; the home list is the pick control.
  await page.goto("/?tower=B&floor=12");
  await stillReady(page);
  await page.locator(".home-btn", { hasText: "North-west" }).click();
  await expect(page).toHaveURL(/unit=B-1203/);
});

test("demo enquiry: describes the home, traps focus, sends nothing, Esc closes and returns focus", async ({ page }) => {
  const w = watch(page);
  await page.goto("/?tower=B&floor=12&unit=B-1201");
  await stillReady(page);
  const open = page.getByRole("button", { name: "Enquire", exact: true });
  await open.click();
  const dlg = page.getByRole("dialog", { name: "Enquire about this home" });
  for (const t of ["South-east 3 BHK", "Tower B", "floor 12", "B-1201"]) await expect(dlg).toContainText(t);   // the message names the home
  await expect(dlg).toContainText(/nothing is sent/i);
  await expect(dlg.locator("input, textarea")).toHaveCount(0);   // no personal data is asked for
  for (let i = 0; i < 5; i++) await page.keyboard.press("Tab");
  expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dlg).toHaveCount(0);
  await expect(open).toBeFocused();
  await expect(page).toHaveURL(/unit=B-1201/);   // Esc closed the dialog only
  expect(w.posts).toEqual([]); expect(w.external).toEqual([]);
});

test("credits list the V2 setting assets", async ({ page }) => {
  await page.goto("/");
  await stillReady(page);
  await page.getByRole("button", { name: "Credits" }).click();
  const dlg = page.getByRole("dialog", { name: "Credits" });
  await expect(dlg).toContainText("Modern Home");
  await expect(dlg).toContainText("ambientCG");
});

test("the 3D viewer is gone: no 3D mode, and old explore links open the images", async ({ page }) => {
  await page.goto("/?view=explore&tower=B&floor=12");
  await stillReady(page);
  await expect(page.getByRole("button", { name: "3D", exact: true })).toHaveCount(0);
  // N7 added the editorial "Project story" link to the same switch; still no 3D entry.
  if (await page.locator(".sn-links").isVisible()) await expect(page.locator(".sn-links button")).toHaveText(["Towers", "Find a home", "Story"]);
  else await expect(page.locator(".sn-menu-btn")).toBeVisible();   // a phone keeps the places inside the Menu
  await expect(page.locator("canvas:not(.still-overlay)")).toHaveCount(0);
  await expect(page).toHaveURL(/tower=B/);
});

// ---------------------------------------------------------------- four-view rotation
import { turn as turnBy } from "../turn";
const stopOf = (page: Page) => page.locator('[data-testid="still"]').getAttribute("data-shot");
async function turn(page: Page, dir: "left" | "right", want: string) {
  if (await page.getByRole("button", { name: new RegExp(`^Turn ${dir}`) }).count()) await page.getByRole("button", { name: new RegExp(`^Turn ${dir}`) }).click();
  else await turnBy(page, dir === "right" ? 1 : -1);   // desktop: the view dock replaces the arrows
  await expect(page.locator('[data-testid="still"]')).toHaveAttribute("data-shot", want, { timeout: 20_000 });
  await expect(page.locator('[data-testid="turn"]')).toHaveCount(0, { timeout: 20_000 });
  await expect(page.locator('[data-testid="still"]')).toHaveAttribute("data-ready", "1", { timeout: 20_000 });
}

test("four sides: one click moves exactly one view, both ways, with wraparound; the URL keeps the side", async ({ page }, info) => {
  const w = watch(page);
  const P = info.project.name === "phone";
  const [s0, s1, s2, s3] = P ? ["PH2", "OP1", "OP2", "OP3"] : ["H1d", "OL1", "OL2", "OL3"];
  await page.goto("/?tower=B");
  await stillReady(page);
  if (P) await expect(page.locator(".orbit-name")).toHaveText(/east · SG Highway/);
  else await expect(page.locator('[data-testid="view-dock"] .dock-btn[aria-pressed="true"]')).toHaveText("East");   // desktop: the dock names the side
  await turn(page, "right", s1!);
  if (P) await expect(page.locator(".orbit-name")).toHaveText("From the north-east");
  else await expect(page.locator('[data-testid="view-dock"] .dock-btn[aria-pressed="true"]')).toHaveText("North-east");
  await expect(page).toHaveURL(new RegExp(`shot=${s1}`));
  await expect(page).toHaveURL(/tower=B/);                                    // the selection survives the turn
  await turn(page, "right", s2!);
  await turn(page, "right", s3!);
  await turn(page, "right", s0!);                                             // wraparound
  await turn(page, "left", s3!);                                              // and the other way
  await turn(page, "left", s2!);
  expect(await stopOf(page)).toBe(s2);
  // reload on a side view: same side, no opening
  await page.reload(); await stillReady(page);
  await expect(page.locator('[data-testid="still"]')).toHaveAttribute("data-shot", s2!);
  expect(w.errors).toEqual([]); expect(w.external).toEqual([]);
});

test("four sides: a chosen home stays highlighted round the towers, and a home this side hides points to the side that shows it", async ({ page }, info) => {
  const P = info.project.name === "phone";
  await page.goto("/?tower=B&floor=12&unit=B-1201");
  await stillReady(page);
  await expect(page.locator(".orbit-hint")).toHaveCount(0);                   // B-1201 faces the highway
  await turn(page, "right", P ? "OP1" : "OL1");
  await expect(page).toHaveURL(/unit=B-1201/);
  const pt = await page.evaluate(() => (window as unknown as { __amayaStill?: { pointFor: (w: { home: string }) => unknown } }).__amayaStill?.pointFor({ home: "B-1201" }));
  expect(pt).not.toBeNull();                                                  // still drawn (and pickable) from the north
  // B-1202 faces west: from the east it is not visible, the hint offers the west view and takes you there
  await page.goto("/?tower=B&floor=12&unit=B-1202");
  await stillReady(page);
  await expect(page.locator(".orbit-hint")).toContainText(/B-1202 is on a side this view does not show/);
  await page.locator(".orbit-hint").getByRole("button", { name: /from the west/i }).click();
  await expect(page.locator('[data-testid="still"]')).toHaveAttribute("data-shot", P ? "OP2" : "OL2", { timeout: 40_000 });
  await expect(page.locator('[data-testid="turn"]')).toHaveCount(0, { timeout: 20_000 });
  await expect(page.locator(".orbit-hint")).toHaveCount(0);
  await expect(page).toHaveURL(/unit=B-1202/);
});

test("four sides: arrow keys turn the view (desktop)", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "keyboard");
  await page.goto("/?tower=A");
  await stillReady(page);
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator('[data-testid="still"]')).toHaveAttribute("data-shot", "OL3", { timeout: 20_000 });
  await expect(page.locator('[data-testid="turn"]')).toHaveCount(0, { timeout: 20_000 });
  await page.keyboard.press("ArrowRight");
  await expect(page.locator('[data-testid="still"]')).toHaveAttribute("data-shot", "H1d", { timeout: 20_000 });
});

test("gallery views are view-only: clicking the towers selects nothing and no rotation controls show", async ({ page }) => {
  await page.goto("/?shot=SGHWY");
  await stillReady(page);
  await expect(page.locator(".orbit-btn")).toHaveCount(0);          // no turn arrows (redesign: the view dock replaces the key plan on desktop)
  const box = await page.locator('[data-testid="still"]').boundingBox();
  await page.mouse.click(box!.x + box!.width * 0.5, box!.y + box!.height * 0.4);
  await page.waitForTimeout(300);
  await expect(page).not.toHaveURL(/tower=/);
});

test("location: local map, measured distances only, choosing a place frames it and shows straight-line and road figures", async ({ page }) => {
  const w = watch(page);
  await page.goto("/?view=location");
  await page.waitForSelector('[data-testid="location"][data-state="ready"]', { timeout: 45_000 });
  await expect(page.locator(".map-site-name")).toHaveText("AMAYA");
  const n = await page.locator(".map-lm").count();
  expect(n).toBeGreaterThanOrEqual(15);
  await expect(page.locator(".panel")).not.toContainText(/\bmin(ute)?s?\b/i);           // no travel times anywhere
  await expect(page.locator(".maplibregl-ctrl-attrib")).toContainText("OpenStreetMap");
  // filter by kind
  await page.locator(".cat-chip", { hasText: "Healthcare" }).click();
  const shown = await page.locator(".map-lm:not([hidden])").count();
  expect(shown).toBeGreaterThan(0); expect(shown).toBeLessThan(n);
  await expect(page.locator(".place-btn")).toHaveCount(shown);
  // choose one from the list: card with straight line + road (or the honest "not shown"), marker highlighted
  await page.locator(".place-btn").first().click();
  await expect(page.locator(".place-card")).toContainText(/Straight line\s*\d+\.\d km/);
  await expect(page.locator(".place-card")).toContainText(/By road\s*(about \d+(\.\d)? km|not shown)/);
  await expect(page.locator(".map-lm.is-on")).toHaveCount(1);
  await page.getByRole("button", { name: "All places" }).click();
  await expect(page.locator(".place-card")).toHaveCount(0);
  expect(w.errors).toEqual([]); expect(w.external).toEqual([]);
});

test("accessibility: no serious or critical axe violations in location and the enquiry dialog", async ({ page }) => {
  for (const url of ["/?view=location"]) {
    await page.goto(url);
    await page.waitForSelector('[data-state="ready"]', { timeout: 45_000 });
    const r = await new AxeBuilder({ page }).exclude(".maplibregl-canvas").analyze();
    expect(r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.help}`), url).toEqual([]);
  }
  await page.goto("/?tower=B&floor=12&unit=B-1201");
  await stillReady(page);
  await page.getByRole("button", { name: "Enquire", exact: true }).click();
  const r = await new AxeBuilder({ page }).analyze();
  expect(r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.help}`)).toEqual([]);
});

// ---------------------------------------------------------------- camera moves for every button (docs/phase4/v1/TRANSITIONS.md)
/** Counts the move overlays shown (each clip of a journey mounts one). */
const countMoves = (page: Page) => page.addInitScript(() => {
  const w = window as unknown as { __moves: number };
  w.__moves = 0;
  new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n instanceof HTMLElement && n.dataset.testid === "turn") w.__moves++; })
    .observe(document, { childList: true, subtree: true });
});
const moves = (page: Page) => page.evaluate(() => (window as unknown as { __moves: number }).__moves);
const hasClip = (page: Page, url: string) => page.evaluate((u) => fetch(u).then((r) => r.ok && (r.headers.get("content-type") ?? "").includes("video")).catch(() => false), url);
const landed = async (page: Page, shot: string) => {
  await expect(page.locator('[data-testid="still"]')).toHaveAttribute("data-shot", shot, { timeout: 45_000 });
  await expect(page.locator('[data-testid="turn"]')).toHaveCount(0, { timeout: 20_000 });
  await expect(page.locator('[data-testid="still"]')).toHaveAttribute("data-ready", "1", { timeout: 20_000 });
};

test("gallery chips travel as one camera: round to the view's side and out; Four sides comes back to that side", async ({ page }, info) => {
  const w = watch(page);
  await countMoves(page);
  const P = info.project.name === "phone", S = P ? "P" : "L";
  await page.goto("/?tower=B");
  await stillReady(page);
  const clips = await hasClip(page, `/media/fly/${S}_NBHD${P ? "_P" : ""}_fwd.mp4`);
  await pickView(page, "Neighbourhood");
  await landed(page, P ? "NBHD_P" : "NBHD");
  if (clips) expect(await moves(page)).toBe(2);                               // hero -> south side, then out to the view
  // WP-M: on a phone the on-state is in the Views list (closed after a pick)
  if (await page.locator(".views-btn").isVisible()) { await page.locator(".views-btn").click(); await expect(page.locator(".views-row.is-on")).toHaveText("Neighbourhood"); await page.locator(".views-btn").click(); }
  else if (await page.locator(".sn-menu-btn").isVisible()) { await page.locator(".sn-menu-btn").click(); await expect(page.locator(".sn-menu-sec", { has: page.locator("h2", { hasText: "View the towers from" }) }).locator("button[aria-pressed=true]")).toContainText("Neighbourhood"); await page.keyboard.press("Escape"); }
  else await expect(page.locator(".chip.is-on")).toHaveText("Neighbourhood");
  await pickView(page, "Four sides");
  await landed(page, P ? "OP3" : "OL3");                                       // back to the side it went out from
  if (clips) expect(await moves(page)).toBe(3);
  await expect(page).toHaveURL(/tower=B/);
  expect(w.errors).toEqual([]); expect(w.external).toEqual([]);
});

test("Images -> Location -> Images: the camera hands over to the map and back to the side it left", async ({ page }, info) => {
  const w = watch(page);
  await countMoves(page);
  const P = info.project.name === "phone", side = P ? "OP2" : "OL2";
  await page.goto(`/?shot=${side}`);
  await stillReady(page);
  const clips = await hasClip(page, `/media/fly/${P ? "P" : "L"}_loc2_fwd.mp4`);
  await page.locator(".sn-menu-btn").click(); await page.locator(".sn-menu button", { hasText: "Location map" }).click();
  await page.waitForSelector('[data-testid="location"][data-state="ready"]', { timeout: 45_000 });
  await expect(page.locator('[data-testid="turn"]')).toHaveCount(0, { timeout: 20_000 });
  await expect(page).toHaveURL(/view=location/);
  if (clips) expect(await moves(page)).toBe(1);
  await page.getByRole("button", { name: /back to the towers/ }).click();
  await landed(page, side);
  if (clips) expect(await moves(page)).toBe(2);
  await expect(page).not.toHaveURL(/view=location/);
  expect(w.errors).toEqual([]); expect(w.external).toEqual([]);
});

test("lens push: a chosen tower and floor bring the camera closer, picking stays exact, Esc pulls back", async ({ page }, info) => {
  const P = info.project.name === "phone";
  await page.goto("/");
  await stillReady(page);
  await page.keyboard.press("Shift");                                          // skip the opening
  await expect(page.locator(".opening-mark")).toHaveCount(0);                  // its 3.5% settle runs out over ~300 ms first
  const img = page.locator(".still-img.is-loaded:not(.is-prev)");
  const width = async () => (await img.boundingBox())!.width;
  const w0 = await width();
  await chooseTower(page, "B");
  await page.waitForTimeout(1200);
  const w1 = await width();
  expect(w1).toBeGreaterThanOrEqual(w0 - 1);
  await page.locator(".floor-cell", { hasText: /^12$/ }).click();
  await page.waitForTimeout(1200);
  const w2 = await width();
  expect(Math.abs(w2 / w0 - 1)).toBeLessThan(0.01);                          // 2026-12-05 rule: choosing a tower or floor never zooms (was a 1.25/1.5 push)
  // what is clicked is exactly what is drawn, at the pushed framing
  const pt = await page.evaluate(() => (window as unknown as { __amayaStill?: { pointFor: (w: { home: string }) => { x: number; y: number } | null } }).__amayaStill?.pointFor({ home: "B-1201" }));
  expect(pt).not.toBeNull();
  if (P) { await page.locator(".sheet-handle").click(); await page.waitForTimeout(600); }   // the full sheet covers the image on a phone
  const pt2 = await page.evaluate(() => (window as unknown as { __amayaStill?: { pointFor: (w: { home: string }) => { x: number; y: number } | null } }).__amayaStill?.pointFor({ home: "B-1201" }));
  await page.mouse.click(pt2!.x, pt2!.y);
  await expect(page).toHaveURL(/unit=B-1201/);
  await page.keyboard.press("Escape");                                         // home -> floor
  await page.keyboard.press("Escape");                                         // floor -> tower
  await page.keyboard.press("Escape");                                         // tower -> overview
  await page.waitForTimeout(1300);
  expect(Math.abs((await width()) - w0)).toBeLessThan(2);
});
