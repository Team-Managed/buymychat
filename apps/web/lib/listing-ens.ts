import type { PublicClient } from "viem";

/** A listing's eth.buymychat.ask_price, or its old eth.buymychat.price while BMC-60 switches the live records. */
export async function readAskPrice(client: Pick<PublicClient, "getEnsText">, name: string): Promise<string | null> {
  const [askPrice, price] = await Promise.all([
    client.getEnsText({ name, key: "eth.buymychat.ask_price" }),
    client.getEnsText({ name, key: "eth.buymychat.price" }),
  ]);
  return askPriceFrom({ "eth.buymychat.ask_price": askPrice, "eth.buymychat.price": price });
}

/** The same rule over records a page already read, so it doesn't read ENS twice (BMC-39). */
export function askPriceFrom(texts: Record<string, string | null | undefined>): string | null {
  return texts["eth.buymychat.ask_price"]?.trim() || texts["eth.buymychat.price"]?.trim() || null;
}

/**
 * A price record as a USD number, or null when that product isn't for sale. Only plain decimals count, the same rule
 * the paid route uses to charge (usdToTinybars in packages/agents/src/paid.ts), so a page never shows a price it refuses.
 */
export function usdPrice(raw: string | null | undefined): number | null {
  const value = raw?.trim() ?? "";
  return /^\d{1,9}(\.\d{1,8})?$/.test(value) && Number(value) > 0 ? Number(value) : null;
}

/** A price as the buy panel shows it after "$": at least two decimals ($0.10, not $0.1). */
export function usdLabel(usd: number | null): string | null {
  return usd === null ? null : usd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 8 });
}

/**
 * What Change price writes for one product (BMC-89): undefined when the form still shows the live price, so priceCalls
 * leaves that record alone; "" takes it off sale only if it's on sale now; anything else is the new price.
 */
export function changedPrice(form: string, live: number | null): string | undefined {
  if (form === "") return live === null ? undefined : "";
  return live !== null && Number(form) === live ? undefined : form;
}
