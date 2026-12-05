import type { Address, Hex } from "viem";
import { normalize } from "viem/ens";
import { CLAIM_TYPES, DEVICE_DOMAIN } from "./approval.ts";

// Claiming a free <label>.buymychat.eth (BMC-59), one copy for every client: the web wallet panel (BMC-43), the CLI's
// `buymychat connect --claim <label>` (BMC-64) and the MCP's connect({ claimLabel }) (BMC-23, BMC-65). Each client
// signs its own way: the browser with window.ethereum, the CLI and MCP through the local MetaMask page.
// Browser-safe: @buymychat/wallet/browser exports it.

/** ClaimName as MetaMask's eth_signTypedData_v4 takes it (JSON.stringify it): signedAt is a decimal string. */
export function claimTypedData(label: string, owner: Address, signedAt = Math.floor(Date.now() / 1000)) {
  return {
    domain: DEVICE_DOMAIN,
    types: { EIP712Domain: [{ name: "name", type: "string" }, { name: "version", type: "string" }], ...CLAIM_TYPES },
    primaryType: "ClaimName" as const,
    message: { label, owner, signedAt: String(signedAt) },
  };
}

export type ClaimTypedData = ReturnType<typeof claimTypedData>;
export type ClaimedName = { name: string; txHash: Hex };
/** What to show: "signing" (MetaMask is open), "registering" (about 30 seconds), "pending" (still being mined). */
export type ClaimStage = "signing" | "registering" | "pending";

/** The API refused the claim. status is its HTTP status: 400 label, 403 signature, 409 taken, 429 rate limit. */
export class ClaimRefused extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type ClaimOptions = {
  /** The BuyMyChat API, such as https://buymychat.vercel.app. */
  apiUrl: string;
  label: string;
  /** The wallet that signs and will hold the name. */
  owner: Address;
  /** Has the wallet sign the typed data and returns the signature. */
  sign: (typedData: ClaimTypedData) => Promise<Hex>;
  onProgress?: (stage: ClaimStage) => void;
  fetchFn?: typeof fetch;
  /** How long to keep asking about a claim that's still being mined. Stays under the server's 5-minute signature age. */
  waitMs?: number;
  pollMs?: number;
};

/**
 * Claims <label>.buymychat.eth for the wallet: it signs ClaimName once, the claim goes to POST /api/names, and this
 * returns the name once it's on Sepolia, about 30 seconds later. Throws ClaimRefused when the API says no.
 */
export async function claimName(options: ClaimOptions): Promise<ClaimedName> {
  let label: string;
  try {
    label = normalize(options.label.trim());
  } catch {
    throw new ClaimRefused(400, `"${options.label}" can't be an ENS name. Use letters, digits and hyphens.`);
  }
  const typedData = claimTypedData(label, options.owner);
  options.onProgress?.("signing");
  const signature = await options.sign(typedData);
  const body = JSON.stringify({ label, owner: options.owner, signedAt: Number(typedData.message.signedAt), signature });
  const fetchFn = options.fetchFn ?? fetch;
  const deadline = Date.now() + (options.waitMs ?? 240_000);
  options.onProgress?.("registering");
  for (;;) {
    const response = await fetchFn(`${options.apiUrl.replace(/\/+$/, "")}/api/names`, { method: "POST", headers: { "Content-Type": "application/json" }, body });
    const reply = (await response.json().catch(() => ({}))) as { name?: string; txHash?: Hex; error?: string };
    if (response.status === 200 && reply.name && reply.txHash) return { name: reply.name, txHash: reply.txHash };
    if (response.status !== 202) throw new ClaimRefused(response.status, reply.error ?? `The API answered HTTP ${response.status}.`);
    // Still being mined. Posting the same signed claim again reports its state.
    if (Date.now() >= deadline) throw new ClaimRefused(202, `${reply.name ?? label} is still being registered. Check again in a minute.`);
    options.onProgress?.("pending");
    await new Promise((resolve) => setTimeout(resolve, options.pollMs ?? 5_000));
  }
}
