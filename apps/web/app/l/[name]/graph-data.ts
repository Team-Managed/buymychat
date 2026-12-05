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

// Reading order, so the live listing's links all run left to right: what was decided, fixed or failed, the chats
// it came from, the listing, then what those chats touched. A type not listed here goes last.
const TYPE_ORDER = ["decision", "fix", "dead_end", "problem", "session", "chat", "feature", "listing", "library", "file", "commit"];

/** Nodes grouped by type, in reading order. The graph's columns and the small-screen list both use it. */
export function groupByType(nodes: GraphNodeInput[]): Array<[string, GraphNodeInput[]]> {
  const groups = new Map<string, GraphNodeInput[]>();
  for (const node of nodes) {
    const group = groups.get(node.type);
    if (group) group.push(node);
    else groups.set(node.type, [node]);
  }
  const rank = (type: string) => (TYPE_ORDER.includes(type) ? TYPE_ORDER.indexOf(type) : TYPE_ORDER.length);
  return [...groups].sort(([a], [b]) => rank(a) - rank(b));
}
