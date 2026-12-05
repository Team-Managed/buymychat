import type { DatabaseSync } from "node:sqlite";
import { getFeatureSubgraph, getNodeById, listNodes, setNodeStatus, withTransaction } from "./db.ts";
import { scanForLeaks } from "./redact.ts";
import type { GraphNode, NodeStatus, ProvenanceRow, Turn } from "./types.ts";

// The review step (BMC-57, Agent context 7.16 step 6): a person approves or rejects each proposed node
// before `vault publish` uploads the approved ones. The CLI and the MCP's seller tools both call these
// functions, so no prompt code lives here.

export type FeatureReviewCounts = { featureId: string; title: string; synthetic: boolean } & Record<NodeStatus, number>;

/** A proposed node with the quotes that get published with it, the redaction marks in each quote, and what the leak scanner finds. */
export type ReviewItem = { node: GraphNode; quotes: Array<ProvenanceRow & { marks: string[] }>; leaks: string[] };

/** Raised when a node can't be approved because something published with it still trips the leak scanner. */
export class ReviewRefused extends Error {}

/** The same scanner ingest and training data use (redact.ts), run on every field published with the node. */
export function leakFindings(node: GraphNode, quotes: ProvenanceRow[]): string[] {
  const field = (id: string, text: string): Turn => ({ id, parentId: null, sessionHash: "", role: "assistant", text, timestamp: "" });
  return scanForLeaks([
    field("title", node.title),
    field("body", node.body),
    field("data", JSON.stringify(node.data)),
    ...quotes.map((row) => field(`quote ${row.messageId}`, row.quote ?? "")),
  ]);
}

/** Every feature in the graph, with how many of its nodes are proposed, approved and rejected, and whether it's synthetic. */
export function listFeatureReviews(db: DatabaseSync): FeatureReviewCounts[] {
  return listNodes(db, { type: "feature" }).map((feature) => {
    const counts: FeatureReviewCounts = { featureId: feature.id, title: feature.title, synthetic: false, proposed: 0, approved: 0, rejected: 0 };
    for (const node of getFeatureSubgraph(db, feature.id).nodes) {
      counts[node.status]++;
      counts.synthetic ||= node.synthetic; // publish marks the listing synthetic the same way
    }
    return counts;
  });
}

function featureNodes(db: DatabaseSync, featureId: string, status?: NodeStatus) {
  if (getNodeById(db, featureId)?.type !== "feature") {
    throw new Error(`No feature ${featureId} in the graph. Run vault review to list features.`);
  }
  return getFeatureSubgraph(db, featureId, status ? { status } : {});
}

/** The feature's proposed nodes, oldest first, each with its quotes. */
export function proposedNodes(db: DatabaseSync, featureId: string): ReviewItem[] {
  const graph = featureNodes(db, featureId, "proposed");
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
 * Approves or rejects one node of the feature. The only status writer is setNodeStatus() in db.ts.
 * Approving a node that still trips the leak scanner throws ReviewRefused; rejecting always works.
 */
export function setReviewStatus(db: DatabaseSync, featureId: string, nodeId: string, status: "approved" | "rejected"): void {
  const graph = featureNodes(db, featureId);
  const node = graph.nodes.find((candidate) => candidate.id === nodeId);
  if (!node) {
    throw new Error(`Node ${nodeId} is not part of feature ${featureId}.`);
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

/** Rejects these nodes of the feature in one go. Every ID is checked first, so a mistyped one rejects nothing. */
export function rejectNodes(db: DatabaseSync, featureId: string, nodeIds: string[]): void {
  const inFeature = new Set(featureNodes(db, featureId).nodes.map((node) => node.id));
  const unknown = nodeIds.filter((id) => !inFeature.has(id));
  if (unknown.length > 0) {
    throw new Error(`Not part of feature ${featureId}: ${unknown.join(", ")}. Nothing was rejected.`);
  }
  withTransaction(db, () => {
    for (const id of nodeIds) setNodeStatus(db, id, "rejected");
  });
}

/** Approves every proposed node of the feature without prompts (scripts and the MCP), except those the leak scanner refuses. */
export function approveAll(db: DatabaseSync, featureId: string): { approved: string[]; refused: Array<{ nodeId: string; leaks: string[] }> } {
  const approved: string[] = [];
  const refused: Array<{ nodeId: string; leaks: string[] }> = [];
  // proposedNodes already checked that each node is in the feature and ran the leak scan, so this loads the graph
  // once; calling setReviewStatus per node would reload it every time.
  withTransaction(db, () => {
    for (const { node, leaks } of proposedNodes(db, featureId)) {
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
