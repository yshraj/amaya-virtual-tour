/*
 * Sprint 1 (B): the area each walkable room covers on the simplex plan sheet, and where the live 3D walk puts the buyer in it.
 *
 * `rect` is [x, y, w, h] in the plan's own metres (the same frame as data/plans/simplex.json), placed against the walls the sheet draws; `at` is the
 * room label's position in that file (it identifies the label the area belongs to: the plan has two rooms called "Balcony"). `start` is where the walk
 * puts the buyer: the room's settled pose (lib/live3d/chipPoses.ts) moved into the plan frame by one shift, (+9.27, -15.93) m. That shift was fitted on
 * the room labels of the sheet and the room boxes of the model. It places a marker; it is not a measurement, and no size is derived from it: the sizes
 * shown stay the printed ones.
 * `look` is that pose's compass heading (degrees in the model's plan frame, 0 = plan north, 90 = east); the viewer's raw yaw runs the other way
 * (look = -yaw). tests/unit/plan-rooms.test.ts derives both from CHIP_POSES.
 * `node` is the walkthrough stop (the `room=` key, lower case). Wet rooms stay look-in only: the Toilet 2 stop looks in from the door.
 */
export interface PlanRoomArea { name: string; at: [number, number]; rect: [number, number, number, number]; start: [number, number]; node: string; look: number; lookIn?: boolean }

export const SIMPLEX_AREAS: PlanRoomArea[] = [
  { name: "Arrival court", at: [3.92, -9.42], rect: [2.283, -10.833, 4.5, 4.033], start: [4.67, -8.33], node: "s0", look: 150 },
  { name: "Vestibule", at: [8.29, -12.59], rect: [6.867, -13.633, 2.217, 2.1], start: [8.37, -12.33], node: "s1", look: 90 },
  { name: "Living & dining", at: [11.16, -11.94], rect: [9.083, -16.05, 4.083, 6.717], start: [10.27, -12.53], node: "s3", look: 145 },
  { name: "Kitchen", at: [11.7, -7.7], rect: [10.167, -9.3, 3.667, 2.967], start: [11.87, -7.43], node: "s5", look: 68 },
  { name: "Balcony", at: [13.8, -12.85], rect: [13.2, -16.05, 1.183, 5.85], start: [14.22, -14.53], node: "s6", look: 145 },
  { name: "Balcony", at: [11.06, -16.8], rect: [9.083, -17.5, 4.333, 1.417], start: [14.22, -14.53], node: "s6", look: 145 },
  { name: "Bedroom 1", at: [7.29, -15.07], rect: [5.917, -16.9, 3.083, 3.267], start: [8.27, -14.83], node: "s9", look: 260 },
  { name: "Bedroom 2", at: [2.83, -14.02], rect: [0.667, -16.333, 4.867, 3.633], start: [1.87, -14.03], node: "s7", look: 125 },
  { name: "Toilet 2", at: [2.04, -11.66], rect: [0.667, -12.7, 3.2, 1.867], start: [1.97, -11.23], node: "s8", look: 288, lookIn: true },
  { name: "Bedroom 3", at: [8.29, -4.13], rect: [6.917, -7.667, 3.2, 4.75], start: [9.52, -5.93], node: "s10", look: 320 },
];

export function areasFor(key: string): PlanRoomArea[] { return key === "simplex" ? SIMPLEX_AREAS : []; }
