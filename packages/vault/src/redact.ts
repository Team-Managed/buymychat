import fs from "node:fs";
import path from "node:path";
import { EXTRACTION_MODEL, OPENAI_CHAT_URL } from "./constants.ts";
import { hashSessionId } from "./parse.ts";
import type {
  ManualRedactionRule,
  ParsedSession,
  RedactionKind,
  RedactionResult,
  RedactionSpan,
  SessionMetadata,
  Turn,
} from "./types.ts";

export type RedactOptions = {
  repoRoot?: string;
  manualRedactions?: ManualRedactionRule[];
};

export type ContextualPiiOptions = {
  apiKey?: string;
  apiUrl?: string;
  model?: string;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  fetchFn?: typeof fetch;
};

type CompiledManualRule = {
  turnId?: string;
  regex: RegExp;
  reason: string;
};

type CompiledContext = {
  repoRegex: RegExp | null;
  manualRulesByTurn: Map<string, CompiledManualRule[]>;
  globalManualRules: CompiledManualRule[];
};

type CandidateMatch = {
  start: number;
  end: number;
  priority: number;
  kind: RedactionKind;
  reason: string;
  replacement: string;
};

type TextSpan = {
  start: number;
  end: number;
  kind: RedactionKind;
  reason: string;
};

type RedactedStringResult = {
  value: string;
  spans: TextSpan[];
};

const REDACTED_PLACEHOLDERS: Record<Exclude<RedactionKind, "dropped_tool_result">, string> = {
  email: "[REDACTED:email]",
  path: "[REDACTED:path]",
  secret: "[REDACTED:secret]",
  account_id: "[REDACTED:account_id]",
  manual: "[REDACTED:manual]",
};

const SENSITIVE_ACCOUNT_KEYS = new Set([
  "accountuuid",
  "organizationuuid",
  "owneraccountuuid",
  "accountid",
  "account_id",
  "requestid",
  "request_id",
]);

const SENSITIVE_SECRET_KEYS = new Set([
  "apikey",
  "api_key",
  "privatekey",
  "private_key",
  "secret",
  "token",
  "password",
  "authorization",
  "csrftoken",
  "csrf_token",
  "antigravity_csrf_token",
  "x-antigravity-csrf-token",
  "x-codeium-csrf-token",
]);

