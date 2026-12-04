import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseEnv } from "node:util";
import { DEFAULT_GRAPH_DB_REL, openGraphDb } from "./db.ts";
import { discoverProjectSessions, type DiscoveredSession } from "./discover.ts";
import { ingestSessionToDb } from "./extract.ts";
import { clusterSessions, matchCommitsToFeatures, mergeFeatures, readGitCommits, splitFeature } from "./cluster.ts";
import {
  exportFeaturePack,
  exportFeaturePackWithSummary,
  measurePackTokens,
  slugifyPackName,
} from "./pack.ts";
import { parseSessionWithMeta } from "./parse.ts";
import {
  loadManualRedactions,
  redactWithPii,
  scanForLeaks,
} from "./redact.ts";
import type {
  GraphNode,
  ManualRedactionRule,
  NodeType,
  ParsedSession,
  RedactionKind,
  RedactionResult,
  RedactionSpan,
  SessionMetadata,
  Turn,
} from "./types.ts";

type CliCommand = "ingest" | "ingest-parse" | "cluster" | "feature" | "pack";

export type CliRuntimeOptions = {
  fetchFn?: typeof fetch;
};

type CliOptions = {
  command: CliCommand;
  repoRoot: string;
  dbPath: string;
  projectId?: string;
  featureId?: string;
  listing?: string;
  parent?: string;
  summarize: boolean;
  conversationIds: string[];
  files: string[];
  outPath?: string;
  outDir?: string;
  limit?: number;
  apiUrl?: string;
  featureAction?: "merge" | "split";
  featureArgs: string[];
};

type ProcessedSessionReport = {
  meta: SessionMetadata;
  turnCount: number;
  spanCounts: Partial<Record<RedactionKind, number>>;
  leakFindings: string[];
  turns: Turn[];
  spans: RedactionSpan[];
};

function parseCliArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    command: "ingest",
    repoRoot: process.cwd(),
    dbPath: DEFAULT_GRAPH_DB_REL,
    summarize: false,
    conversationIds: [],
    files: [],
    featureArgs: [],
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "feature" && i + 1 < argv.length) {
      opts.command = "feature";
      const next = argv[i + 1];
      if (next === "merge" || next === "split") {
        opts.featureAction = next;
        i++;
      }
    } else if (arg === "pack") {
      opts.command = "pack";
      const next = argv[i + 1];
      if (next && !next.startsWith("-") && !opts.featureId) {
        opts.featureId = next;
        i++;
      }
    } else if (arg === "ingest" || arg === "ingest-parse" || arg === "cluster") {
      opts.command = arg;
    } else if (arg === "--repo" && argv[i + 1]) {
      opts.repoRoot = path.resolve(argv[++i]!);
    } else if (arg === "--db" && argv[i + 1]) {
      opts.dbPath = argv[++i]!;
    } else if (arg === "--project-id" && argv[i + 1]) {
      opts.projectId = argv[++i]!;
    } else if (arg === "--feature-id" && argv[i + 1]) {
      opts.featureId = argv[++i]!;
    } else if (arg === "--listing" && argv[i + 1]) {
      opts.listing = argv[++i]!;
    } else if (arg === "--parent" && argv[i + 1]) {
      opts.parent = argv[++i]!;
    } else if (arg === "--summarize") {
      opts.summarize = true;
    } else if (arg === "--conversation" && argv[i + 1]) {
      opts.conversationIds.push(argv[++i]!);
    } else if (arg === "--file" && argv[i + 1]) {
      opts.files.push(argv[++i]!);
    } else if (arg === "--out" && argv[i + 1]) {
      opts.outPath = argv[++i]!;
    } else if (arg === "--out-dir" && argv[i + 1]) {
      opts.outDir = argv[++i]!;
    } else if (arg === "--limit" && argv[i + 1]) {
      const parsed = Number.parseInt(argv[++i]!, 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        opts.limit = parsed;
      }
    } else if (arg === "--api-url" && argv[i + 1]) {
      opts.apiUrl = argv[++i]!;
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: vault <ingest|ingest-parse|cluster> [--repo <dir>] [--db <data/graph.sqlite>] [--project-id <id>] [--conversation <id>] [--file <path>] [--limit <n>]\n       vault feature merge <feature-id-a> <feature-id-b> [--repo <dir>] [--db <path>]\n       vault feature split <feature-id> <session-hash...> [--repo <dir>] [--db <path>]\n       vault pack <feature-id> [--repo <dir>] [--db <path>] [--listing <ens>] [--parent <ens>] [--out-dir <dir>] [--summarize]",
      );
      process.exit(0);
    } else if (opts.command === "feature" && arg && !arg.startsWith("-")) {
      opts.featureArgs.push(arg);
    } else if (opts.command === "pack" && arg && !arg.startsWith("-") && !opts.featureId) {
      opts.featureId = arg;
    }
  }
  return opts;
}

