import type { test as T } from "@playwright/test";

/**
 * The scroll walk is the default walkthrough since the redesign (walkDefault.ts). The room-list explorer (tour2: Choose a room, dollhouse,
 * markers, Day/Evening) is preserved behind ?p7walk=0, so the specs that cover it open every page with that flag. Nothing in them is relaxed;
 * the new default is covered by p8/redesign-walk.spec.ts.
 */
export function useClassicWalk(test: typeof T) {
  test.beforeEach(async ({ page }) => {
    const go = page.goto.bind(page);
    page.goto = ((url: string, opts?: Parameters<typeof go>[1]) => {
      if (typeof url === "string" && url.startsWith("/") && !/[?&]p7(walk)?=/.test(url)) url += (url.includes("?") ? "&" : "?") + "p7walk=0";
      // fix phase G: the simplex home opens live 3D by default; these specs cover the panorama walkthrough, so they pin it
      if (typeof url === "string" && url.startsWith("/") && !/[?&]walk=/.test(url)) url += (url.includes("?") ? "&" : "?") + "walk=pano";
      return go(url, opts);
    }) as typeof page.goto;
  });
}

/**
 * Fix phase G: the simplex home opens live 3D by default. The specs that cover the panorama walkthrough (the scroll walk, its bridge, its
 * frames) pin it with ?walk=pano; live 3D has its own spec (p8/live-walk.spec.ts).
 */
export function usePanoWalk(test: typeof T) {
  test.beforeEach(async ({ page }) => {
    const go = page.goto.bind(page);
    page.goto = ((url: string, opts?: Parameters<typeof go>[1]) => {
      if (typeof url === "string" && url.startsWith("/") && !/[?&]walk=/.test(url)) url += (url.includes("?") ? "&" : "?") + "walk=pano";
      return go(url, opts);
    }) as typeof page.goto;
  });
}