const WIN_HOME_PATH_RE =
  /(?:file:\/\/\/)?[A-Za-z]:(?:\\+|\/)[Uu]sers(?:\\+|\/)[^\s"'`<>|()[\]{}\\][^\s"'`<>|()[\]{}]*/g;
const POSIX_HOME_PATH_RE =
  /(?:(?<=\\[rnt])|(?<![A-Za-z0-9._:-]))(?:file:\/\/\/)?\/(?:Users|home)\/[^\s"'`<>|()[\]{}\\][^\s"'`<>|()[\]{}]*/g;
const PEM_KEY_RE =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g;
const DER_KEY_RE =
  /\b(?:302e020100300506032b6570|3030020100300706052b8104000a)[0-9a-fA-F]{32,}\b/g;
// 64 or more hex digits: a key, or a longer run that starts like one (the issue's grep has no end boundary).
const HEX64_RE = /\b0x[0-9a-fA-F]{64,}/g;
// Claude Code names folders after a path with "/" turned into "-": /Users/<name>/repo -> -Users-<name>-repo.
// The rest of the path after it (session ids, scratch files) goes too.
const DASHED_HOME_PATH_RE =
  /(?:\b[A-Za-z]-|(?<![A-Za-z0-9-]))-(?:Users|home)-[A-Za-z0-9._-]+(?:[\\/][^\s"'`<>|()[\]{}]*)?/g;
const API_TOKEN_RE =
  /\b(?:sk-ant-[A-Za-z0-9_-]{8,}|sk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|lin_api_[A-Za-z0-9]{16,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|AQ\.[A-Za-z0-9._-]{29,}[A-Za-z0-9_-])\b/g;
const CREDENTIAL_URL_RE = /([a-z][a-z0-9+.-]*:\/\/)(?!\[REDACTED:)([^:\s"'`<>@/]+:[^@\s"'`<>]+)(@)/gi;
const BEARER_RE = /\b(Bearer\s+)([A-Za-z0-9._~+/-]{12,}=*)/g;
const ENV_SECRET_RE =
  /(?:(?<=\\[rnt])|(?<![A-Za-z0-9_]))([A-Z0-9_]*(?:API_KEY|PRIVATE_KEY|SECRET|TOKEN|PASSWORD|MNEMONIC|AUTH_HEADER|RPC_URL)[A-Z0-9_]*\s*=\s*)(?!\[REDACTED:)("[^"\r\n]+"|'[^'\r\n]+'|[^\s"'`#\r\n\\]+)/g;
const CSRF_TOKEN_RE =
  /(?:(?<=\\[rnt])|(?<![A-Za-z0-9_]))((?:ANTIGRAVITY_CSRF_TOKEN|x-antigravity-csrf-token|x-codeium-csrf-token)(?:\s*[:=]\s*|\s{2,})["']?)(?!\[REDACTED:)([A-Za-z0-9._-]{8,})/gi;
// Hedera account and token IDs (0.0.x) are public on-chain, so they are kept on purpose.
const LABELED_ACCOUNT_RE =
  /(?:(?<=\\[rnt])|(?<![A-Za-z0-9_]))((?:accountUuid|organizationUuid|ownerAccountUuid|requestId|request_id)\s*[:=]\s*["']?)(?!\[REDACTED:)([A-Za-z0-9._-]{4,})/g;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const ENTROPY_TOKEN_RE = /(?<![A-Za-z0-9/\\._-])([A-Za-z0-9_~+/=-]{24,})(?![A-Za-z0-9/\\._-])/g;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALL_CAPS_CONST_RE = /^[A-Z][A-Z0-9_]+$/;
const HEX_ONLY_RE = /^[0-9a-fA-F]+$/;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function shannonEntropy(value: string): number {
  const counts = new Map<string, number>();
  for (let i = 0; i < value.length; i++) {
    const ch = value[i]!;
    counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  let entropy = 0;
  for (const count of counts.values()) {
    const p = count / value.length;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

function isHighEntropySecretToken(token: string): boolean {
  if (token.length < 24 || token.startsWith("[REDACTED:")) {
    return false;
  }
  if (UUID_RE.test(token) || ALL_CAPS_CONST_RE.test(token)) {
    return false;
  }
  // Ignore 40-char git SHA-1 commit hashes and 64-char sha256 digests unless prefixed (handled by HEX64_RE)
  if (HEX_ONLY_RE.test(token) && token.length <= 64) {
    return false;
  }
  const hasDigit = /\d/.test(token);
  const hasUpper = /[A-Z]/.test(token);
  const hasLower = /[a-z]/.test(token);
  if (!hasDigit || (!hasUpper && !hasLower)) {
    return false;
  }
  const hasMixedOrSymbol = (hasUpper && hasLower) || /[+/=]/.test(token);
  if (!hasMixedOrSymbol) {
    return false;
  }
  return shannonEntropy(token) >= 3.8;
}

function trimTrailingPathPunctuation(rawPath: string): { pathPart: string; trimmedChars: number } {
  let end = rawPath.length;
  while (end > 0) {
    const ch = rawPath[end - 1];
    if (ch === "." || ch === "," || ch === ";" || ch === ":" || ch === "\\") {
      end--;
    } else {
      break;
    }
  }
  return {
    pathPart: rawPath.slice(0, end),
    trimmedChars: rawPath.length - end,
  };
}

function buildRepoPathRegex(repoRoot: string): RegExp | null {
  // path.resolve would glue a Windows root onto the cwd on macOS/Linux (and a POSIX root onto C: on Windows).
  const absolute = path.win32.isAbsolute(repoRoot) ? repoRoot : path.resolve(repoRoot);
  const normalized = absolute.replaceAll("\\", "/").replace(/\/+$/, "");
  if (!normalized) {
    return null;
  }

  const sep = "(?:\\\\+|\\/)";
  const windowsMatch = normalized.match(/^([A-Za-z]:)(?:\/(.*))?$/);
  let rootPattern: string;
  if (windowsMatch?.[1]) {
    const drive = escapeRegExp(windowsMatch[1]);
    const restSegments = (windowsMatch[2] ?? "").split("/").filter(Boolean).map(escapeRegExp);
    rootPattern = restSegments.length > 0 ? `${drive}${sep}${restSegments.join(sep)}` : `${drive}`;
  } else {
    const segments = normalized.split("/").filter(Boolean).map(escapeRegExp);
    if (segments.length === 0) {
      return null;
    }
    rootPattern = `\\/${segments.join(sep)}`;
  }

  const tailPattern = `(?:${sep}[^\\s"'<>|()[\\]{}]*)?`;
  const flags = process.platform === "win32" || /^[A-Za-z]:/.test(normalized) ? "gi" : "g";
  // The lookahead stops "/repo" from matching inside a sibling folder like "/repo-old".
  return new RegExp(`(?:file:\\/\\/\\/)?${rootPattern}(?![\\w-]|\\.[\\w-])(${tailPattern})`, flags);
}

function compileContext(options: RedactOptions): CompiledContext {
  const repoRegex = options.repoRoot ? buildRepoPathRegex(options.repoRoot) : null;
  const manualRulesByTurn = new Map<string, CompiledManualRule[]>();
  const globalManualRules: CompiledManualRule[] = [];

  for (const rule of options.manualRedactions ?? []) {
    if (!rule.pattern) {
      continue;
    }
    const compiled: CompiledManualRule = {
      ...(rule.turnId ? { turnId: rule.turnId } : {}),
      regex: new RegExp(escapeRegExp(rule.pattern), "g"),
      reason: rule.reason || "Manual redaction rule",
    };
    if (rule.turnId) {
      const list = manualRulesByTurn.get(rule.turnId) ?? [];
      list.push(compiled);
      manualRulesByTurn.set(rule.turnId, list);
    } else {
      globalManualRules.push(compiled);
    }
  }

  return { repoRegex, manualRulesByTurn, globalManualRules };
}

function addRegexMatches(
  text: string,
  regex: RegExp,
  priority: number,
  build: (match: RegExpExecArray) => Omit<CandidateMatch, "priority"> | null,
  out: CandidateMatch[],
): void {
  regex.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    if (match[0].length === 0) {
      regex.lastIndex++;
      continue;
    }
    const built = build(match);
    if (built && built.end > built.start) {
      out.push({ ...built, priority });
    }
  }
}

function insertDisjointInterval(intervals: Array<[number, number]>, start: number, end: number): boolean {
  let lo = 0;
  let hi = intervals.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (intervals[mid]![0] < start) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  if (lo > 0 && intervals[lo - 1]![1] > start) {
    return false;
  }
  if (lo < intervals.length && intervals[lo]![0] < end) {
    return false;
  }
  intervals.splice(lo, 0, [start, end]);
  return true;
}

function redactString(text: string, turnId: string, ctx: CompiledContext): RedactedStringResult {
  if (text.length === 0) {
    return { value: text, spans: [] };
  }

  const candidates: CandidateMatch[] = [];
  const hasSlashOrColon = text.includes("/") || text.includes("\\") || text.includes(":");
  const hasEquals = text.includes("=");
  const hasAt = text.includes("@");

  if (ctx.repoRegex && hasSlashOrColon) {
    addRegexMatches(
      text,
      ctx.repoRegex,
      1,
      (match) => {
        const { pathPart, trimmedChars } = trimTrailingPathPunctuation(match[0]);
        if (!pathPart) {
          return null;
        }
        const rawSuffix = match[1] ?? "";
        const trimmedSuffix =
          trimmedChars > 0 ? rawSuffix.slice(0, Math.max(0, rawSuffix.length - trimmedChars)) : rawSuffix;
        const rel = trimmedSuffix.replace(/\\+/g, "/").replace(/^\/+/, "");
        return {
          start: match.index,
          end: match.index + pathPart.length,
          kind: "path",
          reason: "Rewrote repository path to repo-relative",
          replacement: rel.length > 0 ? rel : ".",
        };
      },
      candidates,
    );
  }

  if (hasSlashOrColon) {
    addRegexMatches(
      text,
      WIN_HOME_PATH_RE,
      2,
      (match) => {
        const { pathPart } = trimTrailingPathPunctuation(match[0]);
        return {
          start: match.index,
          end: match.index + pathPart.length,
          kind: "path",
          reason: "Redacted non-repository Windows user path",
          replacement: REDACTED_PLACEHOLDERS.path,
        };
      },
      candidates,
    );

    addRegexMatches(
      text,
      POSIX_HOME_PATH_RE,
      2,
      (match) => {
        const { pathPart } = trimTrailingPathPunctuation(match[0]);
        return {
          start: match.index,
          end: match.index + pathPart.length,
          kind: "path",
          reason: "Redacted non-repository POSIX home path",
          replacement: REDACTED_PLACEHOLDERS.path,
        };
      },
      candidates,
    );
  }

  if (text.includes("-Users-") || text.includes("-home-")) {
    addRegexMatches(
      text,
      DASHED_HOME_PATH_RE,
      2,
      (match) => ({
        start: match.index,
        end: match.index + match[0].length,
        kind: "path",
        reason: "Redacted home path in Claude Code folder-name form",
        replacement: REDACTED_PLACEHOLDERS.path,
      }),
      candidates,
    );
  }

  if (text.includes("PRIVATE KEY-----")) {
    addRegexMatches(
      text,
      PEM_KEY_RE,
      3,
      (match) => ({
        start: match.index,
        end: match.index + match[0].length,
        kind: "secret",
        reason: "Redacted PEM private key block",
        replacement: REDACTED_PLACEHOLDERS.secret,
      }),
      candidates,
    );
  }

  if (text.includes("302e020100") || text.includes("3030020100")) {
    addRegexMatches(
      text,
      DER_KEY_RE,
      3,
      (match) => ({
        start: match.index,
        end: match.index + match[0].length,
        kind: "secret",
        reason: "Redacted Hedera DER private key",
        replacement: REDACTED_PLACEHOLDERS.secret,
      }),
      candidates,
    );
  }

  if (text.includes("0x")) {
    addRegexMatches(
      text,
      HEX64_RE,
      3,
      (match) => ({
        start: match.index,
        end: match.index + match[0].length,
        kind: "secret",
        reason: "Redacted 64-hex private key",
        replacement: REDACTED_PLACEHOLDERS.secret,
      }),
      candidates,
    );
  }

  if (
    text.includes("sk-") ||
    text.includes("gh") ||
    text.includes("lin_api_") ||
    text.includes("AKIA") ||
    text.includes("AIza") ||
    text.includes("AQ.")
  ) {
    addRegexMatches(
      text,
      API_TOKEN_RE,
      3,
      (match) => ({
        start: match.index,
        end: match.index + match[0].length,
        kind: "secret",
        reason: "Redacted API token",
        replacement: REDACTED_PLACEHOLDERS.secret,
      }),
      candidates,
    );
  }

  if (hasAt && text.includes("://")) {
    addRegexMatches(
      text,
      CREDENTIAL_URL_RE,
      3,
      (match) => {
        const scheme = match[1] ?? "";
        const creds = match[2] ?? "";
        return {
          start: match.index + scheme.length,
          end: match.index + scheme.length + creds.length,
          kind: "secret",
          reason: "Redacted URL credentials",
          replacement: REDACTED_PLACEHOLDERS.secret,
        };
      },
      candidates,
    );
  }

  if (text.includes("Bearer ")) {
    addRegexMatches(
      text,
      BEARER_RE,
      3,
      (match) => {
        const prefix = match[1] ?? "";
        const token = match[2] ?? "";
        return {
          start: match.index + prefix.length,
          end: match.index + prefix.length + token.length,
          kind: "secret",
          reason: "Redacted Bearer token",
          replacement: REDACTED_PLACEHOLDERS.secret,
        };
      },
      candidates,
    );
  }

  if (hasEquals) {
    addRegexMatches(
      text,
      ENV_SECRET_RE,
      3,
      (match) => {
        const prefix = match[1] ?? "";
        const value = match[2] ?? "";
        return {
          start: match.index + prefix.length,
          end: match.index + prefix.length + value.length,
          kind: "secret",
          reason: "Redacted sensitive environment variable value",
          replacement: REDACTED_PLACEHOLDERS.secret,
        };
      },
      candidates,
    );
  }

  if (text.includes("csrf") || text.includes("CSRF")) {
    addRegexMatches(
      text,
      CSRF_TOKEN_RE,
      3,
      (match) => {
        const prefix = match[1] ?? "";
        const value = match[2] ?? "";
        return {
          start: match.index + prefix.length,
          end: match.index + prefix.length + value.length,
          kind: "secret",
          reason: "Redacted local agent CSRF token",
          replacement: REDACTED_PLACEHOLDERS.secret,
        };
      },
      candidates,
    );
  }

  if (
    text.includes("Uuid") ||
    text.includes("requestId") ||
    text.includes("request_id")
  ) {
    addRegexMatches(
      text,
      LABELED_ACCOUNT_RE,
      4,
      (match) => {
        const prefix = match[1] ?? "";
        const value = match[2] ?? "";
        return {
          start: match.index + prefix.length,
          end: match.index + prefix.length + value.length,
          kind: "account_id",
          reason: "Redacted labeled account identifier",
          replacement: REDACTED_PLACEHOLDERS.account_id,
        };
      },
      candidates,
    );
  }

  if (hasAt) {
    addRegexMatches(
      text,
      EMAIL_RE,
      5,
      (match) => ({
        start: match.index,
        end: match.index + match[0].length,
        kind: "email",
        reason: "Redacted email address",
        replacement: REDACTED_PLACEHOLDERS.email,
      }),
      candidates,
    );
  }

  if (text.length >= 24) {
    addRegexMatches(
      text,
      ENTROPY_TOKEN_RE,
      6,
      (match) => {
        const token = match[1] ?? "";
        if (!isHighEntropySecretToken(token)) {
          return null;
        }
        return {
          start: match.index,
          end: match.index + token.length,
          kind: "secret",
          reason: "Redacted high-entropy secret token",
          replacement: REDACTED_PLACEHOLDERS.secret,
        };
      },
      candidates,
    );
  }

  const turnManualRules = ctx.manualRulesByTurn.get(turnId);
  const manualRules =
    turnManualRules && ctx.globalManualRules.length > 0
      ? [...ctx.globalManualRules, ...turnManualRules]
      : turnManualRules ?? ctx.globalManualRules;

  for (const rule of manualRules) {
    addRegexMatches(
      text,
      rule.regex,
      7,
      (match) => ({
        start: match.index,
        end: match.index + match[0].length,
        kind: "manual",
        reason: rule.reason,
        replacement: REDACTED_PLACEHOLDERS.manual,
      }),
      candidates,
    );
  }

  if (candidates.length === 0) {
    return { value: text, spans: [] };
  }

  candidates.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    if (a.start !== b.start) return a.start - b.start;
    return b.end - b.start - (a.end - a.start);
  });

  const acceptedIntervals: Array<[number, number]> = [];
  const accepted: CandidateMatch[] = [];
  for (const candidate of candidates) {
    if (insertDisjointInterval(acceptedIntervals, candidate.start, candidate.end)) {
      accepted.push(candidate);
    }
  }
  accepted.sort((a, b) => a.start - b.start);

  let cursor = 0;
  let output = "";
  const spans: TextSpan[] = [];
  for (const item of accepted) {
    output += text.slice(cursor, item.start);
    const start = output.length;
    output += item.replacement;
    const end = output.length;
    spans.push({
      start,
      end,
      kind: item.kind,
      reason: item.reason,
    });
    cursor = item.end;
  }
  output += text.slice(cursor);

  return { value: output, spans };
}

function redactUnknown(
  value: unknown,
  fieldPath: string,
  turnId: string,
  ctx: CompiledContext,
  spansOut: RedactionSpan[],
): unknown {
  if (typeof value === "string") {
    const res = redactString(value, turnId, ctx);
    for (const span of res.spans) {
      spansOut.push({
        turnId,
        start: 0,
        end: 0,
        kind: span.kind,
        reason: `${fieldPath}: ${span.reason}`,
      });
    }
    return res.value;
  }
  if (Array.isArray(value)) {
    return value.map((item, idx) =>
      redactUnknown(item, `${fieldPath}[${idx}]`, turnId, ctx, spansOut),
    );
  }
  if (typeof value === "object" && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      const normalizedKey = k.toLowerCase();
      const childPath = `${fieldPath}.${k}`;
      if (typeof v === "string" && v.length > 0 && !v.startsWith("[REDACTED:")) {
        if (SENSITIVE_ACCOUNT_KEYS.has(normalizedKey)) {
          out[k] = REDACTED_PLACEHOLDERS.account_id;
          spansOut.push({
            turnId,
            start: 0,
            end: 0,
            kind: "account_id",
            reason: `${childPath}: Redacted sensitive account key`,
          });
          continue;
        }
        if (SENSITIVE_SECRET_KEYS.has(normalizedKey)) {
          out[k] = REDACTED_PLACEHOLDERS.secret;
          spansOut.push({
            turnId,
            start: 0,
            end: 0,
            kind: "secret",
            reason: `${childPath}: Redacted sensitive secret key`,
          });
          continue;
        }
      }
      out[k] = redactUnknown(v, childPath, turnId, ctx, spansOut);
    }
    return out;
  }
  return value;
}

export function loadManualRedactions(
  filePath: string = path.resolve(process.cwd(), "data", "redactions.json"),
): ManualRedactionRule[] {
  if (!fs.existsSync(filePath)) {
    return [];
  }
  const parsed: unknown = JSON.parse(fs.readFileSync(filePath, "utf8"));
  if (!Array.isArray(parsed)) {
    throw new Error(`Invalid manual redactions file at ${filePath}: expected a JSON array`);
  }
  const rules: ManualRedactionRule[] = [];
  for (const entry of parsed) {
    if (
      typeof entry === "object" &&
      entry !== null &&
      "pattern" in entry &&
      typeof entry.pattern === "string"
    ) {
      rules.push({
        ...(typeof (entry as { turnId?: unknown }).turnId === "string"
          ? { turnId: (entry as { turnId: string }).turnId }
          : {}),
        pattern: entry.pattern,
        reason:
          typeof (entry as { reason?: unknown }).reason === "string"
            ? (entry as { reason: string }).reason
            : "Manual redaction",
      });
    }
  }
  return rules;
}

export function redact(turns: Turn[], options: RedactOptions = {}): RedactionResult {
  const ctx = compileContext(options);
  const spans: RedactionSpan[] = [];

  const redactedTurns = turns.map((turn) => {
    const textResult = redactString(turn.text, turn.id, ctx);
    for (const span of textResult.spans) {
      spans.push({
        turnId: turn.id,
        start: span.start,
        end: span.end,
        kind: span.kind,
        reason: span.reason,
      });
    }

    let cwdRel = turn.cwdRel;
    if (typeof cwdRel === "string") {
      const cwdResult = redactString(cwdRel, turn.id, ctx);
      cwdRel = cwdResult.value;
      for (const span of cwdResult.spans) {
        spans.push({
          turnId: turn.id,
          start: 0,
          end: 0,
          kind: span.kind,
          reason: `cwdRel: ${span.reason}`,
        });
      }
    }

    const toolInput =
      turn.toolInput !== undefined
        ? redactUnknown(turn.toolInput, "toolInput", turn.id, ctx, spans)
        : undefined;

    return {
      ...turn,
      text: textResult.value,
      ...(cwdRel !== undefined ? { cwdRel } : {}),
      ...(toolInput !== undefined ? { toolInput } : {}),
    };
  });

  return { turns: redactedTurns, spans };
}

type PiiFinding = {
  turnId: string;
  exactSubstring: string;
  category: string;
  reason: string;
};

function parsePiiFindings(rawText: string): PiiFinding[] {
  const parsed = JSON.parse(rawText) as { findings?: unknown };
  if (!Array.isArray(parsed.findings)) {
    return [];
  }
  const findings: PiiFinding[] = [];
  for (const item of parsed.findings as unknown[]) {
    if (
      typeof item === "object" &&
      item !== null &&
      "turnId" in item &&
      "exactSubstring" in item &&
      typeof item.turnId === "string" &&
      typeof item.exactSubstring === "string" &&
      item.exactSubstring.length > 0 &&
      !item.exactSubstring.includes("[REDACTED:")
    ) {
      const category =
        "category" in item && typeof item.category === "string" ? item.category : "pii";
      const reason =
        "reason" in item && typeof item.reason === "string" ? item.reason : "contextual PII";
      findings.push({
        turnId: item.turnId,
        exactSubstring: item.exactSubstring,
        category,
        reason,
      });
    }
  }
  return findings;
}

function applyPiiFindingsToTurns(
  baseResult: RedactionResult,
  findings: PiiFinding[],
): RedactionResult {
  const findingsByTurn = new Map<string, PiiFinding[]>();
  for (const f of findings) {
    const list = findingsByTurn.get(f.turnId) ?? [];
    list.push(f);
    findingsByTurn.set(f.turnId, list);
  }

  const nextSpans: RedactionSpan[] = baseResult.spans.map((s) => ({ ...s }));
  const nextTurns = baseResult.turns.map((turn) => {
    const turnFindings = findingsByTurn.get(turn.id);
    if (!turnFindings || turnFindings.length === 0) {
      return turn;
    }

    const placeholderIntervals = nextSpans
      .filter((s) => s.turnId === turn.id && s.end > s.start)
      .map((s): [number, number] => [s.start, s.end]);

    const matches: Array<{ start: number; end: number; kind: RedactionKind; reason: string; replacement: string }> = [];
    const intervals = [...placeholderIntervals].sort((a, b) => a[0] - b[0]);

    for (const f of turnFindings) {
      const regex = new RegExp(escapeRegExp(f.exactSubstring), "g");
      let m: RegExpExecArray | null;
      while ((m = regex.exec(turn.text)) !== null) {
        const start = m.index;
        const end = start + m[0].length;
        if (insertDisjointInterval(intervals, start, end)) {
          const kind: RedactionKind = f.category === "email" ? "email" : "manual";
          matches.push({
            start,
            end,
            kind,
            reason: `LLM contextual PII: ${f.category} (${f.reason})`,
            replacement: kind === "email" ? REDACTED_PLACEHOLDERS.email : REDACTED_PLACEHOLDERS.manual,
          });
        }
      }
    }

    const toolInput =
      turn.toolInput === undefined
        ? undefined
        : replacePiiInValue(turn.toolInput, "toolInput", turnFindings, turn.id, nextSpans);
    if (matches.length === 0) {
      return toolInput === undefined ? turn : { ...turn, toolInput };
    }
    matches.sort((a, b) => a.start - b.start);

    // Shift existing text spans for this turn accurately before rebuilding text
    const existingTextSpans = nextSpans.filter((s) => s.turnId === turn.id && s.end > s.start);
    let cursor = 0;
    let output = "";
    const addedSpans: RedactionSpan[] = [];
    const originalStarts = existingTextSpans.map((s) => s.start);

    for (const m of matches) {
      output += turn.text.slice(cursor, m.start);
      const repStart = output.length;
      output += m.replacement;
      const repEnd = output.length;
      const delta = m.replacement.length - (m.end - m.start);

      for (let i = 0; i < existingTextSpans.length; i++) {
        if (originalStarts[i]! >= m.end) {
          existingTextSpans[i]!.start += delta;
          existingTextSpans[i]!.end += delta;
        }
      }
      addedSpans.push({
        turnId: turn.id,
        start: repStart,
        end: repEnd,
        kind: m.kind,
        reason: m.reason,
      });
      cursor = m.end;
    }
    output += turn.text.slice(cursor);

    nextSpans.push(...addedSpans);
    return { ...turn, text: output, ...(toolInput !== undefined ? { toolInput } : {}) };
  });

  return { turns: nextTurns, spans: nextSpans };
}

const PLACEHOLDER_SPLIT_RE = /(\[REDACTED:[a-z_]+\])/;

// Tool inputs are structured, so spans there carry the field path in `reason` and 0/0 offsets, like redact().
function replacePiiInValue(
  value: unknown,
  fieldPath: string,
  findings: PiiFinding[],
  turnId: string,
  spansOut: RedactionSpan[],
): unknown {
  if (typeof value === "string") {
    let out = value;
    for (const f of findings) {
      // Odd indexes are existing [REDACTED:*] placeholders; only the text between them is searched.
      const parts = out.split(PLACEHOLDER_SPLIT_RE);
      let hit = false;
      const kind: RedactionKind = f.category === "email" ? "email" : "manual";
      for (let i = 0; i < parts.length; i += 2) {
        if (parts[i]!.includes(f.exactSubstring)) {
          parts[i] = parts[i]!.split(f.exactSubstring).join(REDACTED_PLACEHOLDERS[kind]);
          hit = true;
        }
      }
      if (hit) {
        out = parts.join("");
        spansOut.push({
          turnId,
          start: 0,
          end: 0,
          kind,
          reason: `${fieldPath}: LLM contextual PII: ${f.category} (${f.reason})`,
        });
      }
    }
    return out;
  }
  if (Array.isArray(value)) {
    return value.map((item, idx) => replacePiiInValue(item, `${fieldPath}[${idx}]`, findings, turnId, spansOut));
  }
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, replacePiiInValue(v, `${fieldPath}.${k}`, findings, turnId, spansOut)]),
    );
  }
  return value;
}

const PII_SYSTEM_PROMPT =
  "Identify remaining personal names, client/company names, or email addresses in these pre-redacted coding session items. Each item has a turnId and a text (a message, a tool result, or a tool input as JSON). Ignore technical identifiers, library names, and [REDACTED:*] markers. Give exactSubstring exactly as it appears, and list each distinct value once per turnId. Return an empty findings list if there are none.";

const PII_OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    findings: {
      type: "array",
      items: {
        type: "object",
        properties: {
          turnId: { type: "string" },
          exactSubstring: { type: "string" },
          category: { type: "string", enum: ["person_name", "client_detail", "email"] },
          reason: { type: "string" },
        },
        required: ["turnId", "exactSubstring", "category", "reason"],
        additionalProperties: false,
      },
    },
  },
  required: ["findings"],
  additionalProperties: false,
};

// Batches are sized by characters, not turns: one file read can be larger than forty short messages.
const PII_CHUNK_CHARS = 20_000;
const PII_CHUNK_OVERLAP = 200;
const PII_BATCH_CHARS = 60_000;
const PII_MAX_TOKENS = 16_000;

type PiiItem = { turnId: string; text: string };

function buildPiiBatches(turns: Turn[]): PiiItem[][] {
  const items: PiiItem[] = [];
  for (const turn of turns) {
    for (const text of [turn.text, turn.toolInput === undefined ? "" : JSON.stringify(turn.toolInput)]) {
      // Overlapping chunks, so a name cut at a chunk edge is still whole in one of them.
      for (let start = 0; start < text.length; start += PII_CHUNK_CHARS - PII_CHUNK_OVERLAP) {
        const chunk = text.slice(start, start + PII_CHUNK_CHARS);
        if (chunk.trim()) {
          items.push({ turnId: turn.id, text: chunk });
        }
        if (start + PII_CHUNK_CHARS >= text.length) {
          break;
        }
      }
    }
  }

  const batches: PiiItem[][] = [];
  let current: PiiItem[] = [];
  let size = 0;
  for (const item of items) {
    if (current.length > 0 && size + item.text.length > PII_BATCH_CHARS) {
      batches.push(current);
      current = [];
      size = 0;
    }
    current.push(item);
    size += item.text.length;
  }
  if (current.length > 0) {
    batches.push(current);
  }
  return batches;
}

const RETRYABLE_HTTP_STATUS = new Set([429, 500, 502, 503, 504]);

async function fetchWithRetry(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  maxRetries: number,
  baseDelayMs: number,
): Promise<Response> {
  let attempt = 0;
  while (true) {
    const response = await fetchImpl(url, init);
    if (response.ok || !RETRYABLE_HTTP_STATUS.has(response.status) || attempt >= maxRetries) {
      return response;
    }
    const delayMs = baseDelayMs * 2 ** attempt;
    attempt++;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
}

/**
 * Post-redaction contextual PII pass using a small OpenAI model (EXTRACTION_MODEL, or OPENAI_MODEL).
 * Always operates strictly on already secret-stripped turns so raw secrets never leave the machine.
 */
export async function redactContextualPii(
  baseResult: RedactionResult,
  options: ContextualPiiOptions = {},
): Promise<RedactionResult> {
  const apiKey = options.apiKey ?? process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error("OPENAI_API_KEY is required for contextual PII redaction.");
  }

  const batches = buildPiiBatches(baseResult.turns);
  if (batches.length === 0) {
    return baseResult;
  }

  const fetchImpl = options.fetchFn ?? fetch;
  const maxRetries = options.maxRetries ?? 3;
  const retryBaseDelayMs = options.retryBaseDelayMs ?? 1000;

  const findPii = async (batch: PiiItem[]): Promise<PiiFinding[]> => {
    const response = await fetchWithRetry(
      fetchImpl,
      options.apiUrl ?? OPENAI_CHAT_URL,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: options.model ?? process.env.OPENAI_MODEL ?? EXTRACTION_MODEL,
          // Spotting names is a light task; low effort keeps the model's thinking tokens (billed as output) small.
          reasoning_effort: "low",
          max_completion_tokens: PII_MAX_TOKENS,
          response_format: {
            type: "json_schema",
            json_schema: { name: "pii_findings", strict: true, schema: PII_OUTPUT_SCHEMA },
          },
          messages: [
            { role: "developer", content: PII_SYSTEM_PROMPT },
            { role: "user", content: JSON.stringify(batch) },
          ],
        }),
      },
      maxRetries,
      retryBaseDelayMs,
    );

    if (!response.ok) {
      let detail = "";
      try {
        const errPayload = (await response.json()) as { error?: { type?: string; message?: string } };
        if (errPayload?.error?.message) {
          detail = `: ${errPayload.error.message}`;
        }
      } catch {
        // Ignore unparseable error bodies
      }
      throw new Error(`Contextual PII pass failed with HTTP ${response.status}${detail}`);
    }

    const payload = (await response.json()) as {
      choices?: Array<{ finish_reason?: string; message?: { content?: string | null; refusal?: string | null } }>;
    };
    const choice = payload.choices?.[0];
    if (choice?.finish_reason === "length" && batch.length > 1) {
      // Too many findings for one reply: split the batch and ask again.
      const half = Math.ceil(batch.length / 2);
      return [...(await findPii(batch.slice(0, half))), ...(await findPii(batch.slice(half)))];
    }
    const content = choice?.message?.content;
    if (choice?.finish_reason !== "stop" || typeof content !== "string" || choice.message?.refusal) {
      // Fail closed: a cut-off or refused reply could leave names in the output.
      const why = choice?.message?.refusal ? "refusal" : `finish_reason: ${choice?.finish_reason}`;
      throw new Error(`Contextual PII pass got an incomplete reply (${why})`);
    }
    return parsePiiFindings(content);
  };

  const allFindings: PiiFinding[] = [];
  for (const batch of batches) {
    allFindings.push(...(await findPii(batch)));
  }

  if (allFindings.length === 0) {
    return baseResult;
  }
  return applyPiiFindingsToTurns(baseResult, allFindings);
}

export async function redactWithPii(
  turns: Turn[],
  options: RedactOptions & ContextualPiiOptions = {},
): Promise<RedactionResult> {
  const baseResult = redact(turns, options);
  return redactContextualPii(baseResult, options);
}

/** Session metadata safe to write out: no raw session ids, project ids or file paths. */
export type RedactedSessionMeta = Pick<
  SessionMetadata,
  "sessionHash" | "source" | "synthetic" | "title" | "summary" | "createTime" | "updateTime"
> & { parentSessionHash?: string; rootSessionHash?: string };

/**
 * Redacts a parsed session for output. The agent writes the title and summary from the chat itself,
 * so they go through the same redaction as the turns; raw conversation ids are replaced by their hashes.
 */
export async function redactSession(
  session: ParsedSession,
  options: RedactOptions & ContextualPiiOptions = {},
): Promise<RedactionResult & { meta: RedactedSessionMeta }> {
  const { meta } = session;
  const metaId = (field: string) => `${meta.sessionHash}:meta:${field}`;
  const metaTurns: Turn[] = (["title", "summary"] as const).flatMap((field) => {
    const text = meta[field];
    return text
      ? [{ id: metaId(field), parentId: null, sessionHash: meta.sessionHash, role: "assistant" as const, text, timestamp: "" }]
      : [];
  });

  const result = await redactWithPii([...session.turns, ...metaTurns], options);
  const isMetaId = (id: string) => id.startsWith(metaId(""));
  const title = result.turns.find((t) => t.id === metaId("title"))?.text;
  const summary = result.turns.find((t) => t.id === metaId("summary"))?.text;

  return {
    meta: {
      sessionHash: meta.sessionHash,
      source: meta.source,
      synthetic: meta.synthetic,
      ...(title ? { title } : {}),
      ...(summary ? { summary } : {}),
      ...(meta.createTime ? { createTime: meta.createTime } : {}),
      ...(meta.updateTime ? { updateTime: meta.updateTime } : {}),
      ...(meta.parentConversationId ? { parentSessionHash: hashSessionId(meta.parentConversationId) } : {}),
      ...(meta.rootConversationId ? { rootSessionHash: hashSessionId(meta.rootConversationId) } : {}),
    },
    turns: result.turns.filter((t) => !isMetaId(t.id)),
    spans: result.spans.filter((s) => !isMetaId(s.turnId)),
  };
}

const LEAK_CHECKS: Array<{ label: string; regex: RegExp }> = [
  { label: "email address", regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/ },
  { label: "Windows user path", regex: /[A-Za-z]:(?:\\+|\/)[Uu]sers(?:\\+|\/)[^\s"'`<>|()[\]{}\\][^\s"'`<>|()[\]{}]*/ },
  { label: "POSIX home path", regex: /(?:(?<=\\[rnt])|(?<![A-Za-z0-9._:-]))\/(?:Users|home)\/[^\s"'`<>|()[\]{}\\][^\s"'`<>|()[\]{}]*/ },
  { label: "sk-ant key", regex: /\bsk-ant-[A-Za-z0-9_-]{8,}/ },
  {
    label: "Provider AIza or AQ. API key",
    regex: /\b(?:AIza[0-9A-Za-z_-]{30,}|AQ\.[A-Za-z0-9._-]{29,}[A-Za-z0-9_-])\b/,
  },
  { label: "Claude Code folder name with a home path", regex: /(?:\b[A-Za-z]-|(?<![A-Za-z0-9-]))-(?:Users|home)-[A-Za-z0-9._]+/ },
  { label: "64-hex private key", regex: /\b0x[0-9a-fA-F]{64}/ },
  {
    label: "Hedera DER private key",
    regex: /\b(?:302e020100300506032b6570|3030020100300706052b8104000a)[0-9a-fA-F]{32,}\b/,
  },
  {
    label: "PEM private key",
    regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/,
  },
  {
    label: "credentialed URL",
    regex: /[a-z][a-z0-9+.-]*:\/\/(?!\[REDACTED:)[^:\s"'`<>@/]+:[^@\s"'`<>]+@/i,
  },
  {
    label: "Local agent CSRF token",
    regex: /(?:(?<=\\[rnt])|(?<![A-Za-z0-9_]))(?:ANTIGRAVITY_CSRF_TOKEN|x-antigravity-csrf-token|x-codeium-csrf-token)(?:\s*[:=]\s*|\s{2,})["']?(?!\[REDACTED:)[A-Za-z0-9._-]{8,}/i,
  },
];

export function scanForLeaks(turns: Turn[]): string[] {
  const findings: string[] = [];
  for (const turn of turns) {
    const serialized = [
      turn.text,
      turn.cwdRel ?? "",
      turn.toolInput !== undefined ? JSON.stringify(turn.toolInput) : "",
    ].join("\n");
    for (const check of LEAK_CHECKS) {
      if (check.regex.test(serialized)) {
        findings.push(`${turn.id}: potential ${check.label}`);
      }
    }
  }
  return findings;
}
