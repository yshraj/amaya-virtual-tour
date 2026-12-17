import { describe, expect, it } from "vitest";
import { createKioskIdle, KIOSK_IDLE_MS, KIOSK_WARN_MS, kioskIdleMs } from "@/lib/presenter/idle";

describe("kiosk idle (fake clock)", () => {
  it("is active for 120 s, warns for 10 s, then returns", () => {
    const m = createKioskIdle(); m.activity(0);
    expect(m.phase(119_999)).toBe("active"); expect(m.phase(120_000)).toBe("warn"); expect(m.secondsLeft(120_000)).toBe(10);
    expect(m.secondsLeft(125_500)).toBe(5); expect(m.phase(129_999)).toBe("warn"); expect(m.phase(130_000)).toBe("return");
  });
  it("any activity, also during the warning, starts the quiet time again", () => {
    const m = createKioskIdle(); m.activity(0); expect(m.phase(125_000)).toBe("warn");
    m.activity(125_000); expect(m.phase(125_001)).toBe("active"); expect(m.secondsLeft(125_001)).toBe(0); expect(m.phase(125_000 + KIOSK_IDLE_MS - 1)).toBe("active");
  });
  it("defaults and the tuning parameter are bounded", () => {
    expect(KIOSK_IDLE_MS).toBe(120_000); expect(KIOSK_WARN_MS).toBe(10_000);
    expect(kioskIdleMs("")).toBe(120_000); expect(kioskIdleMs("?idle=30")).toBe(30_000); expect(kioskIdleMs("?idle=1")).toBe(120_000); expect(kioskIdleMs("?idle=9999")).toBe(120_000); expect(kioskIdleMs("?idle=abc")).toBe(120_000);
  });
});
