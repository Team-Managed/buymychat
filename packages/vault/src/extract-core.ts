import { deterministicNodeId, normalizeTitle } from "./graph.ts";
import type { UpsertNodeInput } from "./db.ts";
import type { callModel, JsonSchemaRequest, OpenAiClientOptions } from "./openai.ts";
import { scanForLeaks, type RedactedChatMeta } from "./redact-core.ts";
import type {
  ExtractionUsage,
  GraphEdge,
  NodeType,
  ProvenanceRow,
  Turn,
} from "./types.ts";

export const DEFAULT_CHUNK_TURNS = 40;
export const DEFAULT_CHUNK_MAX_CHARS = 24_000;
export const EXTRACTION_SCHEMA_NAME = "chat_knowledge";
// Room for one chunk's findings plus the model's thinking tokens, which count toward this limit.
const EXTRACTION_MAX_TOKENS = 16_000;

export type ExtractedDecision = {
  title: string;
  chosen: string;
  rejected?: string;
  why: string;
  messageIds: string[];
  quote: string;
};

export type ExtractedDeadEnd = {
  title: string;
  approach: string;
  whyDropped: string;
  messageIds: string[];
  quote: string;
};

export type ExtractedFix = {
  title: string;
  symptom: string;
  resolution: string;
  messageIds: string[];
  quote: string;
};

export type ExtractedFile = {
  path: string;
  role?: string;
  messageIds: string[];
  quote?: string;
};

export type ExtractedLibrary = {
  name: string;
  purpose?: string;
  messageIds: string[];
  quote?: string;
};

export type RawExtractionPayload = {
  decisions: ExtractedDecision[];
  deadEnds: ExtractedDeadEnd[];
  fixes: ExtractedFix[];
  files: ExtractedFile[];
  libraries: ExtractedLibrary[];
};

export type TurnChunk = {
  index: number;
  turns: Turn[];
  serializedPrompt: string;
  validTurnIds: Set<string>;
};

export type ExtractOptions = OpenAiClientOptions & {
  /** The label of the listing new nodes go to; review can move them to another. */
  listing?: string;
  /** Creates the listing's top node with this title when the label names no node yet. An existing node is never renamed. */
  listingTitle?: string;
  /** @deprecated Use listing; kept until the BMC-63, BMC-64 and BMC-65 branches merge main. */
  featureId?: string;
  /** @deprecated Use listingTitle; kept until the BMC-63, BMC-64 and BMC-65 branches merge main. */
  featureTitle?: string;
  maxTurnsPerChunk?: number;
  maxCharsPerChunk?: number;
  /** Browser clients supply the signed model route; the Node wrapper supplies the CLI model client. */
  modelCall?: typeof callModel;
  /** Called after each chunk with that chunk's part of the graph and its turn ids, so a caller can save progress. */
  onChunk?: (part: ChatExtractionResult, turnIds: string[]) => void | Promise<void>;
};

/** A chat after redactChat(): redacted turns, and metadata with a redacted title and hashed IDs. */
export type RedactedChat = { meta: RedactedChatMeta; turns: Turn[] };

export type ChatExtractionResult = {
  chatNode: UpsertNodeInput;
  nodes: UpsertNodeInput[];
  edges: GraphEdge[];
  provenance: ProvenanceRow[];
  usage: ExtractionUsage;
};

export const EXTRACTION_SYSTEM_PROMPT = `You extract a clean engineering knowledge graph from redacted coding chat turns.
Return concrete technical facts only, as JSON in the given schema:
1. decisions: architectural or implementation choices (what was chosen, rejected alternatives if stated, and why).
2. deadEnds: approaches tried and abandoned/reverted/broken, with why they failed or were dropped.
3. fixes: specific bugs/errors encountered (symptom) and how they were resolved.
4. files: repo-relative files meaningfully modified, created, or inspected. Ignore [REDACTED:*] placeholders.
5. libraries: key packages, SDKs, or built-in runtime modules used or evaluated (e.g. node:sqlite, viem).

Rules:
- Every item must be grounded in the turns provided; omit empty chatter or speculative items.
- messageIds MUST copy exact turn "id" values from the turns supporting that item.
- quote must be a brief excerpt (<= 160 chars) directly from the supporting turn.
- If a chunk contains no notable items for a category, return [] for that category.
- Use null for an optional field you have nothing for.`;

