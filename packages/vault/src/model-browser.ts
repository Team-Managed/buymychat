import { callModelRoute } from "./model-route.ts";
import type { callModel, OpenAiClientOptions } from "./openai.ts";
import type { TypedDataSigner } from "./sign.ts";

export type BrowserModelOptions = OpenAiClientOptions & {
  apiUrl: string;
  seller?: string;
  /** @deprecated Use seller; kept until the BMC-63 branch merges main. */
  owner?: string;
  account: TypedDataSigner;
};

/** Adapts a browser signer to the model-caller signature redaction and extraction use: the same signed hosted route as the CLI. */
export function createBrowserModelCaller(client: BrowserModelOptions): typeof callModel {
  const seller = client.seller ?? client.owner;
  if (!seller) throw new Error("createBrowserModelCaller needs the seller's ENS name");
  return (task, input, _build, options = {}) =>
    callModelRoute(task, input, {
      ...client,
      ...options,
      apiUrl: client.apiUrl,
      seller,
      account: client.account,
      fetchFn: options.fetchFn ?? client.fetchFn,
    });
}
