import { claudeCodeSessionId, parseAntigravityLines, parseClaudeCodeLines, type ParseOptions } from "./parse-core.ts";
import { codexSessionId, parseCodexLines } from "./codex-core.ts";
import type { Turn } from "./types.ts";

// One source adapter per coding agent (BMC-78, Agent context §9). Everything that differs between agents lives
// behind ChatSource: how to read its own session id inside a file, how to turn its file into our turns (§7.2), and
// which of its tools work on the seller's own machine, so their output may stay in Chats (§7.14). Only an adapter
// uses its agent's own field names. Finding the files is Node-only, so discovery stays in discover.ts.

export type SourceId = "claude-code" | "antigravity" | "codex";

export type ParsedLines = { turns: Turn[]; title?: string; sessionId: string };

export type ChatSource = {
  id: SourceId;
  /** Tools whose output stays in Chats. Any other tool's output is dropped as third-party. */
  localTools: ReadonlySet<string>;
  /** The agent's own session id, read inside the file, never from its name. */
  sessionId(lines: string[], options?: ParseOptions): string;
  parse(lines: string[], options?: ParseOptions): ParsedLines;
};

export const claudeCodeSource: ChatSource = {
  id: "claude-code",
  localTools: new Set([
    "Bash", "BashOutput", "Read", "Edit", "MultiEdit", "Write", "NotebookEdit", "NotebookRead",
    "Glob", "Grep", "LS", "TodoWrite", "AskUserQuestion",
  ]),
  sessionId: (lines) => claudeCodeSessionId(lines),
  parse: (lines, options) => parseClaudeCodeLines(lines, options),
};

/** Antigravity's lines carry no session id: discovery passes its conversation id. Ids hash with `antigravity`. */
export const antigravitySource: ChatSource = {
  id: "antigravity",
  localTools: new Set([
    "run_command", "command_status", "read_file", "view_file", "view_file_outline", "write_to_file",
    "replace_file_content", "multi_replace_file_content", "list_dir", "find_by_name", "grep_search",
  ]),
  sessionId: (_lines, options) => {
    if (!options?.sessionId) throw new Error("An Antigravity chat needs its conversation id from discovery.");
    return options.sessionId;
  },
  parse: (lines, options = {}) => ({ turns: parseAntigravityLines(lines, options), sessionId: antigravitySource.sessionId(lines, options) }),
};

/**
 * Codex: only tools that work on the seller's machine (the terminal, patches to files, its plan, local images).
 * MCP tools, web search and anything unknown are dropped as third-party, as for the other agents.
 * shortcut: names from Codex's built-in tools; confirm them on a real Codex chat from this repo once one exists.
 */
export const codexSource: ChatSource = {
  id: "codex",
  localTools: new Set(["shell", "local_shell", "exec_command", "write_stdin", "apply_patch", "update_plan", "view_image"]),
  sessionId: (lines) => codexSessionId(lines),
  parse: (lines, options) => parseCodexLines(lines, options),
};

export const CHAT_SOURCES: Record<SourceId, ChatSource> = { "claude-code": claudeCodeSource, antigravity: antigravitySource, codex: codexSource };
