import type { NextConfig } from "next";

// Static export: the site is a set of files in out/ that can be opened/served locally.
// No server runtime, no image optimisation service, no telemetry (see .env / package.json scripts).
// Developer pages (src/app/dev/*/page.dev.tsx) are routes only when AMAYA_DEV_PAGES=1. In a buyer build the page files are not
// recognised at all (they are not named page.tsx), so no dev route, component or chunk is emitted. The pilot /live routes follow the
// same rule once their owner renames them (see docs/amaya-p8/PRODUCT_PAUSE_WORK_2026-12-02.md).
const DEV_PAGES = process.env.AMAYA_DEV_PAGES === "1";

const nextConfig: NextConfig = {
  output: "export",
  // developer and test aids (window hooks, ?fx=, variant URLs) are compiled in only for dev/test builds (see src/lib/devMode.ts)
  env: {
    NEXT_PUBLIC_AMAYA_DEV_HOOKS: DEV_PAGES ? "1" : "0",
    // unapproved duplex walkthroughs: off in a buyer build, on in dev/test builds, or when asked for explicitly (see src/lib/data/rules.ts)
    // the visible "Walk in 3D (prototype)" entry: off for buyers until the minimum-hardware measurements exist (?walk=live still works by address)
    NEXT_PUBLIC_AMAYA_LIVE3D_BUTTON: DEV_PAGES ? "1" : process.env.NEXT_PUBLIC_AMAYA_LIVE3D_BUTTON === "0" ? "0" : "1",   // owner decision 2026-12-08: on unless switched off
    NEXT_PUBLIC_AMAYA_DUPLEX_TOUR: DEV_PAGES ? "1" : process.env.NEXT_PUBLIC_AMAYA_DUPLEX_TOUR === "1" ? "1" : "0",
  },
  pageExtensions: DEV_PAGES ? ["dev.tsx", "tsx", "ts"] : ["tsx", "ts"],
  images: { unoptimized: true },
  trailingSlash: true,
  reactStrictMode: true,
  poweredByHeader: false,
  devIndicators: false,
  // Optional output folder (e.g. out-v1), so a new build never overwrites an earlier one (the M3 build in out/ is kept).
  ...(process.env.AMAYA_DIST ? { distDir: process.env.AMAYA_DIST } : {}),
};

export default nextConfig;
