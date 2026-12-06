import { sha256, toBytes } from "viem";
import { parseCodexLines } from "./codex-core.ts";
import type { ChatMetadata, Turn, TurnUsage } from "./types.ts";

export type ParseOptions = {
  /** Antigravity only: its conversation id from discovery. A Claude Code file carries its own. */
  sessionId?: string;
  projectId?: string;
  title?: string;
  summary?: string;
  createTime?: string;
  updateTime?: string;
  parentConversationId?: string;
  rootConversationId?: string;
  repoRoot?: string;
  gitBranch?: string;
  synthetic?: boolean;
  /** The coding agent that wrote the chat. Defaults to Claude Code. */
  source?: ChatMetadata["source"];
};

type RawToolCall = {
  name?: unknown;
  args?: unknown;
};

type RawRecord = {
  step_index?: unknown;
  source?: unknown;
  type?: unknown;
  status?: unknown;
  created_at?: unknown;
  content?: unknown;
  error?: unknown;
  input_tokens?: unknown;
  output_tokens?: unknown;
  tool_calls?: unknown;
};

// The source id each format hashes with. Antigravity's chats are `local-agent` in ChatMetadata (and in published
// Chats records); its adapter's id, `antigravity`, is what it hashes with.
const SOURCE_IDS: Record<ChatMetadata["source"], string> = { "claude-code": "claude-code", "local-agent": "antigravity", codex: "codex" };

/** A chat's id: a hash of the source agent plus that agent's own session id (Agent context §9). */
export function chatHash(source: ChatMetadata["source"], sessionId: string): string {
  return sha256(toBytes(`${SOURCE_IDS[source]}:${sessionId}`)).slice(2, 18);
}

/** Claude Code writes `sessionId` on every line. A file without one is refused, never named after its file. */
export function claudeCodeSessionId(lines: string[]): string {
  for (const line of lines) {
    if (!line.includes('"sessionId"')) continue;
    try {
      const id: unknown = (JSON.parse(line) as { sessionId?: unknown }).sessionId;
      if (typeof id === "string" && id) return id;
    } catch {
      // a broken line; keep looking
    }
  }
  throw new Error("This file has no session id inside, so it can't be imported. Claude Code writes sessionId on every line.");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function extractUserText(raw: string): string {
  const userRequestMatch = raw.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/);
  if (userRequestMatch?.[1] !== undefined) {
    return userRequestMatch[1].trim();
  }
  return raw
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/g, "")
    .replace(/<USER_SETTINGS_CHANGE>[\s\S]*?<\/USER_SETTINGS_CHANGE>/g, "")
    .trim();
}

function tryUnwrapJsonString(value: string): unknown {
  const trimmed = value.trim();
  const looksSerialized =
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"));
  if (!looksSerialized) {
    return value;
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    return value;
  }
}

function normalizeToolArgs(args: unknown): unknown {
  const unwrapped = typeof args === "string" ? tryUnwrapJsonString(args) : args;
  if (!isRecord(unwrapped)) {
    return unwrapped;
  }
  const normalized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(unwrapped)) {
    normalized[key] = typeof value === "string" ? tryUnwrapJsonString(value) : value;
  }
  return normalized;
}

function extractUsage(record: RawRecord): TurnUsage | undefined {
  if (
    typeof record.input_tokens === "number" &&
    Number.isFinite(record.input_tokens) &&
    typeof record.output_tokens === "number" &&
    Number.isFinite(record.output_tokens)
  ) {
    return { input: record.input_tokens, output: record.output_tokens };
  }
  return undefined;
}

function buildBaseTurnFields(
  chatHash: string,
  timestamp: string,
  options: ParseOptions,
): Pick<Turn, "chatHash" | "timestamp" | "gitBranch" | "cwdRel" | "isSidechain" | "synthetic"> {
  return {
    chatHash,
    timestamp,
    ...(options.gitBranch ? { gitBranch: options.gitBranch } : {}),
    ...(options.repoRoot ? { cwdRel: "." } : {}),
    ...(options.parentConversationId ? { isSidechain: true } : {}),
    synthetic: Boolean(options.synthetic),
  };
}

