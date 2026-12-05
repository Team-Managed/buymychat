import type { DatabaseSync } from "node:sqlite";
import { getNodeById, upsertEdge, upsertNode, upsertProvenance, withTransaction } from "./db.ts";
import { extractSession, type ExtractOptions, type RedactedSession } from "./extract.ts";
import type { ExtractionUsage, GraphNode } from "./types.ts";

export type SessionIngestResult = {
  sessionNode: GraphNode;
  nodes: GraphNode[];
  edgesWritten: number;
  provenanceWritten: number;
  usage: ExtractionUsage;
};

/** Persists the plain-object extraction result to the Node-only SQLite graph. */
export async function ingestSessionToDb(
  db: DatabaseSync,
  session: RedactedSession,
  options: ExtractOptions = {},
): Promise<SessionIngestResult> {
  if (options.featureId && !options.featureTitle?.trim() && !getNodeById(db, options.featureId)) {
    throw new Error(`Feature node not found: ${options.featureId}. Add --feature-title "<title>" to create it.`);
  }
  const extraction = await extractSession(session, options);
  return withTransaction(db, () => {
    // Created only after extraction succeeds, so a failed model call leaves no empty feature behind.
    if (options.featureId && options.featureTitle?.trim() && !getNodeById(db, options.featureId)) {
      upsertNode(db, { id: options.featureId, type: "feature", title: options.featureTitle, synthetic: session.meta.synthetic });
    }
    const storedSession = upsertNode(db, extraction.sessionNode);
    const storedNodes = extraction.nodes.map((node) => upsertNode(db, node));
    let edgesWritten = 0;
    if (options.featureId) {
      upsertEdge(db, { src: storedSession.id, dst: options.featureId, type: "BUILT_IN" });
      edgesWritten++;
    }
    for (const edge of extraction.edges) {
      upsertEdge(db, edge);
      edgesWritten++;
    }
    const frozen = new Set(
      [storedSession, ...storedNodes].filter((node) => node.status !== "proposed").map((node) => node.id),
    );
    let provenanceWritten = 0;
    for (const row of extraction.provenance) {
      if (frozen.has(row.nodeId)) continue;
      upsertProvenance(db, row);
      provenanceWritten++;
    }
    return { sessionNode: storedSession, nodes: storedNodes, edgesWritten, provenanceWritten, usage: extraction.usage };
  });
}
