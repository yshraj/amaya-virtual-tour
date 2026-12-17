// Settled chip poses of the live walk (2 minutes: walks to ten rooms). Extended suite. Needs a test-hooks build (npm run build:test).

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

// ------------------------------------------------------------------------------------------------------------------ (c) chip poses
test.describe("chip poses", () => {
  test("S3 S4 S5 S6 S9 S10 S0 S1 S7 settle 0.45 m or more from every door leaf, outside furniture, and Bedroom 1 does not face the black TV", async ({ page }) => {
    test.setTimeout(240_000);
    // starts at S3 (a deep link without lift=0): from an S0 / lift=0 start the first walk out of the court stalls at the main door (see the report, bug 1)
    await page.goto(`/${HOME}&view=tour&room=s3`); await ready(page); await liveReady(page);
    await page.waitForFunction(() => !(window as unknown as LW).__liveWalk.state().walking, null, { timeout: 30_000 });
    const nav = await page.evaluate(() => (window as unknown as LW).__liveWalk.nav);
    const inside = (h: number[][], x: number, y: number) => { let c = false; for (let i = 0, j = h.length - 1; i < h.length; j = i++) { const [xi, yi] = h[i]!, [xj, yj] = h[j]!; if (yi! > y !== yj! > y && x < ((xj! - xi!) * (y - yi!)) / (yj! - yi!) + xi!) c = !c; } return c; };
    const results: string[] = [];
    const ROOM: Record<string, string> = { S0: "arrival-court", S1: "vestibule", S7: "bedroom-2" };   // A1: the corrected geometry (Bedroom 2 door in the vestibule bay)
    for (const n of ["S3", "S4", "S5", "S6", "S9", "S10", "S0", "S1", "S7", "S8"]) {
      await page.getByTestId(`live-go-${n}`).click();
      await page.waitForFunction(() => (window as unknown as LW).__liveWalk.state().walking, null, { timeout: 5_000 }).catch(() => { /* a very short walk can end before the poll */ });
      await page.waitForFunction(() => !(window as unknown as LW).__liveWalk.state().walking, null, { timeout: 60_000 });
      let prev = await state(page);
      for (let i = 0; i < 20; i++) { await page.waitForTimeout(250); const s = await state(page); if (Math.hypot(s.x - prev.x, s.y - prev.y) < 0.002 && Math.abs(s.yawDeg - prev.yawDeg) < 0.05) break; prev = s; }   // the arrival turn and the door leaves have settled
      await page.waitForTimeout(1500);
      const s = await state(page), doors = await page.evaluate(() => (window as unknown as LW).__liveWalk.doorStates());
      for (const d of doors) if (d.found) expect(d.clear, `${n}: ${d.label} leaf face is ${d.clear.toFixed(2)} m from the walker`).toBeGreaterThanOrEqual(0.45 - 0.02);
      const hit = nav.obstacles.filter((o) => o.z0 < 1.6 && o.z1 > 0.2 && !/^door_/.test(o.n) && inside(o.hull, s.x, s.y)).map((o) => o.n);
      expect(hit, `${n} (${s.x.toFixed(2)}, ${s.y.toFixed(2)}) stands inside geometry`).toEqual([]);
      expect(nav.rooms.some((r) => s.x >= r.rect[0]! && s.x <= r.rect[2]! && s.y >= r.rect[1]! && s.y <= r.rect[3]!), `${n} is inside a room`).toBe(true);
      if (n === "S9") {
        const tv = nav.obstacles.find((o) => o.n === "b1_tv")!;
        const cx = tv.hull.reduce((a, p) => a + p[0]!, 0) / tv.hull.length, cy = tv.hull.reduce((a, p) => a + p[1]!, 0) / tv.hull.length;
        const c = (s.yawDeg * Math.PI) / 180, fx = Math.sin(c), fy = Math.cos(c);            // state() yaw is compass-style: 0 north, 90 east
        const vx = cx - s.x, vy = cy - s.y, ang = (Math.acos((fx * vx + fy * vy) / Math.hypot(vx, vy)) * 180) / Math.PI;
        expect(ang, `Bedroom 1: the black TV unit is ${ang.toFixed(0)} degrees off the view line`).toBeGreaterThan(40);
      }
      if (ROOM[n]) expect(s.room, `${n} ends in ${ROOM[n]}`).toBe(ROOM[n]);
      if (n === "S8") expect(s.room, "S8 ends in Toilet 2").toBe("toilet-2");
      results.push(`${n}: (${s.x.toFixed(2)}, ${s.y.toFixed(2)}) yaw ${s.yawDeg.toFixed(0)} ${s.room}`);
    }
    test.info().annotations.push({ type: "poses", description: results.join(" | ") });
    // A1: S0, S1, S7 are asserted above against the corrected geometry (settled poses in chipPoses.ts); S8 (Toilet 2) keeps the arrival turn and is asserted for room and clearance only.
  });
});

