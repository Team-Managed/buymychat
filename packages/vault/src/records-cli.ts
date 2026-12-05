import { createPublicClient, http, type Address, type Hex } from "viem";
import { sepolia } from "viem/chains";
import { listingRecordCalls, listingTexts, priceCalls, type EnsCall, type EnsChain, type Link, type ListingRecordInput, type Prices } from "@buymychat/wallet/ens-records";

// The ENS side of vault publish and vault price (BMC-60). The CLI builds the calls with the shared builder, then the
// seller's wallet sends them from the local signing page. No key leaves MetaMask.

export type RecordsRuntime = {
  client?: EnsChain;
  /** Sends the calls from the wallet and returns their hashes. Defaults to the local signing page. */
  sign?: (title: string, calls: EnsCall[], wallet: Address) => Promise<Hex[]>;
};

const chainOf = (runtime: RecordsRuntime): EnsChain =>
  runtime.client ?? createPublicClient({ chain: sepolia, transport: http(process.env.SEPOLIA_RPC_URL || undefined) });

async function send(runtime: RecordsRuntime, title: string, calls: EnsCall[], wallet: Address): Promise<Hex[]> {
  if (runtime.sign) return runtime.sign(title, calls, wallet);
  const { signCalls } = await import("@buymychat/wallet/sign-calls");
  return signCalls({ title, calls, wallet });
}

/** --link "Docs=https://…" into { label, url }. The builder checks the rest. */
export function parseLinks(raw: string[]): Link[] {
  return raw.map((entry) => {
    const at = entry.indexOf("=");
    if (at < 1) throw new Error(`--link "${entry}" must look like "Docs=https://…"`);
    return { label: entry.slice(0, at), url: entry.slice(at + 1) };
  });
}

/** Checks the records before anything is published, so a bad price never leaves a listing half done. */
export const checkListingRecords = (input: ListingRecordInput): void => void listingTexts(input);

export async function writeListingRecords(input: ListingRecordInput, wallet: Address, runtime: RecordsRuntime = {}) {
  const { listing, calls } = await listingRecordCalls(input, { client: chainOf(runtime), wallet });
  return { listing, transactions: await send(runtime, `Write the ENS records of ${listing}`, calls, wallet) };
}

export async function writePrices(listing: string, prices: Prices, wallet: Address, runtime: RecordsRuntime = {}) {
  const calls = await priceCalls(listing, prices, { client: chainOf(runtime) });
  return { listing, transactions: await send(runtime, `Change the prices of ${listing}`, calls, wallet) };
}
