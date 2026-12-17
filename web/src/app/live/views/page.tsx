import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ViewsApp from "@/live/views/ViewsApp";
import "@/live/views/views.css";

// /live/views: the exterior viewer (docs/amaya-p8). Developer review page: built only for test builds (AMAYA_DEV_PAGES=1), like src/app/dev/*.
export const metadata: Metadata = {
  title: "AMAYA views",
  description: "Developer review of the exterior views. Artist's impressions, not final.",
  robots: { index: false, follow: false },
};

export default function Page() {
  if (process.env.AMAYA_DEV_PAGES !== "1") notFound();
  return <ViewsApp />;
}
