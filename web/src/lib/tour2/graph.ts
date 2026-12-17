/* Engine keys and node positions (P7-A1: split out of engine.ts). Evening variants use the key `<id>#evening`. */
import * as THREE from "three";
import type { TourNode } from "./model";
import { CAM_EYE_DEFAULT } from "./engine-types";

/** The engine key of a node in the evening: `<id>#evening` (a node with a variant). Base ids are the ids in the data. */
export const evKey = (id: string) => `${id}#evening`;
export const baseOf = (key: string) => key.split("#")[0]!;
export const nodePos = (n: TourNode) => new THREE.Vector3(n.xy[0], (n.z ?? 0) + (n.eye ?? CAM_EYE_DEFAULT), -n.xy[1]);
