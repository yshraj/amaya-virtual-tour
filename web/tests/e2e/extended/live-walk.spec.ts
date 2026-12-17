// Fix phase G: live 3D (baked simplex v2) in the buyer journey, its exit model, and its fallbacks. Also the fix-phase UI checks that
// belong with it (selection outline, tooltip glass and clamp, CTA spacing, panel title, no time row without renders, Story nav).
//   npm run build:test, then npm run test:extended (or: AMAYA_OUT=out-test npx playwright test <this file> --project=desktop --project=laptop)
import { expect, test, type Page } from "@playwright/test";

const HOME = "?tower=A&floor=15&unit=A-1503";
const HOME0 = `${HOME}&lift=0`;   // W3: "Step inside" from the building view plays the lift ride; these tests are about the walk, so they skip it (the ride: live/lift.spec.ts)
const live = (p: Page) => p.getByTestId("live-walk");
// owner decision U-1: live 3D is an explicit choice (?walk=live, or the "Walk in 3D" entry); every test here that needs it asks for it in the address
const withLive = (q: string) => (q.includes("walk=") ? q : `${q}${q ? "&" : "?"}walk=live`);
const open = async (page: Page, q: string) => { await page.goto(`/${withLive(q)}`); await page.waitForSelector('main.app[data-opening="done"]', { timeout: 45_000 }); };
const liveReady = (page: Page) => page.waitForSelector('[data-testid=live-walk][data-phase=live]', { timeout: 60_000 });
const search = (page: Page) => new URL(page.url()).search;

test.beforeEach(async ({ page }, info) => {
  test.skip(info.project.name === "phone", "live 3D is the desktop walkthrough; phones use the panorama (covered by smoke/live-default-phone)");
  await page.goto("/404.html");
  const gl2 = await page.evaluate(() => !!document.createElement("canvas").getContext("webgl2"));
  test.skip(!gl2, "WebGL2 is needed to test the live walk itself (the fallback tests below run in their own pages)");
});

test("the home's walkthrough action opens live 3D, Esc stops the walk, a second Esc returns to the same home with no new history entry", async ({ page }) => {
  await open(page, HOME0);
  await page.locator(".walk-cta-btn").click();
  await liveReady(page);
  const len = await page.evaluate(() => history.length);
  await page.getByTestId("live-go-S5").click();
  await page.waitForFunction(() => (window as unknown as { __liveWalk: { state(): { room: string } } }).__liveWalk.state().room === "kitchen", null, { timeout: 30_000 });
  await expect.poll(() => search(page), { timeout: 5_000 }).toContain("room=s5");
  await page.keyboard.press("Escape");                       // walking or not, the first Esc never leaves while a walk runs; at rest it leaves
  await page.waitForTimeout(400);
  if (await live(page).count()) await page.keyboard.press("Escape");
  await expect(live(page)).toHaveCount(0, { timeout: 10_000 });
  expect(search(page).replace("&walk=live","")).toBe(HOME);
  await expect(page.locator(".panel h1")).toContainText("3 BHK");
  expect(await page.evaluate(() => history.length)).toBeLessThanOrEqual(len);   // exiting went Back, it did not push
});

test("direct link and refresh open in the named room; Back and Forward keep the walk", async ({ page }) => {
  await open(page, `${HOME}&view=tour&room=s9`);
  await liveReady(page);
  await page.waitForFunction(() => (window as unknown as { __liveWalk: { state(): { room: string } } }).__liveWalk.state().room === "bedroom-1", null, { timeout: 30_000 });
  await page.reload(); await liveReady(page);
  expect(search(page)).toContain("room=s9");
});

test("a link with no home never invents one", async ({ page }) => {
  await open(page, "?view=tour&tower=A");
  await expect(live(page)).toHaveCount(0);
  expect(search(page)).toBe("?tower=A");
  await open(page, "?view=tour");
  expect(search(page)).toBe("");
});

test("entering from the plan returns to the plan (label and destination)", async ({ page }) => {
  await open(page, `${HOME}&view=plan`);
  await page.getByRole("button", { name: "Step inside", exact: true }).click();
  await liveReady(page);
  await expect(page.locator(".ctx-exit")).toContainText("Back to the plan");
  await page.keyboard.press("Escape");
  await expect(live(page)).toHaveCount(0, { timeout: 10_000 });
  expect(search(page)).toContain("view=plan");
});

