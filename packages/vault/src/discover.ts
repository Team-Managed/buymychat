import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chatHash, claudeCodeSessionId } from "./parse.ts";

export type DiscoveredChat = {
  sessionId: string;
  chatHash: string;
  projectId: string;
  title?: string;
  summary?: string;
  createTime?: string;
  updateTime?: string;
  parentConversationId?: string;
  rootConversationId?: string;
  transcriptPath: string;
};

export type DiscoveryResult = {
  source: "claude-code" | "conversation-service" | "allowlist" | "explicit";
  chats: DiscoveredChat[];
  skipped: Array<{ id: string; reason: string }>;
};

export type DiscoverOptions = {
  repoRoot?: string;
  projectId?: string;
  lsAddress?: string;
  csrfToken?: string;
  appDataDir?: string;
  allowlistPath?: string;
  conversationIds?: string[];
  files?: string[];
  fetchFn?: typeof fetch;
};

type AllowlistFile = {
  projectId: string;
  updatedAt: string;
  // The allowlist file keeps its on-disk key.
  sessions: DiscoveredChat[];
};

type RawConversation = {
  id?: unknown;
  metadata?: {
    createTime?: unknown;
    projectId?: unknown;
    parentConversationId?: unknown;
    rootConversationId?: unknown;
  };
  annotations?: {
    title?: unknown;
  };
  state?: {
    summary?: unknown;
    updateTime?: unknown;
  };
};

/** Claude Code files chats under ~/.claude/projects/<repo path, every non-alphanumeric character as "-">. */
export function claudeCodeProjectDir(repoRoot: string = process.cwd()): string {
  const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
  return path.join(configDir, "projects", path.resolve(repoRoot).replace(/[^A-Za-z0-9]/g, "-"));
}

/**
 * Lists this repo's Claude Code chats. Claude Code keeps one folder per repo, so that folder is the
 * project boundary: explicit ids or files outside it are skipped, never read.
 */
export function discoverClaudeCodeChats(
  options: { repoRoot?: string; projectDir?: string; conversationIds?: string[]; files?: string[] } = {},
): DiscoveryResult {
  const projectDir = path.resolve(options.projectDir ?? claudeCodeProjectDir(options.repoRoot));
  if (!fs.existsSync(projectDir)) {
    throw new Error(
      `No Claude Code chats for this repo at ${projectDir}. Start Claude Code from the repo root.`,
    );
  }
  const requested = [
    ...(options.conversationIds ?? []).map((id) => path.join(projectDir, `${id}.jsonl`)),
    ...(options.files ?? []).map((file) => path.resolve(file)),
  ];
  const explicit = requested.length > 0;
  const files = explicit
    ? requested
    : fs
        .readdirSync(projectDir)
        .filter((name) => name.endsWith(".jsonl"))
        .sort()
        .map((name) => path.join(projectDir, name));

  const chats: DiscoveredChat[] = [];
  const skipped: Array<{ id: string; reason: string }> = [];
  for (const file of files) {
    const name = path.basename(file, ".jsonl");
    if (path.dirname(file) !== projectDir || !file.endsWith(".jsonl")) {
      skipped.push({ id: name, reason: "Not a chat file in this repo's Claude Code folder" });
    } else if (!fs.existsSync(file)) {
      skipped.push({ id: name, reason: "Chat file not found" });
    } else {
      let sessionId: string;
      try {
        sessionId = claudeCodeSessionId(fs.readFileSync(file, "utf8").split(/\r?\n/));
      } catch (error) {
        skipped.push({ id: name, reason: error instanceof Error ? error.message : "No session id inside the file" });
        continue;
      }
      chats.push({
        sessionId,
        chatHash: chatHash("claude-code", sessionId),
        projectId: path.basename(projectDir),
        transcriptPath: file,
      });
    }
  }
  return { source: explicit ? "explicit" : "claude-code", chats, skipped };
}

export function defaultAppDataDir(): string {
  return process.env.ANTIGRAVITY_APP_DATA_DIR || path.join(os.homedir(), ".gemini", "antigravity");
}

export function defaultAllowlistPath(repoRoot: string = process.cwd()): string {
  return path.join(path.resolve(repoRoot), "data", "sessions.json");
}

