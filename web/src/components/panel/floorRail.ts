/** Phone floor rail: whether floors are hidden past either edge (drives the edge fades and the scroll cue). */
export function floorRailEdges(scrollLeft: number, scrollWidth: number, clientWidth: number, eps = 2): { start: boolean; end: boolean } {
  return { start: scrollLeft > eps, end: scrollLeft + clientWidth < scrollWidth - eps };
}
