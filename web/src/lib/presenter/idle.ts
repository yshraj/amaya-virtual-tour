/*
 * Kiosk idle return (owner decision DR-3). Pure, clock-injected state machine, so the rule is testable without waiting:
 *   quiet for `idleMs` -> a warning opens for `warnMs` -> still quiet -> "return". Any activity (also during the warning) starts the quiet time again.
 * It is used only on a sales-loop screen (?presenter=loop); a normal visit and an ordinary presenter session never create one.
 */
export const KIOSK_IDLE_MS = 120_000, KIOSK_WARN_MS = 10_000;
export type IdlePhase = "active" | "warn" | "return";

export function createKioskIdle(cfg: { idleMs?: number; warnMs?: number } = {}) {
  const idleMs = cfg.idleMs ?? KIOSK_IDLE_MS, warnMs = cfg.warnMs ?? KIOSK_WARN_MS;
  let last = 0, started = false;
  return {
    /** Something happened (a touch, a key, a click, the pointer moved). */
    activity(now: number) { last = now; started = true; },
    /** Where the machine is at `now`. "return" is reported once the warning has run out. */
    phase(now: number): IdlePhase {
      if (!started) { last = now; started = true; }
      const q = now - last;
      return q < idleMs ? "active" : q < idleMs + warnMs ? "warn" : "return";
    },
    /** Whole seconds left in the warning (0 when there is no warning). */
    secondsLeft(now: number): number { const q = now - last; return q >= idleMs && q < idleMs + warnMs ? Math.ceil((idleMs + warnMs - q) / 1000) : 0; },
  };
}
/** The idle length: ?idle=<seconds> on a sales loop (5 to 600) for tuning on the real screen, else 120 s. */
export function kioskIdleMs(search: string): number {
  const n = Number(new URLSearchParams(search).get("idle"));
  return Number.isFinite(n) && n >= 5 && n <= 600 ? Math.round(n * 1000) : KIOSK_IDLE_MS;
}
