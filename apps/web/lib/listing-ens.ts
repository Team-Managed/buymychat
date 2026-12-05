import type { PublicClient } from "viem";

/** A listing's eth.buymychat.ask_price, or its old eth.buymychat.price while BMC-60 switches the live records. */
export async function readAskPrice(client: Pick<PublicClient, "getEnsText">, name: string): Promise<string | null> {
  const [askPrice, price] = await Promise.all([
    client.getEnsText({ name, key: "eth.buymychat.ask_price" }),
    client.getEnsText({ name, key: "eth.buymychat.price" }),
  ]);
  return askPrice?.trim() || price?.trim() || null;
}
