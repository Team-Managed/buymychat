import { callModelRoute } from "./model-route.ts";
import type { callModel, OpenAiClientOptions } from "./openai.ts";
import type { LocalAccount } from "viem/accounts";

export type BrowserModelOptions = OpenAiClientOptions & {
  apiUrl: string;
  owner: string;
  account: LocalAccount;
};

/** Adapts a browser signer to the model-caller signature redaction and extraction use: the same signed hosted route as the CLI. */
export function createBrowserModelCaller(client: BrowserModelOptions): typeof callModel {
  return (task, input, _build, options = {}) =>
    callModelRoute(task, input, {
      ...client,
      ...options,
      apiUrl: client.apiUrl,
      owner: client.owner,
      account: client.account,
      fetchFn: options.fetchFn ?? client.fetchFn,
    });
}
