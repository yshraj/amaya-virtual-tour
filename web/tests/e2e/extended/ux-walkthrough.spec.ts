import { expect, test, type Page } from "@playwright/test";
import { openRooms } from "../phone-views";
import simplexData from "../../../public/data/tours/simplex2.json";
import { useClassicWalk } from "../classic";
useClassicWalk(test);

// WP-U3 acceptance (ux/02 §2.7-2.10, mockups d and e). Local build only (127.0.0.1); nothing leaves the machine.
const SIMPLEX = "/?tower=B&floor=12&unit=B-1201&view=tour";

async function open(page: Page, url: string) {
  await page.goto(url);
  await page.waitForSelector('main.app[data-opening="done"]', { timeout: 30_000 });
  const t = page.getByTestId("tour");
  await expect(t).toHaveAttribute("data-engine", "v2", { timeout: 20_000 });
  await expect(t).toHaveAttribute("data-state", "ready", { timeout: 25_000 });
  return t;
}

test.describe("walkthrough context, names and entry", () => {
  test("the context bar names the home and the walkthrough (simplex)", async ({ page }, info) => {
    // on a phone the bar collapses to "‹ parent · current" (ux/02 §1.1): the home number is desktop-only
    test.skip(info.project.name !== "desktop", "phone bar is collapsed by design (ux/02 §1.1)");
    await open(page, SIMPLEX);
    const ctx = page.getByTestId("context");
    await expect(ctx).toContainText("B-1201");
    await expect(ctx).toContainText("Walkthrough");
    await expect(page.getByTestId("tour").getByText("Representative 3 BHK, shown as B-1201\u2019s layout")).toBeVisible();
  });

  test("Step inside lands in the living room with the dollhouse closed; the room's name is in the bar", async ({ page }) => {
    const t = await open(page, SIMPLEX);
    await expect(t).toHaveAttribute("data-room", "S2");
    await expect(page.getByTestId("dollhouse")).toHaveCount(0);
    await expect(page.getByTestId("context")).toContainText("Living and dining");
  });

  test("the room list has one name per room, and the not-shown note is computed from the data", async ({ page }) => {
    const t = await open(page, SIMPLEX);
    const names = await t.locator(".tour-rooms button").allTextContents();
    expect(names.filter((n) => n === "Living and dining")).toHaveLength(1);
    expect(new Set(names).size).toBe(names.length);
    await expect(t.locator(".tour2-cover")).toContainText("Not shown from a viewpoint:");
    await expect(t.locator(".tour2-cover")).toContainText("Private lift");
  });

  test("a current room is marked with aria-current in the room list", async ({ page }) => {
    const t = await open(page, `${SIMPLEX}&room=s5`);
    await expect(t.locator('.tour-rooms button[aria-current="true"]')).toHaveText("Kitchen");
  });
});

test.describe("the room a URL asks for is never rewritten silently", () => {
  test("room=toilet: the note says the room is not shown from a viewpoint, the URL keeps the room", async ({ page }) => {
    const t = await open(page, `${SIMPLEX}&room=toilet`);
    await expect(page.getByTestId("room-note")).toContainText("Toilet is not shown from a viewpoint");
    await expect(page).toHaveURL(/room=toilet/);
    await expect(t).toHaveAttribute("data-room", "S2");
  });

  test("room=balcony-2: lands on the balcony with a note about the south balcony", async ({ page }) => {
    const t = await open(page, `${SIMPLEX}&room=balcony-2`);
    await expect(t).toHaveAttribute("data-room", "S6", { timeout: 20_000 });
    await expect(page.getByTestId("room-note")).toContainText("South balcony is not shown from a viewpoint");
    await expect(page).toHaveURL(/room=balcony-2/);
  });

  test("room=xyz: the note says the room is not in this walkthrough; the living room is shown", async ({ page }) => {
    const t = await open(page, `${SIMPLEX}&room=xyz`);
    await expect(t).toHaveAttribute("data-room", "S2");
    await expect(page.getByTestId("room-note")).toContainText("That room is not in this walkthrough. Showing the living and dining.");
    await expect(page).toHaveURL(/room=xyz/);
  });

  test("a valid old id still lands on its room and is rewritten (no note)", async ({ page }) => {
    await open(page, `${SIMPLEX}&room=bedroom-1`);
    await expect(page).toHaveURL(/room=s9/);
    await expect(page.getByTestId("room-note")).toHaveCount(0);
  });
});

test.describe("the Next line", () => {
  test("one button per link of the viewpoint; each walks there", async ({ page }) => {
    const t = await open(page, `${SIMPLEX}&room=s3`);
    const next = page.locator(".tour2-next");
    await expect(next).toBeVisible();
    const expected = (simplexData as { nodes: { id: string; links: unknown[] }[] }).nodes.find((n) => n.id === "S3")!.links.length;
    const buttons = next.locator(".tour2-next-btn");
    await expect(buttons).toHaveCount(expected);
    await buttons.first().click();
    await expect(page).not.toHaveURL(/room=s3/, { timeout: 20_000 });
    await expect(t).toHaveAttribute("data-state", "ready", { timeout: 25_000 });
  });
});

test.describe("Day and Evening", () => {
  test("shown on a viewpoint with an evening variant", async ({ page }) => {
    await open(page, `${SIMPLEX}&room=s2`);
    await expect(page.locator(".tour2-light")).toBeVisible();
    await expect(page.locator('.tour2-light [data-light="day"]')).toBeVisible();
  });
});

test.describe("phone: the exit is always reachable (NEW-8)", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("on arrival at 390x844, the back button is the element at its centre; a click leaves to the plan", async ({ page }) => {
    await open(page, SIMPLEX);
    const back = page.locator(".ctx-exit");
    await expect(back).toBeVisible();
    const box = await back.boundingBox();
    expect(box).not.toBeNull();
    const hit = await page.evaluate(({ x, y }) => {
      const el = document.elementFromPoint(x, y);
      return el?.closest(".ctx-exit") ? "ctx-exit" : el?.tagName ?? "none";
    }, { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 });
    expect(hit).toBe("ctx-exit");
    await back.click();
    await expect(page).toHaveURL(/view=plan/);
  });
});
