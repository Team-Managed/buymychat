import { execFile } from "node:child_process";
import type { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import { callAnthropicMessages, type AnthropicClientOptions } from "./anthropic.ts";
import {
  deleteNode,
  deterministicNodeId,
  getNodeById,
  listEdges,
  listNodes,
  upsertEdge,
  upsertNode,
  withTransaction,
} from "./db.ts";
import type { GraphNode, ParsedSession, Turn } from "./types.ts";

const execFileAsync = promisify(execFile);
const TWO_HOURS_MS = 2 * 60 * 60 * 1000;
const DEFAULT_BRANCHES = new Set(["main", "master", "develop", "development"]);
const PATH_KEY_RE =
  /^(?:file|path|filepath|file_path|target_file|targetfile|absolutepath|absolute_path|targetpath|target_path|notebook_path|filename)$/i;

export type SessionSignals = {
  sessionHash: string;
  sessionNodeId: string;
  title: string;
  branch?: string;
  files: string[];
  startedAt: string;
  endedAt: string;
  synthetic: boolean;
};

export type FeatureCluster = {
  id: string;
  title: string;
  sessionHashes: string[];
  signals: SessionSignals[];
  synthetic: boolean;
};

export type CommitRecord = {
  hash: string;
  committedAt: string;
  subject: string;
  files: string[];
};

export type ClusterOptions = AnthropicClientOptions & {
  repoRoot?: string;
};

function cleanRepoPath(value: string): string | undefined {
  const normalized = value.trim().replace(/\\/g, "/").replace(/^\.\//, "");
  if (
    !normalized ||
    normalized.startsWith("/") ||
    /^[A-Za-z]:/.test(normalized) ||
    /\[REDACTED:/i.test(normalized)
  ) {
    return undefined;
  }
  if (normalized.split("/").includes("..")) return undefined;
  return normalized;
}

function collectPaths(value: unknown, result: Set<string>, key = ""): void {
  if (typeof value === "string") {
    if (PATH_KEY_RE.test(key)) {
      const clean = cleanRepoPath(value);
      if (clean) result.add(clean);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectPaths(item, result, key);
    return;
  }
  if (value && typeof value === "object") {
    for (const [childKey, child] of Object.entries(value)) collectPaths(child, result, childKey);
  }
}

function timestampMs(value: string): number {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function sessionTimes(turns: Turn[], fallback?: string): [string, string] {
  const times = turns.map((turn) => turn.timestamp).filter((time) => timestampMs(time) > 0);
  times.sort((a, b) => timestampMs(a) - timestampMs(b));
  const defaultTime = fallback && timestampMs(fallback) > 0 ? fallback : new Date(0).toISOString();
  return [times[0] ?? defaultTime, times.at(-1) ?? defaultTime];
}

export function collectSessionSignals(sessions: ParsedSession[]): SessionSignals[] {
  return sessions.map(({ meta, turns }) => {
    const files = new Set<string>();
    let branch: string | undefined;
    for (const turn of turns) {
      if (!branch && turn.gitBranch?.trim()) branch = turn.gitBranch.trim();
      if (turn.toolInput !== undefined) collectPaths(turn.toolInput, files);
    }
    const [startedAt, endedAt] = sessionTimes(turns, meta.createTime);
    return {
      sessionHash: meta.sessionHash,
      sessionNodeId: deterministicNodeId("session", meta.sessionHash, meta.sessionHash),
      title: (meta.title || meta.summary || "").trim(),
      ...(branch ? { branch } : {}),
      files: [...files].sort(),
      startedAt,
      endedAt,
      synthetic: meta.synthetic,
    };
  });
}

function titleSimilarity(a: string, b: string): number {
  const tokenize = (s: string) => new Set(s.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []);
  const left = tokenize(a);
  const right = tokenize(b);
  if (left.size === 0 || right.size === 0) return 0;
  let shared = 0;
  for (const token of left) if (right.has(token)) shared++;
  return shared / (left.size + right.size - shared);
}

function sharedFiles(a: SessionSignals, b: SessionSignals): number {
  const right = new Set(b.files);
  return a.files.filter((file) => right.has(file)).length;
}

function gapMs(a: SessionSignals, b: SessionSignals): number {
  const aStart = timestampMs(a.startedAt);
  const aEnd = timestampMs(a.endedAt);
  const bStart = timestampMs(b.startedAt);
  const bEnd = timestampMs(b.endedAt);
  if (aStart === 0 || bStart === 0) return Number.POSITIVE_INFINITY;
  return Math.max(0, Math.max(aStart, bStart) - Math.min(aEnd, bEnd));
}

function shouldJoin(a: SessionSignals, b: SessionSignals): boolean {
  if (a.synthetic !== b.synthetic) return false;
  const sameBranch = Boolean(a.branch && b.branch && a.branch === b.branch);
  const ordinaryBranch = sameBranch && DEFAULT_BRANCHES.has(a.branch!.toLowerCase());
  const files = sharedFiles(a, b);
  const similarity = titleSimilarity(a.title, b.title);
  const nearby = gapMs(a, b) <= TWO_HOURS_MS;
  // A shared default branch is common to unrelated work, so it needs another signal.
  if (sameBranch && !ordinaryBranch) return true;
  if (files > 0 && (similarity >= 0.2 || nearby || ordinaryBranch)) return true;
  if (similarity >= 0.45 && (nearby || ordinaryBranch)) return true;
  return false;
}

function sortSignalsChronologically(group: SessionSignals[]): SessionSignals[] {
  return [...group].sort(
    (a, b) =>
      timestampMs(a.startedAt) - timestampMs(b.startedAt) ||
      a.sessionHash.localeCompare(b.sessionHash),
  );
}

export function clusterSessionSignals(signals: SessionSignals[]): SessionSignals[][] {
  const parents = signals.map((_, index) => index);
  const find = (index: number): number => {
    if (parents[index] !== index) parents[index] = find(parents[index]!);
    return parents[index]!;
  };
  const union = (a: number, b: number): void => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) parents[rootB] = rootA;
  };
  for (let i = 0; i < signals.length; i++) {
    for (let j = i + 1; j < signals.length; j++) {
      if (shouldJoin(signals[i]!, signals[j]!)) union(i, j);
    }
  }
  const groups = new Map<number, SessionSignals[]>();
  signals.forEach((signal, index) => {
    const root = find(index);
    const group = groups.get(root) ?? [];
    group.push(signal);
    groups.set(root, group);
  });
  return [...groups.values()].map(sortSignalsChronologically);
}

async function nameCluster(signals: SessionSignals[], options: ClusterOptions): Promise<string> {
  const labels = [...new Set(signals.map((signal) => signal.title).filter(Boolean))].slice(0, 12);
  const files = [...new Set(signals.flatMap((signal) => signal.files))].slice(0, 20);
  const response = await callAnthropicMessages(
    {
      system:
        "Name one software feature from redacted coding session titles and repository-relative file paths. Return only a concise feature name of 2 to 8 words. Do not invent details.",
      messages: [{ role: "user", content: JSON.stringify({ sessionTitles: labels, files }) }],
      maxTokens: 80,
    },
    options,
  );
  const candidate = response.text?.trim().replace(/^['"`]+|['"`]+$/g, "").replace(/\s+/g, " ");
  return candidate && candidate.length <= 100
    ? candidate
    : labels[0] || `Feature ${signals[0]?.sessionHash.slice(0, 8)}`;
}

function syncContinuationEdges(db: DatabaseSync, orderedGroup: SessionSignals[]): void {
  const groupIds = new Set(orderedGroup.map((signal) => signal.sessionNodeId));
  for (const id of groupIds) {
    const existing = listEdges(db, { type: "CONTINUES" }).filter(
      (edge) => edge.src === id || edge.dst === id,
    );
    for (const edge of existing) {
      db.prepare("DELETE FROM edges WHERE src = ? AND dst = ? AND type = 'CONTINUES'").run(
        edge.src,
        edge.dst,
      );
    }
  }
  for (let index = 1; index < orderedGroup.length; index++) {
    upsertEdge(db, {
      src: orderedGroup[index]!.sessionNodeId,
      dst: orderedGroup[index - 1]!.sessionNodeId,
      type: "CONTINUES",
    });
  }
}

export async function clusterSessions(
  db: DatabaseSync,
  sessions: ParsedSession[],
  options: ClusterOptions = {},
): Promise<FeatureCluster[]> {
  if (sessions.length === 0) return [];

  const groups = clusterSessionSignals(collectSessionSignals(sessions));
  const clusters: FeatureCluster[] = [];

  for (const group of groups) {
    const title = await nameCluster(group, options);
    const id = deterministicNodeId(
      "feature",
      title,
      group.map((s) => s.sessionHash).sort().join("\0"),
    );

    const existingFeatureIds = new Set(
      listEdges(db, { type: "BUILT_IN" })
        .filter((edge) => group.some((s) => s.sessionNodeId === edge.src))
        .map((edge) => edge.dst),
    );

    withTransaction(db, () => {
      const feature = upsertNode(db, {
        id,
        type: "feature",
        title,
        status: "proposed",
        synthetic: group.some((s) => s.synthetic),
        data: { sessionHashes: group.map((s) => s.sessionHash), signals: group },
      });

      for (const signal of group) {
        upsertNode(db, {
          id: signal.sessionNodeId,
          type: "session",
          title: signal.title || `Session ${signal.sessionHash}`,
          synthetic: signal.synthetic,
          createdAt: signal.startedAt,
          data: { sessionHash: signal.sessionHash, branch: signal.branch, files: signal.files },
        });
        upsertEdge(db, { src: signal.sessionNodeId, dst: feature.id, type: "BUILT_IN" });
      }

      for (const previous of existingFeatureIds) {
        if (previous !== feature.id) {
          for (const signal of group) {
            db.prepare("DELETE FROM edges WHERE src = ? AND dst = ? AND type = 'BUILT_IN'").run(
              signal.sessionNodeId,
              previous,
            );
          }
        }
      }

      syncContinuationEdges(db, group);
    });

    clusters.push({
      id,
      title,
      sessionHashes: group.map((s) => s.sessionHash),
      signals: group,
      synthetic: group.some((s) => s.synthetic),
    });
  }
  return clusters;
}

export async function readGitCommits(repoRoot: string): Promise<CommitRecord[]> {
  const { stdout } = await execFileAsync("git", ["log", "--name-only", "--format=%H%x09%aI%x09%s"], {
    cwd: repoRoot,
    maxBuffer: 20 * 1024 * 1024,
  });
  const commits: CommitRecord[] = [];
  let current: CommitRecord | undefined;
  const flush = (): void => {
    if (current) commits.push(current);
    current = undefined;
  };
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const fields = line.split("\t");
    if (fields.length >= 3 && /^[a-f0-9]{40}$/i.test(fields[0]!)) {
      flush();
      current = {
        hash: fields[0]!,
        committedAt: fields[1]!,
        subject: fields.slice(2).join("\t"),
        files: [],
      };
    } else if (current) {
      const file = cleanRepoPath(line);
      if (file) current.files.push(file);
    }
  }
  flush();
  return commits;
}

function parseStoredSignal(raw: unknown): SessionSignals | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;
  if (typeof rec.sessionHash !== "string" || typeof rec.sessionNodeId !== "string") {
    return undefined;
  }
  const files = Array.isArray(rec.files)
    ? rec.files.filter((f): f is string => typeof f === "string")
    : [];
  return {
    sessionHash: rec.sessionHash,
    sessionNodeId: rec.sessionNodeId,
    title: typeof rec.title === "string" ? rec.title : "",
    ...(typeof rec.branch === "string" && rec.branch ? { branch: rec.branch } : {}),
    files,
    startedAt: typeof rec.startedAt === "string" ? rec.startedAt : new Date(0).toISOString(),
    endedAt: typeof rec.endedAt === "string" ? rec.endedAt : new Date(0).toISOString(),
    synthetic: Boolean(rec.synthetic),
  };
}

function loadFeatureSignals(db: DatabaseSync, feature: GraphNode): SessionSignals[] {
  const byNodeId = new Map<string, SessionSignals>();
  if (Array.isArray(feature.data.signals)) {
    for (const entry of feature.data.signals) {
      const parsed = parseStoredSignal(entry);
      if (parsed) byNodeId.set(parsed.sessionNodeId, parsed);
    }
  }

  for (const edge of listEdges(db, { dst: feature.id, type: "BUILT_IN" })) {
    if (byNodeId.has(edge.src)) continue;
    const sessionNode = getNodeById(db, edge.src);
    if (!sessionNode || sessionNode.type !== "session") continue;

    const sessionHash =
      typeof sessionNode.data.sessionHash === "string" ? sessionNode.data.sessionHash : sessionNode.id;
    const storedFiles = Array.isArray(sessionNode.data.files)
      ? sessionNode.data.files.filter((f): f is string => typeof f === "string")
      : [];
    const touchedFiles = listEdges(db, { src: sessionNode.id, type: "TOUCHES" })
      .map((touchEdge) => getNodeById(db, touchEdge.dst))
      .filter((node): node is GraphNode => Boolean(node && node.type === "file"))
      .map((fileNode) => fileNode.title);

    byNodeId.set(sessionNode.id, {
      sessionHash,
      sessionNodeId: sessionNode.id,
      title: sessionNode.title,
      ...(typeof sessionNode.data.branch === "string" && sessionNode.data.branch
        ? { branch: sessionNode.data.branch }
        : typeof sessionNode.data.gitBranch === "string" && sessionNode.data.gitBranch
          ? { branch: sessionNode.data.gitBranch }
          : {}),
      files: [...new Set([...storedFiles, ...touchedFiles])].sort(),
      startedAt: sessionNode.createdAt,
      endedAt: sessionNode.createdAt,
      synthetic: sessionNode.synthetic,
    });
  }

  return sortSignalsChronologically([...byNodeId.values()]);
}

function scoreCommitAgainstSignals(commit: CommitRecord, signals: SessionSignals[]): number {
  const commitTime = timestampMs(commit.committedAt);
  const files = new Set(commit.files);
  const overlap = signals.reduce(
    (count, signal) => count + signal.files.filter((file) => files.has(file)).length,
    0,
  );
  let nearestGap = Number.POSITIVE_INFINITY;
  for (const signal of signals) {
    const start = timestampMs(signal.startedAt);
    const end = Math.max(start, timestampMs(signal.endedAt));
    if (start === 0) continue;
    const distance = commitTime >= start && commitTime <= end
      ? 0
      : Math.min(Math.abs(commitTime - start), Math.abs(commitTime - end));
    if (distance < nearestGap) nearestGap = distance;
  }
  const inWindow = Number.isFinite(nearestGap) && nearestGap <= 24 * TWO_HOURS_MS;
  return overlap * 3 + (inWindow ? 1 : 0);
}

export function matchCommitsToFeatures(db: DatabaseSync, commits: CommitRecord[]): number {
  const features = listNodes(db, { type: "feature" });
  const signalsByFeature = new Map(
    features.map((feature) => [feature.id, loadFeatureSignals(db, feature)]),
  );
  let matched = 0;

  withTransaction(db, () => {
    for (const commit of commits) {
      const commitId = deterministicNodeId("commit", commit.hash, commit.hash);
      const commitNode = upsertNode(db, {
        id: commitId,
        type: "commit",
        title: commit.subject || commit.hash.slice(0, 12),
        createdAt: commit.committedAt,
        data: { hash: commit.hash, committedAt: commit.committedAt, files: commit.files },
      });

      let best: { feature: GraphNode; score: number } | undefined;
      for (const feature of features) {
        const signals = signalsByFeature.get(feature.id) ?? [];
        const score = scoreCommitAgainstSignals(commit, signals);
        if (score >= 3 && (!best || score > best.score)) best = { feature, score };
      }

      if (best) {
        upsertEdge(db, { src: best.feature.id, dst: commitNode.id, type: "SHIPPED_AS" });
        matched++;
      }
    }
  });

  return matched;
}

export function mergeFeatures(db: DatabaseSync, featureIds: [string, string]): GraphNode {
  const [leftId, rightId] = featureIds;
  if (leftId === rightId) {
    throw new Error("Cannot merge a feature with itself.");
  }
  const left = getNodeById(db, leftId);
  const right = getNodeById(db, rightId);
  if (!left || left.type !== "feature" || !right || right.type !== "feature") {
    throw new Error("Both feature IDs must refer to existing feature nodes.");
  }

  const combinedBySession = new Map<string, SessionSignals>();
  for (const signal of [...loadFeatureSignals(db, left), ...loadFeatureSignals(db, right)]) {
    combinedBySession.set(signal.sessionNodeId, signal);
  }
  const mergedSignals = sortSignalsChronologically([...combinedBySession.values()]);
  const sessionHashes = mergedSignals.map((signal) => signal.sessionHash);

  const title = `${left.title} / ${right.title}`;
  const id = deterministicNodeId("feature", title, [...sessionHashes].sort().join("\0"));

  return withTransaction(db, () => {
    const merged = upsertNode(db, {
      id,
      type: "feature",
      title,
      body: [left.body, right.body].filter(Boolean).join("\n\n"),
      synthetic: mergedSignals.some((signal) => signal.synthetic) || left.synthetic || right.synthetic,
      data: { mergedFrom: [leftId, rightId], sessionHashes, signals: mergedSignals },
    });

    for (const signal of mergedSignals) {
      upsertEdge(db, { src: signal.sessionNodeId, dst: merged.id, type: "BUILT_IN" });
    }
    syncContinuationEdges(db, mergedSignals);

    for (const sourceFeatureId of [leftId, rightId]) {
      if (sourceFeatureId === merged.id) continue;
      for (const edge of listEdges(db, { src: sourceFeatureId, type: "SHIPPED_AS" })) {
        upsertEdge(db, { src: merged.id, dst: edge.dst, type: "SHIPPED_AS" });
      }
      for (const edge of listEdges(db, { dst: sourceFeatureId, type: "DECIDED_FOR" })) {
        upsertEdge(db, { src: edge.src, dst: merged.id, type: "DECIDED_FOR" });
      }
      deleteNode(db, sourceFeatureId);
    }

    return merged;
  });
}

export function splitFeature(db: DatabaseSync, featureId: string, sessionSelectors: string[]): GraphNode {
  const feature = getNodeById(db, featureId);
  if (!feature || feature.type !== "feature") throw new Error(`Feature not found: ${featureId}`);

  const signals = loadFeatureSignals(db, feature);
  const selectors = new Set(sessionSelectors);
  const movedSignals = signals.filter(
    (signal) => selectors.has(signal.sessionHash) || selectors.has(signal.sessionNodeId),
  );
  const remainingSignals = signals.filter(
    (signal) => !selectors.has(signal.sessionHash) && !selectors.has(signal.sessionNodeId),
  );

  if (movedSignals.length === 0 || remainingSignals.length === 0) {
    throw new Error("Split must select at least one, but not all, sessions in the feature.");
  }

  const title = `${feature.title} (split)`;
  const nextId = deterministicNodeId(
    "feature",
    title,
    movedSignals.map((s) => s.sessionHash).sort().join("\0"),
  );

  return withTransaction(db, () => {
    const next = upsertNode(db, {
      id: nextId,
      type: "feature",
      title,
      synthetic: movedSignals.some((signal) => signal.synthetic),
      data: { sessionHashes: movedSignals.map((signal) => signal.sessionHash), signals: movedSignals },
    });

    for (const signal of movedSignals) {
      upsertEdge(db, { src: signal.sessionNodeId, dst: next.id, type: "BUILT_IN" });
      db.prepare("DELETE FROM edges WHERE src = ? AND dst = ? AND type = 'BUILT_IN'").run(
        signal.sessionNodeId,
        featureId,
      );
    }

    syncContinuationEdges(db, remainingSignals);
    syncContinuationEdges(db, movedSignals);

    for (const edge of listEdges(db, { src: featureId, type: "SHIPPED_AS" })) {
      const commit = getNodeById(db, edge.dst);
      const commitFiles = Array.isArray(commit?.data.files)
        ? commit.data.files.filter((f): f is string => typeof f === "string")
        : [];
      const movedOverlap = movedSignals.reduce(
        (count, signal) => count + signal.files.filter((file) => commitFiles.includes(file)).length,
        0,
      );
      const remainingOverlap = remainingSignals.reduce(
        (count, signal) => count + signal.files.filter((file) => commitFiles.includes(file)).length,
        0,
      );
      if (movedOverlap > 0) {
        upsertEdge(db, { src: next.id, dst: edge.dst, type: "SHIPPED_AS" });
      }
      if (movedOverlap > 0 && remainingOverlap === 0) {
        db.prepare("DELETE FROM edges WHERE src = ? AND dst = ? AND type = 'SHIPPED_AS'").run(
          featureId,
          edge.dst,
        );
      }
    }

    db.prepare("UPDATE nodes SET synthetic = ?, data = ? WHERE id = ?").run(
      remainingSignals.some((signal) => signal.synthetic) ? 1 : 0,
      JSON.stringify({
        ...feature.data,
        sessionHashes: remainingSignals.map((s) => s.sessionHash),
        signals: remainingSignals,
      }),
      featureId,
    );

    return next;
  });
}
