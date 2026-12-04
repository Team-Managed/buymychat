import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseEnv } from "node:util";
import { discoverClaudeCodeSessions, discoverProjectSessions } from "./discover.ts";
import { parseSessionWithMeta } from "./parse.ts";
import {
  loadManualRedactions,
  redactWithPii,
  scanForLeaks,
} from "./redact.ts";
import type { RedactionKind, RedactionSpan, SessionMetadata, Turn } from "./types.ts";

type CliOptions = {
  source: SessionMetadata["source"];
  repoRoot: string;
  projectId?: string;
  conversationIds: string[];
  files: string[];
  outPath?: string;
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
    source: "claude-code",
    repoRoot: process.cwd(),
    conversationIds: [],
    files: [],
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "ingest-parse") continue;
    if (arg === "--source" && argv[i + 1]) {
      const source = argv[++i];
      if (source !== "claude-code" && source !== "local-agent") {
        throw new Error(`Unknown --source ${source}; use claude-code or local-agent`);
      }
      opts.source = source;
    } else if (arg === "--repo" && argv[i + 1]) {
      opts.repoRoot = path.resolve(argv[++i]!);
    } else if (arg === "--project-id" && argv[i + 1]) {
      opts.projectId = argv[++i]!;
    } else if (arg === "--conversation" && argv[i + 1]) {
      opts.conversationIds.push(argv[++i]!);
    } else if (arg === "--file" && argv[i + 1]) {
      opts.files.push(argv[++i]!);
    } else if (arg === "--out" && argv[i + 1]) {
      opts.outPath = argv[++i]!;
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: vault ingest-parse [--source claude-code|local-agent] [--repo <dir>] [--project-id <id>] [--conversation <id>] [--file <path>] [--out <data/out.json>]",
      );
      process.exit(0);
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

export async function runCli(argv: string[]): Promise<number> {
  const opts = parseCliArgs(argv);
  const envFile = path.join(opts.repoRoot, ".env");
  if (fs.existsSync(envFile)) {
    const parsedEnv = parseEnv(fs.readFileSync(envFile, "utf8"));
    for (const [key, value] of Object.entries(parsedEnv)) {
      if (typeof value === "string" && value.length > 0) {
        process.env[key] = value;
      }
    }
  }

  const explicit = {
    ...(opts.conversationIds.length > 0 ? { conversationIds: opts.conversationIds } : {}),
    ...(opts.files.length > 0 ? { files: opts.files } : {}),
  };
  const discovery =
    opts.source === "claude-code"
      ? discoverClaudeCodeSessions({ repoRoot: opts.repoRoot, ...explicit })
      : await discoverProjectSessions({
          repoRoot: opts.repoRoot,
          ...(opts.projectId ? { projectId: opts.projectId } : {}),
          ...explicit,
        });

  const manualRedactions = loadManualRedactions(path.join(opts.repoRoot, "data", "redactions.json"));
  const reports: ProcessedSessionReport[] = [];
  let totalLeaks = 0;

  for (const session of discovery.sessions) {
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
      repoRoot: opts.repoRoot,
      synthetic: false,
      source: opts.source,
    });

    const redacted = await redactWithPii(parsed.turns, {
      repoRoot: opts.repoRoot,
      manualRedactions,
    });

    const leakFindings = scanForLeaks(redacted.turns);
    totalLeaks += leakFindings.length;

    reports.push({
      meta: {
        ...parsed.meta,
        transcriptPath: path.basename(parsed.meta.transcriptPath),
      },
      turnCount: redacted.turns.length,
      spanCounts: summarizeSpanKinds(redacted.spans),
      leakFindings,
      turns: redacted.turns,
      spans: redacted.spans,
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