export const EXTRACTION_OUTPUT_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["decisions", "deadEnds", "fixes", "files", "libraries"],
  properties: {
    decisions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "chosen", "rejected", "why", "messageIds", "quote"],
        properties: {
          title: { type: "string" },
          chosen: { type: "string" },
          rejected: { type: ["string", "null"] },
          why: { type: "string" },
          messageIds: { type: "array", items: { type: "string" } },
          quote: { type: "string" },
        },
      },
    },
    deadEnds: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "approach", "whyDropped", "messageIds", "quote"],
        properties: {
          title: { type: "string" },
          approach: { type: "string" },
          whyDropped: { type: "string" },
          messageIds: { type: "array", items: { type: "string" } },
          quote: { type: "string" },
        },
      },
    },
    fixes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "symptom", "resolution", "messageIds", "quote"],
        properties: {
          title: { type: "string" },
          symptom: { type: "string" },
          resolution: { type: "string" },
          messageIds: { type: "array", items: { type: "string" } },
          quote: { type: "string" },
        },
      },
    },
    files: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["path", "role", "messageIds", "quote"],
        properties: {
          path: { type: "string" },
          role: { type: ["string", "null"] },
          messageIds: { type: "array", items: { type: "string" } },
          quote: { type: ["string", "null"] },
        },
      },
    },
    libraries: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "purpose", "messageIds", "quote"],
        properties: {
          name: { type: "string" },
          purpose: { type: ["string", "null"] },
          messageIds: { type: "array", items: { type: "string" } },
          quote: { type: ["string", "null"] },
        },
      },
    },
  },
};

function truncateForPrompt(text: string, maxChars: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `${trimmed.slice(0, maxChars)}... [truncated ${trimmed.length - maxChars} chars]`;
}

function formatTurnForPrompt(turn: Turn): Record<string, unknown> {
  const entry: Record<string, unknown> = {
    id: turn.id,
    role: turn.role,
  };
  if (turn.toolName) {
    entry.toolName = turn.toolName;
  }
  if (turn.toolInput !== undefined) {
    const serializedInput =
      typeof turn.toolInput === "string" ? turn.toolInput : JSON.stringify(turn.toolInput);
    entry.toolInput = truncateForPrompt(serializedInput, 600);
  }
  if (turn.text.trim().length > 0) {
    entry.text = truncateForPrompt(turn.text, turn.role === "tool_result" ? 1400 : 2400);
  }
  return entry;
}

export function splitTurnsIntoChunks(
  turns: Turn[],
  options: { maxTurnsPerChunk?: number; maxCharsPerChunk?: number } = {},
): TurnChunk[] {
  const maxTurns = Math.max(1, options.maxTurnsPerChunk ?? DEFAULT_CHUNK_TURNS);
  const maxChars = Math.max(1000, options.maxCharsPerChunk ?? DEFAULT_CHUNK_MAX_CHARS);

  const chunks: TurnChunk[] = [];
  let currentTurns: Turn[] = [];
  let currentEntries: Array<Record<string, unknown>> = [];
  let currentChars = 2;

  const flush = (): void => {
    if (currentTurns.length === 0) return;
    chunks.push({
      index: chunks.length,
      turns: currentTurns,
      serializedPrompt: JSON.stringify(currentEntries),
      validTurnIds: new Set(currentTurns.map((t) => t.id)),
    });
    currentTurns = [];
    currentEntries = [];
    currentChars = 2;
  };

  for (const turn of turns) {
    if (!turn.text.trim() && !turn.toolName) {
      continue;
    }
    const formatted = formatTurnForPrompt(turn);
    const entryLen = JSON.stringify(formatted).length + 1;

    if (
      currentTurns.length > 0 &&
      (currentTurns.length >= maxTurns || currentChars + entryLen > maxChars)
    ) {
      flush();
    }

    currentTurns.push(turn);
    currentEntries.push(formatted);
    currentChars += entryLen;
  }

  flush();
  return chunks;
}

function asNonEmptyString(val: unknown): string {
  return typeof val === "string" ? val.trim() : "";
}

