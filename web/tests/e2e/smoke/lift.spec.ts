// W1/W3 (2026-12-10 audit implementation): the private-lift entry, door feedback, settled chip poses and the texture lifecycle of the live walk.
// Needs a build WITH the test hooks (window.__liveWalk): a `build:test` export (out-test). Desktop only; each test loads the live model (about 16 MB), so the count is kept small.
//   npm run build:test, then npm run test:smoke (or: AMAYA_OUT=out-test npx playwright test <this file> --project=desktop)
import { expect, test, type Page } from "@playwright/test";

const HOME = "?tower=A&floor=15&unit=A-1503&walk=live";
const LIVE = "[data-testid=live-walk][data-phase=live]";
const ready = (p: Page) => p.waitForSelector('main.app[data-opening="done"]', { timeout: 45_000 });
const liveReady = (p: Page) => p.waitForSelector(LIVE, { timeout: 90_000 });
const search = (p: Page) => new URL(p.url()).search;

type St = { x: number; y: number; yawDeg: number; pitchDeg: number; room: string | null; walking: boolean };
type LW = { __liveWalk: {
  state(): St; stats(): { loadState: string }; teleport(xy: [number, number], yaw?: number): void; setYaw(d: number): void;
  doorStates(): { id: string; label: string; open: number; found: boolean; clear: number }[]; nav: Nav; lightState(): string;
} };
type Nav = { rooms: { id: string; rect: number[] }[]; obstacles: { n: string; z0: number; z1: number; hull: number[][] }[] };
const state = (p: Page) => p.evaluate(() => (window as unknown as LW).__liveWalk.state());

test.beforeEach(async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "desktop behaviour (live 3D is the desktop default)");
  await page.goto("/404.html");
  test.skip(!(await page.evaluate(() => !!document.createElement("canvas").getContext("webgl2"))), "WebGL2 is needed to test the live walk");
});

/** Records every value the walk's data-phase and the lift's data-stage take, in order (the ride is too short-lived to poll for). */
async function record(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __ph: string[]; __st: string[] };
    w.__ph = []; w.__st = [];
    const note = () => {
      const p = document.querySelector("[data-testid=live-walk]")?.getAttribute("data-phase"); if (p && w.__ph[w.__ph.length - 1] !== p) w.__ph.push(p);
      const s = document.querySelector("[data-testid=lift]")?.getAttribute("data-stage"); if (s && w.__st[w.__st.length - 1] !== s) w.__st.push(s);
    };
    new MutationObserver(note).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-phase", "data-stage"] });
  });
}
const seen = (p: Page) => p.evaluate(() => { const w = window as unknown as { __ph: string[]; __st: string[] }; return { phases: [...w.__ph], stages: [...w.__st] }; });
const stepInside = async (page: Page, q: string) => { await page.goto(`/${q}`); await ready(page); await page.locator(".walk-cta-btn").click(); };

