import { expect, test, type Page } from "@playwright/test";
import { openRooms, pickLight, openStory } from "../phone-views";
import AxeBuilder from "@axe-core/playwright";
import { useClassicWalk } from "../classic";
useClassicWalk(test);

// N4 window views, N5 walkthroughs, N6 time of day, N7 project story (docs/amaya-next-phase/11_PHASED_EXECUTION_PLAN.md).
const ready = async (page: Page) => { await page.waitForSelector('main.app[data-opening="done"]', { timeout: 30_000 }); };
const heroId = (page: Page) => (page.viewportSize()!.width < page.viewportSize()!.height ? "PH2" : "H1d");

// ---------------------------------------------------------------- N7 project story
test("the story page is static: cover, four chapters, facts, plans and the enquiry form", async ({ page }) => {
  await page.goto("/story/");
  const st = page.getByTestId("story");
  await expect(st.getByRole("heading", { level: 1 })).toHaveText("AMAYA");
  for (const h of ["A 122 metre elevation, three times over", "Four homes to a floor, each on a corner", "Double-height rooms at the foot of each tower", "On SG Highway, Gota"])
    await expect(st.getByRole("heading", { name: h })).toBeVisible();
  await expect(st.locator(".st-facts")).toContainText("122 m");
  await expect(st.locator(".st-types .plandraw")).toHaveCount(2);
  await expect(st.locator(".st-sba").first()).toContainText("2,627 sq ft super built-up area");
  await expect(st.getByRole("form", { name: "Enquire" })).toBeVisible();
  await expect(st).toContainText("RERA registration number to be added before publication.");
});

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });
  test("the story reads without JavaScript", async ({ page }) => {
    await page.goto("/story/");
    await expect(page.getByRole("heading", { name: "Four homes to a floor, each on a corner" })).toBeVisible();
    await expect(page.locator(".st-types .plandraw")).toHaveCount(2);
    await expect(page.locator(".st-cover img")).toBeVisible();
  });
});

test("the story enquiry checks its fields, keeps what the buyer typed, and sends nothing", async ({ page }) => {
  await page.goto("/story/");
  const posts: string[] = [];
  page.on("request", (r) => { if (r.method() !== "GET") posts.push(`${r.method()} ${r.url()}`); });
  const f = page.getByRole("form", { name: "Enquire" });
  await f.getByRole("button", { name: "Prepare my message" }).click();
  await expect(f).toContainText("Enter your name.");
  await expect(f).toContainText("Enter a phone number or an email address.");
  await f.getByLabel("Name").fill("Test Visitor");
  await f.getByLabel("Phone or email").fill("visitor@example.com");
  await f.getByLabel(/sales team may contact me/).check();
  await f.getByRole("button", { name: "Prepare my message" }).click();
  const done = page.getByRole("status").filter({ hasText: "Your message is ready, Test Visitor." });
  await expect(done).toBeVisible();
  await expect(done).toContainText("visitor@example.com");   // the buyer's input is kept, not discarded
  await expect(done.getByRole("button", { name: "Copy message" })).toBeVisible();
  await expect(done.getByTestId("story-enquiry-pending")).toContainText("nothing has been sent");   // contact.json holds no route yet
  expect(posts).toEqual([]);
  expect(page.url()).not.toContain("visitor");
});

test("Project story: the camera pulls back to the neighbourhood view, the story opens on it, and Back returns", async ({ page }) => {
  await page.goto("/");
  await ready(page);
  await openStory(page);
  await expect(page).toHaveURL(/view=story/, { timeout: 20_000 });
  await expect(page.getByTestId("still")).toHaveAttribute("data-shot", /^NBHD/);
  await expect(page.getByTestId("story")).toBeVisible();
  // the controls under the story are out of reach
  await expect(page.locator(".panel")).toBeHidden();
  await page.locator(".story-scroll .st-re3d").click();   // fix phase (BUG-10): the story header is the shared navigation; the footer link is the way back
  await expect(page).not.toHaveURL(/view=story/);
  await expect(page.getByTestId("story")).toHaveCount(0);
  await expect(page.getByTestId("still")).toHaveAttribute("data-shot", heroId(page), { timeout: 20_000 });
});

test("Esc closes the story", async ({ page }) => {
  await page.goto("/?view=story");
  await ready(page);
  await expect(page.getByTestId("story")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("story")).toHaveCount(0);
});

// ---------------------------------------------------------------- N6 time of day
const todOf = async (page: Page, id: string): Promise<string[]> => {
  const r = await page.request.get("/data/shots.json"); const d = await r.json();
  return d.shots.find((s: { id: string }) => s.id === id)?.tod ?? [];
};

