import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";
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
  source: "claude-code" | "conversation-service" | "allowlist" | "explicit" | "codex";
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

/** Claude Code names a chat's folder after the folder it started in, every non-alphanumeric character as "-". */
const claudeCodeFolderName = (folder: string): string => folder.replace(/[^A-Za-z0-9]/g, "-");

function claudeCodeProjectsDir(): string {
  return path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"), "projects");
}

/** Claude Code files chats under ~/.claude/projects/<start folder, every non-alphanumeric character as "-">. */
export function claudeCodeProjectDir(repoRoot: string = process.cwd()): string {
  return path.join(claudeCodeProjectsDir(), claudeCodeFolderName(path.resolve(repoRoot)));
}

/** The repo's own folder plus every git worktree of it, which can live outside the repo folder. */
export function repoWorktrees(repoRoot: string): string[] {
  const roots = new Set([path.resolve(repoRoot)]);
  try {
    const list = execFileSync("git", ["-C", repoRoot, "worktree", "list", "--porcelain"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    for (const line of list.split("\n")) {
      if (line.startsWith("worktree ")) roots.add(path.resolve(line.slice("worktree ".length)));
    }
  } catch {
    // Not a git repo (or no git): the folder alone is the boundary.
  }
  return [...roots];
}

export function isInside(folder: string, root: string): boolean {
  const rel = path.relative(root, folder);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

/** The folder a Claude Code chat started in: the first `cwd` written in its file. Reads only the head. */
function chatStartFolder(file: string): string | undefined {
  const cwdOf = (line: string): string | undefined => {
    try {
      const cwd = (JSON.parse(line) as { cwd?: unknown } | null)?.cwd;
      return typeof cwd === "string" && cwd.length > 0 ? cwd : undefined;
    } catch {
      return undefined;
    }
  };
  const fd = fs.openSync(file, "r");
  const decoder = new StringDecoder("utf8");
  const chunk = Buffer.alloc(64 * 1024);
  let pending = "";
  try {
    for (let n = fs.readSync(fd, chunk); n > 0; n = fs.readSync(fd, chunk)) {
      const lines = (pending + decoder.write(chunk.subarray(0, n))).split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) {
        const cwd = cwdOf(line);
        if (cwd) return cwd;
      }
    }
    return cwdOf(pending + decoder.end());
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Lists this repo's Claude Code chats: those started in the repo, one of its git worktrees, or a
 * folder inside one of them. Claude Code's folder name can't tell `repo/sub` from `repo-sub`, so each
 * chat is kept only when the start folder written at the top of its file is one of those; any other
 * chat is skipped after reading only its first lines, never parsed.
 */
export function discoverClaudeCodeChats(
  options: { repoRoot?: string; projectsDir?: string; conversationIds?: string[]; files?: string[] } = {},
): DiscoveryResult {
  const repoRoot = path.resolve(options.repoRoot ?? process.cwd());
  const projectsDir = path.resolve(options.projectsDir ?? claudeCodeProjectsDir());
  const roots = repoWorktrees(repoRoot);
  const prefixes = roots.map(claudeCodeFolderName);
  const folders = fs.existsSync(projectsDir)
    ? fs
        .readdirSync(projectsDir)
        .filter((name) => prefixes.some((prefix) => name === prefix || name.startsWith(`${prefix}-`)))
        .sort()
        .map((name) => path.join(projectsDir, name))
    : [];
  if (folders.length === 0) {
    throw new Error(
      `No Claude Code chats for this repo in ${projectsDir}. Start Claude Code from the repo root or one of its worktrees.`,
    );
  }
  const listFolder = (folder: string): string[] =>
    fs
      .readdirSync(folder)
      .filter((name) => name.endsWith(".jsonl"))
      .sort()
      .map((name) => path.join(folder, name));
  const requested = [
    ...(options.conversationIds ?? []).map(
      (id) =>
        folders.map((folder) => path.join(folder, `${id}.jsonl`)).find((file) => fs.existsSync(file)) ??
        path.join(folders[0]!, `${id}.jsonl`),
    ),
    ...(options.files ?? []).map((file) => path.resolve(file)),
  ];
  const explicit = requested.length > 0;
  const files = explicit ? requested : folders.flatMap(listFolder);

  const chats: DiscoveredChat[] = [];
  const skipped: Array<{ id: string; reason: string }> = [];
  for (const file of files) {
    const name = path.basename(file, ".jsonl");
    if (!folders.includes(path.dirname(file)) || !file.endsWith(".jsonl")) {
      skipped.push({ id: name, reason: "Not a chat file in this repo's Claude Code folders" });
      continue;
    }
    if (!fs.existsSync(file)) {
      skipped.push({ id: name, reason: "Chat file not found" });
      continue;
    }
    let sessionId: string;
    try {
      // The start folder first, from the file's head, so another repo's chat body is never read.
      const startFolder = chatStartFolder(file);
      if (!startFolder || !roots.some((root) => isInside(path.resolve(startFolder), root))) {
        skipped.push({ id: name, reason: "Not started in this repo or one of its worktrees" });
        continue;
      }
      sessionId = claudeCodeSessionId(fs.readFileSync(file, "utf8").split(/\r?\n/));
    } catch (error) {
      skipped.push({ id: name, reason: error instanceof Error ? error.message : "No session id inside the file" });
      continue;
    }
    chats.push({
      sessionId,
      chatHash: chatHash("claude-code", sessionId),
      projectId: path.basename(path.dirname(file)),
      transcriptPath: file,
    });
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
