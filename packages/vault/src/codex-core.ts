import { chatHash, repoRelativeCwd, type ParseOptions } from "./parse-core.ts";
import type { Turn } from "./types.ts";

// Codex's rollout files (BMC-78): one JSON record per line, `{ timestamp, type, payload }`. The first is
// `session_meta`, which carries the session id and the working folder. Messages and tool calls are `response_item`s.
// Only this file and the codex source use Codex's own field names.
// shortcut: built from one real rollout's record shapes and synthetic fixtures, since no Codex chat from this repo
// exists yet; check the parser on one once someone works on this repo in Codex.

type CodexRecord = { timestamp?: unknown; type?: unknown; payload?: unknown };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function records(lines: string[]): Array<{ record: CodexRecord; payload: Record<string, unknown>; index: number }> {
  const out: Array<{ record: CodexRecord; payload: Record<string, unknown>; index: number }> = [];
  lines.forEach((line, index) => {
    if (!line.trim()) return;
    try {
      const record = JSON.parse(line) as unknown;
      if (isRecord(record) && isRecord(record.payload)) out.push({ record, payload: record.payload, index });
    } catch {
      // a broken line; skip it
    }
  });
  return out;
}

/** The first `session_meta` record's payload, which every rollout starts with. */
function sessionMeta(lines: string[]): Record<string, unknown> | undefined {
  return records(lines).find(({ record }) => record.type === "session_meta")?.payload;
}

/** Codex's own session id, from `session_meta` inside the file, never from the file name. */
export function codexSessionId(lines: string[]): string {
  const meta = sessionMeta(lines);
  const id = meta?.id ?? meta?.session_id;
  if (typeof id === "string" && id) return id;
  throw new Error("This Codex file has no session id in its session_meta, so it can't be imported.");
}

/** The folder Codex ran in, from `session_meta`. Discovery keeps a chat only when it's this repo or a worktree. */
export function codexWorkingFolder(lines: string[]): string | undefined {
  const cwd = sessionMeta(lines)?.cwd;
  return typeof cwd === "string" && cwd ? cwd : undefined;
}

// Codex puts its own context into user messages: the AGENTS.md text and an <environment_context> block. They
// aren't the person's words, so they're dropped.
const INJECTED = /^\s*(<environment_context>|<user_instructions>|# AGENTS\.md instructions)/;

function messageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((item): item is { text: string } => isRecord(item) && typeof item.text === "string")
    .map((item) => item.text)
    .join("\n");
}

/** A tool's output: a string (sometimes JSON with an `output` field) or a list of text items. */
function outputText(output: unknown): string {
  if (typeof output === "string") {
    try {
      const parsed: unknown = JSON.parse(output);
      if (isRecord(parsed) && typeof parsed.output === "string") return parsed.output;
    } catch {
      // plain text
    }
    return output;
  }
  if (isRecord(output) && typeof output.output === "string") return output.output;
  return messageText(output);
}

function toolInput(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

/**
 * Codex's rollout lines as our turns (§7.2): the person's messages, the assistant's replies, tool calls and their
 * outputs, linked in order. Reasoning (encrypted), Codex's own context and every other record are dropped.
 */
export function parseCodexLines(lines: string[], options: ParseOptions = {}): { turns: Turn[]; sessionId: string } {
  const sessionId = codexSessionId(lines);
  const hash = chatHash("codex", sessionId);
  const turns: Turn[] = [];
  const turnByCall = new Map<string, string>();
  let previous: string | null = null;
  let cwd: string | undefined;

  for (const { record, payload, index } of records(lines)) {
    if (record.type === "session_meta" || record.type === "turn_context") {
      if (typeof payload.cwd === "string") cwd = payload.cwd;
      continue;
    }
    if (record.type === "event_msg" && payload.type === "token_count") {
      // The last call's tokens belong to the latest reply that has none yet.
      const usage = isRecord(payload.info) && isRecord(payload.info.last_token_usage) ? payload.info.last_token_usage : undefined;
      const reply = [...turns].reverse().find((turn) => turn.role === "assistant");
      if (usage && reply && !reply.usage && typeof usage.input_tokens === "number" && typeof usage.output_tokens === "number") {
        reply.usage = { input: usage.input_tokens, output: usage.output_tokens };
      }
      continue;
    }
    if (record.type !== "response_item") continue;

    const cwdRel = repoRelativeCwd(cwd, options.repoRoot);
    const base = {
      chatHash: hash,
      timestamp: typeof record.timestamp === "string" ? record.timestamp : "",
      ...(cwdRel ? { cwdRel } : {}),
      synthetic: Boolean(options.synthetic),
    };
    const push = (fields: Pick<Turn, "role" | "text"> & Partial<Turn>, parent: string | null): string => {
      const id = typeof payload.id === "string" && payload.id ? payload.id : `${sessionId}:${index}`;
      turns.push({ id, parentId: parent, ...base, ...fields });
      previous = id;
      return id;
    };

    if (payload.type === "message" && (payload.role === "user" || payload.role === "assistant")) {
      const text = messageText(payload.content);
      if (!text.trim() || (payload.role === "user" && INJECTED.test(text))) continue;
      push({ role: payload.role, text }, previous);
    } else if ((payload.type === "function_call" || payload.type === "custom_tool_call") && typeof payload.name === "string") {
      const id = push({ role: "assistant", text: "", toolName: payload.name, toolInput: toolInput(payload.arguments ?? payload.input) }, previous);
      if (typeof payload.call_id === "string") turnByCall.set(payload.call_id, id);
    } else if (payload.type === "local_shell_call") {
      const id = push({ role: "assistant", text: "", toolName: "local_shell", toolInput: payload.action }, previous);
      if (typeof payload.call_id === "string") turnByCall.set(payload.call_id, id);
    } else if (payload.type === "function_call_output" || payload.type === "custom_tool_call_output") {
      const text = outputText(payload.output);
      if (!text.trim()) continue;
      const callId = typeof payload.call_id === "string" ? payload.call_id : "";
      push({ role: "tool_result", text }, turnByCall.get(callId) ?? previous);
    }
  }
  return { turns, sessionId };
}