test("time of day: presets cross-fade over the same camera, Day removes them, night is labelled illustrative", async ({ page }) => {
  await page.goto("/");
  const tod = await todOf(page, heroId(page));
  test.skip(!tod.includes("sunset"), "time-of-day stills not rendered for this camera");
  await ready(page);
  await pickLight(page, "Sunset");
  await expect(page).toHaveURL(/light=sunset/);
  await expect(page.locator('.still-tod.is-on[data-light="sunset"]')).toHaveCount(1);
  await expect(page.getByTestId("still")).toHaveAttribute("data-shot", heroId(page));      // same camera: masks and picking unchanged
  if (tod.includes("night")) {
    await pickLight(page, "Night");
    await expect(page.getByTestId("light-note")).toHaveText("Night lighting is illustrative");
  }
  await pickLight(page, "Day");
  await expect(page).not.toHaveURL(/light=/);
  await expect(page.locator(".still-tod.is-on")).toHaveCount(0);
});

// WP-U2 (U1-T1): contract updated. WP-T3 removed the 620 ms pre-dim on purpose (G-spec: no pre-dim, queued). The old test asserted that
// pre-dim. The new contract: a move starts at once (no wait for a fade back to Day), and the light never jumps or flashes during it
// (the preset may change state at most once between the start and the landing, never on, off, on).
test("time of day: a move starts at once, and the light never jumps or flashes", async ({ page }) => {
  await page.goto("/");
  const tod = await todOf(page, heroId(page));
  test.skip(!tod.includes("night"), "time-of-day stills not rendered for this camera");
  await page.goto("/?light=night");
  await ready(page);
  await expect(page.locator('.still-tod.is-on[data-light="night"]')).toHaveCount(1);
  await page.locator(".still").focus();
  const seen: boolean[] = [];
  await page.evaluate(() => {
    (window as unknown as { __todSeen: boolean[] }).__todSeen = [];
    new MutationObserver(() => {
      if (document.querySelector(".turn")) (window as unknown as { __todSeen: boolean[] }).__todSeen.push(!!document.querySelector(".still-tod.is-on"));
    }).observe(document.body, { subtree: true, childList: true, attributes: true });
  });
  const t0 = Date.now();
  await page.keyboard.press("ArrowRight");
  // the move starts at once: a turn layer appears well before the old 620 ms pre-dim would have finished
  await expect.poll(() => page.evaluate(() => !!document.querySelector(".turn")), { timeout: 1500 }).toBe(true);
  expect(Date.now() - t0).toBeLessThan(1500);
  await expect(page.getByTestId("still")).not.toHaveAttribute("data-shot", heroId(page), { timeout: 20_000 });
  seen.push(...await page.evaluate(() => (window as unknown as { __todSeen: boolean[] }).__todSeen));
  expect(seen.length).toBeGreaterThan(0);
  // no flash: collapse the sampled states to runs; the preset changes at most once (on to off, or off to on), never on, off, on
  const runs = seen.filter((x, i) => i === 0 || x !== seen[i - 1]).length;
  expect(runs).toBeLessThanOrEqual(2);
});

// ---------------------------------------------------------------- N4 window views
const outlookReady = async (page: Page) => {
  const r = await page.request.get("/data/outlook.json");
  return r.ok() ? ((await r.json()).views?.length ?? 0) > 0 : false;
};

test("view from a home: its living-room side at its height band, with a compass bearing that follows the drag", async ({ page }) => {
  await page.goto("/?tower=B&floor=12&unit=B-1201&view=outlook");
  test.skip(!(await outlookReady(page)), "window views not rendered");
  const ol = page.getByTestId("outlook");
  await expect(ol).toHaveAttribute("data-view", "east_mid");
  await expect(ol.locator(".pano")).toHaveAttribute("data-state", /small|full/, { timeout: 20_000 });
  const before = await ol.locator(".ol-sub").textContent();
  const box = (await ol.locator(".pano").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 - 200, box.y + box.height / 2, { steps: 6 }); await page.mouse.up();
  await expect(ol.locator(".ol-sub")).not.toHaveText(before ?? "");
  await ol.getByRole("button", { name: "Back" }).click();
  await expect(page).not.toHaveURL(/view=outlook/);
});

test("a south home of tower A also gets its open end", async ({ page }) => {
  await page.goto("/?tower=A&floor=25&unit=A-2501&view=outlook");
  test.skip(!(await outlookReady(page)), "window views not rendered");
  const ol = page.getByTestId("outlook");
  await expect(ol).toHaveAttribute("data-view", "east_high");
  await ol.getByRole("button", { name: "South" }).click();
  await expect(ol).toHaveAttribute("data-view", "south_high");
});

// ---------------------------------------------------------------- N5 walkthroughs
const tourReady = async (page: Page, t: string) => (await page.request.get(`/data/tours/${t}.json`)).ok();