function summarizeSpanKinds(spans: RedactionSpan[]): Partial<Record<RedactionKind, number>> {
  const counts: Partial<Record<RedactionKind, number>> = {};
  for (const span of spans) {
    counts[span.kind] = (counts[span.kind] ?? 0) + 1;
  }
  return counts;
}

function summarizeNodeTypes(nodes: GraphNode[]): Partial<Record<NodeType, number>> {
  const counts: Partial<Record<NodeType, number>> = {};
  for (const node of nodes) {
    counts[node.type] = (counts[node.type] ?? 0) + 1;
  }
  return counts;
}

function loadRepoEnv(repoRoot: string): void {
  const envFile = path.join(repoRoot, ".env");
  if (!fs.existsSync(envFile)) return;
  const parsedEnv = parseEnv(fs.readFileSync(envFile, "utf8"));
  for (const [key, value] of Object.entries(parsedEnv)) {
    if (typeof value === "string" && value.length > 0 && !process.env[key]) {
      process.env[key] = value;
    }
  }
}

async function prepareRedactedSession(
  session: DiscoveredSession,
  repoRoot: string,
  manualRedactions: ManualRedactionRule[],
  apiUrl?: string,
  fetchFn?: typeof fetch,
): Promise<{
  meta: SessionMetadata;
  redacted: RedactionResult;
  leakFindings: string[];
}> {
  const parsed = parseSessionWithMeta(session.transcriptPath, {
    sessionId: session.sessionId,
    projectId: session.projectId,
    ...(session.title ? { title: session.title } : {}),
    ...(session.summary ? { summary: session.summary } : {}),
    ...(session.createTime ? { createTime: session.createTime } : {}),
    ...(session.updateTime ? { updateTime: session.updateTime } : {}),
    ...(session.parentConversationId
      ? { parentConversationId: session.parentConversationId }
      : {}),
    ...(session.rootConversationId ? { rootConversationId: session.rootConversationId } : {}),
    repoRoot,
    synthetic: false,
  });

  const redacted = await redactWithPii(parsed.turns, {
    repoRoot,
    manualRedactions,
    ...(apiUrl ? { apiUrl } : {}),
    ...(fetchFn ? { fetchFn } : {}),
  });

  const leakFindings = scanForLeaks(redacted.turns);
  return { meta: parsed.meta, redacted, leakFindings };
}

