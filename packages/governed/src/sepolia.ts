import fs from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";
import { createPublicClient, createWalletClient, formatGwei, http, parseGwei, type Address, type Hex, type PrivateKeyAccount } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import official from "@bloxchain/contracts/official-deployed-addresses.json" with { type: "json" };
import { resolveOfficialNetwork, type OfficialAddressesFile } from "@bloxchain/sdk";

// BMC-55: a Bloxchain governed account (ParticleCS) holds governed.buymychat.eth on Sepolia, and a device may only
// update its text records. Shared setup for the step scripts, run from the repo root on the admin laptop:
//   node packages/governed/src/<step>.ts
// The ENS admin key (ENS_OWNER_PRIVATE_KEY in .env) owns the account. The broadcaster, recovery and demo-device keys
// are generated once into data/governed/keys.json (gitignored, mode 600); public results go to state.json.

export const NAME = "governed.buymychat.eth";
export const ETHERSCAN = "https://sepolia.etherscan.io";
const DIR = path.resolve("data/governed");

const fileEnv = fs.existsSync(".env") ? parseEnv(fs.readFileSync(".env", "utf8")) : {};
export const env = { ...fileEnv, ...process.env };

export const transport = http(env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com");
export const pub = createPublicClient({ chain: sepolia, transport });
export const network = resolveOfficialNetwork(official as OfficialAddressesFile, sepolia.id);

export type Keys = { owner: PrivateKeyAccount; broadcaster: PrivateKeyAccount; recovery: PrivateKeyAccount; device: PrivateKeyAccount };

export function keys(): Keys {
  if (!env.ENS_OWNER_PRIVATE_KEY) throw new Error("Set ENS_OWNER_PRIVATE_KEY in .env (admin laptop only).");
  const file = path.join(DIR, "keys.json");
  let saved = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, Hex>) : null;
  if (!saved) {
    saved = { broadcaster: generatePrivateKey(), recovery: generatePrivateKey(), device: generatePrivateKey() };
    fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
    fs.writeFileSync(file, `${JSON.stringify(saved, null, 2)}\n`, { mode: 0o600 });
  }
  return {
    owner: privateKeyToAccount(env.ENS_OWNER_PRIVATE_KEY as Hex),
    broadcaster: privateKeyToAccount(saved.broadcaster!),
    recovery: privateKeyToAccount(saved.recovery!),
    device: privateKeyToAccount(saved.device!),
  };
}

export const wallet = (account: PrivateKeyAccount) => createWalletClient({ account, chain: sepolia, transport });

export type State = { account?: Address; resolver?: Address; txs: Record<string, Hex> };

export function readState(): State {
  const file = path.join(DIR, "state.json");
  return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as State) : { txs: {} };
}

export function saveState(state: State): void {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(DIR, "state.json"), `${JSON.stringify(state, null, 2)}\n`);
}

/**
 * The fee cap for every transaction. Sepolia gas is a fraction of a gwei; a cap keeps the 100M-gas mint's up-front
 * balance check small (gas limit x fee cap). Stops if gas is unusually high, so nothing spends more than planned.
 */
export async function feeCap(): Promise<bigint> {
  const { baseFeePerGas } = await pub.getBlock();
  const base = baseFeePerGas ?? 0n;
  if (base > parseGwei("0.05")) throw new Error(`Sepolia base fee is ${formatGwei(base)} gwei, far above usual. Stopped; try later.`);
  const cap = base * 3n;
  return cap > parseGwei("0.002") ? cap : parseGwei("0.002");
}

export const txUrl = (hash: Hex) => `${ETHERSCAN}/tx/${hash}`;

/** Sends one contract call at the capped fee and waits for it; throws if it reverts. */
export async function send(account: PrivateKeyAccount, request: Omit<Parameters<ReturnType<typeof wallet>["writeContract"]>[0], "account" | "chain">): Promise<Hex> {
  const fee = await feeCap();
  const hash = await wallet(account).writeContract({ ...request, maxFeePerGas: fee, maxPriorityFeePerGas: fee } as Parameters<ReturnType<typeof wallet>["writeContract"]>[0]);
  const receipt = await pub.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`Reverted: ${txUrl(hash)}`);
  return hash;
}
