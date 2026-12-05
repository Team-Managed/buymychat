import { sha256, toBytes } from "viem";
import { redactChatCore, scanForLeaks, type ContextualPiiOptions, type RedactOptions } from "./redact-core.ts";
import type { ParsedChat, RedactionSpan, Turn } from "./types.ts";

export function sha256Bytes(bytes: Uint8Array): string {
  return sha256(bytes).slice(2);
}

export function sha256Text(text: string): string {
  return sha256Bytes(toBytes(text));
}

// Chats rules from BMC-50, applied on top of the normal redaction (Agent context 7.14).

// Output from these tools comes from outside the chat (web pages, connectors such as Linear, Gmail or
// Slack, the browser), so it never goes into training data. The tool call itself stays.
// Output is kept only from tools that work on the seller's own machine: terminal, files, todos, and the
// user's own answers. Everything else is dropped: web, browser, connectors, subagent reports (they summarize
// web pages), artifact reads, skills, chat listings, and any tool we don't know.
const LOCAL_TOOLS = new Set([
  // Claude Code
  "Bash", "BashOutput", "Read", "Edit", "MultiEdit", "Write", "NotebookEdit", "NotebookRead",
  "Glob", "Grep", "LS", "TodoWrite", "AskUserQuestion",
  // Antigravity (local-agent)
  "run_command", "command_status", "read_file", "view_file", "view_file_outline", "write_to_file",
  "replace_file_content", "multi_replace_file_content", "list_dir", "find_by_name", "grep_search",
]);
export const DROPPED_THIRD_PARTY = "[DROPPED:third_party]";
export const TOOL_OUTPUT_CAP = 2_000;

/** Replaces the output of every tool that isn't a known local tool with a placeholder. The call itself stays. */
export function dropThirdPartyOutput(turns: Turn[]): { turns: Turn[]; dropped: number; spans: RedactionSpan[] } {
  const toolNameById = new Map<string, string>();
  for (const turn of turns) {
    if (turn.toolName) toolNameById.set(turn.id, turn.toolName);
  }
  let dropped = 0;
  const spans: RedactionSpan[] = [];
  const out = turns.map((turn) => {
    if (turn.role !== "tool_result") return turn;
    const tool = turn.parentId ? toolNameById.get(turn.parentId) : undefined;
    if (tool && LOCAL_TOOLS.has(tool)) return turn;
    dropped++;
    spans.push({
      turnId: turn.id,
      start: 0,
      end: DROPPED_THIRD_PARTY.length,
      kind: "dropped_tool_result",
      reason: tool ? `Dropped output from ${tool}, which isn't a local tool` : "Dropped output from an unknown tool",
    });
    return { ...turn, text: DROPPED_THIRD_PARTY };
  });
  return { turns: out, dropped, spans };
}

// Cuts on whitespace, so a token or a [REDACTED:*] placeholder is never split in half.
function headAtWhitespace(text: string, length: number): string {
  const head = text.slice(0, length);
  const cut = head.search(/\s\S*$/);
  return cut > length / 2 ? head.slice(0, cut) : head;
}

function tailAtWhitespace(text: string, length: number): string {
  const tail = text.slice(-length);
  const cut = tail.search(/\s/);
  return cut >= 0 && cut < length / 2 ? tail.slice(cut + 1) : tail;
}

/** Caps long tool output, keeping the start and the end, where commands and errors usually are. */
export function capToolOutput(turns: Turn[], cap: number = TOOL_OUTPUT_CAP): { turns: Turn[]; truncated: number } {
  let truncated = 0;
  const out = turns.map((turn) => {
    if (turn.role !== "tool_result" || turn.text.length <= cap) return turn;
    truncated++;
    const head = headAtWhitespace(turn.text, Math.floor(cap * 0.6));
    const tail = tailAtWhitespace(turn.text, Math.floor(cap * 0.4));
    const omitted = turn.text.length - head.length - tail.length;
    return { ...turn, text: `${head}\n[TRUNCATED ${omitted} chars]\n${tail}` };
  });
  return { turns: out, truncated };
}

export const CHATS_FORMAT = "buymychat-chats-v1";
export const CHATS_LICENCE = "buymychat-chats-v1";
/** Shown wherever a seller approves a chat for sale: the web, the CLI and the MCP. */
export const WHOLE_CHAT_WARNING =
  "This sells the whole chat. If it also covers other work, such as another listing or a client's project, that is sold too.";

