/** Node ids of a tour file (the journey tests check stops and walk ends against them). */
export function nodeIdsOf(tour: { nodes: { id: string }[] }): Set<string> {
  return new Set(tour.nodes.map((n) => n.id));
}