function isRedactedPlaceholder(text: string): boolean {
  return /\[REDACTED:[a-z_]+\]/i.test(text);
}

// Only ids of turns in this chunk count; an item citing none of them has no real source.
function normalizeMessageIds(raw: unknown, sources: Map<string, string>): string[] {
  const result: string[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === "string" && sources.has(item) && !result.includes(item)) {
        result.push(item);
      }
    }
  }
  return result;
}

function collapseSpace(text: string): string {
  return text.trim().replace(/\s+/g, " ");
}

// A quote is kept only if it really appears in one of the cited turns; the model sometimes paraphrases.
function groundedQuote(raw: unknown, messageIds: string[], sources: Map<string, string>): string {
  if (typeof raw !== "string") return "";
  const quote = collapseSpace(raw).slice(0, 200);
  const needle = quote.toLowerCase();
  const found = messageIds.some((id) => collapseSpace(sources.get(id) ?? "").toLowerCase().includes(needle));
  return quote && found ? quote : "";
}

/** The text a turn shows the model: its text plus its tool input, which quotes may also come from. */
export function turnSourceText(turn: Turn): string {
  if (turn.toolInput === undefined) return turn.text;
  const input = typeof turn.toolInput === "string" ? turn.toolInput : JSON.stringify(turn.toolInput);
  return `${turn.text}\n${input}`;
}

/**
 * Validates the model's reply. `sources` maps each turn id in the chunk to its text (see turnSourceText).
 * Items without a real source turn are dropped, and quotes not found in their cited turns are cleared.
 */
export function parseExtractionPayload(
  raw: unknown,
  sources: Map<string, string>,
): RawExtractionPayload {
  const obj =
    raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};

  const decisions: ExtractedDecision[] = [];
  if (Array.isArray(obj.decisions)) {
    for (const item of obj.decisions) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const title = asNonEmptyString(rec.title);
      const chosen = asNonEmptyString(rec.chosen);
      const why = asNonEmptyString(rec.why);
      const messageIds = normalizeMessageIds(rec.messageIds, sources);
      if (!title || (!chosen && !why) || isRedactedPlaceholder(title) || messageIds.length === 0) continue;
      const rejected = asNonEmptyString(rec.rejected);
      decisions.push({
        title,
        chosen: chosen || title,
        ...(rejected ? { rejected } : {}),
        why: why || chosen,
        messageIds,
        quote: groundedQuote(rec.quote, messageIds, sources),
      });
    }
  }

  const deadEnds: ExtractedDeadEnd[] = [];
  if (Array.isArray(obj.deadEnds)) {
    for (const item of obj.deadEnds) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const title = asNonEmptyString(rec.title);
      const approach = asNonEmptyString(rec.approach);
      const whyDropped = asNonEmptyString(rec.whyDropped);
      const messageIds = normalizeMessageIds(rec.messageIds, sources);
      if (!title || (!approach && !whyDropped) || isRedactedPlaceholder(title) || messageIds.length === 0) continue;
      deadEnds.push({
        title,
        approach: approach || title,
        whyDropped: whyDropped || approach,
        messageIds,
        quote: groundedQuote(rec.quote, messageIds, sources),
      });
    }
  }

  const fixes: ExtractedFix[] = [];
  if (Array.isArray(obj.fixes)) {
    for (const item of obj.fixes) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const title = asNonEmptyString(rec.title);
      const symptom = asNonEmptyString(rec.symptom);
      const resolution = asNonEmptyString(rec.resolution);
      const messageIds = normalizeMessageIds(rec.messageIds, sources);
      if (!title || (!symptom && !resolution) || isRedactedPlaceholder(title) || messageIds.length === 0) continue;
      fixes.push({
        title,
        symptom: symptom || title,
        resolution: resolution || symptom,
        messageIds,
        quote: groundedQuote(rec.quote, messageIds, sources),
      });
    }
  }

  const files: ExtractedFile[] = [];
  if (Array.isArray(obj.files)) {
    for (const item of obj.files) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const normalizedPath = asNonEmptyString(rec.path)
        .replace(/\\/g, "/")
        .replace(/^\.\//, "");
      const messageIds = normalizeMessageIds(rec.messageIds, sources);
      if (!normalizedPath || isRedactedPlaceholder(normalizedPath) || messageIds.length === 0) continue;
      const role = asNonEmptyString(rec.role);
      const quote = groundedQuote(rec.quote, messageIds, sources);
      files.push({
        path: normalizedPath,
        ...(role ? { role } : {}),
        messageIds,
        ...(quote ? { quote } : {}),
      });
    }
  }

  const libraries: ExtractedLibrary[] = [];
  if (Array.isArray(obj.libraries)) {
    for (const item of obj.libraries) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const name = asNonEmptyString(rec.name);
      const messageIds = normalizeMessageIds(rec.messageIds, sources);
      if (!name || isRedactedPlaceholder(name) || messageIds.length === 0) continue;
      const purpose = asNonEmptyString(rec.purpose);
      const quote = groundedQuote(rec.quote, messageIds, sources);
      libraries.push({
        name,
        ...(purpose ? { purpose } : {}),
        messageIds,
        ...(quote ? { quote } : {}),
      });
    }
  }

  return { decisions, deadEnds, fixes, files, libraries };
}