export async function runCli(argv: string[], runtime: CliRuntimeOptions = {}): Promise<number> {
  const opts = parseCliArgs(argv);
  loadRepoEnv(opts.repoRoot);

  if (opts.command === "feature") {
    const db = openGraphDb(opts.dbPath, opts.repoRoot);
    try {
      if (opts.featureAction === "merge" && opts.featureArgs.length === 2) {
        console.log(JSON.stringify(mergeFeatures(db, [opts.featureArgs[0]!, opts.featureArgs[1]!]), null, 2));
        return 0;
      }
      if (opts.featureAction === "split" && opts.featureArgs.length >= 2) {
        console.log(JSON.stringify(splitFeature(db, opts.featureArgs[0]!, opts.featureArgs.slice(1)), null, 2));
        return 0;
      }
      throw new Error("Usage: vault feature merge <a> <b> | vault feature split <id> <sessionHash...>");
    } finally {
      db.close();
    }
  }

  if (opts.command === "pack") {
    if (!opts.featureId) {
      throw new Error("Usage: vault pack <feature-id> [--out-dir <dir>] [--summarize]");
    }
    const db = openGraphDb(opts.dbPath, opts.repoRoot);
    try {
      const packOptions = {
        ...(opts.listing !== undefined ? { listing: opts.listing } : {}),
        ...(opts.parent !== undefined ? { parent: opts.parent } : {}),
      };
      const result = opts.summarize
        ? await exportFeaturePackWithSummary(db, opts.featureId, {
            ...packOptions,
            ...(opts.apiUrl ? { apiUrl: opts.apiUrl } : {}),
            ...(runtime.fetchFn ? { fetchFn: runtime.fetchFn } : {}),
          })
        : { pack: exportFeaturePack(db, opts.featureId, packOptions), usage: undefined };

      const outDir = opts.outDir
        ? path.resolve(opts.repoRoot, opts.outDir)
        : path.join(opts.repoRoot, "data", "packs");
      fs.mkdirSync(outDir, { recursive: true });
      const slug = slugifyPackName(result.pack.feature.title);
      const jsonPath = path.join(outDir, `${slug}.json`);
      const markdownPath = path.join(outDir, `${slug}.md`);
      fs.writeFileSync(jsonPath, `${JSON.stringify(result.pack, null, 2)}\n`, "utf8");
      fs.writeFileSync(markdownPath, result.pack.markdown, "utf8");

      console.log(
        JSON.stringify(
          {
            command: "pack",
            featureId: opts.featureId,
            listing: result.pack.listing,
            parent: result.pack.parent,
            synthetic: result.pack.feature.synthetic,
            summarized: opts.summarize,
            nodeCount: result.pack.nodes.length,
            edgeCount: result.pack.edges.length,
            excerptCount: result.pack.excerpts.length,
            tokens: measurePackTokens(result.pack, result.usage),
            jsonPath,
            markdownPath,
            ...(result.usage ? { usage: result.usage } : {}),
          },
          null,
          2,
        ),
      );
      return 0;
    } finally {
      db.close();
    }
  }

  const discovery = await discoverProjectSessions({
    repoRoot: opts.repoRoot,
    ...(opts.projectId ? { projectId: opts.projectId } : {}),
    ...(opts.conversationIds.length > 0 ? { conversationIds: opts.conversationIds } : {}),
    ...(opts.files.length > 0 ? { files: opts.files } : {}),
  });

  const targetSessions = opts.limit
    ? discovery.sessions.slice(0, opts.limit)
    : discovery.sessions;
  const manualRedactions = loadManualRedactions(path.join(opts.repoRoot, "data", "redactions.json"));

  if (opts.command === "cluster") {
    const db = openGraphDb(opts.dbPath, opts.repoRoot);
    try {
      const parsedSessions: ParsedSession[] = [];
      for (const session of targetSessions) {
        const prepared = await prepareRedactedSession(
          session,
          opts.repoRoot,
          manualRedactions,
          opts.apiUrl,
          runtime.fetchFn,
        );
        if (prepared.leakFindings.length > 0) {
          throw new Error(`Aborting clustering for session ${prepared.meta.sessionHash}: ${prepared.leakFindings.length} leak(s) detected after redaction.`);
        }
        parsedSessions.push({ meta: prepared.meta, turns: prepared.redacted.turns });
      }
      const clusters = await clusterSessions(db, parsedSessions, {
        ...(opts.apiUrl ? { apiUrl: opts.apiUrl } : {}),
        ...(runtime.fetchFn ? { fetchFn: runtime.fetchFn } : {}),
      });
      const commitCount = matchCommitsToFeatures(db, await readGitCommits(opts.repoRoot));
      console.log(JSON.stringify({ command: "cluster", clusters, commitCount, skipped: discovery.skipped }, null, 2));
      return 0;
    } finally {
      db.close();
    }
  }

  if (opts.command === "ingest") {
    const db = openGraphDb(opts.dbPath, opts.repoRoot);
    try {
      const sessionSummaries: Array<Record<string, unknown>> = [];
      let totalNodes = 0;
      let totalEdges = 0;
      let totalProvenance = 0;
      let totalInputTokens = 0;
      let totalOutputTokens = 0;

      for (const session of targetSessions) {
        const prepared = await prepareRedactedSession(
          session,
          opts.repoRoot,
          manualRedactions,
          opts.apiUrl,
          runtime.fetchFn,
        );
        if (prepared.leakFindings.length > 0) {
          throw new Error(
            `Aborting ingest for session ${prepared.meta.sessionHash}: ${prepared.leakFindings.length} leak(s) detected after redaction.`,
          );
        }

        const ingested = await ingestSessionToDb(
          db,
          { meta: prepared.meta, turns: prepared.redacted.turns },
          {
            ...(opts.featureId ? { featureId: opts.featureId } : {}),
            ...(opts.apiUrl ? { apiUrl: opts.apiUrl } : {}),
            ...(runtime.fetchFn ? { fetchFn: runtime.fetchFn } : {}),
          },
        );

        totalNodes += ingested.nodes.length + 1;
        totalEdges += ingested.edgesWritten;
        totalProvenance += ingested.provenanceWritten;
        totalInputTokens += ingested.usage.inputTokens;
        totalOutputTokens += ingested.usage.outputTokens;

        sessionSummaries.push({
          sessionHash: prepared.meta.sessionHash,
          sessionNodeId: ingested.sessionNode.id,
          title: prepared.meta.title ?? prepared.meta.summary ?? null,
          synthetic: prepared.meta.synthetic,
          turnCount: prepared.redacted.turns.length,
          redactions: summarizeSpanKinds(prepared.redacted.spans),
          nodesByType: summarizeNodeTypes(ingested.nodes),
          edgesWritten: ingested.edgesWritten,
          provenanceWritten: ingested.provenanceWritten,
          usage: ingested.usage,
        });
      }

      console.log(
        JSON.stringify(
          {
            command: "ingest",
            discoverySource: discovery.source,
            dbPath: path.isAbsolute(opts.dbPath)
              ? path.relative(opts.repoRoot, opts.dbPath) || path.basename(opts.dbPath)
              : opts.dbPath,
            sessionCount: sessionSummaries.length,
            skippedCount: discovery.skipped.length,
            totals: {
              nodes: totalNodes,
              edges: totalEdges,
              provenance: totalProvenance,
              inputTokens: totalInputTokens,
              outputTokens: totalOutputTokens,
              totalTokens: totalInputTokens + totalOutputTokens,
            },
            sessions: sessionSummaries,
            skipped: discovery.skipped,
          },
          null,
          2,
        ),
      );
      return 0;
    } finally {
      db.close();
    }
  }

  const reports: ProcessedSessionReport[] = [];
  let totalLeaks = 0;

  for (const session of targetSessions) {
    const prepared = await prepareRedactedSession(
      session,
      opts.repoRoot,
      manualRedactions,
      opts.apiUrl,
      runtime.fetchFn,
    );
    totalLeaks += prepared.leakFindings.length;

    reports.push({
      meta: {
        ...prepared.meta,
        transcriptPath: path.basename(prepared.meta.transcriptPath),
      },
      turnCount: prepared.redacted.turns.length,
      spanCounts: summarizeSpanKinds(prepared.redacted.spans),
      leakFindings: prepared.leakFindings,
      turns: prepared.redacted.turns,
      spans: prepared.redacted.spans,
    });
  }

  if (opts.outPath) {
    const resolvedOut = path.resolve(opts.repoRoot, opts.outPath);
    fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
    fs.writeFileSync(
      resolvedOut,
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          discoverySource: discovery.source,
          skipped: discovery.skipped,
          llmPiiApplied: true,
          sessions: reports,
        },
        null,
        2,
      ) + "\n",
      "utf8",
    );
  }

  console.log(
    JSON.stringify(
      {
        command: "ingest-parse",
        discoverySource: discovery.source,
        sessionCount: reports.length,
        skippedCount: discovery.skipped.length,
        llmPiiStatus: "applied",
        sessions: reports.map((r) => ({
          sessionHash: r.meta.sessionHash,
          title: r.meta.title ?? r.meta.summary ?? null,
          synthetic: r.meta.synthetic,
          turnCount: r.turnCount,
          redactions: r.spanCounts,
          leakCount: r.leakFindings.length,
        })),
        skipped: discovery.skipped,
      },
      null,
      2,
    ),
  );

  return totalLeaks > 0 ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runCli(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : "Unknown error";
      console.error(`Vault CLI error: ${msg}`);
      process.exitCode = 1;
    });
}
