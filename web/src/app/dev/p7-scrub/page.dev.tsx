import { notFound } from "next/navigation";
import ScrubDev from "./ScrubDev";

// P7-D4 developer page: scroll scrub over pilot or synthetic walk segments, with modes switchable by URL.
// Built only for test builds (AMAYA_DEV_PAGES=1); the demo build leaves it out (same gate as dev/regtest).
export default function Page() {
  if (process.env.AMAYA_DEV_PAGES !== "1") notFound();
  return <ScrubDev />;
}
