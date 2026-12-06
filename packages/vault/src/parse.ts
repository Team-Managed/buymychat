import fs from "node:fs";
import path from "node:path";
import { readCodexFile } from "./codex.ts";
import { chatHash, parseChatTextWithMeta, type ParseOptions } from "./parse-core.ts";
import type { ParsedChat, Turn } from "./types.ts";

export * from "./parse-core.ts";

function readLines(filePath: string): string[] {
  return fs.readFileSync(filePath, "utf8").split(/\r?\n/);
}

// Claude Code keeps each chat's subagent JSONL files beside its main file.
function subagentLines(transcriptPath: string): string[] {
  const dir = path.join(transcriptPath.replace(/\.jsonl$/, ""), "subagents");
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".jsonl"))
    .sort()
    .flatMap((name) => readLines(path.join(dir, name)));
}

/** Node-only file reader around the shared in-memory chat parser. */
export function parseChatFileWithMeta(transcriptPath: string, options: ParseOptions = {}): ParsedChat {
  const source = options.source ?? "claude-code";
  const lines = source === "codex" ? readCodexFile(transcriptPath).split(/\r?\n/) : readLines(transcriptPath);
  if (source === "claude-code") lines.push(...subagentLines(transcriptPath));
  const parsed = parseChatTextWithMeta(lines.join("\n"), options);
  const title = options.title ?? parsed.title;
  return {
    meta: {
      sessionId: parsed.sessionId,
      chatHash: chatHash(source, parsed.sessionId),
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

export function parseChatFile(transcriptPath: string, options: ParseOptions = {}): Turn[] {
  return parseChatFileWithMeta(transcriptPath, options).turns;
}
