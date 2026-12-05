import type { DatabaseSync } from "node:sqlite";
import { normalize } from "viem/ens";
import { getListingSubgraph } from "./db.ts";
import type { EdgeType, NodeType } from "./types.ts";

// What `vault publish` sends to the cloud store (BMC-47, Agent context 7.3), and nothing else:
// approved nodes, edges whose two ends are approved, those nodes' quotes, the synthetic flag,
// the listing's label and ENS name, and the project's ENS name.

export const QUOTE_MAX_CHARS = 240;

export type PublishBody = {
  seller: string;
  /** The listing's label, its id: the top node's id, and the first part of its ENS name `<label>.<seller>`. */
  label: string;
  project: string;
  listing: string;
  synthetic: boolean;
  nodes: Array<{ id: string; type: NodeType; title: string; body: string; data: Record<string, unknown>; createdAt: string }>;
  edges: Array<{ src: string; dst: string; type: EdgeType }>;
  provenance: Array<{ nodeId: string; chatHash: string; messageId: string; quote: string | null }>;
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
export function defaultProjectName(packageName: string, seller: string): string {
  const label = packageName.toLowerCase().replace(/^@/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "project";
  return `${label}.${seller}`;
}

/** A listing is a subname of its seller, so a seller can only publish under their own name. */
export function isListingOf(listing: string, seller: string): boolean {
  return listing.length > seller.length + 1 && listing.endsWith(`.${seller}`);
}

/** The listing's ENS name, `<label>.<seller>`, when the label is one normalized ENS label; null otherwise. */
export function listingName(label: string, seller: string): string | null {
  const name = `${label}.${seller}`;
  return label.length > 0 && !label.includes(".") && isNormalizedEnsName(name) ? name : null;
}

export function buildPublishBody(
  db: DatabaseSync,
  label: string,
  target: { seller: string; project: string },
): PublishBody {
  if (!isNormalizedEnsName(target.project)) {
    throw new Error(`The project "${target.project}" must be a normalized ENS name, like buymychat.${target.seller}`);
  }
  const listing = listingName(label, target.seller);
  if (!listing) {
    throw new Error(`The listing's label "${label}" must be one ENS label (lowercase letters, digits and dashes), so its name is <label>.${target.seller}`);
  }
  const graph = getListingSubgraph(db, label, { status: "approved" });
  if (graph.nodes.length === 0) {
    throw new Error(`Listing ${label} has no approved nodes. Approve them first, then publish.`);
  }
  // The store takes the listing's title from its top node, so a listing without it would have no title.
  if (!graph.nodes.some((node) => node.id === label)) {
    throw new Error(`Approve the listing's top node ${label} itself before publishing: vault review ${label}`);
  }
  // Fields are copied one by one, so a new column in the local graph never leaks by default.
  return {
    seller: target.seller,
    label,
    project: target.project,
    listing,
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
      chatHash: row.chatHash,
      messageId: row.messageId,
      // Quotes saved before the fix in db.ts may still end in half an emoji.
      quote: row.quote === null ? null : row.quote.slice(0, QUOTE_MAX_CHARS).toWellFormed(),
    })),
  };
}
