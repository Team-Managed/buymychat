import type { Address, Hex } from "viem";
import { DEVICE_DOMAIN } from "./approval.ts";

// Free names (BMC-59, Agent context §7.16): anyone with MetaMask claims <label>.buymychat.eth with one signature, and
// our server registers it with its ETH address set to that wallet and locked. Every sale the wallet makes pays it.
// shortcut: a stand-in written to BMC-59's announced helper API (same file, same exports); BMC-59's own claim.ts replaces it.

export const CLAIM_TYPES = {
  ClaimName: [
    { name: "label", type: "string" },
    { name: "owner", type: "address" },
    { name: "signedAt", type: "uint256" },
  ],
} as const;

/** JSON-safe typed data for MetaMask's eth_signTypedData_v4. `owner` is the wallet that will hold the name. */
export function claimTypedData(label: string, owner: Address, signedAt = Math.floor(Date.now() / 1000)) {
  return {
    domain: DEVICE_DOMAIN,
    types: { EIP712Domain: [{ name: "name", type: "string" }, { name: "version", type: "string" }], ...CLAIM_TYPES },
    primaryType: "ClaimName" as const,
    message: { label, owner, signedAt: String(signedAt) },
  };
}

export type ClaimTypedData = ReturnType<typeof claimTypedData>;

export class ClaimRefused extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Signs a claim with `sign` (MetaMask, directly or through a local page) and sends it to POST /api/names. */
export async function claimName(options: {
  apiUrl: string;
  label: string;
  owner: Address;
  sign: (typedData: ClaimTypedData) => Promise<Hex>;
  fetchFn?: typeof fetch;
}): Promise<{ name: string; txHash: Hex }> {
  const typedData = claimTypedData(options.label, options.owner);
  const signature = await options.sign(typedData);
  const response = await (options.fetchFn ?? fetch)(`${options.apiUrl}/api/names`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ label: options.label, owner: options.owner, signedAt: Number(typedData.message.signedAt), signature }),
  });
  const reply = (await response.json().catch(() => ({}))) as { name: string; txHash: Hex; error?: string };
  if (!response.ok) throw new ClaimRefused(response.status, `The API refused to claim ${options.label}.buymychat.eth: ${reply.error ?? `HTTP ${response.status}`}`);
  return reply;
}
