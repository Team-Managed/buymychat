import type { RedactionSpan, Turn } from "./types.ts";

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
