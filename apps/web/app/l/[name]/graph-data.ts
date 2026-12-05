// The listing graph's only input: node titles and types, and the edges between them (Agent context 7.13).
// It copies those fields by name, so a node body can never reach the page, even if a preview ever carried one.

export type GraphNodeInput = { id: string; type: string; title: string };
export type GraphEdgeInput = { src: string; dst: string; type: string };
export type GraphInput = { nodes: GraphNodeInput[]; edges: GraphEdgeInput[] };

export function graphInput(preview: GraphInput): GraphInput {
  const ids = new Set(preview.nodes.map((node) => node.id));
  return {
    nodes: preview.nodes.map(({ id, type, title }) => ({ id, type, title })),
    // An edge to a node that isn't in the listing has nothing to draw.
    edges: preview.edges.filter((edge) => ids.has(edge.src) && ids.has(edge.dst)).map(({ src, dst, type }) => ({ src, dst, type })),
  };
}