export function resolveTranscriptFile(
  conversationId: string,
  appDataDir: string = defaultAppDataDir(),
): string | null {
  const logsDir = path.join(appDataDir, "brain", conversationId, ".system_generated", "logs");
  const fullPath = path.join(logsDir, "transcript_full.jsonl");
  if (fs.existsSync(fullPath)) {
    return fullPath;
  }
  const compactPath = path.join(logsDir, "transcript.jsonl");
  if (fs.existsSync(compactPath)) {
    return compactPath;
  }
  return null;
}

export function readAllowlist(allowlistPath: string): AllowlistFile | null {
  if (!fs.existsSync(allowlistPath)) {
    return null;
  }
  const parsed: unknown = JSON.parse(fs.readFileSync(allowlistPath, "utf8"));
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    typeof (parsed as { projectId?: unknown }).projectId !== "string" ||
    !Array.isArray((parsed as { sessions?: unknown }).sessions)
  ) {
    throw new Error(`Invalid chat allowlist at ${allowlistPath}`);
  }
  return parsed as AllowlistFile;
}

export function writeAllowlist(
  allowlistPath: string,
  projectId: string,
  sessions: DiscoveredChat[],
): void {
  fs.mkdirSync(path.dirname(allowlistPath), { recursive: true });
  const payload: AllowlistFile = {
    projectId,
    updatedAt: new Date().toISOString(),
    sessions,
  };
  fs.writeFileSync(allowlistPath, JSON.stringify(payload, null, 2) + "\n", "utf8");
}

function mapRawConversation(
  conv: RawConversation,
  projectId: string,
  transcriptPath: string,
): DiscoveredChat | null {
  if (typeof conv.id !== "string" || conv.id.length === 0) {
    return null;
  }
  const resolvedProjectId =
    typeof conv.metadata?.projectId === "string" && conv.metadata.projectId.length > 0
      ? conv.metadata.projectId
      : projectId;
  return {
    sessionId: conv.id,
    chatHash: chatHash("local-agent", conv.id),
    projectId: resolvedProjectId,
    ...(typeof conv.annotations?.title === "string" && conv.annotations.title.length > 0
      ? { title: conv.annotations.title }
      : {}),
    ...(typeof conv.state?.summary === "string" && conv.state.summary.length > 0
      ? { summary: conv.state.summary }
      : {}),
    ...(typeof conv.metadata?.createTime === "string" ? { createTime: conv.metadata.createTime } : {}),
    ...(typeof conv.state?.updateTime === "string" ? { updateTime: conv.state.updateTime } : {}),
    ...(typeof conv.metadata?.parentConversationId === "string" &&
    conv.metadata.parentConversationId.length > 0
      ? { parentConversationId: conv.metadata.parentConversationId }
      : {}),
    ...(typeof conv.metadata?.rootConversationId === "string" &&
    conv.metadata.rootConversationId.length > 0
      ? { rootConversationId: conv.metadata.rootConversationId }
      : {}),
    transcriptPath,
  };
}

