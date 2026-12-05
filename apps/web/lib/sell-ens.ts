import { createPublicClient, createWalletClient, custom, getAddress, type Address, type Hash } from "viem";
import { sepolia } from "viem/chains";
import { listingTexts, RecordError, type EnsCall, type ListingRecordInput } from "@buymychat/wallet/ens-records";
import { switchMetaMaskToSepolia } from "@/lib/browser-wallet";

// /sell writes ENS records only through BMC-60's shared builders (@buymychat/wallet/ens-records), so the web, the CLI
// and the MCP write identical records. This file just sends their calls from the seller's MetaMask on Sepolia.

export { RecordError };
export type { ListingRecordInput };

/** A Sepolia client through MetaMask, for the builders' reads, and the seller's wallet to sign with. */
export async function sepoliaChain(accountInput: Address) {
  const ethereum = await switchMetaMaskToSepolia();
  const account = getAddress(accountInput);
  return {
    account,
    client: createPublicClient({ chain: sepolia, transport: custom(ethereum as never) }),
    wallet: createWalletClient({ account, chain: sepolia, transport: custom(ethereum as never) }),
  };
}

/** Sends the builder's calls in order and waits for each receipt. */
export async function sendEnsCalls(chain: Awaited<ReturnType<typeof sepoliaChain>>, calls: EnsCall[]): Promise<Hash[]> {
  const hashes: Hash[] = [];
  for (const call of calls) {
    const hash = await chain.wallet.sendTransaction({ account: chain.account, chain: sepolia, to: call.to, data: call.data });
    const receipt = await chain.client.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error(`ENS transaction failed: https://sepolia.etherscan.io/tx/${hash}`);
    hashes.push(hash);
  }
  return hashes;
}

/** The builder's own checks, plus /sell's rule that something must be for sale. A plain message, or null. */
export function recordProblem(input: ListingRecordInput): string | null {
  try {
    listingTexts(input);
  } catch (error) {
    return error instanceof Error ? error.message : "These records can't be written.";
  }
  const prices = [input.askPriceUsd, input.packPriceUsd, input.chatsPriceUsd].map((price) => price?.trim() ?? "");
  return prices.some(Boolean) ? null : "Set at least one price, or buyers can't buy anything.";
}

/** The exact text records a publish writes, for the preview. Empty means the record is cleared: not for sale. */
export function previewTexts(input: ListingRecordInput): Array<[string, string]> {
  try {
    return Object.entries(listingTexts(input).texts);
  } catch {
    return [];
  }
}
