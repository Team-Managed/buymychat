import { redactSession, scanForLeaks, type ContextualPiiOptions, type RedactOptions } from "./redact.ts";
import type { ParsedSession, RedactionSpan, Turn } from "./types.ts";

// Training-data ("trajectory") rules from BMC-50, applied on top of the normal redaction (Agent context 7.14).

// Output from these tools comes from outside the session (web pages, connectors such as Linear, Gmail or
// Slack, the browser), so it never goes into training data. The tool call itself stays.
const THIRD_PARTY_TOOL = /^(WebFetch|WebSearch|mcp__|call_mcp_tool|read_url_content|search_web|browser_)/;
export const DROPPED_THIRD_PARTY = "[DROPPED:third_party]";
export const TOOL_OUTPUT_CAP = 2_000;

/**
 * Replaces the output of third-party tools with a placeholder. Output whose tool can't be identified is
 * dropped too, because we can't show it's the creator's own.
 */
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
    if (tool && !THIRD_PARTY_TOOL.test(tool)) return turn;
    dropped++;
    spans.push({
      turnId: turn.id,
      start: 0,
      end: DROPPED_THIRD_PARTY.length,
      kind: "dropped_tool_result",
      reason: tool ? `Dropped third-party output from ${tool}` : "Dropped output from an unknown tool",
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

export const TRAJECTORY_FORMAT = "buymychat-trajectory-v1";
export const DATASET_LICENCE = "buymychat-dataset-v1";

type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };

export type TrajectoryMessage =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export type TrajectoryStats = {
  turns: number;
  toolCalls: number;
  droppedThirdParty: number;
  truncated: number;
  chars: number;
  inputTokens: number;
  outputTokens: number;
};

/** One session (or one subagent chain of it) as training data. Agent context 7.14. */
export type TrajectoryRecord = {
  id: string;
  format: typeof TRAJECTORY_FORMAT;
  source: string;
  synthetic: boolean;
  sidechain: boolean;
  licence: typeof DATASET_LICENCE;
  title?: string;
  messages: TrajectoryMessage[];
  stats: TrajectoryStats;
  redaction: { spans: number; unreviewedTurns: number };
};

/** Turns in OpenAI chat format: an assistant's tool calls are grouped in one message, followed by their results. */
export function toMessages(turns: Turn[]): TrajectoryMessage[] {
  const messages: TrajectoryMessage[] = [];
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

export function buildTrajectoryRecords(
  turns: Turn[],
  meta: { sessionHash: string; source: string; synthetic: boolean; title?: string },
  spans: RedactionSpan[],
): TrajectoryRecord[] {
  let sidechainCount = 0;
  return splitChains(turns).map(({ sidechain, turns: chain }) => {
    const messages = toMessages(chain);
    const ids = new Set(chain.map((turn) => turn.id));
    return {
      id: sidechain ? `${meta.sessionHash}-sidechain-${++sidechainCount}` : meta.sessionHash,
      format: TRAJECTORY_FORMAT,
      source: meta.source,
      synthetic: meta.synthetic,
      sidechain,
      licence: DATASET_LICENCE,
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

/** Raised when a session can't become training data; nothing is written. */
export class TrajectoryRefused extends Error {}

export type TrajectoryExport = { records: TrajectoryRecord[]; jsonl: string };

/**
 * Builds the training-data export for one session (BMC-50 rules): drop third-party output, redact with the
 * rules and a full model review, cap long output, then check for leaks. Any unreviewed turn (no key, a failed
 * request, or a 429 from the daily cap) or any leak refuses the export instead of falling back to rules only.
 */
export async function exportTrajectory(
  session: ParsedSession,
  options: RedactOptions & ContextualPiiOptions = {},
): Promise<TrajectoryExport> {
  const stripped = dropThirdPartyOutput(session.turns);
  const redacted = await redactSession({ ...session, turns: stripped.turns }, options);
  if (redacted.unreviewedTurnIds.length > 0) {
    throw new TrajectoryRefused(
      `${redacted.unreviewedTurnIds.length} turns were not reviewed by the model (${redacted.reviewError ?? "unknown error"}). Training data needs every turn reviewed, so nothing was written.`,
    );
  }
  const capped = capToolOutput(redacted.turns);
  const leaks = scanForLeaks([
    ...capped.turns,
    { id: "title", parentId: null, sessionHash: redacted.meta.sessionHash, role: "assistant", text: redacted.meta.title ?? "", timestamp: "" },
  ]);
  if (leaks.length > 0) {
    throw new TrajectoryRefused(`The leak scanner still finds ${leaks.length} item(s): ${leaks.slice(0, 3).join("; ")}. Nothing was written.`);
  }
  const records = buildTrajectoryRecords(capped.turns, redacted.meta, [...stripped.spans, ...redacted.spans]);
  return { records, jsonl: records.map((record) => JSON.stringify(record)).join("\n") + "\n" };
}
