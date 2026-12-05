import type { DatabaseSync } from "node:sqlite";
import {
  getNodeById,
  getProvenanceForNode,
  importedMessageIds,
  markMessagesImported,
  upsertEdge,
  upsertNode,
  upsertProvenance,
  withTransaction,
} from "./db.ts";
import {
  extractChat,
  splitTurnsIntoChunks,
  type ChatExtractionResult,
  type ExtractOptions,
  type RedactedChat,
} from "./extract.ts";
import { redactChat, scanForLeaks, type ContextualPiiOptions, type RedactedChatMeta, type RedactOptions } from "./redact.ts";
import type { ExtractionUsage, GraphNode, ParsedChat, RedactionSpan } from "./types.ts";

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
        upsertNode(db, { id: options.featureId, type: "feature", title: options.featureTitle, synthetic: chat.meta.synthetic, listing: options.featureId });
      }
      const storedChat = upsertNode(db, part.chatNode);
      const storedNodes = part.nodes.map((node) => upsertNode(db, { ...node, listing: options.featureId ?? null }));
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
      // A chat node quotes its chat once (its title, at the first message), not once per chunk.
      const chatQuoted = getProvenanceForNode(db, storedChat.id).length > 0;
      for (const row of part.provenance) {
        if (frozen.has(row.nodeId) || (chatQuoted && row.nodeId === storedChat.id)) continue;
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

export type ImportChatResult = ChatImportResult & {
  /** The chat's redacted metadata (title, summary, hashed ids). */
  meta: RedactedChatMeta;
  /** New messages read this time. */
  newTurns: number;
  spans: RedactionSpan[];
  /** Turns the redaction model did not review; they keep the rules-only redaction. */
  unreviewedTurnIds: string[];
  reviewError?: string;
};

/**
 * Imports one parsed chat: only messages no earlier import read (by message uuid, in any chat, so a resumed chat's
 * repeated messages are skipped too) are redacted and extracted, one chunk at a time, and each chunk is saved before
 * the next goes to the model. The CLI and the MCP's seller tools both call this.
 */
export async function importChat(
  db: DatabaseSync,
  chat: ParsedChat,
  options: ExtractOptions & RedactOptions & ContextualPiiOptions = {},
): Promise<ImportChatResult> {
  // Checked before any model call: redaction already costs one, and a mistyped id must cost nothing.
  if (options.featureId && !options.featureTitle?.trim() && !getNodeById(db, options.featureId)) {
    throw new Error(`Feature node not found: ${options.featureId}. Add --feature-title "<title>" to create it.`);
  }
  const done = importedMessageIds(db, chat.turns.map((turn) => turn.id));
  const fresh = chat.turns.filter((turn) => !done.has(turn.id));
  const result: ImportChatResult = {
    meta: { chatHash: chat.meta.chatHash, source: chat.meta.source, synthetic: chat.meta.synthetic },
    chatNode: null,
    nodes: [],
    edgesWritten: 0,
    provenanceWritten: 0,
    usage: { inputTokens: 0, outputTokens: 0, chunks: 0 },
    skippedTurns: done.size,
    newTurns: fresh.length,
    spans: [],
    unreviewedTurnIds: [],
  };
  for (const chunk of splitTurnsIntoChunks(fresh, options)) {
    const redacted = await redactChat({ meta: chat.meta, turns: chunk.turns }, options);
    const leaks = scanForLeaks(redacted.turns);
    if (leaks.length > 0) {
      throw new Error(`Aborting import for chat ${redacted.meta.chatHash}: ${leaks.length} leak(s) detected after redaction.`);
    }
    const part = await importChatToDb(db, redacted, options);
    result.meta = redacted.meta;
    result.chatNode = part.chatNode ?? result.chatNode;
    result.nodes.push(...part.nodes.filter((node) => !result.nodes.some((seen) => seen.id === node.id)));
    result.edgesWritten += part.edgesWritten;
    result.provenanceWritten += part.provenanceWritten;
    result.usage.inputTokens += part.usage.inputTokens;
    result.usage.outputTokens += part.usage.outputTokens;
    result.usage.chunks += part.usage.chunks;
    result.spans.push(...redacted.spans);
    result.unreviewedTurnIds.push(...redacted.unreviewedTurnIds);
    result.reviewError ??= redacted.reviewError;
  }
  // Messages with no text and no tool call never go to the model; mark them, so they don't count as new next time.
  withTransaction(db, () => markMessagesImported(db, chat.meta.chatHash, fresh.map((turn) => turn.id)));
  return result;
}
