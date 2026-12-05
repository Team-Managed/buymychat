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
import { addModelUsage, getModelUsage } from "./store.ts";

// POST /api/model/redact and /api/model/extract (BMC-47, Agent context 7.11). The server holds the prompts,
// the model ID and OPENAI_API_KEY; creators send signed data. Request text is never stored or logged.

const BUILDERS: Record<ModelTask, (input: never) => JsonSchemaRequest> = {
  redact: buildReviewRequest,
  extract: buildExtractionRequest,
};

/** One batch per request. The vault's batches are far smaller; this stops anyone sending a whole book. */
export const MAX_MODEL_INPUT_CHARS = 300_000;

export type ModelCaps = { inputTokens: number; outputTokens: number };

export function capsFromEnv(env: NodeJS.ProcessEnv = process.env): ModelCaps {
  const read = (value: string | undefined, fallback: number) => (value && Number(value) > 0 ? Number(value) : fallback);
  return {
    inputTokens: read(env.MODEL_DAILY_INPUT_TOKENS, 2_000_000),
    outputTokens: read(env.MODEL_DAILY_OUTPUT_TOKENS, 400_000),
  };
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
    // shortcut: check-then-add, so parallel requests can pass the cap by up to one batch each; fine for a daily budget.
    const used = await getModelUsage(deps.sql, signed.owner, day);
    if (used.inputTokens >= deps.caps.inputTokens || used.outputTokens >= deps.caps.outputTokens) {
      throw new HttpError(429, `Daily model limit reached for ${signed.owner}. It resets at 00:00 UTC.`);
    }

    let reply;
    try {
      reply = await callOpenAiJson(built, deps.openAi ?? {});
    } catch (error) {
      throw new HttpError(502, `The model call failed: ${error instanceof Error ? error.message : "unknown error"}`);
    }
    await addModelUsage(deps.sql, signed.owner, day, reply.inputTokens, reply.outputTokens);
    console.log(`model/${task} ok owner=${signed.owner} in=${reply.inputTokens} out=${reply.outputTokens}`);
    return reply;
  });
}