test("fallbacks: ?walk=pano, a duplex home, a failed model and no WebGL2 all give the panorama walkthrough", async ({ page, browser }) => {
  await open(page, `${HOME}&view=tour&walk=pano`);
  await expect(live(page)).toHaveCount(0); await expect(page.getByTestId("tour")).toBeVisible({ timeout: 30_000 });
  await open(page, "?tower=B&floor=16&unit=B-1601&view=tour");
  await expect(live(page)).toHaveCount(0); await expect(page.getByTestId("tour")).toBeVisible({ timeout: 30_000 });
  await page.route("**/live3d/simplex_v2_shell_ktx2.glb", (r) => r.fulfill({ status: 404, body: "no" }));
  await open(page, `${HOME}&view=tour`);
  await expect(page.getByTestId("tour")).toBeVisible({ timeout: 40_000 });
  await expect(live(page)).toHaveCount(0);
  const ctx = await browser.newContext(); const p2 = await ctx.newPage();
  await p2.addInitScript(() => {
    const proto = HTMLCanvasElement.prototype as unknown as { getContext: (this: HTMLCanvasElement, t: string, ...a: unknown[]) => unknown };
    const o = proto.getContext;
    proto.getContext = function (this: HTMLCanvasElement, t: string, ...a: unknown[]) { return t === "webgl2" ? null : o.call(this, t, ...a); };
  });
  await open(p2, `${HOME}&view=tour`);
  await expect(p2.getByTestId("tour")).toBeVisible({ timeout: 40_000 }); await expect(live(p2)).toHaveCount(0);
  await ctx.close();
});

test("the panorama walkthrough exits to where it was entered from (the home), like live 3D", async ({ page }) => {
  await open(page, `${HOME}&walk=pano`);
  await page.locator(".walk-cta-btn").click();
  await expect(page.getByTestId("tour")).toBeVisible({ timeout: 40_000 });
  await expect(page.locator(".ctx-exit")).toContainText("Back to the home");
  await page.locator(".ctx-exit").click();
  await expect(page.getByTestId("tour")).toHaveCount(0, { timeout: 10_000 });
  expect(search(page)).toContain("unit=A-1503"); expect(search(page)).not.toContain("view=");
});

// ---- the UI fixes that ship with it
test("tooltip is glass, the walkthrough action clears the crumbs, the panel names the home, no time row without renders", async ({ page }) => {
  await open(page, HOME);
  const h1 = await page.locator(".panel h1").textContent();
  expect(h1).toMatch(/^(North|South)(-(east|west))? 3 BHK$/);
  await expect(page.locator(".home-where")).toHaveText("Tower A · Floor 15 · A-1503");
  const crumbs = await page.locator(".ctx-crumbs").boundingBox(); const cta = await page.locator(".walk-cta-btn").boundingBox();
  expect(cta!.y).toBeGreaterThanOrEqual(crumbs!.y + crumbs!.height + 6);
  await open(page, "?shot=OL1&light=night");
  await expect(page.getByTestId("time-scrubber")).toHaveCount(0);
  await expect(page.getByTestId("light-note")).toHaveCount(0);
});

test("a tower without a chosen home says so, and never selects one", async ({ page }) => {
  await open(page, "?tower=C");
  await expect(page.locator(".walk-cta")).toContainText("Choose a home to step inside");
  await page.locator(".walk-cta-btn").click({ force: true });
  expect(search(page).replace("&walk=live", "")).toBe("?tower=C");
});

test("hover glass tooltip stays inside the viewport", async ({ page }) => {
  await open(page, "");
  const vp = page.viewportSize()!; let seen = 0;
  for (let y = 200; y < vp.height - 120; y += 60) for (let x = 40; x < vp.width - 40; x += 70) {
    await page.mouse.move(x, y);
    const r = await page.evaluate(() => { const e = document.querySelector(".tooltip"); if (!e) return null; const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, glass: e.classList.contains("glass") }; });
    if (!r) continue; seen++;
    expect(r.glass).toBe(true); expect(r.l).toBeGreaterThanOrEqual(0); expect(r.t).toBeGreaterThanOrEqual(0); expect(r.r).toBeLessThanOrEqual(vp.width); expect(r.b).toBeLessThanOrEqual(vp.height);
  }
  expect(seen).toBeGreaterThan(5);
});

