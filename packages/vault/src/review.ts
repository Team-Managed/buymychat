import type { DatabaseSync } from "node:sqlite";
import { getFeatureSubgraph, listNodes } from "./db.ts";
import type { NodeStatus } from "./types.ts";

// The review step (BMC-57, Agent context 7.16 step 6): a person approves or rejects each proposed node
// before `vault publish` uploads the approved ones. The CLI and the MCP's seller tools both call these
// functions, so no prompt code lives here.

export type FeatureReviewCounts = { featureId: string; title: string } & Record<NodeStatus, number>;

/** Every feature in the graph, with how many of its nodes are proposed, approved and rejected. */
export function listFeatureReviews(db: DatabaseSync): FeatureReviewCounts[] {
  return listNodes(db, { type: "feature" }).map((feature) => {
    const counts: FeatureReviewCounts = { featureId: feature.id, title: feature.title, proposed: 0, approved: 0, rejected: 0 };
    for (const node of getFeatureSubgraph(db, feature.id).nodes) {
      counts[node.status]++;
    }
    return counts;
  });
}
