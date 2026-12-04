import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { ParsedSession, SessionMetadata, Turn, TurnUsage } from "./types.ts";

export type ParseOptions = {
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

export function hashSessionId(sessionId: string): string {
  return createHash("sha256").update(sessionId).digest("hex").slice(0, 16);
}

export function deriveSessionIdFromPath(transcriptPath: string): string {
  const normalized = transcriptPath.replaceAll("\\", "/");
  const match = normalized.match(/\/brain\/([^/]+)\/\.system_generated\/logs\/[^/]+$/);
  if (match?.[1]) {
    return match[1];
  }
  return path.basename(transcriptPath, path.extname(transcriptPath));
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
  sessionHash: string,
  timestamp: string,
  options: ParseOptions,
): Pick<Turn, "sessionHash" | "timestamp" | "gitBranch" | "cwdRel" | "isSidechain" | "synthetic"> {
  return {
    sessionHash,
    timestamp,
    ...(options.gitBranch ? { gitBranch: options.gitBranch } : {}),
    ...(options.repoRoot ? { cwdRel: "." } : {}),
    ...(options.parentConversationId ? { isSidechain: true } : {}),
    synthetic: Boolean(options.synthetic),
  };
}

export function parseTranscriptLines(lines: string[], options: ParseOptions = {}): Turn[] {
  const sessionId = options.sessionId ?? "unknown-session";
  const sessionHash = hashSessionId(sessionId);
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
    const base = buildBaseTurnFields(sessionHash, timestamp, options);

    if (record.type === "USER_INPUT" && record.source === "USER_EXPLICIT") {
      if (typeof record.content !== "string") {
        continue;
      }
      const text = extractUserText(record.content);
      if (!text) {
        continue;
      }
      const id = `${sessionHash}:step-${step}`;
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
        const id = `${sessionHash}:step-${step}`;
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
          const id = `${sessionHash}:step-${step}:tool-${i}`;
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
      const id = `${sessionHash}:step-${step}`;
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

export function parseSessionWithMeta(
  transcriptPath: string,
  options: ParseOptions = {},
): ParsedSession {
  const sessionId = options.sessionId ?? deriveSessionIdFromPath(transcriptPath);
  const raw = fs.readFileSync(transcriptPath, "utf8");
  const lines = raw.split(/\r?\n/);
  const turns = parseTranscriptLines(lines, { ...options, sessionId });

  const meta: SessionMetadata = {
    sessionId,
    sessionHash: hashSessionId(sessionId),
    ...(options.projectId ? { projectId: options.projectId } : {}),
    ...(options.title ? { title: options.title } : {}),
    ...(options.summary ? { summary: options.summary } : {}),
    ...(options.createTime ? { createTime: options.createTime } : {}),
    ...(options.updateTime ? { updateTime: options.updateTime } : {}),
    ...(options.parentConversationId
      ? { parentConversationId: options.parentConversationId }
      : {}),
    ...(options.rootConversationId ? { rootConversationId: options.rootConversationId } : {}),
    transcriptPath,
    source: "local-agent",
    synthetic: Boolean(options.synthetic),
  };

  return { meta, turns };
}

export function parseSession(transcriptPath: string, options: ParseOptions = {}): Turn[] {
  return parseSessionWithMeta(transcriptPath, options).turns;
}