type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };

export type ChatsMessage =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export type ChatsStats = {
  turns: number;
  toolCalls: number;
  droppedThirdParty: number;
  truncated: number;
  chars: number;
  inputTokens: number;
  outputTokens: number;
};

/** One chat (or one subagent chain of it) as training data. Agent context 7.14. */
export type ChatsRecord = {
  id: string;
  format: typeof CHATS_FORMAT;
  source: string;
  synthetic: boolean;
  sidechain: boolean;
  licence: typeof CHATS_LICENCE;
  title?: string;
  messages: ChatsMessage[];
  stats: ChatsStats;
  redaction: { spans: number; unreviewedTurns: number };
};

/** Turns in OpenAI chat format: an assistant's tool calls are grouped in one message, followed by their results. */
export function toMessages(turns: Turn[]): ChatsMessage[] {
  const messages: ChatsMessage[] = [];
  for (const turn of turns) {
    const last = messages.at(-1);
    if (turn.role === "user") {
      messages.push({ role: "user", content: turn.text });
    } else if (turn.role === "tool_result") {
      messages.push({ role: "tool", tool_call_id: turn.parentId ?? "", content: turn.text });
    } else if (turn.toolName) {
      const call: ToolCall = {
        id: turn.id,
        type: "function",
        function: { name: turn.toolName, arguments: JSON.stringify(turn.toolInput ?? {}) },
      };
      if (last?.role === "assistant") {
        last.tool_calls = [...(last.tool_calls ?? []), call];
      } else {
        messages.push({ role: "assistant", content: "", tool_calls: [call] });
      }
    } else if (last?.role === "assistant" && !last.tool_calls) {
      last.content = last.content ? `${last.content}\n\n${turn.text}` : turn.text;
    } else {
      messages.push({ role: "assistant", content: turn.text });
    }
  }
  return messages;
}

// The main conversation first, then one chain per subagent (each subagent chat starts at a parentless turn).
function splitChains(turns: Turn[]): Array<{ sidechain: boolean; turns: Turn[] }> {
  const main = turns.filter((turn) => !turn.isSidechain);
  const side = turns.filter((turn) => turn.isSidechain);
  const parentOf = new Map(side.map((turn) => [turn.id, turn.parentId]));
  const rootOf = (id: string): string => {
    let current = id;
    for (let parent = parentOf.get(current); parent && parentOf.has(parent); parent = parentOf.get(current)) {
      current = parent;
    }
    return current;
  };
  const chains = new Map<string, Turn[]>();
  for (const turn of side) {
    const root = rootOf(turn.id);
    chains.set(root, [...(chains.get(root) ?? []), turn]);
  }
  return [
    ...(main.length > 0 ? [{ sidechain: false, turns: main }] : []),
    ...[...chains.values()].map((chain) => ({ sidechain: true, turns: chain })),
  ];
}

export function buildChatsRecords(
  turns: Turn[],
  meta: { chatHash: string; source: string; synthetic: boolean; title?: string },
  spans: RedactionSpan[],
): ChatsRecord[] {
  let sidechainCount = 0;
  return splitChains(turns).map(({ sidechain, turns: chain }) => {
    const messages = toMessages(chain);
    const ids = new Set(chain.map((turn) => turn.id));
    return {
      id: sidechain ? `${meta.chatHash}-sidechain-${++sidechainCount}` : meta.chatHash,
      format: CHATS_FORMAT,
      source: meta.source,
      synthetic: meta.synthetic,
      sidechain,
      licence: CHATS_LICENCE,
      ...(meta.title ? { title: meta.title } : {}),
      messages,
      stats: {
        turns: chain.length,
        toolCalls: chain.filter((turn) => turn.toolName).length,
        droppedThirdParty: chain.filter((turn) => turn.role === "tool_result" && turn.text === DROPPED_THIRD_PARTY).length,
        truncated: chain.filter((turn) => turn.role === "tool_result" && /\n\[TRUNCATED \d+ chars\]\n/.test(turn.text)).length,
        chars: JSON.stringify(messages).length,
        inputTokens: chain.reduce((sum, turn) => sum + (turn.usage?.input ?? 0), 0),
        outputTokens: chain.reduce((sum, turn) => sum + (turn.usage?.output ?? 0), 0),
      },
      redaction: { spans: spans.filter((span) => ids.has(span.turnId)).length, unreviewedTurns: 0 },
    };
  });
}

