import { ApiError, creatorCredentials, postToApi, type CreatorCredentials } from "./api.ts";
import { EXTRACTION_MODEL, OPENAI_CHAT_URL } from "./constants.ts";
import { signModelCall, type ModelTask } from "./sign.ts";

// The one model client in the vault (Agent context 7.11): redaction review and extraction both use it.
// On a creator's laptop, model calls go through our hosted API (callModel below), so no OpenAI key ships to users.

export type OpenAiClientOptions = {
  apiKey?: string;
  apiUrl?: string;
  model?: string;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  fetchFn?: typeof fetch;
};

export type JsonSchemaRequest = {
  /** Schema name sent to the API. */
  name: string;
  /** Strict mode: every property is required and objects allow no extra keys. */
  schema: Record<string, unknown>;
  system: string;
  user: string;
  maxTokens: number;
};

export type JsonSchemaReply = {
  /** "stop" when complete, "length" when the reply was cut off. */
  finishReason: string | undefined;
  /** The JSON text, when the model answered. */
  content: string | undefined;
  refusal: string | undefined;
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

/** One Chat Completions request whose reply must match a JSON schema. */
export async function callOpenAiJson(
  request: JsonSchemaRequest,
  options: OpenAiClientOptions = {},
): Promise<JsonSchemaReply> {
  const apiKey = options.apiKey ?? process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error("OPENAI_API_KEY is not set");
  }

  const response = await fetchWithRetry(
    options.fetchFn ?? fetch,
    options.apiUrl ?? OPENAI_CHAT_URL,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: options.model ?? process.env.OPENAI_MODEL ?? EXTRACTION_MODEL,
        // Judging and extracting are light tasks; low effort keeps thinking tokens (billed as output) small.
        reasoning_effort: "low",
        max_completion_tokens: request.maxTokens,
        response_format: {
          type: "json_schema",
          json_schema: { name: request.name, strict: true, schema: request.schema },
        },
        messages: [
          { role: "developer", content: request.system },
          { role: "user", content: request.user },
        ],
      }),
    },
    options.maxRetries ?? 3,
    options.retryBaseDelayMs ?? 1000,
  );

  if (!response.ok) {
    let detail = "";
    try {
      const errPayload = (await response.json()) as { error?: { message?: string } };
      if (errPayload?.error?.message) {
        detail = `: ${errPayload.error.message}`;
      }
    } catch {
      // Ignore unparseable error bodies
    }
    throw new Error(`OpenAI request failed with HTTP ${response.status}${detail}`);
  }

  const payload = (await response.json()) as {
    choices?: Array<{ finish_reason?: string; message?: { content?: string | null; refusal?: string | null } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const choice = payload.choices?.[0];
  return {
    finishReason: choice?.finish_reason,
    content: typeof choice?.message?.content === "string" ? choice.message.content : undefined,
    refusal: choice?.message?.refusal ?? undefined,
    inputTokens: payload.usage?.prompt_tokens ?? 0,
    outputTokens: payload.usage?.completion_tokens ?? 0,
  };
}

export const NO_MODEL_ACCESS =
  "No model access: set BUYMYCHAT_API_URL, CREATOR_ENS_NAME and CREATOR_EVM_PRIVATE_KEY (or OPENAI_API_KEY for team development)";

/**
 * Runs one model task. With OPENAI_API_KEY set locally (team development only), it calls OpenAI directly.
 * Otherwise it sends the signed input to our API at /api/model/<task>, which builds the same request with the
 * same `build` function on the server. Clients send data, never prompts.
 */
export async function callModel<I>(
  task: ModelTask,
  input: I,
  build: (input: I) => JsonSchemaRequest,
  options: OpenAiClientOptions = {},
): Promise<JsonSchemaReply> {
  const apiKey = options.apiKey ?? process.env.OPENAI_API_KEY;
  if (apiKey) {
    return callOpenAiJson(build(input), { ...options, apiKey });
  }
  let creator: CreatorCredentials;
  try {
    creator = creatorCredentials();
  } catch {
    throw new Error(NO_MODEL_ACCESS);
  }
  for (let attempt = 0; ; attempt++) {
    try {
      const signed = await signModelCall(creator.owner, task, input, creator.privateKey);
      return await postToApi<JsonSchemaReply>(creator.apiUrl, `/api/model/${task}`, signed, options.fetchFn);
    } catch (error) {
      // A 4xx (bad signature, over the daily cap) won't change on retry; a 5xx might.
      if (!(error instanceof ApiError) || error.status < 500 || attempt >= (options.maxRetries ?? 3)) throw error;
      await new Promise((resolve) => setTimeout(resolve, (options.retryBaseDelayMs ?? 1000) * 2 ** attempt));
    }
  }
}