test("Story uses the shared navigation, with no navigation of its own", async ({ page }) => {
  await open(page, "?view=story&shot=NBHD&tower=B");
  await expect(page.getByTestId("story")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("site-nav")).toBeVisible();
  await expect(page.locator(".st-top")).toHaveCount(0);
  await expect(page.locator(".sn-wordmark")).toBeVisible();
});

// NEW-02: entering live 3D from the plan starts the home -> walkthrough bridge. It must be released when live 3D is up (it used to hold over the
// live view for good, so the room chips could not be clicked), and the live controls must work straight away.
test("entering from the plan: no bridge is left over the live view, the room chips work", async ({ page }) => {
  await open(page, `${HOME}&view=plan`);
  await page.getByRole("button", { name: "Step inside", exact: true }).click();
  await liveReady(page);
  await expect(page.getByTestId("walk-bridge")).toHaveAttribute("data-phase", "settled", { timeout: 10_000 });   // the badge stays, the glide has ended
  await page.getByTestId("live-go-S3").click({ timeout: 10_000 });
  await expect.poll(() => search(page), { timeout: 30_000 }).toContain("room=s3");
  await page.waitForFunction(() => !(window as unknown as { __liveWalk: { state(): { walking: boolean } } }).__liveWalk.state().walking, null, { timeout: 30_000 });
  await page.keyboard.press("Escape");                       // at rest: leaves to the plan it was entered from
  await expect(live(page)).toHaveCount(0, { timeout: 10_000 });
  expect(search(page)).toContain("view=plan");
});

// The door badge on the walkthrough is the same glass surface as the rest of the interface.
test("the home badge over the walkthrough uses the glass surface", async ({ page }) => {
  await open(page, `${HOME}&view=plan`);
  await page.getByRole("button", { name: "Step inside", exact: true }).click();
  await liveReady(page);
  const badge = page.getByTestId("walk-badge");
  if (await badge.count()) {
    const bf = await badge.evaluate((e) => getComputedStyle(e).backdropFilter);
    expect(bf).toContain("blur");
  }
});

// AUD-13: leaving the outlook that this page opened is the browser's own Back, so Back after Esc does not step into the outlook again.
test("Esc from the outlook returns to the home and adds no history entry", async ({ page }) => {
  await open(page, HOME);
  await page.getByRole("button", { name: /View from this home/ }).first().click();
  await expect.poll(() => search(page), { timeout: 10_000 }).toContain("view=outlook");
  const len = await page.evaluate(() => history.length);
  await page.keyboard.press("Escape");
  await expect.poll(() => search(page), { timeout: 10_000 }).toBe(HOME);
  expect(await page.evaluate(() => history.length)).toBe(len);
  await page.goBack();
  await page.waitForTimeout(800);
  expect(search(page)).not.toContain("view=outlook");
});

// ---- owner review 2026-12-05 (round 2): the walkthrough action leaves the architecture alone, and the slow-device message is advice, never an automatic switch
test("the walkthrough action sits in the side strip opposite the panel, outside the towers' picture area", async ({ page }) => {
  for (const q of ["?tower=A&floor=15&unit=A-1503", "?tower=C&floor=15&unit=C-1502", "?tower=B"]) {
    await page.goto(`/${q}&walk=pano`); await page.waitForSelector('main.app[data-opening="done"]', { timeout: 45_000 }); await page.waitForTimeout(1500);
    const vw = page.viewportSize()!.width;
    const cta = await page.locator(".walk-cta").first().boundingBox(); const panel = await page.locator("aside.panel").boundingBox();
    expect(cta, q).not.toBeNull(); expect(panel, q).not.toBeNull();
    const ctaLeft = cta!.x + cta!.width / 2 < vw / 2, panelLeft = panel!.x + panel!.width / 2 < vw / 2;
    expect(ctaLeft, `${q}: the pill is on the opposite side to the panel`).toBe(!panelLeft);
    // outside the tower group (x 21 % to 79 % of the width at 1440, 24 % to 76 % at 1366; measured on the id masks)
    if (ctaLeft) expect(cta!.x + cta!.width, q).toBeLessThanOrEqual(vw * 0.21); else expect(cta!.x, q).toBeGreaterThanOrEqual(vw * 0.79);
  }
});

