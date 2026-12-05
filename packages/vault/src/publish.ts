import type { DatabaseSync } from "node:sqlite";
import { normalize } from "viem/ens";
import { getFeatureSubgraph } from "./db.ts";
import type { EdgeType, NodeType } from "./types.ts";

// What `vault publish` sends to the cloud store (BMC-47, Agent context 7.3), and nothing else:
// approved nodes, edges whose two ends are approved, those nodes' quotes, the synthetic flag,
// the feature ID, the listing's ENS name and the project's ENS name.

export const QUOTE_MAX_CHARS = 240;

export type PublishBody = {
  owner: string;
  featureId: string;
  project: string;
  listing: string;
  synthetic: boolean;
  nodes: Array<{ id: string; type: NodeType; title: string; body: string; data: Record<string, unknown>; createdAt: string }>;
  edges: Array<{ src: string; dst: string; type: EdgeType }>;
  // Wire names stay until BMC-79 changes the signed Publish message: owner is the seller, sessionHash the chat id.
  provenance: Array<{ nodeId: string; sessionHash: string; messageId: string; quote: string | null }>;
};

/** True when the name is already in normalized ENS form (what the server stores and looks up). */
export function isNormalizedEnsName(name: string): boolean {
  try {
    return name.includes(".") && normalize(name) === name;
  } catch {
    return false;
  }
}

// A project is any repo, named by an ENS name so it is unique across the whole market. By default it sits
// under its seller: <package-name>.<seller>. Other sellers can publish into it only if the project's
// ENS record eth.buymychat.members lists them (checked by the API), so teams of any size share one project.
export function defaultProjectName(packageName: string, owner: string): string {
  const label = packageName.toLowerCase().replace(/^@/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "project";
  return `${label}.${owner}`;
}

/** A listing is a subname of its seller, so a seller can only publish under their own name. */
export function isListingOf(listing: string, owner: string): boolean {
  return listing.length > owner.length + 1 && listing.endsWith(`.${owner}`);
}

export function buildPublishBody(
  db: DatabaseSync,
  featureId: string,
  target: { owner: string; listing: string; project: string },
): PublishBody {
  if (!isNormalizedEnsName(target.project)) {
    throw new Error(`The project "${target.project}" must be a normalized ENS name, like buymychat.${target.owner}`);
  }
  if (!isNormalizedEnsName(target.listing)) {
    throw new Error(`The listing "${target.listing}" must be a normalized ENS name`);
  }
  if (!isListingOf(target.listing, target.owner)) {
    throw new Error(`The listing ${target.listing} must be a subname of ${target.owner}`);
  }
  const graph = getFeatureSubgraph(db, featureId, { status: "approved" });
  if (graph.nodes.length === 0) {
    throw new Error(`The listing ${featureId} has no approved nodes. Approve them first, then publish.`);
  }
  // The store takes the listing's title from the feature node, so a listing without it would have no title.
  if (!graph.nodes.some((node) => node.id === featureId)) {
    throw new Error(`Approve the listing's own node ${featureId} before publishing: buymychat review ${featureId}`);
  }
  // Fields are copied one by one, so a new column in the local graph never leaks by default.
  return {
    owner: target.owner,
    featureId,
    project: target.project,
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
      sessionHash: row.chatHash, // wire name until BMC-79
      messageId: row.messageId,
      // Quotes saved before the fix in db.ts may still end in half an emoji.
      quote: row.quote === null ? null : row.quote.slice(0, QUOTE_MAX_CHARS).toWellFormed(),
    })),
  };
}
