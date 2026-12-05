import type { DatabaseSync } from "node:sqlite";
import { getFeatureSubgraph } from "./db.ts";
import type { EdgeType, NodeType } from "./types.ts";

// What `vault publish` sends to the cloud store (BMC-47, Agent context 7.3), and nothing else:
// approved nodes, edges whose two ends are approved, those nodes' quotes, the synthetic flag,
// the feature ID and the listing's ENS name.

export const QUOTE_MAX_CHARS = 240;

export type PublishBody = {
  owner: string;
  featureId: string;
  listing: string;
  synthetic: boolean;
  nodes: Array<{ id: string; type: NodeType; title: string; body: string; data: Record<string, unknown>; createdAt: string }>;
  edges: Array<{ src: string; dst: string; type: EdgeType }>;
  provenance: Array<{ nodeId: string; sessionHash: string; messageId: string; quote: string | null }>;
};

/** A listing is a subname of its creator, so a creator can only publish under their own name. */
export function isListingOf(listing: string, owner: string): boolean {
  return listing.length > owner.length + 1 && listing.endsWith(`.${owner}`);
}

export function buildPublishBody(
  db: DatabaseSync,
  featureId: string,
  target: { owner: string; listing: string },
): PublishBody {
  if (!isListingOf(target.listing, target.owner)) {
    throw new Error(`The listing ${target.listing} must be a subname of ${target.owner}`);
  }
  const graph = getFeatureSubgraph(db, featureId, { status: "approved" });
  if (graph.nodes.length === 0) {
    throw new Error(`Feature ${featureId} has no approved nodes. Approve them first, then publish.`);
  }
  // Fields are copied one by one, so a new column in the local graph never leaks by default.
  return {
    owner: target.owner,
    featureId,
    listing: target.listing,
    synthetic: graph.nodes.some((node) => node.synthetic),
    nodes: graph.nodes.map((node) => ({
      id: node.id,
      type: node.type,
      title: node.title,
      body: node.body,
      data: node.data,
      createdAt: node.createdAt,
    })),
    edges: graph.edges.map((edge) => ({ src: edge.src, dst: edge.dst, type: edge.type })),
    provenance: graph.provenance.map((row) => ({
      nodeId: row.nodeId,
      sessionHash: row.sessionHash,
      messageId: row.messageId,
      quote: row.quote === null ? null : row.quote.slice(0, QUOTE_MAX_CHARS),
    })),
  };
}
