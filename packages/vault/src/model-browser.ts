import { callModelRoute } from "./model-route.ts";
import type { callModel, OpenAiClientOptions } from "./openai.ts";
import type { TypedDataSigner } from "./sign.ts";

export type BrowserModelOptions = OpenAiClientOptions & {
  apiUrl: string;
  seller: string;
  account: TypedDataSigner;
};

/** Adapts a browser signer to the model-caller signature redaction and extraction use: the same signed hosted route as the CLI. */
export function createBrowserModelCaller(client: BrowserModelOptions): typeof callModel {
  return (task, input, _build, options = {}) =>
    callModelRoute(task, input, {
      ...client,
      ...options,
      apiUrl: client.apiUrl,
      seller: client.seller,
      account: client.account,
      fetchFn: options.fetchFn ?? client.fetchFn,
    });
}