type NodeAccumulator = {
  id: string;
  type: NodeType;
  title: string;
  bodyParts: string[];
  data: Record<string, unknown>;
  createdAt: string;
  provenance: Map<string, string>;
};

function getOrCreateAccumulator(
  map: Map<string, NodeAccumulator>,
  type: NodeType,
  title: string,
  scopeId: string,
  createdAt: string,
): NodeAccumulator {
  const key = `${type}\0${normalizeTitle(title)}`;
  let acc = map.get(key);
  if (!acc) {
    acc = {
      id: deterministicNodeId(type, title, scopeId),
      type,
      title: title.trim(),
      bodyParts: [],
      data: {},
      createdAt,
      provenance: new Map<string, string>(),
    };
    map.set(key, acc);
  }
  return acc;
}

function appendUniqueBody(acc: NodeAccumulator, text: string): void {
  const clean = text.trim();
  if (!clean) return;
  if (!acc.bodyParts.includes(clean)) {
    acc.bodyParts.push(clean);
  }
}

function recordProvenance(
  acc: NodeAccumulator,
  messageIds: string[],
  quote: string | undefined,
): void {
  const cleanQuote = quote ? quote.trim().slice(0, 200) : "";
  for (const messageId of messageIds) {
    const existing = acc.provenance.get(messageId) ?? "";
    if (!existing && cleanQuote) {
      acc.provenance.set(messageId, cleanQuote);
    } else if (!acc.provenance.has(messageId)) {
      acc.provenance.set(messageId, cleanQuote);
    }
  }
}

function accumulateExtractedPayload(
  accMap: Map<string, NodeAccumulator>,
  extracted: RawExtractionPayload,
  scopeId: string,
  turnTimestampById: Map<string, string>,
  fallbackTimestamp: string,
): void {
  const resolveTime = (messageIds: string[]): string =>
    turnTimestampById.get(messageIds[0] ?? "") ?? fallbackTimestamp;

  for (const d of extracted.decisions) {
    const acc = getOrCreateAccumulator(accMap, "decision", d.title, scopeId, resolveTime(d.messageIds));
    const lines = [`Chosen: ${d.chosen}`];
    if (d.rejected) lines.push(`Rejected: ${d.rejected}`);
    lines.push(`Why: ${d.why}`);
    appendUniqueBody(acc, lines.join("\n"));
    acc.data = {
      ...acc.data,
      chosen: d.chosen,
      ...(d.rejected ? { rejected: d.rejected } : {}),
      why: d.why,
    };
    recordProvenance(acc, d.messageIds, d.quote);
  }

  for (const dead of extracted.deadEnds) {
    const acc = getOrCreateAccumulator(
      accMap,
      "dead_end",
      dead.title,
      scopeId,
      resolveTime(dead.messageIds),
    );
    appendUniqueBody(acc, `Tried: ${dead.approach}\nWhy dropped: ${dead.whyDropped}`);
    acc.data = {
      ...acc.data,
      approach: dead.approach,
      whyDropped: dead.whyDropped,
    };
    recordProvenance(acc, dead.messageIds, dead.quote);
  }

  for (const fix of extracted.fixes) {
    const acc = getOrCreateAccumulator(accMap, "fix", fix.title, scopeId, resolveTime(fix.messageIds));
    appendUniqueBody(acc, `Symptom: ${fix.symptom}\nResolution: ${fix.resolution}`);
    acc.data = {
      ...acc.data,
      symptom: fix.symptom,
      resolution: fix.resolution,
    };
    recordProvenance(acc, fix.messageIds, fix.quote);
  }

  for (const file of extracted.files) {
    const acc = getOrCreateAccumulator(accMap, "file", file.path, scopeId, resolveTime(file.messageIds));
    if (file.role) {
      appendUniqueBody(acc, file.role);
      acc.data = { ...acc.data, role: file.role };
    }
    acc.data = { ...acc.data, path: file.path };
    recordProvenance(acc, file.messageIds, file.quote);
  }

  for (const lib of extracted.libraries) {
    const acc = getOrCreateAccumulator(accMap, "library", lib.name, scopeId, resolveTime(lib.messageIds));
    if (lib.purpose) {
      appendUniqueBody(acc, lib.purpose);
      acc.data = { ...acc.data, purpose: lib.purpose };
    }
    acc.data = { ...acc.data, library: lib.name };
    recordProvenance(acc, lib.messageIds, lib.quote);
  }
}