// ------------------------------------------------------------------------------------------------------------------ (a) the lift
test.describe("lift", () => {
  test("Step inside from the building view plays the lift ride; Skip (button) lands at S0 with the controls working", async ({ page }) => {
    test.setTimeout(150_000);
    await record(page);
    await stepInside(page, HOME);
    await page.waitForSelector("[data-testid=live-walk][data-phase=lift]", { timeout: 40_000 });
    await expect(page.getByTestId("lift")).toBeVisible();
    await expect(page.getByTestId("lift-skip")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("lift")).toHaveAttribute("data-stage", /^(intro|cab|called|ride)$/);   // the ride itself, not the walk
    await page.getByTestId("lift-skip").click();
    await liveReady(page);
    await expect.poll(() => search(page), { timeout: 10_000 }).toContain("room=s0");
    const st0 = await state(page);
    expect(st0.room).toBe("arrival-court");
    await page.waitForTimeout(1500);                                  // the doors / dissolve settle
    const a = await state(page);
    await page.keyboard.down("w"); await page.waitForTimeout(500); await page.keyboard.up("w");
    await page.waitForTimeout(300);
    const b = await state(page);
    expect(Math.hypot(a.x - b.x, a.y - b.y), "W moves the walker once the ride is skipped").toBeGreaterThan(0.2);
    expect((await seen(page)).phases).toEqual(expect.arrayContaining(["lift", "live"]));
    expect(await page.getByTestId("lift").count()).toBe(0);
  });

  for (const key of ["Enter", "Escape"]) {
    test(`Skip with ${key} lands at S0 (and Esc does not leave the walk)`, async ({ page }) => {
      test.setTimeout(150_000);
      await stepInside(page, HOME);
      await page.waitForSelector("[data-testid=live-walk][data-phase=lift]", { timeout: 40_000 });
      await expect(page.getByTestId("lift-skip")).toBeVisible({ timeout: 10_000 });
      await page.keyboard.press(key);
      await liveReady(page);
      await expect(page.getByTestId("live-walk")).toBeVisible();      // still in the walk after Esc
      await expect.poll(() => search(page), { timeout: 10_000 }).toContain("room=s0");
      expect((await state(page)).room).toBe("arrival-court");
    });
  }

  test("?lift=0 opens the walk at S0 without the ride", async ({ page }) => {
    test.setTimeout(120_000);
    await record(page);
    await stepInside(page, `${HOME}&lift=0`);
    await liveReady(page);
    await page.waitForTimeout(1000);
    const s = await seen(page);
    expect(s.phases).not.toContain("lift"); expect(s.stages).toEqual([]);
    expect((await state(page)).room).toBe("arrival-court");
    await expect.poll(() => search(page), { timeout: 10_000 }).toContain("room=s0");
  });

  test("a deep link to room=s0 and a refresh do not play the ride", async ({ page }) => {
    test.setTimeout(150_000);
    await record(page);
    await page.goto(`/${HOME}&view=tour&room=s0`); await ready(page); await liveReady(page);
    expect((await state(page)).room).toBe("arrival-court");
    expect((await seen(page)).phases).not.toContain("lift");
    await page.reload(); await ready(page); await liveReady(page);
    const s = await seen(page);
    expect(s.phases).not.toContain("lift"); expect(s.stages).toEqual([]);
    expect(search(page)).toContain("room=s0");
  });

  test("reduced motion skips the ride (no cab, call or ride stage) and still lands at S0", async ({ page }) => {
    test.setTimeout(150_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await record(page);
    await stepInside(page, HOME);
    await liveReady(page);
    const s = await seen(page);
    for (const st of ["intro", "cab", "called", "ride", "arrive"]) expect(s.stages, `no ${st} stage under reduced motion`).not.toContain(st);
    await expect.poll(() => search(page), { timeout: 10_000 }).toContain("room=s0");
    expect((await state(page)).room).toBe("arrival-court");
  });
});

// A buyer who skips the ride (or opens ?lift=0 / room=s0) stands at S0 and presses a room chip first. This is the real first action after the lift.
test.describe("first walk from S0", () => {
  for (const [label, q] of [["?lift=0", `${HOME}&lift=0`], ["room=s0", `${HOME}&view=tour&room=s0`]] as const) {
    test(`from S0 (${label}) the first chip walk (Kitchen) goes through the main door and arrives`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.goto(`/${q}`); await ready(page);
      if (!q.includes("view=tour")) await page.locator(".walk-cta-btn").click();
      await liveReady(page);
      await page.waitForFunction(() => (window as unknown as LW).__liveWalk.stats().loadState === "done", null, { timeout: 60_000 });
      await page.getByTestId("live-go-S5").click();
      await page.waitForFunction(() => (window as unknown as LW).__liveWalk.state().room === "kitchen", null, { timeout: 40_000 });
    });
  }
});

// ------------------------------------------------------------------------------------------------------------------ (b) door feedback
test.describe("door feedback", () => {
  test("E at a door answers within 300 ms; E far from a door says Move closer; the lift door offers the way back", async ({ page }) => {
    test.setTimeout(150_000);
    await page.goto(`/${HOME}&view=tour&room=s0&lift=0`); await ready(page); await liveReady(page);
    await page.waitForFunction(() => !(window as unknown as LW).__liveWalk.state().walking, null, { timeout: 30_000 });
    const tp = (x: number, y: number, yaw: number) => page.evaluate(([a, b, c]) => (window as unknown as LW).__liveWalk.teleport([a!, b!], c), [x, y, yaw] as const);
    const door = page.getByTestId("live-door"), toast = page.getByTestId("live-door-toast");

    // the lift door (court side, facing north): the prompt offers the way back; it is not pressed here (that leaves the walk)
    await tp(-4.3, 8.6, 0);
    await expect(door).toContainText("Take the lift back to the building", { timeout: 5_000 });

    // E far from a door but with one in front: a toast, not silence. (From the living room, looking at the Bedroom 1 door about 2 m away.)
    await tp(0.95, 3.4, 118.5);
    await expect(door).toHaveCount(0);
    await page.keyboard.press("e");
    await expect(toast).toContainText("Move closer", { timeout: 1_000 });

    // E at a door: visible feedback within 300 ms (the prompt turns to "Opening ..." or a toast says why)
    await tp(-0.8, 3.45, 180);
    await expect(door).toContainText(/Open the bedroom 1 door/i, { timeout: 5_000 });
    await page.keyboard.press("e");
    const t0 = Date.now();
    await page.waitForFunction(() => {
      const d = document.querySelector("[data-testid=live-door]")?.textContent ?? "", t = document.querySelector("[data-testid=live-door-toast]")?.textContent ?? "";
      return !/^Open the bedroom 1 door/i.test(d.trim()) || t.length > 0;
    }, null, { timeout: 300, polling: "raf" });
    expect(Date.now() - t0).toBeLessThan(600);                         // generous for the CDP round trip; the wait above enforces 300 ms in the page
    await expect.poll(async () => (await page.evaluate(() => (window as unknown as LW).__liveWalk.doorStates())).find((d) => d.id === "door_bed1")!.open, { timeout: 5_000 }).toBeGreaterThan(0.1);
  });
});

