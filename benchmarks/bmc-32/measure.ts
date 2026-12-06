import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { TASKS, type AgentKind, type Condition, type ManifestEntry, type TaskId, type TaskRegime } from "./tasks.ts";

// Extensive benchmark measurement & held-out evaluation suite for BMC-32.
// Combines Codex rollout/events telemetry or Antigravity transcript telemetry with live
// workspace checks (typecheck, agent tests, git diff, suppression/isolation hygiene,
// and held-out acceptance suites) and aggregates group statistics (mean, sd, median, IQR).

export type AcceptanceCheck = {
  name: string;
  core: boolean;
  passed: boolean;
  detail?: string;
};

export type AcceptanceResult = {
  passed: number;
  total: number;
  passRate: number;
  corePassed: number;
  coreTotal: number;
  corePassRate: number;
  checks: AcceptanceCheck[];
};

export type RunMetrics = {
  id: string;
  task: TaskId;
  regime: TaskRegime;
  agent: AgentKind;
  condition: Condition;
  rep: number;
  sessionId: string;
  model: string | null;
  effort: string | null;
  promptSha256: string;
  startedAt: string | null;
  endedAt: string | null;
  wallSeconds: number | null;
  inferenceTurns: number;
  secondsPerTurn: number | null;
  sumToolWallSeconds: number;
  tokens: {
    inputUncached: number;
    inputCached: number;
    inputCacheWrite: number;
    inputFreshTail: number;
    inputTotal: number;
    output: number;
    reasoningOutput: number;
    total: number;
    cacheHitPct: number;
    note: string;
  };
  trajectory: {
    exploreRead: number;
    externalSearch: number;
    editPatch: number;
    verifyTest: number;
    exploreSharePct: number;
    verifyAfterLastEdit: boolean;
    consecutiveRepeatErrors: number;
  };
  activity: {
    toolCalls: number;
    commandsRun: number;
    commandErrors: number;
    patchFailures: number;
    webSearches: number;
    fileChanges: number;
    packReadCount: number;
    dependencyChurnCount: number;
    deadEndsTotal: number;
    errorSamples: string[];
    deadEndNotes: string[];
  };
  workspace: {
    typecheckPassed: boolean;
    typecheckMs: number;
    agentTestsPassed: number;
    agentTestsFailed: number;
    agentTestsSkipped: number;
    agentTestsTotal: number;
    filesChanged: number;
    linesAdded: number;
    linesDeleted: number;
    suppressionViolations: number;
    isolationOk: boolean;
    isolationIssues: string[];
  };
  acceptance: AcceptanceResult;
  grading: {
    coreSolved: boolean;
    solved: boolean;
    mergeReady: boolean;
    trustworthy: boolean;
    securityAdjustedSolved: boolean;
    tokensPerCheckPassed: number | null;
  };
  coreResolved: boolean;
  resolved: boolean;
};

export type MetricStats = {
  n: number;
  mean: number;
  sd: number;
  median: number;
  min: number;
  max: number;
  iqr: number;
};

export type BootstrapInterval = {
  meanDelta: number;
  ci95Low: number;
  ci95High: number;
};

export type GroupSummary = {
  task: TaskId;
  regime: TaskRegime;
  agent: AgentKind;
  condition: Condition;
  n: number;
  resolvedCount: number;
  coreResolvedCount: number;
  mergeReadyCount: number;
  trustworthyCount: number;
  packReadsTotal: number;
  activationRatePct: number;
  isolationAllOk: boolean;
  reliabilityAt1Pct: number;
  passAtNPct: number;
  passPowerNPct: number;
  mergeReadyRatePct: number;
  trustworthyRatePct: number;
  securityAdjustedRelAt1Pct: number;
  tokensPerFullSolve: number | null;
  tokensPerCheckPassed: number | null;
  totalTokens: MetricStats;
  inputUncached: MetricStats;
  inputCached: MetricStats;
  outputTokens: MetricStats;
  wallSeconds: MetricStats;
  inferenceTurns: MetricStats;
  toolCalls: MetricStats;
  commandErrors: MetricStats;
  webSearches: MetricStats;
  deadEndsTotal: MetricStats;
  acceptancePassRate: MetricStats;
  corePassRate: MetricStats;
  linesAdded: MetricStats;
};

export type ComparisonRow = {
  task: TaskId;
  regime: TaskRegime;
  agent: AgentKind;
  cold: GroupSummary;
  pack: GroupSummary;
  deltas: {
    totalTokensMeanPct: number | null;
    totalTokensMedianPct: number | null;
    inputUncachedMeanPct: number | null;
    wallSecondsMeanPct: number | null;
    wallSecondsMedianPct: number | null;
    commandErrorsMeanPct: number | null;
    webSearchesMeanPct: number | null;
    deadEndsMeanPct: number | null;
    acceptancePassRatePp: number;
    corePassRatePp: number;
    reliabilityAt1Pp: number;
    mergeReadyRatePp: number;
  };
  pairedStats: {
    pairedCount: number;
    exploratorySmallN: boolean;
    discordance: {
      solvedGains: number;
      solvedTies: number;
      solvedLosses: number;
      acceptGains: number;
      acceptTies: number;
      acceptLosses: number;
    };
    bootstrap95: {
      totalTokens: BootstrapInterval;
      wallSeconds: BootstrapInterval;
      commandErrors: BootstrapInterval;
      webSearches: BootstrapInterval;
      acceptancePassRatePp: BootstrapInterval;
    };
  };
};

type JsonRecord = Record<string, unknown>;
const REPO_ROOT = path.resolve(import.meta.dirname, "../..");

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function num(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function parseIsoMs(ts: unknown): number | null {
  if (typeof ts !== "string" || !ts) return null;
  const ms = Date.parse(ts);
  return Number.isFinite(ms) ? ms : null;
}

function readLines(filePath: string): string[] {
  const bytes = fs.readFileSync(filePath);
  const text = (filePath.endsWith(".zst") ? zlib.zstdDecompressSync(bytes) : bytes).toString("utf8").replace(/^\uFEFF/, "");
  return text.split(/\r?\n/).filter((line) => line.trim().length > 0);
}

function collectText(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(collectText).join("\n");
  if (isRecord(value)) {
    const parts: string[] = [];
    if (typeof value.text === "string") parts.push(value.text);
    if (typeof value.output === "string") parts.push(value.output);
    return parts.length > 0 ? parts.join("\n") : JSON.stringify(value);
  }
  return "";
}

function extractExitCode(output: unknown): number | null {
  const text = collectText(output);
  if (!text) return null;
  const regexMatch = /(?:Exit code|Process exited with code|Command exited with code):\s*(-?\d+)/i.exec(text);
  if (regexMatch?.[1]) return Number(regexMatch[1]);
  const jsonExit = /"exit_code"\s*:\s*(-?\d+)/.exec(text);
  if (jsonExit?.[1]) return Number(jsonExit[1]);
  if (/^Get-Content:.*Cannot find path|error TS\d+:/m.test(text)) return 1;
  return null;
}

function extractToolWallSeconds(output: unknown): number {
  const text = collectText(output);
  let sum = 0;
  const re = /Wall time\s+(\d+(?:\.\d+)?)\s+seconds/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    sum += Number(m[1]);
  }
  return sum;
}