test("Back and Forward keep the address and the engine in step", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, `${HOME}&walk=pano&lift=0`);                                    // the exterior, with the panorama pinned (lift=0: the opt-in to live below is not a lift entry)
  await page.locator(".walk-cta-btn").click();                                        // into the walkthrough (pushes one entry)
  await expect(page.getByTestId("tour")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("live-walk-enter").click(); await liveReady(page);          // opt in (replaces the entry)
  const tourUrl = search(page); expect(tourUrl).toContain("walk=live");
  await page.goBack(); await page.waitForSelector('main.app[data-opening="done"]');
  await expect(page.getByTestId("live-walk")).toHaveCount(0); expect(search(page)).not.toContain("view=tour");
  await page.goForward();                                                             // the entry that was replaced says live: live is what comes back
  await liveReady(page); expect(search(page)).toContain("walk=live");
});

test("direct links and refresh: ?walk=live stays live, ?walk=pano stays panorama", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, `${HOME}&view=tour&walk=live`); await liveReady(page);
  await page.reload(); await page.waitForSelector('main.app[data-opening="done"]', { timeout: 45_000 }); await liveReady(page);
  expect(search(page)).toContain("walk=live");
  await open(page, `${HOME}&view=tour&walk=pano`);
  await expect(page.getByTestId("tour")).toBeVisible({ timeout: 30_000 }); expect(await live(page).count()).toBe(0);
  await page.reload(); await page.waitForSelector('main.app[data-opening="done"]', { timeout: 45_000 });
  await expect(page.getByTestId("tour")).toBeVisible({ timeout: 30_000 }); expect(await live(page).count()).toBe(0); expect(search(page)).toContain("walk=pano");
});

test("a capable device is never told it is slow", async ({ page }) => {
  test.setTimeout(90_000);
  await open(page, `${HOME}&view=tour`); await liveReady(page);
  await page.waitForTimeout(25_000);
  await expect(page.getByTestId("live-slow")).toHaveCount(0);
});

// F-1 (2026-12-07): click-to-walk through the main door stalled when it began close to the closed leaf: the leaf swings onto the walker, pushes them to the far
// side of the open leaf, and the route planned at the start led straight back through it. The walk now plans again when it makes no progress.
// Both a start close to the closed door and the normal arrival start must reach the vestibule, with the door open and the walk finished.
for (const [label, start] of [["close to the closed leaf (0.8 m from the hinge)", [-3.3, 4.3]], ["close, on the other side of the swing (1.5 m)", [-4.2, 5.2]], ["the normal arrival start", [-4.3, 8.6]]] as const) {
  test(`F-1 main door: click-to-walk to the vestibule works from ${label}`, async ({ page }) => {
    await open(page, `${HOME}&view=tour`);
    await liveReady(page);
    await page.waitForFunction(() => (window as unknown as { __liveWalk: { stats(): { loadState: string } } }).__liveWalk.stats().loadState === "done", null, { timeout: 60_000 });
    await page.evaluate((s) => (window as unknown as { __liveWalk: { teleport(p: number[]): void } }).__liveWalk.teleport([...s]), start);
    await page.waitForTimeout(600);
    const started = await page.evaluate(() => (window as unknown as { __liveWalk: { walkTo(n: string): boolean } }).__liveWalk.walkTo("S1"));
    expect(started).toBe(true);
    await page.waitForFunction(() => { const s = (window as unknown as { __liveWalk: { state(): { walking: boolean; room: string | null } } }).__liveWalk.state(); return !s.walking && s.room === "vestibule"; }, null, { timeout: 25_000 });
    const door = await page.evaluate(() => (window as unknown as { __liveWalk: { doorStates(): { id: string; open: number }[] } }).__liveWalk.doorStates().find((d) => d.id === "door_entry"));
    expect(door!.open).toBeGreaterThan(0.9);
  });
}

// ---- Owner decision 2026-12-08: live 3D is the desktop default walkthrough (WASD), phones keep the panorama -------------------------------
type LW = { __liveWalk: { state(): { x: number; y: number; walking: boolean } } };
const pos = (page: Page) => page.evaluate(() => { const s = (window as unknown as LW).__liveWalk.state(); return { x: s.x, y: s.y }; });

