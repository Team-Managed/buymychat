import { callModel } from "./openai.ts";
import path from "node:path";
import {
  redactCore,
  redactSessionCore,
  redactWithPiiCore,
  type ContextualPiiOptions,
  type RedactOptions,
} from "./redact-core.ts";
import type { ParsedSession, Turn } from "./types.ts";

export * from "./redact-core.ts";

/** A relative repo folder as a full path, so the repo-path redaction rule can match it. Shared with trajectory.ts. */
export function normalizeRepoRoot(repoRoot: string): string {
  // Keep POSIX absolute roots intact on Windows; some imported transcripts record POSIX paths.
  return /^[A-Za-z]:[\\/]/.test(repoRoot) || repoRoot.startsWith("/") ? repoRoot : path.resolve(repoRoot);
}

/** Node wrapper preserves CLI resolution of relative repository roots. */
export function redact(turns: Turn[], options: RedactOptions = {}) {
  return redactCore(turns, {
    ...options,
    ...(options.repoRoot ? { repoRoot: normalizeRepoRoot(options.repoRoot) } : {}),
  });
}

/** Node wrapper preserving the CLI's shared hosted-model caller. */
export function redactWithPii(turns: Turn[], options: RedactOptions & ContextualPiiOptions = {}) {
  return redactWithPiiCore(turns, {
    ...options,
    ...(options.repoRoot ? { repoRoot: normalizeRepoRoot(options.repoRoot) } : {}),
    modelCall: options.modelCall ?? callModel,
  });
}

/** Node wrapper around the shared in-memory session redactor. */
export function redactSession(session: ParsedSession, options: RedactOptions & ContextualPiiOptions = {}) {
  return redactSessionCore(session, {
    ...options,
    ...(options.repoRoot ? { repoRoot: normalizeRepoRoot(options.repoRoot) } : {}),
    modelCall: options.modelCall ?? callModel,
  });
}