// The simplex walkthrough is the v2 viewer now (tour2.spec.ts covers it in full); this checks the same screen: rooms, markers, plan, back.
test("simplex walkthrough: rooms, walk markers, the plan minimap, and back to the plan", async ({ page }) => {
  await page.goto("/?tower=B&floor=12&unit=B-1201&view=tour&room=s3");
  test.skip(!(await tourReady(page, "simplex")), "simplex walkthrough not rendered");
  const t = page.getByTestId("tour");
  await expect(t).toHaveAttribute("data-engine", "v2", { timeout: 20_000 });
  await expect(t).toHaveAttribute("data-state", "ready", { timeout: 20_000 });
  await expect(t.locator(".tour-map .plandraw")).toHaveCount(1);
  expect(await t.locator(".tour2-marker").count()).toBeGreaterThan(0);
  await openRooms(page);   // WP-M: phone room list behind the Rooms toggle
  const target = t.locator(".tour-room").filter({ hasText: "Bedroom 1" });
  await target.click();
  await expect(page).toHaveURL(/room=s9/);
  await expect(t).toHaveAttribute("data-room", "S9");
  await expect(t).toContainText("finishes, furniture and the view outside are illustrative");
  // WP-U3: the exit is in the context bar (always reachable, also on a phone), not inside the walkthrough block
  await page.locator(".ctx-exit").click();
  await expect(page).toHaveURL(/view=plan/);
});

// The duplex walkthrough is the v2 viewer now (tour2-duplex.spec.ts covers it in full): both levels, the level chips, the stair marker.
test("duplex walkthrough: both levels, joined by the stair", async ({ page }) => {
  await page.goto("/?tower=B&floor=16&unit=B-1601&view=tour&room=d1");
  test.skip(!(await tourReady(page, "duplex")), "duplex walkthrough not rendered");
  const t = page.getByTestId("tour");
  await expect(t).toHaveAttribute("data-engine", "v2", { timeout: 20_000 });
  // WP-U3: the level switch is in the context bar (floors named), not inside the walkthrough block
  await expect(page.locator(".ctx-levels").getByRole("button", { name: /Upper level/ })).toBeVisible();
  await expect(page.locator(".ctx-levels").getByRole("button", { name: /Lower level/ })).toBeVisible();
});

// ---------------------------------------------------------------- N8 release readiness: accessibility and nothing leaves the device
test("N8: the new screens have no serious accessibility faults and request nothing outside this machine", async ({ page }) => {
  test.setTimeout(150_000);
  const external: string[] = [], errors: string[] = [];
  page.on("request", (r) => { const u = r.url(); if (!/^(http:\/\/127\.0\.0\.1|data:|blob:)/.test(u)) external.push(u); });
  page.on("pageerror", (e) => errors.push(e.message));
  const audit = async (what: string) => {
    // WP-Q1: colour contrast is judged on the settled screen. The plan sheet fades its action row in over about 0.45 s (ps-in / open-ui),
    // and a half-transparent button is measured as low contrast; the audit waits for the running animations to end first.
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"), null, { timeout: 10_000 });
    const r = await new AxeBuilder({ page }).exclude("canvas").analyze();
    // WP-Q1: the failure lists each node's selector, so a contrast fault can be located (the assertion itself is unchanged)
    expect(r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.help} (${v.nodes.length}) ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`), what).toEqual([]);
  };
  await page.goto("/story/"); await page.getByTestId("story").waitFor(); await audit("story");
  await page.goto("/?tower=B&floor=12&unit=B-1201&view=plan"); await ready(page);
  await page.getByTestId("plansheet").waitFor({ timeout: 20_000 }); await audit("plan sheet");
  await page.getByRole("button", { name: "Compare home types" }).click(); await page.getByTestId("compare").waitFor(); await audit("compare");
  if (await outlookReady(page)) { await page.goto("/?tower=B&floor=12&unit=B-1201&view=outlook"); await page.getByTestId("outlook").waitFor({ timeout: 20_000 }); await audit("window view"); }
  if (await tourReady(page, "simplex")) { await page.goto("/?tower=B&floor=12&unit=B-1201&view=tour"); await page.getByTestId("tour").waitFor({ timeout: 20_000 }); await audit("walkthrough"); }
  if ((await todOf(page, heroId(page))).length) { await page.goto("/"); await ready(page); await page.locator(".sn-menu-btn").click(); await page.locator(".sn-menu").waitFor(); await audit("views menu"); }
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });
  test("N8: with reduced motion the plan sheet, the story and the presets still open and close", async ({ page }) => {
    await page.goto("/?tower=B&floor=12&unit=B-1201");
    await ready(page);
    await page.getByRole("button", { name: "Open the floor plan" }).click();
    await expect(page.getByTestId("plansheet")).toBeVisible({ timeout: 15_000 });
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("plansheet")).toHaveCount(0, { timeout: 15_000 });
    await openStory(page);
    await expect(page.getByTestId("story")).toBeVisible({ timeout: 20_000 });
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("story")).toHaveCount(0, { timeout: 15_000 });
    const tod = await todOf(page, heroId(page));
    if (tod.includes("night")) {
      await page.goto("/?light=night"); await ready(page);
      await expect(page.locator('.still-tod.is-on[data-light="night"]')).toHaveCount(1);
    }
  });
});
