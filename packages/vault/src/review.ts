import type { DatabaseSync } from "node:sqlite";
import { getListingSubgraph, getNodeById, listNodes, moveNodesToListing, setNodeStatus, withTransaction } from "./db.ts";
import { scanForLeaks } from "./redact.ts";
import type { GraphNode, NodeStatus, ProvenanceRow, Turn } from "./types.ts";

// The review step (BMC-57, Agent context 7.16 step 6): a person approves or rejects each proposed node
// before `vault publish` uploads the approved ones. The CLI and the MCP's seller tools both call these
// functions, so no prompt code lives here.

export type ListingReviewCounts = { label: string; title: string; synthetic: boolean } & Record<NodeStatus, number>;
/** @deprecated Use ListingReviewCounts; kept until the BMC-63, BMC-64 and BMC-65 branches merge main. */
export type FeatureReviewCounts = ListingReviewCounts;

/** A proposed node with the quotes that get published with it, the redaction marks in each quote, and what the leak scanner finds. */
export type ReviewItem = { node: GraphNode; quotes: Array<ProvenanceRow & { marks: string[] }>; leaks: string[] };

/** Raised when a node can't be approved because something published with it still trips the leak scanner. */
export class ReviewRefused extends Error {}

/** The same scanner import and Chats use (redact.ts), run on every field published with the node. */
export function leakFindings(node: GraphNode, quotes: ProvenanceRow[]): string[] {
  const field = (id: string, text: string): Turn => ({ id, parentId: null, chatHash: "", role: "assistant", text, timestamp: "" });
  return scanForLeaks([
    field("title", node.title),
    field("body", node.body),
    field("data", JSON.stringify(node.data)),
    ...quotes.map((row) => field(`quote ${row.messageId}`, row.quote ?? "")),
  ]);
}

/** Every listing in the graph, with how many of its nodes are proposed, approved and rejected, and whether it's synthetic. */
export function listListingReviews(db: DatabaseSync): ListingReviewCounts[] {
  return listNodes(db, { type: "listing" }).map((top) => {
    const counts: ListingReviewCounts = { label: top.id, title: top.title, synthetic: false, proposed: 0, approved: 0, rejected: 0 };
    for (const node of getListingSubgraph(db, top.id).nodes) {
      counts[node.status]++;
      counts.synthetic ||= node.synthetic; // publish marks the listing synthetic the same way
    }
    return counts;
  });
}

/** @deprecated Use listListingReviews; kept until the BMC-63, BMC-64 and BMC-65 branches merge main. */
export const listFeatureReviews = listListingReviews;

function requireListing(db: DatabaseSync, label: string): void {
  if (getNodeById(db, label)?.type !== "listing") {
    throw new Error(`No listing ${label} in the graph. Run buymychat review to list them.`);
  }
}

function listingNodes(db: DatabaseSync, label: string, status?: NodeStatus) {
  requireListing(db, label);
  return getListingSubgraph(db, label, status ? { status } : {});
}

/** The listing's proposed nodes, oldest first, each with its quotes. */
export function proposedNodes(db: DatabaseSync, label: string): ReviewItem[] {
  const graph = listingNodes(db, label, "proposed");
  return graph.nodes.map((node) => {
    const quotes = graph.provenance.filter((row) => row.nodeId === node.id);
    return {
      node,
      quotes: quotes.map((row) => ({ ...row, marks: [...(row.quote ?? "").matchAll(/\[REDACTED:([a-z_]+)\]/g)].map((m) => m[1]!) })),
      leaks: leakFindings(node, quotes),
    };
  });
}

/**
 * Approves or rejects one node of the listing. The only status writer is setNodeStatus() in db.ts.
 * Approving a node that still trips the leak scanner throws ReviewRefused; rejecting always works.
 */
export function setReviewStatus(db: DatabaseSync, label: string, nodeId: string, status: "approved" | "rejected"): void {
  const graph = listingNodes(db, label);
  const node = graph.nodes.find((candidate) => candidate.id === nodeId);
  if (!node) {
    throw new Error(`Node ${nodeId} is not part of the listing ${label}.`);
  }
  if (status === "approved") {
    const leaks = leakFindings(node, graph.provenance.filter((row) => row.nodeId === nodeId));
    if (leaks.length > 0) {
      throw new ReviewRefused(
        `Can't approve ${nodeId}: the leak scanner still finds ${leaks.join("; ")}. Add a rule to data/redactions.json and run vault ingest again, or reject the node.`,
      );
    }
  }
  setNodeStatus(db, nodeId, status);
}

/** Rejects these nodes of the listing in one go. Every ID is checked first, so a mistyped one rejects nothing. */
export function rejectNodes(db: DatabaseSync, label: string, nodeIds: string[]): void {
  const inListing = new Set(listingNodes(db, label).nodes.map((node) => node.id));
  const unknown = nodeIds.filter((id) => !inListing.has(id));
  if (unknown.length > 0) {
    throw new Error(`Not part of the listing ${label}: ${unknown.join(", ")}. Nothing was rejected.`);
  }
  withTransaction(db, () => {
    for (const id of nodeIds) setNodeStatus(db, id, "rejected");
  });
}

/** Approves every proposed node of the listing without prompts (scripts and the MCP), except those the leak scanner refuses. */
export function approveAll(db: DatabaseSync, label: string): { approved: string[]; refused: Array<{ nodeId: string; leaks: string[] }> } {
  const approved: string[] = [];
  const refused: Array<{ nodeId: string; leaks: string[] }> = [];
  // proposedNodes already checked that each node is in the listing and ran the leak scan, so this loads the graph
  // once; calling setReviewStatus per node would reload it every time.
  withTransaction(db, () => {
    for (const { node, leaks } of proposedNodes(db, label)) {
      if (leaks.length > 0) {
        refused.push({ nodeId: node.id, leaks });
        continue;
      }
      setNodeStatus(db, node.id, "approved");
      approved.push(node.id);
    }
  });
  return { approved, refused };
}

/**
 * Moves nodes to another listing: a chat is imported once, and in review each of its nodes goes to the listing it
 * belongs to. Every ID is checked first, so a mistyped one moves nothing. Chats and listings' top nodes don't move.
 */
export function moveNodes(db: DatabaseSync, nodeIds: string[], to: string): void {
  requireListing(db, to);
  const unmovable = nodeIds.filter((id) => {
    const type = getNodeById(db, id)?.type;
    return !type || type === "chat" || type === "listing";
  });
  if (unmovable.length > 0) {
    throw new Error(`Can't move ${unmovable.join(", ")}: no such node, or a chat or a listing. Nothing was moved.`);
  }
  moveNodesToListing(db, nodeIds, to);
}