export async function discoverAntigravityChats(
  options: DiscoverOptions = {},
): Promise<DiscoveryResult> {
  const repoRoot = path.resolve(options.repoRoot ?? process.cwd());
  const appDataDir = options.appDataDir ?? defaultAppDataDir();
  const allowlistPath = options.allowlistPath ?? defaultAllowlistPath(repoRoot);
  const projectId =
    options.projectId ??
    process.env.ANTIGRAVITY_PROJECT_ID ??
    process.env.BUYMYCHAT_ANTIGRAVITY_PROJECT_ID ??
    "";
  const lsAddress = options.lsAddress ?? process.env.ANTIGRAVITY_LS_ADDRESS ?? "";
  const csrfToken = options.csrfToken ?? process.env.ANTIGRAVITY_CSRF_TOKEN ?? "";

  const explicitFiles = options.files ?? [];
  const explicitIds = options.conversationIds ?? [];
  if (explicitFiles.length > 0 || explicitIds.length > 0) {
    // Only chats in the projectId-filtered allowlist count as this project's, so a chat from
    // another project that happens to mention this repo is never parsed.
    const cached = readAllowlist(allowlistPath);
    if (cached && projectId && cached.projectId !== projectId) {
      throw new Error(
        `Allowlist projectId (${cached.projectId}) does not match requested projectId (${projectId}).`,
      );
    }
    const cachedById = new Map<string, DiscoveredChat>();
    for (const s of cached?.sessions ?? []) {
      cachedById.set(s.sessionId, s);
    }
    const notListed = `Not in this project's chat allowlist (${allowlistPath}); run discovery with ConversationService first`;

    const chats: DiscoveredChat[] = [];
    const skipped: Array<{ id: string; reason: string }> = [];
    const requested = [
      ...explicitIds.map((id) => ({ id, file: resolveTranscriptFile(id, appDataDir) })),
      ...explicitFiles.map((filePath) => {
        const file = path.resolve(filePath);
        // The path only finds the allowlist entry; the chat's id is the ConversationService id stored there.
        const id =
          /\/brain\/([^/]+)\/\.system_generated\/logs\/[^/]+$/.exec(file.replaceAll("\\", "/"))?.[1] ??
          path.basename(file, path.extname(file));
        return { id, file: fs.existsSync(file) ? file : null };
      }),
    ];

    for (const { id, file } of requested) {
      const prev = cachedById.get(id);
      if (!prev) {
        skipped.push({ id, reason: notListed });
      } else if (!file) {
        skipped.push({ id, reason: "Chat log file not found" });
      } else {
        // Recomputed, so an allowlist written before BMC-49 gets the new chat id.
        chats.push({ ...prev, chatHash: chatHash("local-agent", prev.sessionId), transcriptPath: file });
      }
    }

    return { source: "explicit", chats, skipped };
  }

  if (lsAddress && csrfToken) {
    if (!projectId) {
      throw new Error(
        "projectId is required for ConversationService discovery (set ANTIGRAVITY_PROJECT_ID or pass --project-id).",
      );
    }

    const fetchImpl = options.fetchFn ?? fetch;
    const chats: DiscoveredChat[] = [];
    const skipped: Array<{ id: string; reason: string }> = [];
    let pageToken: string | undefined;

    do {
      const response = await fetchImpl(
        `http://${lsAddress}/product.v1.ConversationService/ListConversations`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Connect-Protocol-Version": "1",
            "x-antigravity-csrf-token": csrfToken,
          },
          body: JSON.stringify({
            projectId,
            pageSize: 100,
            includeArchived: false,
            ...(pageToken ? { pageToken } : {}),
          }),
        },
      );

      if (!response.ok) {
        throw new Error(`ConversationService/ListConversations failed with HTTP ${response.status}`);
      }

      const data = (await response.json()) as {
        conversations?: RawConversation[];
        nextPageToken?: string;
      };

      for (const raw of data.conversations ?? []) {
        const convId = typeof raw.id === "string" ? raw.id : "unknown";
        if (typeof raw.metadata?.projectId === "string" && raw.metadata.projectId !== projectId) {
          skipped.push({ id: convId, reason: "Conversation belongs to a different projectId" });
          continue;
        }
        const transcriptPath = resolveTranscriptFile(convId, appDataDir);
        if (!transcriptPath) {
          skipped.push({ id: convId, reason: "Chat log file not found" });
          continue;
        }
        const mapped = mapRawConversation(raw, projectId, transcriptPath);
        if (mapped) {
          chats.push(mapped);
        }
      }

      pageToken =
        typeof data.nextPageToken === "string" && data.nextPageToken.length > 0
          ? data.nextPageToken
          : undefined;
    } while (pageToken);

    writeAllowlist(allowlistPath, projectId, chats);
    return { source: "conversation-service", chats, skipped };
  }

  const cached = readAllowlist(allowlistPath);
  if (!cached) {
    throw new Error(
      `No ConversationService environment and no allowlist found at ${allowlistPath}. Run inside the local agent environment, set ANTIGRAVITY_PROJECT_ID, or pass --conversation / --file.`,
    );
  }
  if (projectId && cached.projectId !== projectId) {
    throw new Error(
      `Allowlist projectId (${cached.projectId}) does not match requested projectId (${projectId}).`,
    );
  }

  const chats: DiscoveredChat[] = [];
  const skipped: Array<{ id: string; reason: string }> = [];
  for (const s of cached.sessions) {
    const resolved = fs.existsSync(s.transcriptPath)
      ? s.transcriptPath
      : resolveTranscriptFile(s.sessionId, appDataDir);
    if (!resolved) {
      skipped.push({ id: s.sessionId, reason: "Chat log file not found" });
      continue;
    }
    chats.push({ ...s, chatHash: chatHash("local-agent", s.sessionId), transcriptPath: resolved });
  }

  return { source: "allowlist", chats, skipped };
}
