import { discoverCodexChats, firstLine } from "./codex.ts";
import { discoverAntigravityChats, discoverClaudeCodeChats, type DiscoveredChat, type DiscoverOptions, type DiscoveryResult } from "./discover.ts";
import { detectSource } from "./parse-core.ts";
import type { SourceId } from "./sources-core.ts";
import type { ChatMetadata } from "./types.ts";

// Finding this repo's chats from every coding agent at once (BMC-78), Node-only. The CLI and the MCP import call this.

export type SourcedChat = DiscoveredChat & { source: ChatMetadata["source"] };
export type SourcedDiscovery = Omit<DiscoveryResult, "source" | "chats"> & { source: DiscoveryResult["source"] | "detect"; chats: SourcedChat[] };

const META_SOURCE: Record<SourceId, ChatMetadata["source"]> = { "claude-code": "claude-code", codex: "codex", antigravity: "local-agent" };

const tag = (result: DiscoveryResult, source: SourceId): SourcedDiscovery => ({
  ...result,
  chats: result.chats.map((chat) => ({ ...chat, source: META_SOURCE[source] })),
});

const isCodexFile = async (file: string) => file.endsWith(".zst") || detectSource(await firstLine(file).catch(() => "")) === "codex";

/**
 * This repo's chats from one agent, or without `source`, from Claude Code and Codex together, each file's agent
 * read from the file. Antigravity needs its language server or an allow list, so it's searched only when named.
 */
export async function discoverChats(options: DiscoverOptions & { source?: SourceId; codexDir?: string } = {}): Promise<SourcedDiscovery> {
  const { source, codexDir, ...rest } = options;
  if (source === "antigravity") return tag(await discoverAntigravityChats(rest), "antigravity");
  const claudeCode = { ...(rest.repoRoot ? { repoRoot: rest.repoRoot } : {}), ...(rest.conversationIds ? { conversationIds: rest.conversationIds } : {}) };
  const codex = { ...(rest.repoRoot ? { repoRoot: rest.repoRoot } : {}), ...(codexDir ? { codexDir } : {}) };
  if (source === "codex") return tag(await discoverCodexChats({ ...codex, ...(rest.files ? { files: rest.files } : {}) }), "codex");
  if (source === "claude-code") return tag(discoverClaudeCodeChats({ ...claudeCode, ...(rest.files ? { files: rest.files } : {}) }), "claude-code");

  const files = rest.files ?? [];
  const codexFiles: string[] = [];
  for (const file of files) if (await isCodexFile(file)) codexFiles.push(file);
  const claudeFiles = files.filter((file) => !codexFiles.includes(file));
  const explicit = files.length > 0 || Boolean(rest.conversationIds?.length);
  const fromCodex = !explicit || codexFiles.length > 0 ? tag(await discoverCodexChats({ ...codex, ...(explicit ? { files: codexFiles } : {}) }), "codex") : null;
  let fromClaudeCode: SourcedDiscovery | null = null;
  if (!explicit || claudeFiles.length > 0 || rest.conversationIds?.length) {
    try {
      fromClaudeCode = tag(discoverClaudeCodeChats({ ...claudeCode, ...(claudeFiles.length ? { files: claudeFiles } : {}) }), "claude-code");
    } catch (error) {
      // No Claude Code folder for this repo is fine when Codex has its chats, unless the user named Claude Code files.
      if (explicit || !fromCodex?.chats.length) throw error;
    }
  }
  return {
    source: explicit ? "explicit" : "detect",
    chats: [...(fromClaudeCode?.chats ?? []), ...(fromCodex?.chats ?? [])],
    skipped: [...(fromClaudeCode?.skipped ?? []), ...(fromCodex?.skipped ?? [])],
  };
}