/** What an extraction call sends: one chunk of redacted turns. */
export type ExtractionInput = { chatHash: string; chunk: string; turns: string };

/** Builds the extraction request. The hosted API runs this too, so the prompt stays on the server. */
export function buildExtractionRequest(input: ExtractionInput): JsonSchemaRequest {
  if (typeof input?.chatHash !== "string" || typeof input.chunk !== "string" || typeof input.turns !== "string") {
    throw new TypeError("Invalid extraction input");
  }
  return {
    name: EXTRACTION_SCHEMA_NAME,
    schema: EXTRACTION_OUTPUT_SCHEMA,
    system: EXTRACTION_SYSTEM_PROMPT,
    user: `Chat hash: ${input.chatHash}\nChunk ${input.chunk}\nRedacted turns:\n${input.turns}`,
    maxTokens: EXTRACTION_MAX_TOKENS,
  };
}

export async function extractChatCore(
  chat: RedactedChat,
  options: ExtractOptions = {},
): Promise<ChatExtractionResult> {
  const leakFindings = scanForLeaks(chat.turns);
  if (leakFindings.length > 0) {
    throw new Error(
      `Refusing extraction: ${leakFindings.length} unredacted leak(s) detected in chat ${chat.meta.chatHash}. Run redact() first.`,
    );
  }

  const { meta, turns } = chat;
  const scopeId = options.listing ?? options.featureId ?? meta.chatHash;
  const chatNodeId = deterministicNodeId("chat", meta.chatHash, meta.chatHash);
  const firstTimestamp = turns[0]?.timestamp ?? meta.createTime ?? new Date().toISOString();
  const gitBranch = turns.find((t) => Boolean(t.gitBranch))?.gitBranch;

  const chatNode: UpsertNodeInput = {
    id: chatNodeId,
    type: "chat",
    title: meta.title?.trim() || meta.summary?.trim() || `Chat ${meta.chatHash}`,
    body: meta.summary?.trim() ?? "",
    status: "proposed",
    synthetic: meta.synthetic,
    createdAt: firstTimestamp,
    data: {
      chatHash: meta.chatHash,
      source: meta.source,
      turnCount: turns.length,
      ...(gitBranch ? { gitBranch } : {}),
      ...(meta.createTime ? { createTime: meta.createTime } : {}),
      ...(meta.updateTime ? { updateTime: meta.updateTime } : {}),
      ...(meta.parentChatHash ? { parentChatHash: meta.parentChatHash } : {}),
      ...(meta.rootChatHash ? { rootChatHash: meta.rootChatHash } : {}),
    },
  };

  const chunks = splitTurnsIntoChunks(turns, {
    ...(options.maxTurnsPerChunk !== undefined
      ? { maxTurnsPerChunk: options.maxTurnsPerChunk }
      : {}),
    ...(options.maxCharsPerChunk !== undefined
      ? { maxCharsPerChunk: options.maxCharsPerChunk }
      : {}),
  });

  const usage: ExtractionUsage = {
    inputTokens: 0,
    outputTokens: 0,
    chunks: chunks.length,
  };

  const accMap = new Map<string, NodeAccumulator>();
  const turnTimestampById = new Map<string, string>(turns.map((t) => [t.id, t.timestamp]));
  const decisionTarget = options.listing ?? options.featureId ?? chatNodeId;
  const graphOf = (map: Map<string, NodeAccumulator>, chunkUsage: ExtractionUsage) =>
    buildGraph(map, chatNode, turns[0], decisionTarget, meta, chunkUsage);

  for (const chunk of chunks) {
    if (!options.modelCall) throw new Error("A model caller is required for extraction");
    const reply = await options.modelCall(
      "extract",
      { chatHash: meta.chatHash, chunk: `${chunk.index + 1}/${chunks.length}`, turns: chunk.serializedPrompt },
      buildExtractionRequest,
      options,
    );

    usage.inputTokens += reply.inputTokens;
    usage.outputTokens += reply.outputTokens;
    if (reply.finishReason !== "stop" || reply.content === undefined || reply.refusal) {
      const why = reply.refusal ? "refusal" : `finish_reason: ${reply.finishReason}`;
      throw new Error(`Extraction got an incomplete reply for chunk ${chunk.index + 1}/${chunks.length} (${why})`);
    }

    const extracted = parseExtractionPayload(
      JSON.parse(reply.content),
      new Map(chunk.turns.map((turn) => [turn.id, turnSourceText(turn)])),
    );
    const fallback = chunk.turns[0]?.timestamp ?? firstTimestamp;
    accumulateExtractedPayload(accMap, extracted, scopeId, turnTimestampById, fallback);
    if (options.onChunk) {
      // The same node ids as the whole result, so saving each part and merging in the store gives the same graph.
      const part = new Map<string, NodeAccumulator>();
      accumulateExtractedPayload(part, extracted, scopeId, turnTimestampById, fallback);
      await options.onChunk(
        graphOf(part, { inputTokens: reply.inputTokens, outputTokens: reply.outputTokens, chunks: 1 }),
        chunk.turns.map((turn) => turn.id),
      );
    }
  }

  return graphOf(accMap, usage);
}

