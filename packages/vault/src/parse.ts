import fs from "node:fs";
import path from "node:path";
import { hashSessionId, parseTranscriptWithMeta, type ParseOptions } from "./parse-core.ts";
import type { ParsedSession, Turn } from "./types.ts";

export * from "./parse-core.ts";

export function deriveSessionIdFromPath(transcriptPath: string): string {
  const normalized = transcriptPath.replaceAll("\\", "/");
  const match = normalized.match(/\/brain\/([^/]+)\/\.system_generated\/logs\/[^/]+$/);
  if (match?.[1]) return match[1];
  return path.basename(transcriptPath, path.extname(transcriptPath));
}

function readLines(filePath: string): string[] {
  return fs.readFileSync(filePath, "utf8").split(/\r?\n/);
}

// Claude Code keeps each session's subagent JSONL files beside its main transcript.
function subagentLines(transcriptPath: string): string[] {
  const dir = path.join(transcriptPath.replace(/\.jsonl$/, ""), "subagents");
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".jsonl"))
    .sort()
    .flatMap((name) => readLines(path.join(dir, name)));
}

/** Node-only file reader around the shared in-memory transcript parser. */
export function parseSessionWithMeta(transcriptPath: string, options: ParseOptions = {}): ParsedSession {
  const source = options.source ?? "claude-code";
  const sessionId = options.sessionId ?? deriveSessionIdFromPath(transcriptPath);
  const lines = readLines(transcriptPath);
  if (source === "claude-code") lines.push(...subagentLines(transcriptPath));
  const parsed = parseTranscriptWithMeta(lines.join("\n"), { ...options, sessionId });
  const title = options.title ?? parsed.title;
  return {
    meta: {
      sessionId,
      sessionHash: hashSessionId(sessionId),
      ...(options.projectId ? { projectId: options.projectId } : {}),
      ...(title ? { title } : {}),
      ...(options.summary ? { summary: options.summary } : {}),
      ...(options.createTime ? { createTime: options.createTime } : {}),
      ...(options.updateTime ? { updateTime: options.updateTime } : {}),
      ...(options.parentConversationId ? { parentConversationId: options.parentConversationId } : {}),
      ...(options.rootConversationId ? { rootConversationId: options.rootConversationId } : {}),
      transcriptPath,
      source,
      synthetic: Boolean(options.synthetic),
    },
    turns: parsed.turns,
  };
}

export function parseSession(transcriptPath: string, options: ParseOptions = {}): Turn[] {
  return parseSessionWithMeta(transcriptPath, options).turns;
}
