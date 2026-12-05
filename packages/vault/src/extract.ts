import { callModel } from "./openai.ts";
import { extractSessionCore, type ExtractOptions, type RedactedSession, type SessionExtractionResult } from "./extract-core.ts";

export * from "./extract-core.ts";

/** Node wrapper injects the CLI model client into the shared object-producing extraction. */
export function extractSession(
  session: RedactedSession,
  options: ExtractOptions = {},
): Promise<SessionExtractionResult> {
  return extractSessionCore(session, { ...options, modelCall: options.modelCall ?? callModel });
}
