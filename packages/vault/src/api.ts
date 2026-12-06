import { normalize } from "viem/ens";
import { privateKeyToAccount, type LocalAccount } from "viem/accounts";
import { deviceDir, readDevice } from "@buymychat/wallet/device";

// How a seller's laptop reaches our hosted API (BMC-47, BMC-54): BUYMYCHAT_API_URL, signed by this computer's
// device key (~/.config/buymychat/cli.json), which the owner approved in MetaMask with vault login. No wallet key,
// database credential or model key is needed on the laptop.

/** wallet is the MetaMask account that approved this device: it holds the seller's name and signs ENS records. */
export type SellerCredentials = { apiUrl: string; seller: string; account: LocalAccount; wallet: `0x${string}` };

export type ApiOptions = { fetchFn?: typeof fetch; env?: NodeJS.ProcessEnv };

/** What a seller command says on a device connected without a name (BMC-90): buying works, selling needs one. */
export const NEEDS_NAME =
  "Selling needs your own <label>.buymychat.eth name. Claim one for free: buymychat connect --claim <label>. If your wallet already has one: buymychat connect --name <label>.buymychat.eth";

export { ApiError, postToApi } from "./api-client.ts";

export function sellerCredentials(env: NodeJS.ProcessEnv = process.env): SellerCredentials {
  const apiUrl = env.BUYMYCHAT_API_URL?.replace(/\/+$/, "");
  if (!apiUrl) {
    throw new Error("Set BUYMYCHAT_API_URL in .env to reach the BuyMyChat API");
  }
  const device = readDevice({ dir: deviceDir(env) });
  if (!device?.approval) {
    throw new Error("This computer isn't a connected device yet. Run: buymychat connect");
  }
  if (device.approval.expiresAt * 1000 <= Date.now()) {
    throw new Error("This device's approval has expired. Run buymychat connect again.");
  }
  // Any name whose ETH address record is the approving owner works; the name used at login is the default.
  // CREATOR_ENS_NAME is the old name, still read so existing .env files keep working.
  const name = (env.SELLER_ENS_NAME ?? env.CREATOR_ENS_NAME)?.trim() || device.name;
  // A device may connect without a name to buy (BMC-90); selling needs one.
  if (!name) throw new Error(NEEDS_NAME);
  let seller: string;
  try {
    seller = normalize(name); // the API accepts only the normalized form
  } catch {
    throw new Error(`SELLER_ENS_NAME "${name}" is not a valid ENS name`);
  }
  return { apiUrl, seller, account: privateKeyToAccount(device.privateKey), wallet: device.approval.owner };
}