// ------------------------------------------------------------------------------------------------------------------ (c2) Bedroom 2 geometry (A1, 2026-12-10)
// Needs the build WITH the re-baked GLBs (the new geometry) and the staged nav.json: the old GLB still has the Bedroom 2 door in the court's south wall.
test.describe("Bedroom 2 geometry", () => {
  test("Bedroom 2 is reached from the vestibule bay (S1 -> S7 never reports the arrival court) and the main door swings inward", async ({ page }) => {
    test.setTimeout(240_000);
    await page.goto(`/${HOME}&view=tour&room=s0&lift=0`); await ready(page); await liveReady(page);
    await page.waitForFunction(() => (window as unknown as LW).__liveWalk.stats().loadState === "done", null, { timeout: 60_000 });
    const nav = await page.evaluate(() => (window as unknown as LW).__liveWalk.nav);
    const hull = (id: string) => nav.obstacles.find((o) => o.n === id)!.hull;
    expect(Math.min(...hull("door_entry").map((p) => p[0]!)), "the main door's baked leaf lies east of its wall (inward)").toBeGreaterThan(-2.75);
    expect(Math.max(...hull("door_entry").map((p) => p[0]!))).toBeGreaterThan(-1.7);
    expect(Math.max(...hull("door_bed2").map((p) => p[0]!)), "the Bedroom 2 door is in the bay's east wall").toBeCloseTo(-2.7, 1);
    expect(nav.rooms.some((r) => r.id === "passage")).toBe(false);
    // S0 -> S1 through the main door: it opens (inward), the walker ends in the vestibule
    await page.getByTestId("live-go-S1").click();
    await page.waitForFunction(() => { const s = (window as unknown as LW).__liveWalk.state(); return !s.walking && s.room === "vestibule"; }, null, { timeout: 40_000 });
    const door = (await page.evaluate(() => (window as unknown as LW).__liveWalk.doorStates())).find((d) => d.id === "door_entry")!;
    expect(door.open, "main door open after the walk in").toBeGreaterThan(0.9);
    // S1 -> S7: sample the room all the way
    await page.getByTestId("live-go-S7").click();
    const rooms = new Set<string>();
    for (let i = 0; i < 400; i++) {
      const s = await state(page); if (s.room) rooms.add(s.room);
      if (!s.walking && i > 3) break;
      await page.waitForTimeout(100);
    }
    expect([...rooms].sort(), "S1 -> S7 only visits the vestibule and Bedroom 2").toEqual(["bedroom-2", "vestibule"]);
    expect((await state(page)).room).toBe("bedroom-2");
  });
});

// ------------------------------------------------------------------------------------------------------------------ (d) texture lifecycle
test.describe("texture lifecycle", () => {
  test("loading the live walk logs no 'Texture marked for update' and no 'Multiple active KTX2 loaders' warning", async ({ page }) => {
    test.setTimeout(150_000);
    const msgs: string[] = [];
    page.on("console", (m) => msgs.push(`${m.type()}: ${m.text()}`));
    page.on("pageerror", (e) => msgs.push(`pageerror: ${e.message}`));
    await page.goto(`/${HOME}&view=tour&room=s3&lift=0`); await ready(page); await liveReady(page);
    await page.waitForFunction(() => ["done", "lightmap-failed"].includes((window as unknown as LW).__liveWalk.stats().loadState), null, { timeout: 90_000 });
    await page.waitForTimeout(3000);
    expect((await page.evaluate(() => (window as unknown as LW).__liveWalk.lightState())), "the final light map arrived").toBe("final");
    expect(msgs.filter((m) => /Texture marked for update/i.test(m))).toEqual([]);
    expect(msgs.filter((m) => /Multiple active KTX2 loaders/i.test(m))).toEqual([]);
  });
});
