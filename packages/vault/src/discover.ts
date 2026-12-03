import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { deriveSessionIdFromPath, hashSessionId } from "./parse.ts";

export type DiscoveredSession = {
  sessionId: string;
  sessionHash: string;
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
  source: "conversation-service" | "allowlist" | "explicit";
  sessions: DiscoveredSession[];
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
  sessions: DiscoveredSession[];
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

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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

function buildRepoMatchRegex(repoRoot: string): RegExp {
  const resolved = path.resolve(repoRoot).replaceAll("\\", "/").replace(/\/+$/, "");
  const sep = "(?:\\\\{1,2}|\\/)";
  const winMatch = resolved.match(/^([A-Za-z]:)(?:\/(.*))?$/);

  let rootPattern: string;
  if (winMatch?.[1]) {
    const drive = escapeRegExp(winMatch[1]);
    const rest = (winMatch[2] ?? "").split("/").filter(Boolean).map(escapeRegExp);
    rootPattern = rest.length > 0 ? `${drive}${sep}${rest.join(sep)}` : drive;
  } else {
    const rest = resolved.split("/").filter(Boolean).map(escapeRegExp);
    rootPattern = `\\/${rest.join(sep)}`;
  }

  const boundary = `(?:$|[/\\\\"'<>|)\\]\\s])`;
  const flags = process.platform === "win32" || /^[A-Za-z]:/.test(resolved) ? "i" : "";
  return new RegExp(`(?:file:\\/\\/\\/)?${rootPattern}${boundary}`, flags);
}

export function verifyTranscriptBelongsToRepo(transcriptPath: string, repoRoot: string): boolean {
  if (!fs.existsSync(transcriptPath)) {
    return false;
  }
  const matcher = buildRepoMatchRegex(repoRoot);
  const raw = fs.readFileSync(transcriptPath, "utf8");
  const lines = raw.split(/\r?\n/);
  for (const line of lines) {
    if (line && matcher.test(line)) {
      return true;
    }
  }
  return false;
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
    throw new Error(`Invalid session allowlist at ${allowlistPath}`);
  }
  return parsed as AllowlistFile;
}

export function writeAllowlist(
  allowlistPath: string,
  projectId: string,
  sessions: DiscoveredSession[],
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
): DiscoveredSession | null {
  if (typeof conv.id !== "string" || conv.id.length === 0) {
    return null;
  }
  const resolvedProjectId =
    typeof conv.metadata?.projectId === "string" && conv.metadata.projectId.length > 0
      ? conv.metadata.projectId
      : projectId;
  return {
    sessionId: conv.id,
    sessionHash: hashSessionId(conv.id),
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

export async function discoverProjectSessions(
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
    const cached = readAllowlist(allowlistPath);
    const cachedById = new Map<string, DiscoveredSession>();
    for (const s of cached?.sessions ?? []) {
      cachedById.set(s.sessionId, s);
    }

    const sessions: DiscoveredSession[] = [];
    const skipped: Array<{ id: string; reason: string }> = [];

    for (const id of explicitIds) {
      const resolved = resolveTranscriptFile(id, appDataDir);
      if (!resolved) {
        skipped.push({ id, reason: "Transcript log file not found" });
        continue;
      }
      const inAllowlist = cachedById.has(id);
      if (!inAllowlist && !verifyTranscriptBelongsToRepo(resolved, repoRoot)) {
        skipped.push({ id, reason: "Transcript does not reference repository root" });
        continue;
      }
      const prev = cachedById.get(id);
      sessions.push({
        ...(prev ?? {
          sessionId: id,
          sessionHash: hashSessionId(id),
          projectId: projectId || cached?.projectId || "explicit",
        }),
        transcriptPath: resolved,
      });
    }

    for (const filePath of explicitFiles) {
      const resolved = path.resolve(filePath);
      const id = deriveSessionIdFromPath(resolved);
      if (!fs.existsSync(resolved)) {
        skipped.push({ id, reason: "Transcript file not found" });
        continue;
      }
      const inAllowlist = cachedById.has(id);
      if (!inAllowlist && !verifyTranscriptBelongsToRepo(resolved, repoRoot)) {
        skipped.push({ id, reason: "Transcript does not reference repository root" });
        continue;
      }
      const prev = cachedById.get(id);
      sessions.push({
        ...(prev ?? {
          sessionId: id,
          sessionHash: hashSessionId(id),
          projectId: projectId || cached?.projectId || "explicit",
        }),
        transcriptPath: resolved,
      });
    }

    return { source: "explicit", sessions, skipped };
  }

  if (lsAddress && csrfToken) {
    if (!projectId) {
      throw new Error(
        "projectId is required for ConversationService discovery (set ANTIGRAVITY_PROJECT_ID or pass --project-id).",
      );
    }

    const fetchImpl = options.fetchFn ?? fetch;
    const sessions: DiscoveredSession[] = [];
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
          skipped.push({ id: convId, reason: "Transcript log file not found" });
          continue;
        }
        const mapped = mapRawConversation(raw, projectId, transcriptPath);
        if (mapped) {
          sessions.push(mapped);
        }
      }

      pageToken =
        typeof data.nextPageToken === "string" && data.nextPageToken.length > 0
          ? data.nextPageToken
          : undefined;
    } while (pageToken);

    writeAllowlist(allowlistPath, projectId, sessions);
    return { source: "conversation-service", sessions, skipped };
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

  const sessions: DiscoveredSession[] = [];
  const skipped: Array<{ id: string; reason: string }> = [];
  for (const s of cached.sessions) {
    const resolved = fs.existsSync(s.transcriptPath)
      ? s.transcriptPath
      : resolveTranscriptFile(s.sessionId, appDataDir);
    if (!resolved) {
      skipped.push({ id: s.sessionId, reason: "Transcript log file not found" });
      continue;
    }
    sessions.push({ ...s, transcriptPath: resolved });
  }

  return { source: "allowlist", sessions, skipped };
}
