import type { DatabaseSync } from "node:sqlite";
import {
  deterministicNodeId,
  getNodeById,
  normalizeTitle,
  upsertEdge,
  upsertNode,
  upsertProvenance,
  withTransaction,
  type UpsertNodeInput,
} from "./db.ts";
import { callModel, type JsonSchemaRequest, type OpenAiClientOptions } from "./openai.ts";
import { scanForLeaks, type RedactedSessionMeta } from "./redact.ts";
import type {
  ExtractionUsage,
  GraphEdge,
  GraphNode,
  NodeType,
  ProvenanceRow,
  Turn,
} from "./types.ts";

export const DEFAULT_CHUNK_TURNS = 40;
export const DEFAULT_CHUNK_MAX_CHARS = 24_000;
export const EXTRACTION_SCHEMA_NAME = "session_knowledge";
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
  featureId?: string;
  /** Creates the feature node with this title when featureId names no node yet. An existing node is never renamed. */
  featureTitle?: string;
  maxTurnsPerChunk?: number;
  maxCharsPerChunk?: number;
};

/** A session after redactSession(): redacted turns, and metadata with a redacted title and hashed IDs. */
export type RedactedSession = { meta: RedactedSessionMeta; turns: Turn[] };

export type SessionExtractionResult = {
  sessionNode: UpsertNodeInput;
  nodes: UpsertNodeInput[];
  edges: GraphEdge[];
  provenance: ProvenanceRow[];
  usage: ExtractionUsage;
};

export type SessionIngestResult = {
  sessionNode: GraphNode;
  nodes: GraphNode[];
  edgesWritten: number;
  provenanceWritten: number;
  usage: ExtractionUsage;
};