/** Antigravity's lines carry no session id, so it comes from discovery (its ConversationService id). */
export function parseAntigravityLines(lines: string[], options: ParseOptions = {}): Turn[] {
  if (!options.sessionId) throw new Error("An Antigravity chat needs its conversation id from discovery.");
  const hash = chatHash("local-agent", options.sessionId);
  const turns: Turn[] = [];
  const pendingToolCallIds: string[] = [];
  let lastTurnId: string | null = null;

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const rawLine = lines[lineIdx]?.trim();
    if (!rawLine) {
      continue;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawLine);
    } catch {
      continue;
    }
    if (!isRecord(parsed)) {
      continue;
    }

    const record = parsed as RawRecord;
    const step = typeof record.step_index === "number" ? record.step_index : lineIdx;
    const timestamp = typeof record.created_at === "string" ? record.created_at : "";
    const base = buildBaseTurnFields(hash, timestamp, options);

    if (record.type === "USER_INPUT" && record.source === "USER_EXPLICIT") {
      if (typeof record.content !== "string") {
        continue;
      }
      const text = extractUserText(record.content);
      if (!text) {
        continue;
      }
      const id = `${hash}:step-${step}`;
      turns.push({
        id,
        parentId: lastTurnId,
        role: "user",
        text,
        ...base,
      });
      lastTurnId = id;
      continue;
    }

    if (record.type === "PLANNER_RESPONSE" && record.source === "MODEL") {
      const usage = extractUsage(record);
      let usageAttached = false;

      if (typeof record.content === "string" && record.content.trim().length > 0) {
        const id = `${hash}:step-${step}`;
        turns.push({
          id,
          parentId: lastTurnId,
          role: "assistant",
          text: record.content,
          ...base,
          ...(usage ? { usage } : {}),
        });
        usageAttached = true;
        lastTurnId = id;
      }

      if (Array.isArray(record.tool_calls)) {
        for (let i = 0; i < record.tool_calls.length; i++) {
          const item = record.tool_calls[i] as RawToolCall;
          if (!isRecord(item) || typeof item.name !== "string" || item.name.length === 0) {
            continue;
          }
          const id = `${hash}:step-${step}:tool-${i}`;
          const attachUsage = usage && !usageAttached ? { usage } : {};
          usageAttached = true;
          turns.push({
            id,
            parentId: lastTurnId,
            role: "assistant",
            text: "",
            toolName: item.name,
            toolInput: normalizeToolArgs(item.args),
            ...base,
            ...attachUsage,
          });
          pendingToolCallIds.push(id);
          lastTurnId = id;
        }
      }
      continue;
    }

    if (record.type === "GENERIC" && record.source === "MODEL") {
      if (record.status === "RUNNING") {
        continue;
      }
      const text =
        typeof record.content === "string" && record.content.length > 0
          ? record.content
          : typeof record.error === "string"
            ? record.error
            : "";
      if (!text) {
        continue;
      }
      const id = `${hash}:step-${step}`;
      const parentId = pendingToolCallIds.shift() ?? lastTurnId;
      turns.push({
        id,
        parentId,
        role: "tool_result",
        text,
        ...base,
      });
      lastTurnId = id;
    }
  }

  return turns;
}

type ClaudeCodeRecord = {
  type?: unknown;
  uuid?: unknown;
  parentUuid?: unknown;
  timestamp?: unknown;
  cwd?: unknown;
  gitBranch?: unknown;
  isSidechain?: unknown;
  isMeta?: unknown;
  isCompactSummary?: unknown;
  isVisibleInTranscriptOnly?: unknown;
  aiTitle?: unknown;
  message?: { id?: unknown; content?: unknown; usage?: unknown };
};

function claudeCodeUsage(usage: unknown): TurnUsage | undefined {
  if (!isRecord(usage) || typeof usage.input_tokens !== "number" || typeof usage.output_tokens !== "number") {
    return undefined;
  }
  const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
  // With prompt caching, input_tokens is only the uncached tail, so cached prompt tokens count as input too.
  return {
    input:
      count(usage.input_tokens) +
      count(usage.cache_creation_input_tokens) +
      count(usage.cache_read_input_tokens),
    output: count(usage.output_tokens),
  };
}

function toolResultText(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }
  if (!Array.isArray(content)) {
    return "";
  }
  return content
    .filter((block) => isRecord(block) && block.type === "text" && typeof block.text === "string")
    .map((block) => (block as { text: string }).text)
    .join("\n");
}

/** The working folder relative to the repo root, or undefined when it's outside it. */
export function repoRelativeCwd(cwd: unknown, repoRoot: string | undefined): string | undefined {
  if (typeof cwd !== "string" || !repoRoot) {
    return undefined;
  }
  const normalize = (value: string) => value.replaceAll("\\", "/").replace(/\/+$/, "");
  const root = normalize(repoRoot);
  const full = normalize(cwd);
  const windowsPath = /^[A-Za-z]:\//.test(root);
  const compareRoot = windowsPath ? root.toLowerCase() : root;
  const compareFull = windowsPath ? full.toLowerCase() : full;
  if (compareFull === compareRoot) return ".";
  if (!compareFull.startsWith(`${compareRoot}/`)) return undefined;
  return full.slice(root.length + 1);
}

/**
 * Parses Claude Code chat JSONL (~/.claude/projects/<repo>/<sessionId>.jsonl).
 * Keeps user and assistant records (and the latest ai-title); every other record type, thinking blocks,
 * images, meta and compact-summary messages are dropped. Turn ids are the record uuids.
 */
