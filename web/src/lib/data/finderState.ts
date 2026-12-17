/*
 * Sprint 1 (C): the Find a home filters, kept in a tiny store so the building can light up the homes that match while the pane is open.
 * Nothing is persisted or sent: the pane resets it on open and clears it on close.
 */
import { useSyncExternalStore } from "react";
import { NO_FILTERS, filtersActive, type FinderFilters } from "@/lib/data/finder";

export interface FinderState { open: boolean; filters: FinderFilters }
let state: FinderState = { open: false, filters: NO_FILTERS };
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export const getFinderState = (): FinderState => state;
export function openFinderState(): void { state = { open: true, filters: NO_FILTERS }; emit(); }
export function closeFinderState(): void { if (!state.open && state.filters === NO_FILTERS) return; state = { open: false, filters: NO_FILTERS }; emit(); }
export function patchFinderFilters(patch: Partial<FinderFilters>): void { state = { ...state, filters: { ...state.filters, ...patch } }; emit(); }
export function resetFinderFilters(): void { state = { ...state, filters: NO_FILTERS }; emit(); }

/** The filters that the building should show: only while the pane is open and something narrows the list; otherwise null. */
export function activeFinderFilters(s: FinderState): FinderFilters | null { return s.open && filtersActive(s.filters) ? s.filters : null; }

export function useFinderState(): FinderState {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => { subs.delete(cb); }; }, getFinderState, getFinderState);
}
