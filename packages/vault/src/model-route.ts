import { ApiError, postToApi } from "./api-client.ts";
import type { JsonSchemaReply } from "./openai.ts";
import { signModelCall, type ModelTask } from "./sign.ts";
import type { TypedDataSigner } from "./sign.ts";

export type ModelRouteOptions = {
  apiUrl: string;
  seller: string;
  account: TypedDataSigner;
  fetchFn?: typeof fetch;
  maxRetries?: number;
  retryBaseDelayMs?: number;
};

/** Shared signed browser/CLI call to the hosted model route. */
export async function callModelRoute<I>(task: ModelTask, input: I, options: ModelRouteOptions): Promise<JsonSchemaReply> {
  for (let attempt = 0; ; attempt++) {
    try {
      const signed = await signModelCall(options.seller, task, input, options.account);
      return await postToApi<JsonSchemaReply>(options.apiUrl, `/api/model/${task}`, signed, options.fetchFn);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status < 500 || attempt >= (options.maxRetries ?? 3)) throw error;
      await new Promise((resolve) => setTimeout(resolve, (options.retryBaseDelayMs ?? 1000) * 2 ** attempt));
    }
  }
}
