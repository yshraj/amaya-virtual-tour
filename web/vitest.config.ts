import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// Unit tests: pure TypeScript (data layer, selection rules, camera maths). Node environment, no DOM, no network.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { env: { NEXT_PUBLIC_AMAYA_DEV_HOOKS: "1", NEXT_PUBLIC_AMAYA_DUPLEX_TOUR: "1", NEXT_PUBLIC_AMAYA_LIVE3D_BUTTON: "1" }, environment: "node", include: ["tests/unit/**/*.test.ts"], reporters: ["default"] },
});
