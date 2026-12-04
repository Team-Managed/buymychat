import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseEnv } from "node:util";
import { discoverClaudeCodeSessions, discoverProjectSessions } from "./discover.ts";
import { parseSessionWithMeta } from "./parse.ts";
import { loadKeepList, loadManualRedactions, redactSession, scanForLeaks, type RedactedSessionMeta } from "./redact.ts";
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
  meta: RedactedSessionMeta;
  turnCount: number;
  spanCounts: Partial<Record<RedactionKind, number>>;
  /** Turns the model did not review; they keep the rules-only redaction. */
  unreviewedTurnCount: number;
  reviewError?: string;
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

// The repo's package name, or its folder name: the project's own name is public and never redacted.
function readProjectName(repoRoot: string): string {
  try {
    const name: unknown = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8")).name;
    if (typeof name === "string" && name) {
      return name;
    }
  } catch {
    // No package.json: fall back to the folder name.
  }
  return path.basename(repoRoot);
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
  const projectName = readProjectName(opts.repoRoot);
  const keepTerms = loadKeepList(path.join(opts.repoRoot, "data", "keep.json"));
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

    const redacted = await redactSession(parsed, {
      repoRoot: opts.repoRoot,
      manualRedactions,
      projectName,
      keepTerms,
    });

    const leakFindings = scanForLeaks(redacted.turns);
    totalLeaks += leakFindings.length;

    if (redacted.reviewError) {
      console.error(
        `Warning: ${redacted.unreviewedTurnIds.length} turns of session ${redacted.meta.sessionHash} fell back to rules-only redaction: ${redacted.reviewError}`,
      );
    }

    reports.push({
      meta: redacted.meta,
      turnCount: redacted.turns.length,
      spanCounts: summarizeSpanKinds(redacted.spans),
      unreviewedTurnCount: redacted.unreviewedTurnIds.length,
      ...(redacted.reviewError ? { reviewError: redacted.reviewError } : {}),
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
        sessions: reports.map((r) => ({
          sessionHash: r.meta.sessionHash,
          title: r.meta.title ?? r.meta.summary ?? null,
          synthetic: r.meta.synthetic,
          turnCount: r.turnCount,
          redactions: r.spanCounts,
          unreviewedTurnCount: r.unreviewedTurnCount,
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
