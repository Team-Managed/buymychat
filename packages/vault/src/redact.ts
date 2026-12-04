import { randomBytes } from "node:crypto";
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
  /** The creator's own project name. It is public, so the model is told so and it is never redacted. */
  projectName?: string;
  /** Public names (team members, handles, products) the model must never redact. Rules still apply. */
  keepTerms?: string[];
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
  held?: HeldTokens;
};

type CandidateMatch = {
  start: number;
  end: number;
  priority: number;
  kind: RedactionKind;
  reason: string;
  replacement: string;
  /** Caught only by the "looks random" rule, so the model may judge it (see redactWithPii). */
  holdable?: boolean;
};

// Tokens that only the "looks random" rule caught wait behind a marker until the model, which sees just
// their context and outline, decides whether they are secrets. The random nonce keeps chat text from
// ever looking like a marker.
type HeldTokens = { nonce: string; values: string[] };

function holdToken(held: HeldTokens, value: string): string {
  held.values.push(value);
  return `[HELD-${held.nonce}-${held.values.length - 1}]`;
}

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

function compileContext(options: RedactOptions, held?: HeldTokens): CompiledContext {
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

  return { repoRegex, manualRulesByTurn, globalManualRules, ...(held ? { held } : {}) };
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
          holdable: true,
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
    if (item.holdable && ctx.held) {
      // No span yet: the model's verdict decides whether this becomes a redaction.
      output += holdToken(ctx.held, text.slice(item.start, item.end));
      cursor = item.end;
      continue;
    }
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

/** Public names the model must never redact, from data/keep.json: a JSON array of strings. */
export function loadKeepList(
  filePath: string = path.resolve(process.cwd(), "data", "keep.json"),
): string[] {
  if (!fs.existsSync(filePath)) {
    return [];
  }
  const parsed: unknown = JSON.parse(fs.readFileSync(filePath, "utf8"));
  if (!Array.isArray(parsed) || !parsed.every((term) => typeof term === "string")) {
    throw new Error(`Invalid keep list at ${filePath}: expected a JSON array of strings`);
  }
  return parsed;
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

/** Rules-only redaction. It runs on this machine, and is also the fallback when the model can't review. */
export function redact(turns: Turn[], options: RedactOptions = {}): RedactionResult {
  return applyRules(turns, options);
}

function applyRules(turns: Turn[], options: RedactOptions, held?: HeldTokens): RedactionResult {
  const ctx = compileContext(options, held);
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

type TokenVerdict = { id: number; verdict: "secret" | "not_secret" };

function parseReview(rawText: string): { findings: PiiFinding[]; tokens: TokenVerdict[] } {
  const parsed = JSON.parse(rawText) as { findings?: unknown; tokens?: unknown };
  const findings: PiiFinding[] = [];
  for (const item of Array.isArray(parsed.findings) ? (parsed.findings as unknown[]) : []) {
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
  const tokens: TokenVerdict[] = [];
  for (const item of Array.isArray(parsed.tokens) ? (parsed.tokens as unknown[]) : []) {
    if (typeof item === "object" && item !== null && "id" in item && "verdict" in item && typeof item.id === "string") {
      const id = Number(item.id.replace(/^T/, ""));
      if (Number.isInteger(id) && (item.verdict === "secret" || item.verdict === "not_secret")) {
        tokens.push({ id, verdict: item.verdict });
      }
    }
  }
  return { findings, tokens };
}

function placeholderFor(category: string): { kind: RedactionKind; replacement: string } {
  if (category === "email") return { kind: "email", replacement: REDACTED_PLACEHOLDERS.email };
  if (category === "secret") return { kind: "secret", replacement: REDACTED_PLACEHOLDERS.secret };
  return { kind: "manual", replacement: REDACTED_PLACEHOLDERS.manual };
}

const PLACEHOLDER_SPLIT_RE = /(\[REDACTED:[a-z_]+\])/;

function replaceNamesInString(
  value: string,
  fieldPath: string,
  findings: PiiFinding[],
  turnId: string,
  spansOut: RedactionSpan[],
): string {
  let out = value;
  for (const f of findings) {
    // Odd indexes are existing [REDACTED:*] placeholders; only the text between them is searched.
    const parts = out.split(PLACEHOLDER_SPLIT_RE);
    let hit = false;
    const { kind, replacement } = placeholderFor(f.category);
    for (let i = 0; i < parts.length; i += 2) {
      if (parts[i]!.includes(f.exactSubstring)) {
        parts[i] = parts[i]!.split(f.exactSubstring).join(replacement);
        hit = true;
      }
    }
    if (hit) {
      out = parts.join("");
      spansOut.push({ turnId, start: 0, end: 0, kind, reason: `${fieldPath}: Model: ${f.category} (${f.reason})` });
    }
  }
  return out;
}

function mapStrings(value: unknown, fieldPath: string, fn: (value: string, fieldPath: string) => string): unknown {
  if (typeof value === "string") {
    return fn(value, fieldPath);
  }
  if (Array.isArray(value)) {
    return value.map((item, idx) => mapStrings(item, `${fieldPath}[${idx}]`, fn));
  }
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mapStrings(v, `${fieldPath}.${k}`, fn)]));
  }
  return value;
}

