import { normalize } from "viem/ens";
import { privateKeyToAccount, type LocalAccount } from "viem/accounts";
import { deviceDir, readDevice } from "@buymychat/wallet/device";

// How a seller's laptop reaches our hosted API (BMC-47, BMC-54): BUYMYCHAT_API_URL, signed by this computer's
// device key (~/.config/buymychat/cli.json), which the owner approved in MetaMask with vault login. No wallet key,
// database credential or model key is needed on the laptop.

/** wallet is the MetaMask account that approved this device: it holds the seller's name and signs ENS records. */
export type SellerCredentials = { apiUrl: string; seller: string; account: LocalAccount; wallet: `0x${string}` };

export type ApiOptions = { fetchFn?: typeof fetch; env?: NodeJS.ProcessEnv };

export { ApiError, postToApi } from "./api-client.ts";

export function sellerCredentials(env: NodeJS.ProcessEnv = process.env): SellerCredentials {
  const apiUrl = env.BUYMYCHAT_API_URL?.replace(/\/+$/, "");
  if (!apiUrl) {
    throw new Error("Set BUYMYCHAT_API_URL in .env to reach the BuyMyChat API");
  }
  const device = readDevice({ dir: deviceDir(env) });
  if (!device?.approval || !device.name) {
    throw new Error("This computer isn't an approved device yet. Run: vault login --name <your-name.eth>");
  }
  if (device.approval.expiresAt * 1000 <= Date.now()) {
    throw new Error("This device's approval has expired. Run vault login again.");
  }
  // Any name whose ETH address record is the approving owner works; the name used at login is the default.
  // CREATOR_ENS_NAME is the old name, still read so existing .env files keep working.
  const name = (env.SELLER_ENS_NAME ?? env.CREATOR_ENS_NAME)?.trim() || device.name;
  let seller: string;
  try {
    seller = normalize(name); // the API accepts only the normalized form
  } catch {
    throw new Error(`SELLER_ENS_NAME "${name}" is not a valid ENS name`);
  }
  return { apiUrl, seller, account: privateKeyToAccount(device.privateKey), wallet: device.approval.owner };
}
