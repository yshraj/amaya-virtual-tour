/*
 * Placeholder domain types for AMAYA towers / floors / units.
 *
 * The real values come from the Phase 1 spec (data files in public/data/, generated from the
 * architectural model and official documents). NOTHING here may be hardcoded with project figures:
 * no unit counts, areas, heights, prices or availability in source code.
 *
 * Every measured or inferred value carries a `confidence` so the UI can label it honestly.
 */

import type { TowerId } from "@/lib/state/store";

/** Provenance of a value, from strongest to weakest. */
export type Confidence =
  | "OFFICIAL" // stated in an official developer/authority document
  | "OFFICIAL-PLAN" // read directly from an official drawing/plan
  | "MEASURED" // measured from official drawings or survey data
  | "DERIVED" // computed from official/measured values
  | "ESTIMATED" // estimated with a documented method
  | "INTERPRETED"; // visual/artistic interpretation, not a fact

/** A value together with where it came from. */
export interface Sourced<T> {
  value: T;
  confidence: Confidence;
  /** Free-text or document reference for the source (filled from the Phase 1 spec). */
  source?: string;
}

export interface Tower {
  id: TowerId;
  name?: Sourced<string>;
  floorCount?: Sourced<number>;
  confidence: Confidence;
}

export interface Floor {
  tower: TowerId;
  /** Floor index as used in the Phase 1 spec (convention to be fixed there). */
  level: number;
  confidence: Confidence;
}

export interface Unit {
  /** Stable id from the Phase 1 spec; also used in the URL (`?unit=`) and as the GLB proxy name. */
  id: string;
  tower: TowerId;
  floors: number[];
  typology?: Sourced<string>;
  confidence: Confidence;
}
