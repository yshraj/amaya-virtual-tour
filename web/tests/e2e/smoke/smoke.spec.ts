import { expect, test } from "@playwright/test";

// Baseline: the exported app loads locally, shows the photoreal hero, raises no errors and makes zero requests outside
// 127.0.0.1 (criterion F7). The hero needs no WebGL (picking reads the ID image), so no context is created on first view.
test("app loads locally with no external requests", async ({ page }) => {
  const external: string[] = [];
  const errors: string[] = [];
  page.on("request", (r) => {
    const u = r.url();
    if (!u.startsWith("http://127.0.0.1") && !u.startsWith("data:") && !u.startsWith("blob:")) external.push(u);
  });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.waitForSelector(".still-img.is-loaded");
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => document.querySelectorAll("canvas.still-overlay").length)).toBe(1);
  expect(errors).toEqual([]);
  expect(external).toEqual([]);
});

// U-1: the two self-hosted families load from this server (next/font/local), and the stack names them first.
test("interface fonts are self-hosted and loaded", async ({ page }) => {
  const external: string[] = [];
  page.on("request", (r) => {
    const u = r.url();
    if (!u.startsWith("http://127.0.0.1") && !u.startsWith("data:") && !u.startsWith("blob:")) external.push(u);
  });
  await page.goto("/");
  await page.waitForSelector(".still-img.is-loaded");
  await page.evaluate(() => document.fonts.ready);
  const loaded = await page.evaluate(() => [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family));
  expect(loaded.some((f) => /figtree/i.test(f))).toBe(true);
  // Redesign 2026-12-03: the display stack is Optima (brand, system font), then bundled Marcellus, then Source Serif for glyphs they lack.
  // A face that is bundled but not needed (Optima is installed) is declared and not loaded, so assert the declarations, not the load state.
  const declared = await page.evaluate(() => [...document.fonts].map((f) => f.family));
  expect(declared.some((f) => /marcellus/i.test(f))).toBe(true);
  expect(declared.some((f) => /source.?serif/i.test(f))).toBe(true);
  const stack = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--serif") || getComputedStyle(document.body).getPropertyValue("--serif"));
  expect(stack).toMatch(/Optima/);
  expect(external).toEqual([]);
});
