import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { redactSession, scanForLeaks, type ContextualPiiOptions, type RedactOptions } from "./redact.ts";
import type { ParsedSession, RedactionSpan, Turn } from "./types.ts";

// Training-data ("trajectory") rules from BMC-50, applied on top of the normal redaction (Agent context 7.14).

// Output from these tools comes from outside the session (web pages, connectors such as Linear, Gmail or
// Slack, the browser), so it never goes into training data. The tool call itself stays.
// Output is kept only from tools that work on the creator's own machine: terminal, files, todos, and the
// user's own answers. Everything else is dropped: web, browser, connectors, subagent reports (they summarize
// web pages), artifact reads, skills, session listings, and any tool we don't know.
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

const FENCE = "~~~~";

function quoteBlock(text: string, lang = "text"): string {
  return `${FENCE}${lang}\n${text}\n${FENCE}`;
}

/** A readable copy for the creator to check before signing off. Redactions, drops and trims stay visible. */
export function renderReviewMarkdown(records: TrajectoryRecord[]): string {
  const main = records.find((record) => !record.sidechain) ?? records[0];
  const lines = [
    `# Training data review: ${main?.title ?? main?.id ?? "session"}`,
    "",
    `Session \`${main?.id ?? ""}\` · ${TRAJECTORY_FORMAT} · licence \`${DATASET_LICENCE}\`${main?.synthetic ? " · SYNTHETIC" : ""}`,
    "",
    "Read every message below before you approve. Redactions show as `[REDACTED:*]`, dropped third-party output as `[DROPPED:third_party]`, and trimmed output as `[TRUNCATED n chars]`. Approve only when nothing private is left:",
    "",
    `    vault trajectory approve ${main?.id ?? "<sessionHash>"} --consent "Name One,Name Two"`,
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

export const DEFAULT_TRAJECTORY_DIR = path.join("data", "trajectories");
export const DEFAULT_APPROVALS_FILE = path.join("data", "trajectory-approvals.json");

export type TrajectoryApproval = {
  sessionHash: string;
  sha256: string;
  approvedAt: string;
  consent: string[];
};

export function sha256File(filePath: string): string {
  return createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

/** Writes `<hash>.jsonl` and its review copy `<hash>.md`. Returns their paths and the file's sha256. */
export function writeTrajectoryExport(
  exported: TrajectoryExport,
  dir: string = DEFAULT_TRAJECTORY_DIR,
): { sessionHash: string; jsonlPath: string; markdownPath: string; sha256: string } {
  const sessionHash = exported.records.find((record) => !record.sidechain)?.id ?? exported.records[0]?.id;
  if (!sessionHash) {
    throw new TrajectoryRefused("The session has no messages to export.");
  }
  fs.mkdirSync(dir, { recursive: true });
  const jsonlPath = path.join(dir, `${sessionHash}.jsonl`);
  const markdownPath = path.join(dir, `${sessionHash}.md`);
  fs.writeFileSync(jsonlPath, exported.jsonl, "utf8");
  fs.writeFileSync(markdownPath, renderReviewMarkdown(exported.records), "utf8");
  return { sessionHash, jsonlPath, markdownPath, sha256: sha256File(jsonlPath) };
}

function readApprovals(approvalsPath: string): TrajectoryApproval[] {
  if (!fs.existsSync(approvalsPath)) return [];
  const parsed: unknown = JSON.parse(fs.readFileSync(approvalsPath, "utf8"));
  if (!Array.isArray(parsed)) {
    throw new Error(`Invalid approvals file at ${approvalsPath}: expected a JSON array`);
  }
  return parsed as TrajectoryApproval[];
}

/**
 * Records the creator's sign-off on the exact exported file. `consent` names everyone in the chat who agreed
 * to the sale. A later change to the file voids the approval (see checkTrajectoryApproval).
 */
export function approveTrajectory(
  sessionHash: string,
  consent: string[],
  options: { dir?: string; approvalsPath?: string; now?: Date } = {},
): TrajectoryApproval {
  const names = consent.map((name) => name.trim()).filter(Boolean);
  if (names.length === 0) {
    throw new Error("Name everyone in the chat who agreed to the sale, for example --consent \"Kunal,Tyra\".");
  }
  const jsonlPath = path.join(options.dir ?? DEFAULT_TRAJECTORY_DIR, `${sessionHash}.jsonl`);
  if (!fs.existsSync(jsonlPath)) {
    throw new Error(`No export at ${jsonlPath}. Run vault trajectory export first.`);
  }
  const approvalsPath = options.approvalsPath ?? DEFAULT_APPROVALS_FILE;
  const approval: TrajectoryApproval = {
    sessionHash,
    sha256: sha256File(jsonlPath),
    approvedAt: (options.now ?? new Date()).toISOString(),
    consent: names,
  };
  const others = readApprovals(approvalsPath).filter((entry) => entry.sessionHash !== sessionHash);
  fs.mkdirSync(path.dirname(approvalsPath), { recursive: true });
  fs.writeFileSync(approvalsPath, `${JSON.stringify([...others, approval], null, 2)}\n`, "utf8");
  return approval;
}

/** True only if the session was approved and its file still has exactly the approved content. */
export function checkTrajectoryApproval(
  sessionHash: string,
  options: { dir?: string; approvalsPath?: string } = {},
): { approved: true; approval: TrajectoryApproval } | { approved: false; reason: string } {
  const approval = readApprovals(options.approvalsPath ?? DEFAULT_APPROVALS_FILE).find(
    (entry) => entry.sessionHash === sessionHash,
  );
  if (!approval) return { approved: false, reason: "not approved" };
  const jsonlPath = path.join(options.dir ?? DEFAULT_TRAJECTORY_DIR, `${sessionHash}.jsonl`);
  if (!fs.existsSync(jsonlPath)) return { approved: false, reason: "export file is missing" };
  if (sha256File(jsonlPath) !== approval.sha256) {
    return { approved: false, reason: "the file changed after it was approved" };
  }
  return { approved: true, approval };
}
