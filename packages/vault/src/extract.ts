import { callModel } from "./openai.ts";
import { extractChatCore, type ExtractOptions, type RedactedChat, type ChatExtractionResult } from "./extract-core.ts";

export * from "./extract-core.ts";

/** Node wrapper injects the CLI model client into the shared object-producing extraction. */
export function extractChat(
  chat: RedactedChat,
  options: ExtractOptions = {},
): Promise<ChatExtractionResult> {
  return extractChatCore(chat, { ...options, modelCall: options.modelCall ?? callModel });
}
