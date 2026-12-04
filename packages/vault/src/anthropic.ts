// main moved the shared constants to OpenAI; this client keeps its own until extraction moves too.
const ANTHROPIC_API_URL = "https://api.anthropic.com/v1/messages";
const EXTRACTION_MODEL = "claude-haiku-5-5";

export type AnthropicClientOptions = {
  apiKey?: string;
  apiUrl?: string;
  model?: string;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  fetchFn?: typeof fetch;
};

export type AnthropicToolDefinition = {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
};

export type AnthropicMessagesParams = {
  system: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  maxTokens?: number;
  tools?: AnthropicToolDefinition[];
  toolChoice?: { type: "tool"; name: string } | { type: "auto" };
};

export type AnthropicMessagesResult = {
  text: string | undefined;
  toolUseInput: unknown;
  inputTokens: number;
  outputTokens: number;
};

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

export async function callAnthropicMessages(
  params: AnthropicMessagesParams,
  options: AnthropicClientOptions = {},
): Promise<AnthropicMessagesResult> {
  const apiKey = options.apiKey ?? process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error("ANTHROPIC_API_KEY is required.");
  }

  const fetchImpl = options.fetchFn ?? fetch;
  const maxRetries = options.maxRetries ?? 3;
  const retryBaseDelayMs = options.retryBaseDelayMs ?? 1000;

  const requestBody: Record<string, unknown> = {
    model: options.model ?? EXTRACTION_MODEL,
    max_tokens: params.maxTokens ?? 1024,
    system: params.system,
    messages: params.messages,
  };
  if (params.tools && params.tools.length > 0) {
    requestBody.tools = params.tools;
  }
  if (params.toolChoice) {
    requestBody.tool_choice = params.toolChoice;
  }

  const response = await fetchWithRetry(
    fetchImpl,
    options.apiUrl ?? ANTHROPIC_API_URL,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify(requestBody),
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
    throw new Error(`Anthropic API call failed with HTTP ${response.status}${detail}`);
  }

  const payload = (await response.json()) as {
    content?: Array<{ type?: string; text?: string; name?: string; input?: unknown }>;
    usage?: { input_tokens?: number; output_tokens?: number };
  };

  const textBlock = payload.content?.find((b) => b.type === "text" && typeof b.text === "string")?.text;
  const toolBlock = payload.content?.find((b) => b.type === "tool_use")?.input;

  return {
    text: textBlock,
    toolUseInput: toolBlock,
    inputTokens: typeof payload.usage?.input_tokens === "number" ? payload.usage.input_tokens : 0,
    outputTokens: typeof payload.usage?.output_tokens === "number" ? payload.usage.output_tokens : 0,
  };
}
