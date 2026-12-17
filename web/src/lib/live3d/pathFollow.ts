/**
 * Route following helpers (walkthrough smoothness, 2026-12-11).
 *
 * `advanceWaypoint` returns the index of the next waypoint to steer for. A waypoint is dropped when the walker is within `reach` of it, or when the walker is already
 * beyond it along the next leg (projection past it, still within `maxLat` of that leg). The second rule matters for walkers that cut a tight corner: they can pass a
 * waypoint without ever coming within `reach` of it, and the look-ahead (measured from the stale waypoint) then lands on the walker itself and the camera spins for ever.
 */
export type Pt = [number, number];
export function advanceWaypoint(path: Pt[], i: number, x: number, y: number, reach = 0.3, maxLat = 0.6, minAlong = 0.05): number {
  while (i < path.length - 1 && Math.hypot(path[i]![0] - x, path[i]![1] - y) < reach) i++;
  while (i < path.length - 1) {
    const a = path[i]!, c = path[i + 1]!, lx = c[0] - a[0], ly = c[1] - a[1], ll = Math.hypot(lx, ly) || 1, px = x - a[0], py = y - a[1];
    const along = (px * lx + py * ly) / ll, lat = Math.abs(px * ly - py * lx) / ll;
    if (along > minAlong && lat < maxLat) i++; else break;
  }
  return i;
}