type TextEdit = { start: number; end: number; replacement: string; kind?: RedactionKind; reason?: string };

// Applies disjoint edits to a turn's text and moves the turn's existing spans to match.
function applyEdits(
  text: string,
  turnId: string,
  existing: RedactionSpan[],
  edits: TextEdit[],
): { text: string; spans: RedactionSpan[] } {
  edits.sort((a, b) => a.start - b.start);
  let out = "";
  let cursor = 0;
  const added: RedactionSpan[] = [];
  for (const edit of edits) {
    out += text.slice(cursor, edit.start);
    if (edit.kind) {
      const start = out.length;
      added.push({ turnId, start, end: start + edit.replacement.length, kind: edit.kind, reason: edit.reason ?? "" });
    }
    out += edit.replacement;
    cursor = edit.end;
  }
  out += text.slice(cursor);
  const moved = existing.map((span) => {
    const delta = edits
      .filter((edit) => edit.end <= span.start)
      .reduce((sum, edit) => sum + edit.replacement.length - (edit.end - edit.start), 0);
    return { ...span, start: span.start + delta, end: span.end + delta };
  });
  return { text: out, spans: [...moved, ...added] };
}

// Letters become a/A and digits 0: the model sees a token's shape, never its value.
function tokenOutline(value: string): string {
  const outline = value.replace(/[a-z]/g, "a").replace(/[A-Z]/g, "A").replace(/[0-9]/g, "0");
  return outline.length > 40 ? `${outline.slice(0, 40)}…(${value.length} chars)` : outline;
}

const REVIEW_PROMPT = [
  "You review coding-session text before it is sold to other developers. Rules have already replaced known keys, emails and home paths with [REDACTED:*] markers. Each item has a turnId and a text (a message, a tool result, or a tool input as JSON).",
  "findings: list remaining personal names, private client details (a client's or employer's name, customer data), obfuscated email addresses, and secrets written in plain words, such as a password in a sentence. Give exactSubstring exactly as it appears, once per turnId. Do not list public companies, products, open-source projects, technologies, code identifiers, file names, git branch names or URLs.",
  "tokens: each ⟦T<n> outline⟧ hides a token that only looked random. In the outline, letters are a or A and digits are 0. From the outline and the surrounding text, judge it secret (API key, password, private key, access or session token) or not_secret (git branch, commit, file or package name, slug, public ID, hash, URL part). If unsure, say secret. Give a verdict for every ⟦T<n>⟧ you see, with id \"T<n>\".",
].join("\n\n");

const REVIEW_SCHEMA = {
  type: "object",
  properties: {
    findings: {
      type: "array",
      items: {
        type: "object",
        properties: {
          turnId: { type: "string" },
          exactSubstring: { type: "string" },
          category: { type: "string", enum: ["person_name", "client_detail", "email", "secret"] },
          reason: { type: "string" },
        },
        required: ["turnId", "exactSubstring", "category", "reason"],
        additionalProperties: false,
      },
    },
    tokens: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          verdict: { type: "string", enum: ["secret", "not_secret"] },
          reason: { type: "string" },
        },
        required: ["id", "verdict", "reason"],
        additionalProperties: false,
      },
    },
  },
  required: ["findings", "tokens"],
  additionalProperties: false,
};

// Batches are sized by characters, not turns: one file read can be larger than forty short messages.
const REVIEW_CHUNK_CHARS = 20_000;
const REVIEW_CHUNK_OVERLAP = 200;
const REVIEW_BATCH_CHARS = 60_000;
const REVIEW_MAX_TOKENS = 16_000;

type ReviewItem = { turnId: string; text: string };

