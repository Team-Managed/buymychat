import "server-only";
import {
  buildExtractionRequest,
  buildReviewRequest,
  callOpenAiJson,
  type JsonSchemaRequest,
  type ModelTask,
  type OpenAiClientOptions,
} from "@buymychat/vault";
import type { Sql } from "./db.ts";
import { HttpError, verifyModelCall, type VerifyOptions } from "./auth.ts";
import { respond, type HandlerResult } from "./publish.ts";
import { adjustModelUsage, ALL_SELLERS, reserveModelTokens, type Tokens } from "./store.ts";

// POST /api/model/redact and /api/model/extract (BMC-47, Agent context 7.11). The server holds the prompts,
// the model ID and OPENAI_API_KEY; sellers send signed data. Request text is never stored or logged.

const BUILDERS: Record<ModelTask, (input: never) => JsonSchemaRequest> = {
  redact: buildReviewRequest,
  extract: buildExtractionRequest,
};

/** One batch per request. The vault's batches are far smaller; this stops anyone sending a whole book. */
export const MAX_MODEL_INPUT_CHARS = 300_000;

export type ModelCaps = { seller: Tokens; all: Tokens };

export function capsFromEnv(env: NodeJS.ProcessEnv = process.env): ModelCaps {
  const read = (value: string | undefined, fallback: number) => (value && Number(value) > 0 ? Number(value) : fallback);
  return {
    seller: { inputTokens: read(env.MODEL_DAILY_INPUT_TOKENS, 2_000_000), outputTokens: read(env.MODEL_DAILY_OUTPUT_TOKENS, 400_000) },
    // Every seller together. Test-network ENS names are free, so per-seller caps alone don't bound the bill.
    all: { inputTokens: read(env.MODEL_GLOBAL_DAILY_INPUT_TOKENS, 20_000_000), outputTokens: read(env.MODEL_GLOBAL_DAILY_OUTPUT_TOKENS, 4_000_000) },
  };
}

/** What a call may use at most: about 3 characters per input token (cautious for JSON), plus the reply limit. */
export function reservationFor(request: JsonSchemaRequest): Tokens {
  return { inputTokens: Math.ceil((request.system.length + request.user.length) / 3) + 1_000, outputTokens: request.maxTokens };
}

export type ModelDeps = { sql: Sql; verify: VerifyOptions; caps: ModelCaps; openAi?: OpenAiClientOptions; now?: Date };

export function handleModelCall(task: string, request: unknown, deps: ModelDeps): Promise<HandlerResult> {
  return respond(`model/${task}`, async () => {
    if (!(task in BUILDERS)) throw new HttpError(404, `Unknown model task ${task}`);
    const signed = await verifyModelCall(request, { ...deps.verify, ...(deps.now ? { now: deps.now } : {}) });
    if (signed.task !== task) throw new HttpError(400, `This request was signed for ${signed.task}, not ${task}`);
    if (JSON.stringify(signed.input).length > MAX_MODEL_INPUT_CHARS) {
      throw new HttpError(413, `One request takes at most ${MAX_MODEL_INPUT_CHARS} characters; send smaller batches`);
    }
    let built: JsonSchemaRequest;
    try {
      built = BUILDERS[signed.task](signed.input as never);
    } catch {
      throw new HttpError(400, `Invalid input for ${task}`);
    }

    const day = (deps.now ?? new Date()).toISOString().slice(0, 10);
    const reserved = reservationFor(built);
    const seller = signed.owner; // the wire name until BMC-79
    const outcome = await reserveModelTokens(deps.sql, seller, day, reserved, deps.caps);
    if (outcome === "seller") throw new HttpError(429, `Daily model limit reached for ${seller}. It resets at 00:00 UTC.`);
    if (outcome === "all") throw new HttpError(429, "The service's daily model budget is used up. It resets at 00:00 UTC.");
    const rows = [seller, ALL_SELLERS];

    let reply;
    try {
      // One attempt here: the vault already retries a 503, and stacked retries multiply calls.
      reply = await callOpenAiJson(built, { maxRetries: 0, ...deps.openAi });
    } catch (error) {
      await adjustModelUsage(deps.sql, rows, day, { inputTokens: -reserved.inputTokens, outputTokens: -reserved.outputTokens });
      // OpenAI's error text can name our organization or part of our key, so callers get a fixed message.
      const status = Number(/HTTP (\d{3})/.exec(error instanceof Error ? error.message : "")?.[1]) || null;
      console.error(`model/${task} upstream failed seller=${seller} status=${status ?? "network"}`);
      if (status && status !== 429 && status < 500) throw new HttpError(422, "The model rejected this request.");
      throw new HttpError(503, "The model is busy. Try again shortly.");
    }
    // Swap the reservation for what the call really used.
    await adjustModelUsage(deps.sql, rows, day, {
      inputTokens: reply.inputTokens - reserved.inputTokens,
      outputTokens: reply.outputTokens - reserved.outputTokens,
    });
    console.log(`model/${task} ok seller=${seller} in=${reply.inputTokens} out=${reply.outputTokens}`);
    return reply;
  });
}