export const EXTRACTION_SYSTEM_PROMPT = `You extract a clean engineering knowledge graph from redacted coding session turns.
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
      featureScope: scopeId,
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
      featureScope: scopeId,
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
      featureScope: scopeId,
    };
    recordProvenance(acc, fix.messageIds, fix.quote);
  }

  for (const file of extracted.files) {
    const acc = getOrCreateAccumulator(accMap, "file", file.path, scopeId, resolveTime(file.messageIds));
    if (file.role) {
      appendUniqueBody(acc, file.role);
      acc.data = { ...acc.data, role: file.role };
    }
    acc.data = { ...acc.data, path: file.path, featureScope: scopeId };
    recordProvenance(acc, file.messageIds, file.quote);
  }

  for (const lib of extracted.libraries) {
    const acc = getOrCreateAccumulator(accMap, "library", lib.name, scopeId, resolveTime(lib.messageIds));
    if (lib.purpose) {
      appendUniqueBody(acc, lib.purpose);
      acc.data = { ...acc.data, purpose: lib.purpose };
    }
    acc.data = { ...acc.data, library: lib.name, featureScope: scopeId };
    recordProvenance(acc, lib.messageIds, lib.quote);
  }
}

/** What an extraction call sends: one chunk of redacted turns. */
export type ExtractionInput = { sessionHash: string; chunk: string; turns: string };

/** Builds the extraction request. The hosted API runs this too, so the prompt stays on the server. */
export function buildExtractionRequest(input: ExtractionInput): JsonSchemaRequest {
  if (typeof input?.sessionHash !== "string" || typeof input.chunk !== "string" || typeof input.turns !== "string") {
    throw new TypeError("Invalid extraction input");
  }
  return {
    name: EXTRACTION_SCHEMA_NAME,
    schema: EXTRACTION_OUTPUT_SCHEMA,
    system: EXTRACTION_SYSTEM_PROMPT,
    user: `Session hash: ${input.sessionHash}\nChunk ${input.chunk}\nRedacted turns:\n${input.turns}`,
    maxTokens: EXTRACTION_MAX_TOKENS,
  };
}

export async function extractSession(
  session: RedactedSession,
  options: ExtractOptions = {},
): Promise<SessionExtractionResult> {
  const leakFindings = scanForLeaks(session.turns);
  if (leakFindings.length > 0) {
    throw new Error(
      `Refusing extraction: ${leakFindings.length} unredacted leak(s) detected in session ${session.meta.sessionHash}. Run redact() first.`,
    );
  }

  const { meta, turns } = session;
  const scopeId = options.featureId ?? meta.sessionHash;
  const sessionNodeId = deterministicNodeId("session", meta.sessionHash, meta.sessionHash);
  const firstTimestamp = turns[0]?.timestamp ?? meta.createTime ?? new Date().toISOString();
  const gitBranch = turns.find((t) => Boolean(t.gitBranch))?.gitBranch;

  const sessionNode: UpsertNodeInput = {
    id: sessionNodeId,
    type: "session",
    title: meta.title?.trim() || meta.summary?.trim() || `Session ${meta.sessionHash}`,
    body: meta.summary?.trim() ?? "",
    status: "proposed",
    synthetic: meta.synthetic,
    createdAt: firstTimestamp,
    data: {
      sessionHash: meta.sessionHash,
      source: meta.source,
      turnCount: turns.length,
      ...(gitBranch ? { gitBranch } : {}),
      ...(meta.createTime ? { createTime: meta.createTime } : {}),
      ...(meta.updateTime ? { updateTime: meta.updateTime } : {}),
      ...(meta.parentSessionHash ? { parentSessionHash: meta.parentSessionHash } : {}),
      ...(meta.rootSessionHash ? { rootSessionHash: meta.rootSessionHash } : {}),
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

  for (const chunk of chunks) {
    const reply = await callModel(
      "extract",
      { sessionHash: meta.sessionHash, chunk: `${chunk.index + 1}/${chunks.length}`, turns: chunk.serializedPrompt },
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
    accumulateExtractedPayload(
      accMap,
      extracted,
      scopeId,
      turnTimestampById,
      chunk.turns[0]?.timestamp ?? firstTimestamp,
    );
  }

  const nodes: UpsertNodeInput[] = [];
  const edges: GraphEdge[] = [];
  const provenance: ProvenanceRow[] = [];

  if (turns[0]) {
    provenance.push({
      nodeId: sessionNodeId,
      sessionHash: meta.sessionHash,
      messageId: turns[0].id,
      quote: sessionNode.title.slice(0, 200),
    });
  }

  const decisionTarget = options.featureId ?? sessionNodeId;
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
      edges.push({ src: acc.id, dst: sessionNodeId, type: "FAILED_IN" });
    } else if (acc.type === "fix") {
      edges.push({ src: acc.id, dst: sessionNodeId, type: "SOLVES" });
    } else if (acc.type === "file") {
      edges.push({ src: sessionNodeId, dst: acc.id, type: "TOUCHES" });
    } else if (acc.type === "library") {
      edges.push({ src: sessionNodeId, dst: acc.id, type: "DEPENDS_ON" });
    }

    for (const [messageId, quote] of acc.provenance.entries()) {
      provenance.push({
        nodeId: acc.id,
        sessionHash: meta.sessionHash,
        messageId,
        quote: quote || null,
      });
    }
  }

  return {
    sessionNode,
    nodes,
    edges,
    provenance,
    usage,
  };
}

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
    const storedNodes: GraphNode[] = [];
    for (const node of extraction.nodes) {
      storedNodes.push(upsertNode(db, node));
    }

    let edgesWritten = 0;
    if (options.featureId) {
      upsertEdge(db, {
        src: storedSession.id,
        dst: options.featureId,
        type: "BUILT_IN",
      });
      edgesWritten++;
    }
    for (const edge of extraction.edges) {
      upsertEdge(db, edge);
      edgesWritten++;
    }

    // Approved or rejected nodes stay exactly as the creator saw them, quotes included.
    const frozen = new Set(
      [storedSession, ...storedNodes].filter((node) => node.status !== "proposed").map((node) => node.id),
    );
    let provenanceWritten = 0;
    for (const row of extraction.provenance) {
      if (frozen.has(row.nodeId)) {
        continue;
      }
      upsertProvenance(db, row);
      provenanceWritten++;
    }

    return {
      sessionNode: storedSession,
      nodes: storedNodes,
      edgesWritten,
      provenanceWritten,
      usage: extraction.usage,
    };
  });
}