function buildReviewBatches(turns: Turn[], mask: (text: string) => string): ReviewItem[][] {
  const items: ReviewItem[] = [];
  for (const turn of turns) {
    for (const raw of [turn.text, turn.toolInput === undefined ? "" : JSON.stringify(turn.toolInput)]) {
      const text = mask(raw);
      // Overlapping chunks, so a name or token outline cut at a chunk edge is still whole in one of them.
      for (let start = 0; start < text.length; start += REVIEW_CHUNK_CHARS - REVIEW_CHUNK_OVERLAP) {
        const chunk = text.slice(start, start + REVIEW_CHUNK_CHARS);
        if (chunk.trim()) {
          items.push({ turnId: turn.id, text: chunk });
        }
        if (start + REVIEW_CHUNK_CHARS >= text.length) {
          break;
        }
      }
    }
  }

  const batches: ReviewItem[][] = [];
  let current: ReviewItem[] = [];
  let size = 0;
  for (const item of items) {
    if (current.length > 0 && size + item.text.length > REVIEW_BATCH_CHARS) {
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

// Resolves held tokens (kept or redacted) and applies the model's findings to every field of every turn.
function finalizeReview(
  base: RedactionResult,
  held: HeldTokens,
  markerRe: RegExp,
  keepToken: (id: number, turnId: string) => boolean,
  findings: PiiFinding[],
): RedactionResult {
  const findingsByTurn = new Map<string, PiiFinding[]>();
  for (const f of findings) {
    findingsByTurn.set(f.turnId, [...(findingsByTurn.get(f.turnId) ?? []), f]);
  }
  const heldReason = "Redacted high-entropy secret token";
  // Field spans (cwdRel, toolInput) carry no offsets, so they pass through unchanged.
  const spans: RedactionSpan[] = base.spans.filter((s) => s.end === s.start);

  const turns = base.turns.map((turn) => {
    const turnFindings = findingsByTurn.get(turn.id) ?? [];

    const existing = base.spans.filter((s) => s.turnId === turn.id && s.end > s.start);
    const taken = existing.map((s): [number, number] => [s.start, s.end]).sort((a, b) => a[0] - b[0]);
    const edits: TextEdit[] = [];
    for (const m of turn.text.matchAll(markerRe)) {
      const id = Number(m[1]);
      const start = m.index;
      const end = start + m[0].length;
      insertDisjointInterval(taken, start, end);
      edits.push(
        keepToken(id, turn.id)
          ? { start, end, replacement: held.values[id]! }
          : { start, end, replacement: REDACTED_PLACEHOLDERS.secret, kind: "secret", reason: heldReason },
      );
    }
    for (const f of turnFindings) {
      const { kind, replacement } = placeholderFor(f.category);
      for (const m of turn.text.matchAll(new RegExp(escapeRegExp(f.exactSubstring), "g"))) {
        const end = m.index + m[0].length;
        if (insertDisjointInterval(taken, m.index, end)) {
          edits.push({ start: m.index, end, replacement, kind, reason: `Model: ${f.category} (${f.reason})` });
        }
      }
    }
    const rebuilt = applyEdits(turn.text, turn.id, existing, edits);
    spans.push(...rebuilt.spans);

    const finishField = (value: string, fieldPath: string): string => {
      const resolved = value.replace(markerRe, (_match, id: string) => {
        if (keepToken(Number(id), turn.id)) {
          return held.values[Number(id)]!;
        }
        spans.push({ turnId: turn.id, start: 0, end: 0, kind: "secret", reason: `${fieldPath}: ${heldReason}` });
        return REDACTED_PLACEHOLDERS.secret;
      });
      return replaceNamesInString(resolved, fieldPath, turnFindings, turn.id, spans);
    };
    const cwdRel = turn.cwdRel === undefined ? undefined : finishField(turn.cwdRel, "cwdRel");
    const toolInput = turn.toolInput === undefined ? undefined : mapStrings(turn.toolInput, "toolInput", finishField);
    return {
      ...turn,
      text: rebuilt.text,
      ...(cwdRel !== undefined ? { cwdRel } : {}),
      ...(toolInput !== undefined ? { toolInput } : {}),
    };
  });

  return { turns, spans };
}

export type ReviewedRedactionResult = RedactionResult & {
  /** Turns the model did not review (no OPENAI_API_KEY, or its request failed). They keep the rules-only result. */
  unreviewedTurnIds: string[];
  reviewError?: string;
};

/**
 * Full redaction. Rules run first on this machine, so known keys, emails and paths never leave it.
 * Then a small OpenAI model (EXTRACTION_MODEL, or OPENAI_MODEL) finds names and client details and judges
 * the tokens the "looks random" rule held back, from their context and outline only. Whatever the model
 * does not review keeps the rules-only result.
 */
export async function redactWithPii(
  turns: Turn[],
  options: RedactOptions & ContextualPiiOptions = {},
): Promise<ReviewedRedactionResult> {
  const held: HeldTokens = { nonce: randomBytes(4).toString("hex"), values: [] };
  const base = applyRules(turns, options, held);
  const markerRe = new RegExp(`\\[HELD-${held.nonce}-(\\d+)\\]`, "g");
  const batches = buildReviewBatches(base.turns, (text) =>
    text.replace(markerRe, (_match, id: string) => `⟦T${id} ${tokenOutline(held.values[Number(id)]!)}⟧`),
  );

  const apiKey = options.apiKey ?? process.env.OPENAI_API_KEY;
  // Compared without case or punctuation, so "BuyMyChat" matches the package name "buymychat".
  const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
  const publicNames = [options.projectName, ...(options.keepTerms ?? [])].filter((name): name is string => Boolean(name));
  const isPublic = new Set(publicNames.map(normalize));
  const prompt = [
    REVIEW_PROMPT,
    options.projectName ? `This session is from the project "${options.projectName}".` : "",
    publicNames.length > 0 ? `These names are public, so never list them: ${publicNames.join(", ")}.` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  const fetchImpl = options.fetchFn ?? fetch;
  const maxRetries = options.maxRetries ?? 3;
  const retryBaseDelayMs = options.retryBaseDelayMs ?? 1000;

  const review = async (batch: ReviewItem[]): Promise<ReturnType<typeof parseReview>> => {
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
          // A light judging task; low effort keeps the model's thinking tokens (billed as output) small.
          reasoning_effort: "low",
          max_completion_tokens: REVIEW_MAX_TOKENS,
          response_format: {
            type: "json_schema",
            json_schema: { name: "redaction_review", strict: true, schema: REVIEW_SCHEMA },
          },
          messages: [
            { role: "developer", content: prompt },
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
      throw new Error(`Redaction review failed with HTTP ${response.status}${detail}`);
    }

    const payload = (await response.json()) as {
      choices?: Array<{ finish_reason?: string; message?: { content?: string | null; refusal?: string | null } }>;
    };
    const choice = payload.choices?.[0];
    if (choice?.finish_reason === "length" && batch.length > 1) {
      // Too much to answer in one reply: split the batch and ask again.
      const half = Math.ceil(batch.length / 2);
      const [first, second] = [await review(batch.slice(0, half)), await review(batch.slice(half))];
      return { findings: [...first.findings, ...second.findings], tokens: [...first.tokens, ...second.tokens] };
    }
    const content = choice?.message?.content;
    if (choice?.finish_reason !== "stop" || typeof content !== "string" || choice.message?.refusal) {
      const why = choice?.message?.refusal ? "refusal" : `finish_reason: ${choice?.finish_reason}`;
      throw new Error(`Redaction review got an incomplete reply (${why})`);
    }
    return parseReview(content);
  };

  const verdicts = new Map<number, TokenVerdict["verdict"]>();
  const findings: PiiFinding[] = [];
  const unreviewed = new Set<string>();
  let reviewError: string | undefined;
  for (const batch of batches) {
    try {
      if (!apiKey) {
        throw new Error("OPENAI_API_KEY is not set, so names were not checked and held tokens were redacted");
      }
      const result = await review(batch);
      // The model sometimes still lists a public name; drop those findings.
      findings.push(...result.findings.filter((f) => !isPublic.has(normalize(f.exactSubstring))));
      // Only verdicts for tokens this batch showed count; any "secret" verdict wins over "not_secret".
      const shown = new Set(batch.flatMap((item) => [...item.text.matchAll(/⟦T(\d+) /g)].map((m) => Number(m[1]))));
      for (const { id, verdict } of result.tokens) {
        if (shown.has(id) && (verdict === "secret" || !verdicts.has(id))) {
          verdicts.set(id, verdict);
        }
      }
    } catch (error) {
      // Fall back to the rules for these turns: their held tokens stay redacted.
      reviewError ??= error instanceof Error ? error.message : String(error);
      for (const item of batch) {
        unreviewed.add(item.turnId);
      }
    }
  }

  const keepToken = (id: number, turnId: string) => !unreviewed.has(turnId) && verdicts.get(id) === "not_secret";
  return {
    ...finalizeReview(base, held, markerRe, keepToken, findings),
    unreviewedTurnIds: [...unreviewed],
    ...(reviewError ? { reviewError } : {}),
  };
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
): Promise<ReviewedRedactionResult & { meta: RedactedSessionMeta }> {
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
    unreviewedTurnIds: result.unreviewedTurnIds.filter((id) => !isMetaId(id)),
    ...(result.reviewError ? { reviewError: result.reviewError } : {}),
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
