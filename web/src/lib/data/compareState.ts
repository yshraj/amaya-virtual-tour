"use client";

/*
 * Compare homes: the tray, in memory only. It lives in module memory (like the finder store) so it survives moving between the finder, a tower and a home,
 * and is gone on reload or on Clear. Nothing is written to storage, the URL or history.
 */
import { useSyncExternalStore } from "react";
import type { UnitInfo } from "@/lib/data/register";
import { isSelectable } from "@/lib/data/rules";
import { MAX_COMPARE } from "@/lib/data/compare";

let ids: readonly string[] = [];
let notice: string | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export type AddResult = { ok: true } | { ok: false; reason: "full" | "excluded" | "duplicate"; message: string };
export const FULL_MESSAGE = `You can compare up to ${MAX_COMPARE} homes. Remove one to add another.`;
export const EXCLUDED_MESSAGE = "This home’s configuration is being confirmed, so it can’t be compared yet.";

export const getCompareIds = (): readonly string[] => ids;
const refuse = (r: Exclude<AddResult, { ok: true }>): AddResult => { notice = r.message; emit(); return r; };
export function addCompare(u: UnitInfo): AddResult {
  if (!isSelectable(u)) return refuse({ ok: false, reason: "excluded", message: EXCLUDED_MESSAGE });
  if (ids.includes(u.id)) return refuse({ ok: false, reason: "duplicate", message: `${u.id} is already in the comparison.` });
  if (ids.length >= MAX_COMPARE) return refuse({ ok: false, reason: "full", message: FULL_MESSAGE });
  ids = [...ids, u.id]; notice = null; emit();
  return { ok: true };
}
export function removeCompare(id: string): void { if (!ids.includes(id)) return; ids = ids.filter((x) => x !== id); notice = null; emit(); }
export function clearCompare(): void { if (!ids.length && !notice) return; ids = []; notice = null; emit(); }
export const getCompareNotice = (): string | null => notice;
export function useCompareNotice(): string | null {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => { subs.delete(cb); }; }, getCompareNotice, () => null);
}
export function useCompareIds(): readonly string[] {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => { subs.delete(cb); }; }, getCompareIds, () => []);
}
