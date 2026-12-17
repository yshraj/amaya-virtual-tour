import { defineConfig, devices } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

// E2E against a static export served on 127.0.0.1 (never a public interface).
// The target is explicit: AMAYA_OUT names the export folder (relative to web/), e.g. via `npm run test:smoke` (uses out-test).
// There is deliberately no default, so a run can never silently test the wrong build.
const OUT = process.env.AMAYA_OUT;
if (!OUT) {
  throw new Error("AMAYA_OUT is not set. Name the static export to test, use npm run test:smoke or npm run test:extended (they set out-test).");
}
// Resolved from the config file's folder (web/), the same folder the webServer command runs in.
if (!fs.existsSync(path.join(__dirname, OUT, "index.html"))) {
  throw new Error(`AMAYA_OUT=${OUT}: no index.html in web/${OUT}. Build that export first (npm run build:test for out-test).`);
}

const PORT = process.env.AMAYA_PORT ?? "4173"; // parallel runners use different ports (never 3100)
const launchOptions = { args: ["--use-angle=metal", "--enable-precise-memory-info"] };
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: `http://127.0.0.1:${PORT}`, channel: "chrome", headless: true, launchOptions },
  webServer: { command: `PORT=${PORT} node scripts/serve-static.mjs ${OUT}`, url: `http://127.0.0.1:${PORT}/`, reuseExistingServer: false, timeout: 30_000 },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
    // Laptop (1366x768): the common small screen; the top bar and the panels must fit it without covering the building.
    { name: "laptop", use: { viewport: { width: 1366, height: 768 } } },
    { name: "phone", use: { ...devices["Pixel 7"], channel: "chrome", launchOptions } },
  ],
});
