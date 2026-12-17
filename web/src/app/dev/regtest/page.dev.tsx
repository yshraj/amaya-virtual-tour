import { notFound } from "next/navigation";
import RegTest from "./RegTest";

// Developer page: browser-side registration check (criterion R1). Not linked from the experience.
// Built only for test builds (AMAYA_DEV_PAGES=1); the demo build leaves it out (audit finding, W6).
export default function Page() {
  if (process.env.AMAYA_DEV_PAGES !== "1") notFound();
  return <RegTest />;
}
