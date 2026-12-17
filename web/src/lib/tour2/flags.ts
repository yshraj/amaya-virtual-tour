/*
 * Which walkthrough engine a home uses. v2 serves both homes. The older N5 tour is kept only as a developer comparison behind `?tour=n5`
 * (developer builds, see lib/devMode.ts); a buyer build always uses v2. Pure: takes the query string so it can be tested.
 */
import { DEV_HOOKS } from "@/lib/devMode";

export type TourKind = "simplex" | "duplex";

export function tourEngine(kind: TourKind, search: string): "v1" | "v2" {
  const q = new URLSearchParams(search).get("tour");
  if (DEV_HOOKS && q === "n5") return "v1";   // the legacy N5 tour is a developer comparison only
  return "v2";
}
