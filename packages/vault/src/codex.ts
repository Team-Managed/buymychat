import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pipeline } from "node:stream";
import zlib from "node:zlib";
import { chatHash } from "./parse-core.ts";
import { codexSessionId, codexWorkingFolder } from "./codex-core.ts";
import { isInside, repoWorktrees, type DiscoveredChat, type DiscoveryResult } from "./discover.ts";

// Finding Codex chats (BMC-78), Node-only. Codex files chats by date, not by project:
// <CODEX_HOME or ~/.codex>/sessions/YYYY/MM/DD/rollout-<time>-<id>.jsonl, zstd-compressed as .jsonl.zst, and
// archived ones in archived_sessions/. Each starts with a session_meta line naming the folder Codex ran in.

const ROLLOUT = /^rollout-.*\.jsonl(\.zst)?$/;
const MAX_HEAD_CHARS = 4_000_000;

export function codexHome(): string {
  return process.env.CODEX_HOME || path.join(os.homedir(), ".codex");
}

export const NEEDS_ZSTD = "Codex chats need Node 22.15 or later";

// zlib's zstd only exists from Node 22.15 on, and the repo asks for Node 22: older Node skips .zst chats, never crashes.
const hasZstd = () => typeof zlib.zstdDecompressSync === "function";

/** A Codex chat file's text, decompressed when it's .zst. */
export function readCodexFile(file: string): string {
  if (file.endsWith(".zst") && !hasZstd()) throw new Error(NEEDS_ZSTD);
  const bytes = fs.readFileSync(file);
  return (file.endsWith(".zst") ? zlib.zstdDecompressSync(bytes) : bytes).toString("utf8");
}

/** Only the first line (session_meta): enough to tell whose chat it is without reading the rest. */
export async function firstLine(file: string): Promise<string> {
  const raw = fs.createReadStream(file);
  // pipeline, not pipe: a read error (say, no permission) must reach the loop below instead of crashing the process.
  const stream = file.endsWith(".zst") ? pipeline(raw, zlib.createZstdDecompress(), () => {}) : raw;
  stream.setEncoding("utf8");
  let head = "";
  try {
    for await (const chunk of stream) {
      head += chunk as string;
      const end = head.indexOf("\n");
      if (end >= 0) return head.slice(0, end);
      if (head.length > MAX_HEAD_CHARS) break;
    }
    return head;
  } finally {
    raw.destroy();
    stream.destroy();
  }
}

function rollouts(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((name) => ROLLOUT.test(path.basename(name)))
    .sort()
    .map((name) => path.join(dir, name));
}

/**
 * Lists this repo's Codex chats: only those whose session_meta says Codex ran in the repo, one of its git worktrees
 * or a folder inside one (the same strict check as Claude Code). Every other chat is passed over after its first
 * line, never parsed, and isn't listed. Our listings use only this project's chats (AGENTS.md rule 1).
 * With `files`, only those are checked, and the ones that aren't this repo's are reported as skipped.
 */
export async function discoverCodexChats(options: { repoRoot?: string; codexDir?: string; files?: string[] } = {}): Promise<DiscoveryResult> {
  const repoRoot = path.resolve(options.repoRoot ?? process.cwd());
  const codexDir = path.resolve(options.codexDir ?? codexHome());
  const roots = repoWorktrees(repoRoot);
  const chats: DiscoveredChat[] = [];
  const skipped: Array<{ id: string; reason: string }> = [];
  const explicit = Boolean(options.files);
  const files = options.files?.map((file) => path.resolve(file)) ?? [...rollouts(path.join(codexDir, "sessions")), ...rollouts(path.join(codexDir, "archived_sessions"))];
  let compressed = 0;
  for (const file of files) {
    const name = path.basename(file).replace(/\.jsonl(\.zst)?$/, "");
    if (file.endsWith(".zst") && !hasZstd()) {
      compressed++;
      continue;
    }
    let head: string;
    try {
      head = await firstLine(file);
    } catch {
      // Unreadable: we can't tell it's ours, so it's not.
      if (explicit) skipped.push({ id: name, reason: "Chat file not found or not readable" });
      continue;
    }
    const folder = codexWorkingFolder([head]);
    if (!folder || !roots.some((root) => isInside(path.resolve(folder), root))) {
      if (explicit) skipped.push({ id: name, reason: "Not started in this repo or one of its worktrees" });
      continue;
    }
    try {
      const sessionId = codexSessionId([head]);
      chats.push({ sessionId, chatHash: chatHash("codex", sessionId), projectId: path.basename(folder), transcriptPath: file });
    } catch (error) {
      skipped.push({ id: name, reason: error instanceof Error ? error.message : "No session id inside the file" });
    }
  }
  if (compressed > 0) skipped.push({ id: `${compressed} .jsonl.zst file(s)`, reason: NEEDS_ZSTD });
  return { source: explicit ? "explicit" : "codex", chats, skipped };
}
