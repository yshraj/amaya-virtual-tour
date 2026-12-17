import fs from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import { INDEXING } from "@/lib/site";
import Story from "@/components/story/Story";
import type { PlanData } from "@/components/plan/PlanDrawing";
import type { Credits } from "@/lib/data/useAmaya";

/* N7: the project story as a static page for direct links (/story/). Built from the same data files as the app, at build time, so the
   page is plain HTML and images and reads without scripts. Inside the 3D view the same story opens over the camera (view=story). */

export const metadata: Metadata = { title: "AMAYA, the project story", robots: { index: INDEXING, follow: INDEXING } };

const pub = path.join(process.cwd(), "public");
const read = <T,>(p: string): T | null => { try { return JSON.parse(fs.readFileSync(path.join(pub, p), "utf8")) as T; } catch { return null; } };

export default function StoryPage() {
  const shots = read<{ shots: { id: string; tod?: string[] }[] }>("data/shots.json");
  const tod = shots?.shots.find((s) => s.id === "H1d")?.tod ?? [];
  const plans = { simplex: read<PlanData>("data/plans/simplex.json"), duplex: read<PlanData>("data/plans/duplex_lower.json") };
  return <main className="story-page"><Story tod={tod} plans={plans} credits={read<Credits>("data/credits.json")} /></main>;
}