function buildGraph(
  accMap: Map<string, NodeAccumulator>,
  chatNode: UpsertNodeInput,
  firstTurn: Turn | undefined,
  decisionTarget: string,
  meta: RedactedChatMeta,
  usage: ExtractionUsage,
): ChatExtractionResult {
  const chatNodeId = chatNode.id;
  const nodes: UpsertNodeInput[] = [];
  const edges: GraphEdge[] = [];
  const provenance: ProvenanceRow[] = [];

  if (firstTurn) {
    provenance.push({
      nodeId: chatNodeId,
      chatHash: meta.chatHash,
      messageId: firstTurn.id,
      quote: chatNode.title.slice(0, 200),
    });
  }

  for (const acc of accMap.values()) {
    nodes.push({
      id: acc.id,
      type: acc.type,
      title: acc.title,
      body: acc.bodyParts.join("\n\n"),
      status: "proposed",
      synthetic: meta.synthetic,
      data: acc.data,
      createdAt: acc.createdAt,
    });

    if (acc.type === "decision") {
      edges.push({ src: acc.id, dst: decisionTarget, type: "DECIDED_FOR" });
    } else if (acc.type === "dead_end") {
      edges.push({ src: acc.id, dst: chatNodeId, type: "FAILED_IN" });
    } else if (acc.type === "fix") {
      edges.push({ src: acc.id, dst: chatNodeId, type: "SOLVES" });
    } else if (acc.type === "file") {
      edges.push({ src: chatNodeId, dst: acc.id, type: "TOUCHES" });
    } else if (acc.type === "library") {
      edges.push({ src: chatNodeId, dst: acc.id, type: "DEPENDS_ON" });
    }

    for (const [messageId, quote] of acc.provenance.entries()) {
      provenance.push({
        nodeId: acc.id,
        chatHash: meta.chatHash,
        messageId,
        quote: quote || null,
      });
    }
  }

  return {
    chatNode,
    nodes,
    edges,
    provenance,
    usage,
  };
}

