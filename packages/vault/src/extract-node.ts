import type { DatabaseSync } from "node:sqlite";
import {
  getNodeById,
  importedMessageIds,
  markMessagesImported,
  upsertEdge,
  upsertNode,
  upsertProvenance,
  withTransaction,
} from "./db.ts";
import { extractChat, type ChatExtractionResult, type ExtractOptions, type RedactedChat } from "./extract.ts";
import type { ExtractionUsage, GraphNode } from "./types.ts";

export type ChatImportResult = {
  /** Null when the chat had no new messages and no node of its own yet. */
  chatNode: GraphNode | null;
  nodes: GraphNode[];
  edgesWritten: number;
  provenanceWritten: number;
  usage: ExtractionUsage;
  /** Messages an earlier import already read, skipped this time. */
  skippedTurns: number;
};

/**
 * Persists the extraction to the Node-only SQLite graph, one chunk at a time. Each chunk's nodes and its message
 * ids are saved in one transaction, so an import that stops (a crash, the daily model cap) resumes where it
 * stopped, and messages an earlier import read are never sent to the model again.
 */
export async function importChatToDb(
  db: DatabaseSync,
  chat: RedactedChat,
  options: ExtractOptions = {},
): Promise<ChatImportResult> {
  if (options.featureId && !options.featureTitle?.trim() && !getNodeById(db, options.featureId)) {
    throw new Error(`Feature node not found: ${options.featureId}. Add --feature-title "<title>" to create it.`);
  }
  const done = importedMessageIds(db, chat.turns.map((turn) => turn.id));
  const turns = chat.turns.filter((turn) => !done.has(turn.id));
  let edgesWritten = 0;
  let provenanceWritten = 0;

  const save = (part: ChatExtractionResult, turnIds: string[]): void =>
    withTransaction(db, () => {
      // Created with the first saved chunk, so a failed model call leaves no empty feature behind.
      if (options.featureId && options.featureTitle?.trim() && !getNodeById(db, options.featureId)) {
        upsertNode(db, { id: options.featureId, type: "feature", title: options.featureTitle, synthetic: chat.meta.synthetic });
      }
      const storedChat = upsertNode(db, part.chatNode);
      const storedNodes = part.nodes.map((node) => upsertNode(db, node));
      if (options.featureId) {
        upsertEdge(db, { src: storedChat.id, dst: options.featureId, type: "BUILT_IN" });
        edgesWritten++;
      }
      for (const edge of part.edges) {
        upsertEdge(db, edge);
        edgesWritten++;
      }
      const frozen = new Set(
        [storedChat, ...storedNodes].filter((node) => node.status !== "proposed").map((node) => node.id),
      );
      for (const row of part.provenance) {
        if (frozen.has(row.nodeId)) continue;
        upsertProvenance(db, row);
        provenanceWritten++;
      }
      markMessagesImported(db, chat.meta.chatHash, turnIds);
    });

  const extraction =
    turns.length > 0 ? await extractChat({ ...chat, turns }, { ...options, onChunk: save }) : null;
  // Turns without text or a tool call never go to the model; mark them too, so they don't count as new next time.
  withTransaction(db, () => markMessagesImported(db, chat.meta.chatHash, turns.map((turn) => turn.id)));

  const stored = (id: string) => getNodeById(db, id);
  return {
    chatNode: extraction ? (stored(extraction.chatNode.id) ?? null) : null,
    nodes: (extraction?.nodes ?? []).map((node) => stored(node.id)).filter((node): node is GraphNode => Boolean(node)),
    edgesWritten,
    provenanceWritten,
    usage: extraction?.usage ?? { inputTokens: 0, outputTokens: 0, chunks: 0 },
    skippedTurns: done.size,
  };
}