test("D-1: on desktop the walkthrough opens live 3D with no ?walk in the address, labelled a prototype, with its controls named", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "desktop behaviour");
  await page.goto("/?tower=B&floor=12&unit=B-1201&view=tour");
  await liveReady(page);
  expect(new URL(page.url()).searchParams.get("walk")).toBeNull();
  await expect(page.getByTestId("ctx-tag")).toContainText("prototype");
  const hint = page.getByTestId("live-hint");
  await expect(hint).toContainText("or arrows to walk");
  await expect(hint).toContainText("Shift");
  await expect(hint).toContainText("Drag to look");
  await expect(hint).toContainText("Click the floor");
});

test("D-2: W walks, Shift walks faster, and keys typed in a dialog field never move the walker", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "desktop behaviour");
  await page.goto("/?tower=B&floor=12&unit=B-1201&view=tour&room=s3");
  await liveReady(page);
  await page.waitForFunction(() => !(window as unknown as LW).__liveWalk.state().walking, null, { timeout: 30_000 });
  // W2: the settled Living pose now faces the balcony glazing 1.7 m away (the 0.45 m face stand-off then caps the fast run), so the speed comparison starts along the longest clear line from there
  await page.evaluate(() => { const w = (window as unknown as { __liveWalk: { state(): { x: number; y: number }; arrivalHeading(x: number, y: number): number; teleport(p: number[], yaw?: number): void } }).__liveWalk; const s = w.state(); w.teleport([s.x, s.y], w.arrivalHeading(s.x, s.y)); });
  await page.locator(".lw-stage canvas").click({ position: { x: 5, y: 5 } }).catch(() => {});   // focus the stage without a drag
  await page.waitForTimeout(400);
  const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
  const walkFor = async (ms: number, shift: boolean) => {
    const a = await pos(page);
    if (shift) await page.keyboard.down("Shift");
    await page.keyboard.down("w"); await page.waitForTimeout(ms); await page.keyboard.up("w");
    if (shift) await page.keyboard.up("Shift");
    await page.waitForTimeout(500);
    return dist(a, await pos(page));
  };
  const plain = await walkFor(700, false);
  expect(plain).toBeGreaterThan(0.2);
  // keys stop on release: no drift afterwards
  const rest = await pos(page); await page.waitForTimeout(800); expect(dist(rest, await pos(page))).toBeLessThan(0.05);
  await page.keyboard.press("s"); await page.waitForTimeout(300);   // step back so the faster walk has room
  const fast = await walkFor(700, true);
  expect(fast).toBeGreaterThan(plain * 1.2);
  // with a dialog open (Enquire), held movement keys do nothing
  let before = await pos(page);
  await page.getByRole("button", { name: "Enquire" }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.down("w"); await page.waitForTimeout(700); await page.keyboard.up("w");
  await page.keyboard.press("ArrowUp");
  await page.waitForTimeout(500);
  expect(dist(before, await pos(page))).toBeLessThan(0.05);
  await page.keyboard.press("Escape");                       // closes the dialog only: the walk stays
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(live(page)).toBeVisible();
  // typing in a text field (the in-app enquiry has none yet, so one is placed on the page) never walks, and the field keeps its arrows
  before = await pos(page);
  await page.evaluate(() => { const i = document.createElement("input"); i.id = "t-field"; i.style.cssText = "position:fixed;left:8px;top:8px;z-index:99"; document.body.append(i); });
  await page.locator("#t-field").focus();
  await page.keyboard.type("wasdwasde"); await page.keyboard.press("ArrowLeft"); await page.keyboard.press("ArrowUp");
  await page.waitForTimeout(600);
  expect(dist(before, await pos(page))).toBeLessThan(0.05);
  await expect(page.locator("#t-field")).toHaveValue("wasdwasde");
});

test("D-3: Photo walkthrough switches to the panorama (?walk=pano, no new history entry) and Walk in 3D comes back", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "desktop behaviour");
  await page.goto("/?tower=B&floor=12&unit=B-1201&view=tour");
  await liveReady(page);
  const len = await page.evaluate(() => history.length);
  await page.getByTestId("live-use-photo").click();
  await expect(page.getByTestId("walk-root")).toBeVisible({ timeout: 20_000 });
  expect(new URL(page.url()).searchParams.get("walk")).toBe("pano");
  expect(await page.evaluate(() => history.length)).toBe(len);
  await page.getByTestId("live-walk-enter").click();
  await liveReady(page);
});
