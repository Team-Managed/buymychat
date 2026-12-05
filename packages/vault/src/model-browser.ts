import { callModelRoute } from "./model-route.ts";
import type { JsonSchemaRequest, JsonSchemaReply, OpenAiClientOptions } from "./openai.ts";
import type { callModel } from "./openai.ts";
import type { ModelTask } from "./sign.ts";
import type { LocalAccount } from "viem/accounts";

export type BrowserModelOptions = OpenAiClientOptions & {
  apiUrl: string;
  owner: string;
  account: LocalAccount;
};

/** Same hosted signed route used by the CLI, backed by the browser's local viem account. */
export async function callBrowserModel<I>(
  task: ModelTask,
  input: I,
  _build: (input: I) => JsonSchemaRequest,
  options: BrowserModelOptions,
): Promise<JsonSchemaReply> {
  return callModelRoute(task, input, {
    ...options,
    apiUrl: options.apiUrl,
    owner: options.owner,
    account: options.account,
  });
}

/** Adapts a browser signer to the same model-caller signature consumed by redaction and extraction. */
export function createBrowserModelCaller(client: BrowserModelOptions): typeof callModel {
  return (task, input, build, options = {}) => callBrowserModel(task, input, build, {
    ...client,
    ...options,
    apiUrl: client.apiUrl,
    owner: client.owner,
    account: client.account,
    fetchFn: options.fetchFn ?? client.fetchFn,
  });
}
