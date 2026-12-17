/*
 * Sprint 1 (B): the room the buyer was last in on the walkthrough (the tour node id, lower case: "s9"). The plan reads it when it opens again, so
 * "Back to the plan" shows where the buyer was. Kept for this visit only (sessionStorage), per home type, and never sent anywhere.
 */
const KEY = "amaya:last-room";
let mem: string | null = null;

export function setLastRoom(node: string): void {
  mem = node;
  try { sessionStorage.setItem(KEY, node); } catch { /* storage blocked: the in-memory copy still serves this page */ }
}
export function getLastRoom(): string | null {
  if (mem) return mem;
  try { return sessionStorage.getItem(KEY); } catch { return null; }
}