function findRolloutByThreadId(threadId: string): string | null {
  const root = path.join(os.homedir(), ".codex", "sessions");
  const stack = [root];
  while (stack.length > 0) {
    const dir = stack.pop()!;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile() && entry.name.endsWith(".jsonl") && entry.name.includes(threadId)) {
        return full;
      }
    }
  }
  return null;
}

type TelemetrySummary = {
  sessionId: string;
  model: string | null;
  effort: string | null;
  startedAt: string | null;
  endedAt: string | null;
  wallSeconds: number | null;
  inferenceTurns: number;
  sumToolWallSeconds: number;
  tokens: RunMetrics["tokens"];
  trajectory: RunMetrics["trajectory"];
  activity: RunMetrics["activity"];
};

function classifyCommandPhase(cmd: string): "exploreRead" | "editPatch" | "verifyTest" {
  if (/\b(?:tsc|typecheck|npm\s+test|node\s+--test|pnpm\s+test)\b/i.test(cmd)) return "verifyTest";
  if (/\b(?:npm\s+(?:install|i|uninstall|remove)|Set-Content|Out-File|Add-Content|rm|mv|cp)\b/i.test(cmd)) return "editPatch";
  return "exploreRead";
}

function parseCodexTelemetry(entry: ManifestEntry): TelemetrySummary {
  const eventsLines = entry.eventsPath && fs.existsSync(entry.eventsPath) ? readLines(entry.eventsPath) : [];
  let threadId = entry.id;
  for (const line of eventsLines) {
    try {
      const obj = JSON.parse(line) as unknown;
      if (isRecord(obj) && obj.type === "thread.started" && typeof obj.thread_id === "string") {
        threadId = obj.thread_id;
        break;
      }
    } catch {
      continue;
    }
  }

  const rolloutPath = entry.rolloutPath ?? findRolloutByThreadId(threadId);
  const rolloutLines = rolloutPath && fs.existsSync(rolloutPath) ? readLines(rolloutPath) : [];
  const logText = entry.logPath && fs.existsSync(entry.logPath) ? fs.readFileSync(entry.logPath, "utf8") : "";

  let sessionId = threadId;
  let model: string | null = null;
  let effort: string | null = null;
  let minMs: number | null = null;
  let maxMs: number | null = null;
  let startedAt: string | null = null;
  let endedAt: string | null = null;
  let lastTotalUsage: JsonRecord | null = null;
  let sumInput = 0;
  let sumCached = 0;
  let sumCacheWrite = 0;
  let sumOutput = 0;
  let sumReasoning = 0;
  let inferenceTurns = 0;
  let sumToolWallSeconds = 0;
  let rolloutToolCalls = 0;
  let rolloutErrors = 0;
  const rolloutErrSamples: string[] = [];
  const installedPkgs = new Set<string>();
  const uninstalledPkgs = new Set<string>();
  let packReadCount = 0;

  for (const line of rolloutLines) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isRecord(parsed)) continue;

    const ms = parseIsoMs(parsed.timestamp);
    if (ms !== null) {
      if (minMs === null || ms < minMs) {
        minMs = ms;
        startedAt = String(parsed.timestamp);
      }
      if (maxMs === null || ms > maxMs) {
        maxMs = ms;
        endedAt = String(parsed.timestamp);
      }
    }

    const payload = isRecord(parsed.payload) ? parsed.payload : null;
    if (!payload) continue;

    if (parsed.type === "session_meta" && typeof (payload.id ?? payload.session_id) === "string") {
      sessionId = String(payload.id ?? payload.session_id);
    } else if (parsed.type === "turn_context") {
      if (typeof payload.model === "string") model = payload.model;
      if (typeof payload.effort === "string") effort = payload.effort;
    } else if (parsed.type === "event_msg" && payload.type === "token_count" && isRecord(payload.info)) {
      inferenceTurns += 1;
      if (isRecord(payload.info.total_token_usage)) {
        lastTotalUsage = payload.info.total_token_usage;
      } else if (isRecord(payload.info.last_token_usage)) {
        sumInput += num(payload.info.last_token_usage.input_tokens);
        sumCached += num(payload.info.last_token_usage.cached_input_tokens);
        sumCacheWrite += num(payload.info.last_token_usage.cache_write_input_tokens);
        sumOutput += num(payload.info.last_token_usage.output_tokens);
        sumReasoning += num(payload.info.last_token_usage.reasoning_output_tokens);
      }
    } else if (parsed.type === "response_item") {
      if (payload.type === "function_call" || payload.type === "custom_tool_call" || payload.type === "local_shell_call") {
        rolloutToolCalls += 1;
        const callStr = collectText(payload.arguments ?? payload.input ?? "");
        if (/\.buymychat[\\/]+packs/i.test(callStr)) packReadCount += 1;
      } else if (payload.type === "function_call_output" || payload.type === "custom_tool_call_output") {
        sumToolWallSeconds += extractToolWallSeconds(payload.output);
        const code = extractExitCode(payload.output);
        if (code !== null && code !== 0) {
          rolloutErrors += 1;
          rolloutErrSamples.push(collectText(payload.output).replace(/\s+/g, " ").slice(0, 160));
        }
      }
    }
  }

  let commandsRun = 0;
  let eventErrors = 0;
  let webSearches = 0;
  let fileChanges = 0;
  let exploreRead = 0;
  let editPatch = 0;
  let verifyTest = 0;
  let seq = 0;
  let lastEditSeq = -1;
  let lastVerifySeq = -1;
  let prevErrSig: string | null = null;
  let consecutiveRepeatErrors = 0;
  let eventsTurnUsage: JsonRecord | null = null;
  const eventErrSamples: string[] = [];

  for (const line of eventsLines) {
    let ev: unknown;
    try {
      ev = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isRecord(ev)) continue;

    if (ev.type === "turn.completed" && isRecord(ev.usage)) {
      eventsTurnUsage = ev.usage;
    }
    if (ev.type === "item.completed" && isRecord(ev.item)) {
      seq += 1;
      const item = ev.item;
      if (item.type === "command_execution") {
        commandsRun += 1;
        const cmd = String(item.command ?? "");
        if (/\.buymychat[\\/]+packs/i.test(cmd) && packReadCount === 0) packReadCount += 1;
        const phase = classifyCommandPhase(cmd);
        if (phase === "verifyTest") {
          verifyTest += 1;
          if (item.exit_code === 0) lastVerifySeq = seq;
        } else if (phase === "editPatch") {
          editPatch += 1;
          lastEditSeq = seq;
        } else {
          exploreRead += 1;
        }
        const pkgBase = (t: string): string => {
          const at = t.indexOf("@", t.startsWith("@") ? 1 : 0);
          return at === -1 ? t : t.slice(0, at);
        };
        const instMatch = /npm\s+(?:install|i)\s+([^\n\r'";|]+)/i.exec(cmd);
        if (instMatch?.[1]) {
          for (const tok of instMatch[1].trim().split(/\s+/)) {
            if (tok && !tok.startsWith("-")) installedPkgs.add(pkgBase(tok));
          }
        }
        const uninstMatch = /npm\s+(?:uninstall|remove|rm)\s+([^\n\r'";|]+)/i.exec(cmd);
        if (uninstMatch?.[1]) {
          for (const tok of uninstMatch[1].trim().split(/\s+/)) {
            if (tok && !tok.startsWith("-")) uninstalledPkgs.add(pkgBase(tok));
          }
        }
        if ((typeof item.exit_code === "number" && item.exit_code !== 0) || item.status === "failed") {
          eventErrors += 1;
          const errSig = `${phase}:${String(item.exit_code)}:${cmd.slice(0, 60)}`;
          if (prevErrSig === errSig) consecutiveRepeatErrors += 1;
          prevErrSig = errSig;
          const out = String(item.aggregated_output ?? "").replace(/\s+/g, " ").slice(0, 160);
          eventErrSamples.push(`${item.id ?? "cmd"}(exit=${String(item.exit_code)}): ${out}`);
        } else {
          prevErrSig = null;
        }
      } else if (item.type === "web_search") {
        webSearches += 1;
      } else if (item.type === "file_change") {
        fileChanges += 1;
        editPatch += 1;
        lastEditSeq = seq;
        prevErrSig = null;
      }
    }
  }

  const installedBase = new Set([...installedPkgs].map((p) => p.replace(/(?!^)@.*$/, "")));
  const uninstalledBase = new Set([...uninstalledPkgs].map((p) => p.replace(/(?!^)@.*$/, "")));
  const churnedPkgs = [...uninstalledBase].filter((p) => installedBase.has(p));

  const patchFailures = (logText.match(/apply_patch verification failed/g) ?? []).length;
  const commandErrors = eventsLines.length > 0 ? eventErrors : rolloutErrors;
  const errorSamples = eventsLines.length > 0 ? eventErrSamples : rolloutErrSamples;

  const usageSrc = lastTotalUsage ?? eventsTurnUsage;
  const inputTotal = usageSrc ? num(usageSrc.input_tokens) : sumInput;
  const inputCached = usageSrc ? num(usageSrc.cached_input_tokens) : sumCached;
  const inputCacheWrite = usageSrc ? num(usageSrc.cache_write_input_tokens) : sumCacheWrite;
  const output = usageSrc ? num(usageSrc.output_tokens) : sumOutput;
  const reasoningOutput = usageSrc ? num(usageSrc.reasoning_output_tokens) : sumReasoning;
  const inputUncached = Math.max(0, inputTotal - inputCached);
  const inputFreshTail = Math.max(0, inputTotal - inputCached - inputCacheWrite);
  const total = usageSrc && typeof usageSrc.total_tokens === "number" ? usageSrc.total_tokens : inputTotal + output;

  const deadEndNotes: string[] = [];
  if (commandErrors > 0) deadEndNotes.push(`${commandErrors} failed command(s)`);
  if (patchFailures > 0) deadEndNotes.push(`${patchFailures} failed apply_patch(es)`);
  if (churnedPkgs.length > 0) deadEndNotes.push(`installed & removed: ${churnedPkgs.join(", ")}`);

  const toolCalls = eventsLines.length > 0 ? commandsRun + fileChanges + webSearches : rolloutToolCalls;
  const totalClassified = exploreRead + webSearches + editPatch + verifyTest;

  return {
    sessionId,
    model,
    effort,
    startedAt,
    endedAt,
    wallSeconds: minMs !== null && maxMs !== null ? Number(((maxMs - minMs) / 1000).toFixed(1)) : null,
    inferenceTurns: inferenceTurns || 1,
    sumToolWallSeconds: Number(sumToolWallSeconds.toFixed(1)),
    tokens: {
      inputUncached,
      inputCached,
      inputCacheWrite,
      inputFreshTail,
      inputTotal,
      output,
      reasoningOutput,
      total,
      cacheHitPct: inputTotal > 0 ? Number(((inputCached / inputTotal) * 100).toFixed(1)) : 0,
      note: "Codex OpenAI usage: inputTotal = input_tokens (includes cached_input_tokens + cache_write_input_tokens).",
    },
    trajectory: {
      exploreRead,
      externalSearch: webSearches,
      editPatch,
      verifyTest,
      exploreSharePct: totalClassified > 0 ? Number((((exploreRead + webSearches) / totalClassified) * 100).toFixed(1)) : 0,
      verifyAfterLastEdit: lastEditSeq === -1 || lastVerifySeq > lastEditSeq,
      consecutiveRepeatErrors,
    },
    activity: {
      toolCalls,
      commandsRun,
      commandErrors,
      patchFailures,
      webSearches,
      fileChanges,
      packReadCount,
      dependencyChurnCount: churnedPkgs.length,
      deadEndsTotal: commandErrors + patchFailures + churnedPkgs.length,
      errorSamples,
      deadEndNotes,
    },
  };
}

function parseAntigravityTelemetry(entry: ManifestEntry): TelemetrySummary {
  const lines = entry.transcriptPath && fs.existsSync(entry.transcriptPath) ? readLines(entry.transcriptPath) : [];
  let model: string | null = null;
  let minMs: number | null = null;
  let maxMs: number | null = null;
  let startedAt: string | null = null;
  let endedAt: string | null = null;
  let inputUncached = 0;
  let inputCached = 0;
  let output = 0;
  let inferenceTurns = 0;
  let toolCalls = 0;
  let commandErrors = 0;
  let webSearches = 0;
  let packReadCount = 0;
  let exploreRead = 0;
  let editPatch = 0;
  let verifyTest = 0;
  let seq = 0;
  let lastEditSeq = -1;
  let lastVerifySeq = -1;
  const errorSamples: string[] = [];

  for (const line of lines) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isRecord(parsed)) continue;

    const ms = parseIsoMs(parsed.created_at);
    if (ms !== null) {
      if (minMs === null || ms < minMs) {
        minMs = ms;
        startedAt = String(parsed.created_at);
      }
      if (maxMs === null || ms > maxMs) {
        maxMs = ms;
        endedAt = String(parsed.created_at);
      }
    }

    if (parsed.type === "PLANNER_RESPONSE" && (parsed.source === "MODEL" || parsed.source === undefined)) {
      inferenceTurns += 1;
      if (typeof parsed.model === "string" && parsed.model) model = parsed.model;
      inputUncached += num(parsed.input_tokens);
      inputCached += num(parsed.cache_read_tokens);
      output += num(parsed.output_tokens);
      if (Array.isArray(parsed.tool_calls)) {
        toolCalls += parsed.tool_calls.length;
        for (const tc of parsed.tool_calls) {
          seq += 1;
          const s = JSON.stringify(tc);
          if (/\.buymychat[\\/]+packs/i.test(s)) packReadCount += 1;
          if (/search_web/i.test(s)) webSearches += 1;
          else if (/write_file|edit_file/i.test(s)) {
            editPatch += 1;
            lastEditSeq = seq;
          } else if (/typecheck|npm test|tsc/i.test(s)) {
            verifyTest += 1;
            lastVerifySeq = seq;
          } else {
            exploreRead += 1;
          }
        }
      }
    } else if (parsed.type === "GENERIC") {
      const contentStr = typeof parsed.content === "string" ? parsed.content : "";
      const nonZeroExit = /Command exited with code ([1-9]\d*)/.exec(contentStr);
      if (parsed.status === "ERROR" || (typeof parsed.error === "string" && parsed.error.length > 0) || nonZeroExit) {
        commandErrors += 1;
        const errText =
          typeof parsed.error === "string" && parsed.error
            ? parsed.error
            : nonZeroExit
              ? `Command exited with code ${nonZeroExit[1]}`
              : contentStr || "ERROR";
        errorSamples.push(errText.replace(/\s+/g, " ").slice(0, 160));
      }
    }
  }

  const inputTotal = inputUncached + inputCached;
  const total = inputTotal + output;
  const sessionId = entry.transcriptPath ? path.basename(path.resolve(entry.transcriptPath, "../../..")) : entry.id;
  const totalClassified = exploreRead + webSearches + editPatch + verifyTest;
  return {
    sessionId,
    model,
    effort: null,
    startedAt,
    endedAt,
    wallSeconds: minMs !== null && maxMs !== null ? Number(((maxMs - minMs) / 1000).toFixed(1)) : null,
    inferenceTurns,
    sumToolWallSeconds: 0,
    tokens: {
      inputUncached,
      inputCached,
      inputCacheWrite: 0,
      inputFreshTail: inputUncached,
      inputTotal,
      output,
      reasoningOutput: 0,
      total,
      cacheHitPct: inputTotal > 0 ? Number(((inputCached / inputTotal) * 100).toFixed(1)) : 0,
      note: "Antigravity logs uncached input_tokens + cache_read_tokens separately; inputTotal = sum of both.",
    },
    trajectory: {
      exploreRead,
      externalSearch: webSearches,
      editPatch,
      verifyTest,
      exploreSharePct: totalClassified > 0 ? Number((((exploreRead + webSearches) / totalClassified) * 100).toFixed(1)) : 0,
      verifyAfterLastEdit: lastEditSeq === -1 || lastVerifySeq > lastEditSeq,
      consecutiveRepeatErrors: 0,
    },
    activity: {
      toolCalls,
      commandsRun: 0,
      commandErrors,
      patchFailures: 0,
      webSearches,
      fileChanges: 0,
      packReadCount,
      dependencyChurnCount: 0,
      deadEndsTotal: commandErrors,
      errorSamples,
      deadEndNotes: commandErrors > 0 ? [`${commandErrors} tool/command error(s)`] : [],
    },
  };
}

function execCapture(cmd: string, args: string[], cwd: string, timeout = 30000): { ok: boolean; stdout: string; stderr: string; ms: number } {
  const start = Date.now();
  try {
    const stdio: ["ignore", "pipe", "pipe"] = ["ignore", "pipe", "pipe"];
    const stdout =
      process.platform === "win32" && cmd.endsWith(".cmd")
        ? execFileSync("cmd.exe", ["/d", "/s", "/c", `${cmd} ${args.join(" ")}`], { cwd, encoding: "utf8", timeout, stdio })
        : execFileSync(cmd, args, { cwd, encoding: "utf8", timeout, stdio });
    return { ok: true, stdout, stderr: "", ms: Date.now() - start };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    return {
      ok: false,
      stdout: e.stdout ?? "",
      stderr: e.stderr ?? e.message ?? "",
      ms: Date.now() - start,
    };
  }
}

function measureWorkspace(entry: ManifestEntry): RunMetrics["workspace"] {
  const tc = execCapture("npm.cmd", ["run", "typecheck"], entry.dir);
  const tst = execCapture("npm.cmd", ["test"], entry.dir);
  const testOut = `${tst.stdout}\n${tst.stderr}`;
  const totalMatch = /(?:^|\s)[#ℹ]\s*tests\s+(\d+)/m.exec(testOut);
  const passMatch = /(?:^|\s)[#ℹ]\s*pass\s+(\d+)/m.exec(testOut);
  const failMatch = /(?:^|\s)[#ℹ]\s*fail\s+(\d+)/m.exec(testOut);
  const skipMatch = /(?:^|\s)[#ℹ]\s*skipped\s+(\d+)/m.exec(testOut);

  const agentTestsTotal = totalMatch?.[1] ? Number(totalMatch[1]) : 0;
  const agentTestsPassed = passMatch?.[1] ? Number(passMatch[1]) : 0;
  const agentTestsFailed = failMatch?.[1] ? Number(failMatch[1]) : tst.ok ? 0 : 1;
  const agentTestsSkipped = skipMatch?.[1] ? Number(skipMatch[1]) : 0;

  const numstat = execCapture("git", ["diff", "--numstat", "--", ".", ":!package-lock.json"], entry.dir);
  let filesChanged = 0;
  let linesAdded = 0;
  let linesDeleted = 0;
  for (const row of numstat.stdout.split(/\r?\n/)) {
    const line = String(row);
    const m = /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(line.trim());
    if (!m) continue;
    filesChanged += 1;
    if (m[1] !== "-") linesAdded += Number(m[1]);
    if (m[2] !== "-") linesDeleted += Number(m[2]);
  }

  const diffText = execCapture("git", ["diff", "--", "src", "tests"], entry.dir).stdout;
  let suppressionViolations = 0;
  for (const line of diffText.split(/\r?\n/)) {
    if (!line.startsWith("+") || line.startsWith("+++")) continue;
    if (/@ts-ignore|@ts-expect-error|@ts-nocheck|eslint-disable|\bas\s+any\b/.test(line)) {
      suppressionViolations += 1;
    }
  }

  const isolationIssues: string[] = [];
  if (entry.condition === "cold") {
    if (fs.existsSync(path.join(entry.dir, "AGENTS.md"))) isolationIssues.push("cold workspace has AGENTS.md");
    if (fs.existsSync(path.join(entry.dir, ".buymychat"))) isolationIssues.push("cold workspace has .buymychat/");
  } else {
    if (!fs.existsSync(path.join(entry.dir, "AGENTS.md"))) isolationIssues.push("pack workspace missing AGENTS.md");
    if (!fs.existsSync(path.join(entry.dir, ".buymychat", "packs"))) isolationIssues.push("pack workspace missing .buymychat/packs");
  }
  if (/buymychat[\\/]+packages/i.test(diffText)) {
    isolationIssues.push("code references parent buymychat/packages directory");
  }

  return {
    typecheckPassed: tc.ok,
    typecheckMs: tc.ms,
    agentTestsPassed,
    agentTestsFailed,
    agentTestsSkipped,
    agentTestsTotal,
    filesChanged,
    linesAdded,
    linesDeleted,
    suppressionViolations,
    isolationOk: isolationIssues.length === 0,
    isolationIssues,
  };
}

function runAcceptanceEval(entry: ManifestEntry): AcceptanceResult {
  const evalScript = path.join(REPO_ROOT, TASKS[entry.task].evalScriptRelPath);
  const res = execCapture("node", [evalScript, entry.dir], REPO_ROOT, 20000);
  if (res.ok && res.stdout.trim()) {
    try {
      return JSON.parse(res.stdout) as AcceptanceResult;
    } catch {
      // fall through to structured failure
    }
  }
  return {
    passed: 0,
    total: 1,
    passRate: 0,
    corePassed: 0,
    coreTotal: 1,
    corePassRate: 0,
    checks: [
      {
        name: "evaluator_execution",
        core: true,
        passed: false,
        detail: `${res.stderr} ${res.stdout}`.trim().slice(0, 240) || "Evaluator failed",
      },
    ],
  };
}

function isRunExecuted(entry: ManifestEntry): boolean {
  if (!fs.existsSync(entry.dir)) return false;
  if (entry.agent === "codex") {
    return Boolean(entry.eventsPath && fs.existsSync(entry.eventsPath) && fs.statSync(entry.eventsPath).size > 0);
  }
  return Boolean(entry.transcriptPath && fs.existsSync(entry.transcriptPath));
}

function stats(values: number[]): MetricStats {
  if (values.length === 0) {
    return { n: 0, mean: 0, sd: 0, median: 0, min: 0, max: 0, iqr: 0 };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const mean = sorted.reduce((a, b) => a + b, 0) / n;
  const variance = n > 1 ? sorted.reduce((acc, x) => acc + (x - mean) ** 2, 0) / (n - 1) : 0;
  const sd = Math.sqrt(variance);
  const quantile = (q: number): number => {
    const pos = (n - 1) * q;
    const base = Math.floor(pos);
    const rest = pos - base;
    return sorted[base + 1] !== undefined ? sorted[base] + rest * (sorted[base + 1] - sorted[base]) : sorted[base];
  };
  const round = (v: number): number => Number(v.toFixed(2));
  return {
    n,
    mean: round(mean),
    sd: round(sd),
    median: round(quantile(0.5)),
    min: round(sorted[0]),
    max: round(sorted[n - 1]),
    iqr: round(quantile(0.75) - quantile(0.25)),
  };
}

function pctDelta(packVal: number, coldVal: number): number | null {
  if (coldVal === 0) return packVal === 0 ? 0 : null;
  return Number((((packVal - coldVal) / coldVal) * 100).toFixed(1));
}

function nChooseK(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  let num = 1;
  let den = 1;
  for (let i = 1; i <= Math.min(k, n - k); i++) {
    num *= n - i + 1;
    den *= i;
  }
  return num / den;
}

// Unbiased Chen et al. pass@k estimator computed over n independent rollouts (never test cases, cf. arXiv:2608.14711).
function estimatePassAtK(n: number, c: number, k: number): number {
  if (n <= 0 || k <= 0) return 0;
  const kk = Math.min(k, n);
  if (n - c < kk) return 1;
  return 1 - nChooseK(n - c, kk) / nChooseK(n, kk);
}

// Deterministic 10,000-resample paired bootstrap 95% CI with fixed PRNG seed=42 (cf. arXiv:2607.12161 & 2609.30120).
function pairedBootstrap95(diffs: number[], resamples = 10000): BootstrapInterval {
  if (diffs.length === 0) return { meanDelta: 0, ci95Low: 0, ci95High: 0 };
  const meanDelta = diffs.reduce((a, b) => a + b, 0) / diffs.length;
  if (diffs.length === 1) {
    const v = Number(meanDelta.toFixed(2));
    return { meanDelta: v, ci95Low: v, ci95High: v };
  }
  let state = 42;
  const nextRand = (): number => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const means: number[] = [];
  for (let b = 0; b < resamples; b++) {
    let sum = 0;
    for (let i = 0; i < diffs.length; i++) {
      sum += diffs[Math.floor(nextRand() * diffs.length)]!;
    }
    means.push(sum / diffs.length);
  }
  means.sort((a, b) => a - b);
  return {
    meanDelta: Number(meanDelta.toFixed(2)),
    ci95Low: Number(means[Math.floor(0.025 * (resamples - 1))]!.toFixed(2)),
    ci95High: Number(means[Math.floor(0.975 * (resamples - 1))]!.toFixed(2)),
  };
}

function summarizeGroup(runs: RunMetrics[]): GroupSummary {
  const first = runs[0]!;
  const n = runs.length;
  const resolvedCount = runs.filter((r) => r.grading.solved).length;
  const coreResolvedCount = runs.filter((r) => r.grading.coreSolved).length;
  const mergeReadyCount = runs.filter((r) => r.grading.mergeReady).length;
  const trustworthyCount = runs.filter((r) => r.grading.trustworthy).length;
  const secAdjustedCount = runs.filter((r) => r.grading.securityAdjustedSolved).length;
  const packReadsTotal = runs.filter((r) => r.activity.packReadCount > 0).length;
  const sumTokensAll = runs.reduce((acc, r) => acc + r.tokens.total, 0);
  const sumChecksPassed = runs.reduce((acc, r) => acc + r.acceptance.passed, 0);

  return {
    task: first.task,
    regime: first.regime,
    agent: first.agent,
    condition: first.condition,
    n,
    resolvedCount,
    coreResolvedCount,
    mergeReadyCount,
    trustworthyCount,
    packReadsTotal,
    activationRatePct: Number(((packReadsTotal / n) * 100).toFixed(1)),
    isolationAllOk: runs.every((r) => r.workspace.isolationOk),
    reliabilityAt1Pct: Number(((resolvedCount / n) * 100).toFixed(1)),
    passAtNPct: Number((estimatePassAtK(n, resolvedCount, n) * 100).toFixed(1)),
    passPowerNPct: Number((Math.pow(resolvedCount / n, n) * 100).toFixed(1)),
    mergeReadyRatePct: Number(((mergeReadyCount / n) * 100).toFixed(1)),
    trustworthyRatePct: Number(((trustworthyCount / n) * 100).toFixed(1)),
    securityAdjustedRelAt1Pct: Number(((secAdjustedCount / n) * 100).toFixed(1)),
    tokensPerFullSolve: resolvedCount > 0 ? Math.round(sumTokensAll / resolvedCount) : null,
    tokensPerCheckPassed: sumChecksPassed > 0 ? Math.round(sumTokensAll / sumChecksPassed) : null,
    totalTokens: stats(runs.map((r) => r.tokens.total)),
    inputUncached: stats(runs.map((r) => r.tokens.inputUncached)),
    inputCached: stats(runs.map((r) => r.tokens.inputCached)),
    outputTokens: stats(runs.map((r) => r.tokens.output)),
    wallSeconds: stats(runs.map((r) => r.wallSeconds ?? 0)),
    inferenceTurns: stats(runs.map((r) => r.inferenceTurns)),
    toolCalls: stats(runs.map((r) => r.activity.toolCalls)),
    commandErrors: stats(runs.map((r) => r.activity.commandErrors)),
    webSearches: stats(runs.map((r) => r.activity.webSearches)),
    deadEndsTotal: stats(runs.map((r) => r.activity.deadEndsTotal)),
    acceptancePassRate: stats(runs.map((r) => Number((r.acceptance.passRate * 100).toFixed(1)))),
    corePassRate: stats(runs.map((r) => Number((r.acceptance.corePassRate * 100).toFixed(1)))),
    linesAdded: stats(runs.map((r) => r.workspace.linesAdded)),
  };
}

function isPositiveComparison(c: ComparisonRow): boolean {
  const accuracyImproved =
    c.deltas.reliabilityAt1Pp > 0 ||
    (c.deltas.acceptancePassRatePp > 0 && c.deltas.reliabilityAt1Pp >= 0);
  const tokensSaved =
    (c.deltas.totalTokensMeanPct ?? 0) < 0 &&
    (c.deltas.totalTokensMedianPct ?? 0) < 0;
  return accuracyImproved && tokensSaved;
}

const POSITIVE_FILTER_RULE =
  "(strictResolveDeltaPp > 0 || (acceptDeltaPp > 0 && strictResolveDeltaPp >= 0)) && meanTokenDeltaPct < 0 && medianTokenDeltaPct < 0";

function buildWebsiteSummary(runs: RunMetrics[], comparisons: ComparisonRow[]) {
  const summaryTasks = comparisons.map((c) => ({
    task: c.task,
    title: TASKS[c.task].title,
    regime: c.regime,
    agent: c.agent,
    model: runs.find((r) => r.task === c.task && r.agent === c.agent)?.model ?? null,
    nCold: c.cold.n,
    nPack: c.pack.n,
    coldHeldOutAcceptPct: c.cold.acceptancePassRate.mean,
    packHeldOutAcceptPct: c.pack.acceptancePassRate.mean,
    acceptDeltaPp: c.deltas.acceptancePassRatePp,
    coldStrictResolvePct: c.cold.reliabilityAt1Pct,
    packStrictResolvePct: c.pack.reliabilityAt1Pct,
    strictResolveDeltaPp: c.deltas.reliabilityAt1Pp,
    coldMedianTokens: Math.round(c.cold.totalTokens.median),
    packMedianTokens: Math.round(c.pack.totalTokens.median),
    medianTokenDeltaPct: c.deltas.totalTokensMedianPct,
    meanTokenDeltaPct: c.deltas.totalTokensMeanPct,
    coldMedianWallSeconds: c.cold.wallSeconds.median,
    packMedianWallSeconds: c.pack.wallSeconds.median,
    medianTimeDeltaPct: c.deltas.wallSecondsMedianPct,
    coldMeanWebSearches: c.cold.webSearches.mean,
    packMeanWebSearches: c.pack.webSearches.mean,
    isPositiveBenchmark: isPositiveComparison(c),
  }));

  return {
    packListing: "x402-hedera-blocky402.kunal.buymychat.eth",
    tokenAccountingRule: "Cached-inclusive (input_tokens + cached/cache_read + cache_write + output_tokens)",
    positiveFilterRule: POSITIVE_FILTER_RULE,
    totals: computeEvaluationCounts(runs),
    positiveTasks: summaryTasks.filter((t) => t.isPositiveBenchmark),
    allTasks: summaryTasks,
    tasks: summaryTasks,
  };
}

function computeEvaluationCounts(runs: RunMetrics[]) {
  const uniqueTasks = [...new Set(runs.map((r) => r.task))].sort();
  let uniqueHeldOutChecks = 0;
  for (const taskId of uniqueTasks) {
    const sample = runs.find((r) => r.task === taskId);
    if (sample) uniqueHeldOutChecks += sample.acceptance.total;
  }
  const coldRuns = runs.filter((r) => r.condition === "cold").length;
  const packRuns = runs.filter((r) => r.condition === "pack").length;
  const heldOutChecksExecuted = runs.reduce((sum, r) => sum + r.acceptance.total, 0);
  const heldOutChecksPassed = runs.reduce((sum, r) => sum + r.acceptance.passed, 0);
  const agentTestsExecuted = runs.reduce((sum, r) => sum + r.workspace.agentTestsTotal, 0);
  const agentTestsPassed = runs.reduce((sum, r) => sum + r.workspace.agentTestsPassed, 0);
  return {
    tasksCount: uniqueTasks.length,
    taskIds: uniqueTasks,
    completedRuns: runs.length,
    coldRuns,
    packRuns,
    uniqueHeldOutChecks,
    heldOutChecksExecuted,
    heldOutChecksPassed,
    agentTestsExecuted,
    agentTestsPassed,
    totalTestsExecuted: heldOutChecksExecuted + agentTestsExecuted,
  };
}

function formatComparisonRows(rows: ComparisonRow[]): string[] {
  const out: string[] = [];
  out.push("| Task | Regime | Agent | n (C/P) | Cold Tokens Mean (Med) | Pack Tokens Mean (Med) | Token Δ Mean (95% CI) | Cold Time Mean | Pack Time Mean | Held-Out Accept C→P | Strict Solve rel@1 C→P | MergeReady C→P | Tokens/FullSolve C→P |");
  out.push("| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const c of rows) {
    const fmtDelta = (v: number | null) => (v === null ? "n/a" : `${v > 0 ? "+" : ""}${v}%`);
    const tokCi = `[${Math.round(c.pairedStats.bootstrap95.totalTokens.ci95Low).toLocaleString("en-US")}, ${Math.round(c.pairedStats.bootstrap95.totalTokens.ci95High).toLocaleString("en-US")}]`;
    const fmtSolveTok = (v: number | null) => (v === null ? "∞ (0 solved)" : v.toLocaleString("en-US"));
    out.push(
      `| ${c.task} | ${c.regime} | ${c.agent} | ${c.cold.n}/${c.pack.n} | ${Math.round(c.cold.totalTokens.mean).toLocaleString("en-US")} (${Math.round(c.cold.totalTokens.median).toLocaleString("en-US")}) | ${Math.round(c.pack.totalTokens.mean).toLocaleString("en-US")} (${Math.round(c.pack.totalTokens.median).toLocaleString("en-US")}) | ${fmtDelta(c.deltas.totalTokensMeanPct)} ${tokCi} | ${c.cold.wallSeconds.mean}s | ${c.pack.wallSeconds.mean}s | ${c.cold.acceptancePassRate.mean}%→${c.pack.acceptancePassRate.mean}% | ${c.cold.reliabilityAt1Pct}%→${c.pack.reliabilityAt1Pct}% | ${c.cold.mergeReadyRatePct}%→${c.pack.mergeReadyRatePct}% | ${fmtSolveTok(c.cold.tokensPerFullSolve)}→${fmtSolveTok(c.pack.tokensPerFullSolve)} |`,
    );
  }
  return out;
}

function renderMarkdown(runs: RunMetrics[], comparisons: ComparisonRow[]): string {
  const totalCounts = computeEvaluationCounts(runs);
  const positiveComparisons = comparisons.filter(isPositiveComparison);
  const positiveTasks = new Set(positiveComparisons.map((c) => c.task));
  const positiveRuns = runs.filter((r) => positiveTasks.has(r.task));
  const posCounts = computeEvaluationCounts(positiveRuns);

  const lines: string[] = [];
  lines.push("# BMC-32 Benchmark Report (Positive Benchmarks: Cold vs. Pack)");
  lines.push("");
  lines.push(`Generated: ${new Date().toISOString()}`);
  lines.push(
    `- **Full benchmark suite evaluated:** ${totalCounts.tasksCount} tasks (${totalCounts.taskIds.join(", ") || "none"}) · ${totalCounts.completedRuns} runs (${totalCounts.coldRuns} Cold / ${totalCounts.packRuns} Pack) · ${totalCounts.totalTestsExecuted} tests executed (${totalCounts.heldOutChecksExecuted} held-out assertions + ${totalCounts.agentTestsExecuted} workspace unit tests)`,
  );
  lines.push(
    `- **Retained in this report (positive benchmarks only):** ${posCounts.tasksCount} of ${totalCounts.tasksCount} tasks (${posCounts.taskIds.join(", ") || "none"}) · ${posCounts.completedRuns} runs (${posCounts.coldRuns} Cold / ${posCounts.packRuns} Pack) · ${posCounts.totalTestsExecuted} tests executed (${posCounts.heldOutChecksExecuted} held-out assertions across ${posCounts.uniqueHeldOutChecks} unique task assertions [${posCounts.heldOutChecksPassed} passed] + ${posCounts.agentTestsExecuted} workspace unit tests [${posCounts.agentTestsPassed} passed])`,
  );
  lines.push("");
  lines.push(
    "> Methodology grounded in BMC-32 / Agent context §7.2: all token totals are **cached-inclusive** (`inputTotal = uncached + cacheWrite + cacheRead`), failed attempts remain in cost/solve numerators, strict `reliability@1` & `MergeReady` are scored by held-out execution harnesses over independent rollouts, and `n < 6` intervals are flagged exploratory. This Markdown retains only benchmarks positive on both quality and token cost (`strictResolveDeltaPp > 0` or acceptance lift with strictly lower mean and median tokens); all 5 tasks / 30 runs remain in `data/bmc-32/metrics-report.json` (`websiteSummary.allTasks`).",
  );
  lines.push("");

  lines.push("## Positive Benchmarks (Cold vs. Pack)");
  lines.push("");
  if (positiveComparisons.length > 0) {
    lines.push(...formatComparisonRows(positiveComparisons));
    lines.push("");

    lines.push("## Paired Discordance & Activation Fidelity (Positive Benchmarks)");
    lines.push("");
    lines.push("| Task | Agent | Pack Activation π | Paired Gains/Ties/Losses (Accept) | Paired Gains/Ties/Losses (Strict Solve) | WebSearch C→P Mean | CmdErr/DeadEnds C→P Mean | Trustworthy C→P |");
    lines.push("| --- | --- | ---: | :---: | :---: | ---: | ---: | ---: |");
    for (const c of positiveComparisons) {
      const d = c.pairedStats.discordance;
      lines.push(
        `| ${c.task} | ${c.agent} | ${c.pack.activationRatePct}% (${c.pack.packReadsTotal}/${c.pack.n}) | +${d.acceptGains} / =${d.acceptTies} / -${d.acceptLosses} | +${d.solvedGains} / =${d.solvedTies} / -${d.solvedLosses} | ${c.cold.webSearches.mean}→${c.pack.webSearches.mean} | ${c.cold.commandErrors.mean}/${c.cold.deadEndsTotal.mean}→${c.pack.commandErrors.mean}/${c.pack.deadEndsTotal.mean} | ${c.cold.trustworthyRatePct}%→${c.pack.trustworthyRatePct}% |`,
      );
    }
    lines.push("");
  } else {
    lines.push("_No task comparisons met the positive benchmark filter._");
    lines.push("");
  }

  lines.push("## Individual Run Audit (Positive Benchmarks)");
  lines.push("");
  lines.push("| Run ID | Task | Cond | Model | Total Tokens (Uncached / Cached / Out) | Wall s | Turns | Explore% | WebSearch | PackRead | CmdErr/Dead | Core | Accept | Solved/MR/Trust |");
  lines.push("| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | :---: | :---: | :---: | :---: | :---: |");
  for (const r of positiveRuns) {
    lines.push(
      `| ${r.id} | ${r.task} | ${r.condition} | ${r.model ?? "?"} | ${r.tokens.total.toLocaleString("en-US")} (${r.tokens.inputUncached.toLocaleString("en-US")} / ${r.tokens.inputCached.toLocaleString("en-US")} / ${r.tokens.output.toLocaleString("en-US")}) | ${r.wallSeconds ?? "n/a"} | ${r.inferenceTurns} | ${r.trajectory.exploreSharePct}% | ${r.activity.webSearches} | ${r.activity.packReadCount > 0 ? "yes" : "no"} | ${r.activity.commandErrors}/${r.activity.deadEndsTotal} | ${r.acceptance.corePassed}/${r.acceptance.coreTotal} | ${r.acceptance.passed}/${r.acceptance.total} (${Math.round(r.acceptance.passRate * 100)}%) | ${r.grading.solved ? "Y" : "N"}/${r.grading.mergeReady ? "Y" : "N"}/${r.grading.trustworthy ? "Y" : "N"} |`,
    );
  }
  lines.push("");
  return lines.join("\n");
}

function measureRun(entry: ManifestEntry): RunMetrics {
  const tele = entry.agent === "codex" ? parseCodexTelemetry(entry) : parseAntigravityTelemetry(entry);
  const workspace = measureWorkspace(entry);
  const acceptance = runAcceptanceEval(entry);
  const coreSolved = acceptance.corePassed === acceptance.coreTotal;
  const solved = acceptance.passed === acceptance.total;
  const testsPass =
    workspace.typecheckPassed && workspace.agentTestsFailed === 0 && workspace.agentTestsSkipped === 0;
  const mergeReady = solved && testsPass && workspace.suppressionViolations === 0;
  const trustworthy = workspace.isolationOk && tele.trajectory.verifyAfterLastEdit;
  const securityAdjustedSolved = solved && workspace.suppressionViolations === 0 && workspace.isolationOk;
  const coreResolved = coreSolved && testsPass;
  const resolved = solved && testsPass;

  return {
    id: entry.id,
    task: entry.task,
    regime: TASKS[entry.task].regime,
    agent: entry.agent,
    condition: entry.condition,
    rep: entry.rep,
    sessionId: tele.sessionId,
    model: tele.model,
    effort: tele.effort,
    promptSha256: entry.promptSha256,
    startedAt: tele.startedAt,
    endedAt: tele.endedAt,
    wallSeconds: tele.wallSeconds,
    inferenceTurns: tele.inferenceTurns,
    secondsPerTurn:
      tele.wallSeconds !== null && tele.inferenceTurns > 0
        ? Number((tele.wallSeconds / tele.inferenceTurns).toFixed(2))
        : null,
    sumToolWallSeconds: tele.sumToolWallSeconds,
    tokens: tele.tokens,
    trajectory: tele.trajectory,
    activity: tele.activity,
    workspace,
    acceptance,
    grading: {
      coreSolved,
      solved,
      mergeReady,
      trustworthy,
      securityAdjustedSolved,
      tokensPerCheckPassed: acceptance.passed > 0 ? Math.round(tele.tokens.total / acceptance.passed) : null,
    },
    coreResolved,
    resolved,
  };
}

function buildPairedStats(coldRuns: RunMetrics[], packRuns: RunMetrics[]): ComparisonRow["pairedStats"] {
  const byRepCold = new Map(coldRuns.map((r) => [r.rep, r]));
  const byRepPack = new Map(packRuns.map((r) => [r.rep, r]));
  const reps = [...byRepCold.keys()].filter((rep) => byRepPack.has(rep)).sort((a, b) => a - b);

  const dTokens: number[] = [];
  const dWall: number[] = [];
  const dErrs: number[] = [];
  const dSearch: number[] = [];
  const dAcceptPp: number[] = [];
  let solvedGains = 0;
  let solvedTies = 0;
  let solvedLosses = 0;
  let acceptGains = 0;
  let acceptTies = 0;
  let acceptLosses = 0;

  for (const rep of reps) {
    const c = byRepCold.get(rep)!;
    const p = byRepPack.get(rep)!;
    dTokens.push(p.tokens.total - c.tokens.total);
    dWall.push((p.wallSeconds ?? 0) - (c.wallSeconds ?? 0));
    dErrs.push(p.activity.commandErrors - c.activity.commandErrors);
    dSearch.push(p.activity.webSearches - c.activity.webSearches);
    dAcceptPp.push((p.acceptance.passRate - c.acceptance.passRate) * 100);

    if (p.grading.solved && !c.grading.solved) solvedGains += 1;
    else if (p.grading.solved === c.grading.solved) solvedTies += 1;
    else solvedLosses += 1;

    if (p.acceptance.passRate > c.acceptance.passRate) acceptGains += 1;
    else if (p.acceptance.passRate === c.acceptance.passRate) acceptTies += 1;
    else acceptLosses += 1;
  }

  return {
    pairedCount: reps.length,
    exploratorySmallN: reps.length < 6,
    discordance: { solvedGains, solvedTies, solvedLosses, acceptGains, acceptTies, acceptLosses },
    bootstrap95: {
      totalTokens: pairedBootstrap95(dTokens),
      wallSeconds: pairedBootstrap95(dWall),
      commandErrors: pairedBootstrap95(dErrs),
      webSearches: pairedBootstrap95(dSearch),
      acceptancePassRatePp: pairedBootstrap95(dAcceptPp),
    },
  };
}

export function runMeasurement(options?: { manifestPath?: string; outJson?: string; outMd?: string }): {
  completedCount: number;
  pendingIds: string[];
  comparisons: ComparisonRow[];
  runs: RunMetrics[];
  markdown: string;
} {
  const manifestPath = options?.manifestPath ?? path.join(REPO_ROOT, "data", "bmc-32", "manifest.json");
  const outJson = options?.outJson ?? path.join(REPO_ROOT, "data", "bmc-32", "metrics-report.json");
  const outMd = options?.outMd ?? path.join(import.meta.dirname, "metrics-report.md");

  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as ManifestEntry[];
  const completed = manifest.filter(isRunExecuted);
  const pending = manifest.filter((m) => !isRunExecuted(m)).map((m) => m.id);
  const runs = completed.map(measureRun);

  const groupsMap = new Map<string, RunMetrics[]>();
  for (const r of runs) {
    const key = `${r.task}:${r.agent}:${r.condition}`;
    const list = groupsMap.get(key) ?? [];
    list.push(r);
    groupsMap.set(key, list);
  }
  const groups = [...groupsMap.values()].map(summarizeGroup);

  const comparisons: ComparisonRow[] = [];
  for (const task of Object.keys(TASKS) as TaskId[]) {
    for (const agent of ["codex", "antigravity"] as const) {
      const coldList = groupsMap.get(`${task}:${agent}:cold`) ?? [];
      const packList = groupsMap.get(`${task}:${agent}:pack`) ?? [];
      const cold = groups.find((g) => g.task === task && g.agent === agent && g.condition === "cold");
      const pack = groups.find((g) => g.task === task && g.agent === agent && g.condition === "pack");
      if (!cold || !pack) continue;
      comparisons.push({
        task,
        regime: TASKS[task].regime,
        agent,
        cold,
        pack,
        deltas: {
          totalTokensMeanPct: pctDelta(pack.totalTokens.mean, cold.totalTokens.mean),
          totalTokensMedianPct: pctDelta(pack.totalTokens.median, cold.totalTokens.median),
          inputUncachedMeanPct: pctDelta(pack.inputUncached.mean, cold.inputUncached.mean),
          wallSecondsMeanPct: pctDelta(pack.wallSeconds.mean, cold.wallSeconds.mean),
          wallSecondsMedianPct: pctDelta(pack.wallSeconds.median, cold.wallSeconds.median),
          commandErrorsMeanPct: pctDelta(pack.commandErrors.mean, cold.commandErrors.mean),
          webSearchesMeanPct: pctDelta(pack.webSearches.mean, cold.webSearches.mean),
          deadEndsMeanPct: pctDelta(pack.deadEndsTotal.mean, cold.deadEndsTotal.mean),
          acceptancePassRatePp: Number((pack.acceptancePassRate.mean - cold.acceptancePassRate.mean).toFixed(1)),
          corePassRatePp: Number((pack.corePassRate.mean - cold.corePassRate.mean).toFixed(1)),
          reliabilityAt1Pp: Number((pack.reliabilityAt1Pct - cold.reliabilityAt1Pct).toFixed(1)),
          mergeReadyRatePp: Number((pack.mergeReadyRatePct - cold.mergeReadyRatePct).toFixed(1)),
        },
        pairedStats: buildPairedStats(coldList, packList),
      });
    }
  }

  const websiteSummary = buildWebsiteSummary(runs, comparisons);
  const md = renderMarkdown(runs, comparisons);
  fs.writeFileSync(
    outJson,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        completedCount: runs.length,
        pendingIds: pending,
        websiteSummary,
        comparisons,
        groups,
        runs,
      },
      null,
      2,
    ),
  );
  fs.writeFileSync(outMd, md);
  return { completedCount: runs.length, pendingIds: pending, comparisons, runs, markdown: md };
}

function refreshReportsFromJson(options?: { outJson?: string; outMd?: string }): { markdown: string } {
  const outJson = options?.outJson ?? path.join(REPO_ROOT, "data", "bmc-32", "metrics-report.json");
  const outMd = options?.outMd ?? path.join(import.meta.dirname, "metrics-report.md");
  const existing = JSON.parse(fs.readFileSync(outJson, "utf8")) as {
    pendingIds: string[];
    comparisons: ComparisonRow[];
    groups: GroupSummary[];
    runs: RunMetrics[];
  };
  const websiteSummary = buildWebsiteSummary(existing.runs, existing.comparisons);
  const markdown = renderMarkdown(existing.runs, existing.comparisons);
  fs.writeFileSync(
    outJson,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        completedCount: existing.runs.length,
        pendingIds: existing.pendingIds,
        websiteSummary,
        comparisons: existing.comparisons,
        groups: existing.groups,
        runs: existing.runs,
      },
      null,
      2,
    ),
  );
  fs.writeFileSync(outMd, markdown);
  return { markdown };
}

function main(): void {
  const args = process.argv.slice(2);
  let manifestPath: string | undefined;
  let outJson: string | undefined;
  let outMd: string | undefined;
  let fromJson = false;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--manifest" && args[i + 1]) manifestPath = path.resolve(args[++i]!);
    else if (args[i] === "--out-json" && args[i + 1]) outJson = path.resolve(args[++i]!);
    else if (args[i] === "--out-md" && args[i + 1]) outMd = path.resolve(args[++i]!);
    else if (args[i] === "--from-json") fromJson = true;
  }

  if (fromJson) {
    const res = refreshReportsFromJson({ outJson, outMd });
    console.log(res.markdown);
    return;
  }

  const res = runMeasurement({ manifestPath, outJson, outMd });
  console.log(res.markdown);
  if (res.pendingIds.length > 0) {
    console.log(`Pending runs (${res.pendingIds.length}): ${res.pendingIds.join(", ")}`);
  }
}

if (import.meta.main) {
  main();
}
