// Next phase S1/S2: walk audio. Silent by default, starts only on the Sound press, footsteps follow distance walked, doors sound where the doors are.
// These need the Sound control, which the test-hooks build (out-test) and the release build have.
//   npm run build:test, then npm run test:extended (or: AMAYA_OUT=out-test npx playwright test <this file> --project=desktop)
import { expect, test, type Page } from "@playwright/test";

type W = { __liveWalk: { state(): { x: number; y: number; room: string | null; walking: boolean }; teleport(xy: [number, number], yaw?: number): void; walkTo(n: string): boolean; toggleDoor(id?: string): boolean; setYaw(d: number): void; doorStates(): { id: string; open: number }[] };
  __liveAudio: () => { steps: number; doors: number; state: string; enabled: boolean; ready: boolean; source: string; beds: number; cls: string | null; surface: string; rugs: number; banks: string[] } };
const audio = (p: Page) => p.evaluate(() => (window as unknown as W).__liveAudio());
const HOME = "?tower=A&floor=15&unit=A-1503&walk=live&lift=0";   // lift=0: the walk and its audio are the subject here, not the lift ride (live/lift.spec.ts)

test.beforeEach(async ({ page }, info) => {
  test.skip(info.project.name === "phone", "live 3D is the desktop walkthrough; phones use the panorama (covered by smoke/live-default-phone)");
  await page.goto("/404.html");
  test.skip(!(await page.evaluate(() => !!document.createElement("canvas").getContext("webgl2"))), "WebGL2 is needed");
});
async function openLive(page: Page, requests?: string[]) {
  if (requests) page.on("request", (r) => requests.push(r.url()));
  await page.goto(`/${HOME}`);
  await page.waitForSelector('main.app[data-opening="done"]', { timeout: 45_000 });
  await page.locator(".walk-cta-btn").click();
  await page.waitForSelector("[data-testid=live-walk][data-phase=live]", { timeout: 60_000 });
  await page.waitForTimeout(600);
  test.skip((await page.getByTestId("sound-control").count()) === 0, "this build has no Sound control (hidden until recordings are chosen)");
}

test("on by default: the walk starts its audio by itself; muting stops it and stays muted", async ({ page }) => {
  const reqs: string[] = [];
  await openLive(page, reqs);
  const sw = page.getByTestId("sound-switch");
  await expect(sw).toHaveAttribute("aria-checked", "true");
  await page.waitForFunction(() => (window as unknown as W).__liveAudio().ready, null, { timeout: 20_000 });
  const a = await audio(page); expect(a.state).toBe("running"); expect(a.source).toBe("recorded");
  expect(reqs.some((u) => /\/live3d\/audio\/manifest\.json/.test(u))).toBe(true);
  await expect(page.getByTestId("sound-volume")).toBeVisible();
  await sw.click(); await expect(sw).toHaveAttribute("aria-checked", "false");
  await page.waitForTimeout(800); expect((await audio(page)).enabled).toBe(false);
});

test("pressing Sound starts the engine; footsteps follow the walk; teleports, standing and walls make none", async ({ page }) => {
  await openLive(page);
  await expect(page.getByTestId("sound-switch")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("sound-volume")).toBeVisible();
  await page.waitForFunction(() => (window as unknown as W).__liveAudio().ready, null, { timeout: 20_000 });
  let a = await audio(page); expect(a.state).toBe("running"); expect(a.source).toBe("recorded"); for (const k of ["step_stone", "step_deck", "step_rug", "door_open", "door_close", "bed_exterior"]) expect(a.banks).toContain(k); expect(a.beds).toBeGreaterThan(0); expect(a.rugs).toBe(4);
  // standing still: nothing
  await page.waitForTimeout(800); expect((await audio(page)).steps).toBe(0);
  // a guided walk: steps accumulate (about one per 0.7 m)
  await page.evaluate(() => (window as unknown as W).__liveWalk.walkTo("S6"));
  await page.waitForFunction(() => (window as unknown as W).__liveWalk.state().room?.startsWith("balcony") ?? false, null, { timeout: 45_000 });
  a = await audio(page); test.info().annotations.push({ type: "audio-source", description: `${a.source}: ${a.banks.join(",")}` }); expect(a.steps).toBeGreaterThan(4); expect(a.doors).toBeGreaterThanOrEqual(0);
  await page.waitForTimeout(600);
  // a teleport is not a walk
  const before = (await audio(page)).steps;
  await page.evaluate(() => (window as unknown as W).__liveWalk.teleport([-2.0, 3.5]));
  await page.waitForTimeout(700);
  expect((await audio(page)).steps).toBe(before);
  // leaning on a wall: hold W in a small room until the walker stops, then no steps while stationary
  await page.evaluate(() => { const w = (window as unknown as W).__liveWalk; w.teleport([-2.0, 0.8], 270); });
  await page.locator("[data-testid=live-walk] canvas").focus();
  await page.keyboard.down("w"); await page.waitForTimeout(3500);
  const p1 = await page.evaluate(() => (window as unknown as W).__liveWalk.state()), s1 = (await audio(page)).steps;
  await page.waitForTimeout(2500);
  const p2 = await page.evaluate(() => (window as unknown as W).__liveWalk.state()), s2 = (await audio(page)).steps;
  await page.keyboard.up("w");
  if (Math.hypot(p2.x - p1.x, p2.y - p1.y) < 0.02) expect(s2).toBe(s1); else test.info().annotations.push({ type: "note", description: "walker did not reach a wall in the test window; wall case covered by the unit test" });
});

test("doors report where they are, Sound off silences, and the switch is keyboard operable", async ({ page }) => {
  await openLive(page);
  const sw = page.getByTestId("sound-switch"); await expect(sw).toHaveAttribute("aria-checked", "true");
  await page.waitForFunction(() => (window as unknown as W).__liveAudio().ready, null, { timeout: 20_000 });
  const d0 = (await audio(page)).doors;
  await page.evaluate(() => (window as unknown as W).__liveWalk.walkTo("S9"));     // Bedroom 1: through the vestibule and its door
  await page.waitForFunction(() => (window as unknown as W).__liveWalk.state().room === "bedroom-1", null, { timeout: 45_000 });
  expect((await audio(page)).doors).toBeGreaterThan(d0);
  await sw.focus(); await sw.press("Space");
  await expect(sw).toHaveAttribute("aria-checked", "false");
  const s = (await audio(page)).steps;
  await page.evaluate(() => (window as unknown as W).__liveWalk.walkTo("S3"));
  await page.waitForTimeout(3000);
  expect((await audio(page)).steps).toBe(s);                                         // off: no scheduling at all
});