/** Raised when a chat can't become training data; nothing is written. */
export class ChatsRefused extends Error {}

export type ChatsExport = { records: ChatsRecord[]; jsonl: string };

export type ChatsApproval = {
  chatHash: string;
  sha256: string;
  approvedAt: string;
  consent: string[];
};

/**
 * Builds the training-data export for one chat (BMC-50 rules): drop third-party output, redact with the
 * rules and a full model review, cap long output, then check for leaks. Any unreviewed turn (no key, a failed
 * request, or a 429 from the daily cap) or any leak refuses the export instead of falling back to rules only.
 */
export async function exportChatsCore(
  chat: ParsedChat,
  options: RedactOptions & ContextualPiiOptions = {},
): Promise<ChatsExport> {
  const stripped = dropThirdPartyOutput(chat.turns);
  const redacted = await redactChatCore({ ...chat, turns: stripped.turns }, options);
  if (redacted.unreviewedTurnIds.length > 0) {
    throw new ChatsRefused(
      `${redacted.unreviewedTurnIds.length} turns were not reviewed by the model (${redacted.reviewError ?? "unknown error"}). Training data needs every turn reviewed, so nothing was written.`,
    );
  }
  const capped = capToolOutput(redacted.turns);
  const leaks = scanForLeaks([
    ...capped.turns,
    { id: "title", parentId: null, chatHash: redacted.meta.chatHash, role: "assistant", text: redacted.meta.title ?? "", timestamp: "" },
  ]);
  if (leaks.length > 0) {
    throw new ChatsRefused(`The leak scanner still finds ${leaks.length} item(s): ${leaks.slice(0, 3).join("; ")}. Nothing was written.`);
  }
  const records = buildChatsRecords(capped.turns, redacted.meta, [...stripped.spans, ...redacted.spans]);
  return { records, jsonl: records.map((record) => JSON.stringify(record)).join("\n") + "\n" };
}

const FENCE = "~~~~";

function quoteBlock(text: string, lang = "text"): string {
  return `${FENCE}${lang}\n${text}\n${FENCE}`;
}

/** A readable copy for the seller to check before signing off. Redactions, drops and trims stay visible. */
export function renderReviewMarkdown(records: ChatsRecord[]): string {
  const main = records.find((record) => !record.sidechain) ?? records[0];
  const lines = [
    `# Training data review: ${main?.title ?? main?.id ?? "chat"}`,
    "",
    `Chat \`${main?.id ?? ""}\` · ${CHATS_FORMAT} · licence \`${CHATS_LICENCE}\`${main?.synthetic ? " · SYNTHETIC" : ""}`,
    "",
    "Read every message below before you approve. Redactions show as `[REDACTED:*]`, dropped third-party output as `[DROPPED:third_party]`, and trimmed output as `[TRUNCATED n chars]`. Approve only when nothing private is left:",
    "",
    `    vault chats approve ${main?.id ?? "<chatHash>"} --consent "Name One,Name Two"`,
  ];
  for (const [index, record] of records.entries()) {
    const s = record.stats;
    lines.push(
      "",
      `## Record ${index + 1}: ${record.sidechain ? "subagent chat" : "main conversation"} (\`${record.id}\`)`,
      "",
      `${s.turns} turns, ${s.toolCalls} tool calls, ${s.droppedThirdParty} third-party outputs dropped, ${s.truncated} outputs trimmed, ${record.redaction.spans} redactions, ${s.chars} characters.`,
    );
    for (const [n, message] of record.messages.entries()) {
      if (message.role === "user") {
        lines.push("", `### ${n + 1}. User`, "", quoteBlock(message.content));
      } else if (message.role === "tool") {
        lines.push("", `### ${n + 1}. Tool result (call \`${message.tool_call_id}\`)`, "", quoteBlock(message.content));
      } else {
        lines.push("", `### ${n + 1}. Assistant`);
        if (message.content) lines.push("", quoteBlock(message.content));
        for (const call of message.tool_calls ?? []) {
          lines.push("", `Tool call \`${call.function.name}\` (\`${call.id}\`):`, "", quoteBlock(call.function.arguments, "json"));
        }
      }
    }
  }
  return `${lines.join("\n")}\n`;
}