export function parseClaudeCodeLines(
  lines: string[],
  options: ParseOptions = {},
): { turns: Turn[]; title?: string; sessionId: string } {
  const sessionId = claudeCodeSessionId(lines);
  const hash = chatHash("claude-code", sessionId);
  const turns: Turn[] = [];
  // Record uuid -> id of the closest kept turn at or above it, so dropped records don't break the chain.
  const turnIdByRecord = new Map<string, string | null>();
  const turnIdByToolUseId = new Map<string, string>();
  const messagesWithUsage = new Set<string>();
  let title: string | undefined;

  for (const line of lines) {
    if (!line.trim()) {
      continue;
    }
    let record: ClaudeCodeRecord;
    try {
      const parsed: unknown = JSON.parse(line);
      if (!isRecord(parsed)) {
        continue;
      }
      record = parsed as ClaudeCodeRecord;
    } catch {
      continue;
    }

    if (record.type === "ai-title" && typeof record.aiTitle === "string") {
      title = record.aiTitle;
      continue;
    }
    if (typeof record.uuid !== "string") {
      continue;
    }
    const uuid = record.uuid;
    const parentId =
      typeof record.parentUuid === "string" ? (turnIdByRecord.get(record.parentUuid) ?? null) : null;
    const message = record.message;
    const kept =
      (record.type === "user" || record.type === "assistant") &&
      isRecord(message) &&
      !record.isMeta &&
      !record.isCompactSummary &&
      !record.isVisibleInTranscriptOnly;
    if (!kept) {
      turnIdByRecord.set(uuid, parentId);
      continue;
    }

    const blocks: unknown[] =
      typeof message.content === "string"
        ? [{ type: "text", text: message.content }]
        : Array.isArray(message.content)
          ? message.content
          : [];
    const messageId = typeof message.id === "string" ? message.id : uuid;
    const cwdRel = repoRelativeCwd(record.cwd, options.repoRoot);
    const base = {
      chatHash: hash,
      timestamp: typeof record.timestamp === "string" ? record.timestamp : "",
      ...(typeof record.gitBranch === "string" && record.gitBranch ? { gitBranch: record.gitBranch } : {}),
      ...(cwdRel ? { cwdRel } : {}),
      ...(record.isSidechain === true ? { isSidechain: true } : {}),
      synthetic: Boolean(options.synthetic),
    };

    let previous = parentId;
    let emitted = 0;
    const push = (fields: Pick<Turn, "role" | "text"> & Partial<Turn>, parent: string | null): string => {
      const id = emitted === 0 ? uuid : `${uuid}:${emitted}`;
      emitted++;
      // Claude Code repeats a message's usage on every record of that message, so count it once.
      const usage =
        record.type === "assistant" && !messagesWithUsage.has(messageId)
          ? claudeCodeUsage(message.usage)
          : undefined;
      if (usage) {
        messagesWithUsage.add(messageId);
      }
      turns.push({ id, parentId: parent, ...base, ...fields, ...(usage ? { usage } : {}) });
      previous = id;
      return id;
    };

    for (const block of blocks) {
      if (!isRecord(block)) {
        continue;
      }
      if (block.type === "text" && typeof block.text === "string" && block.text.trim()) {
        push({ role: record.type === "user" ? "user" : "assistant", text: block.text }, previous);
      } else if (block.type === "tool_use" && typeof block.name === "string") {
        const id = push({ role: "assistant", text: "", toolName: block.name, toolInput: block.input }, previous);
        if (typeof block.id === "string") {
          turnIdByToolUseId.set(block.id, id);
        }
      } else if (block.type === "tool_result") {
        const text = toolResultText(block.content);
        if (text.trim()) {
          const toolUseId = typeof block.tool_use_id === "string" ? block.tool_use_id : "";
          push({ role: "tool_result", text }, turnIdByToolUseId.get(toolUseId) ?? previous);
        }
      }
    }
    turnIdByRecord.set(uuid, previous);
  }

  return { turns, ...(title ? { title } : {}), sessionId };
}

/**
 * Which agent wrote a chat file, for an import that wasn't told: Codex's files start with its `session_meta` record,
 * anything else is read as Claude Code's. Antigravity's can't be told apart, so its import always names it.
 */
export function detectSource(text: string): "claude-code" | "codex" {
  const first = text.split("\n", 1)[0]!;
  try {
    return (JSON.parse(first) as { type?: unknown }).type === "session_meta" ? "codex" : "claude-code";
  } catch {
    return "claude-code";
  }
}

/** The turns, the title and the source agent's own session id (read inside a Claude Code or Codex file). */
export function parseChatTextWithMeta(
  text: string,
  options: ParseOptions = {},
): { turns: Turn[]; title?: string; sessionId: string } {
  const source = options.source ?? "claude-code";
  const lines = text.split(/\r?\n/);
  if (source === "claude-code") {
    return parseClaudeCodeLines(lines, options);
  }
  if (source === "codex") return parseCodexLines(lines, options);
  return { turns: parseAntigravityLines(lines, options), sessionId: options.sessionId! };
}

/** Parses a chat's JSONL text without reading from or writing to the file system. */
export function parseChatText(text: string, options: ParseOptions = {}): Turn[] {
  return parseChatTextWithMeta(text, options).turns;
}

