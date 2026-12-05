import { bytesToHex, createWalletClient, encodeFunctionData, formatGwei, http, parseAbi, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { packetToBytes } from "viem/ens";
import { locateName, RECORD_KEYS, setTextsCall } from "@buymychat/wallet/ens-records";
import { createEnsPublicClient, parseEnsOwnerPrivateKey, resolveEnsRpcUrl, sepoliaFees } from "../src/ens.ts";

// BMC-60's on-chain steps on our own names, signed by the team wallet (ENS_OWNER_PRIVATE_KEY, admin laptop only).
// Each step needs the coordinator's OK. Dry run by default: prints each transaction (from, to, function, arguments),
// the records it changes and their current values, and simulates it. Nothing is sent without --send.
//   node --env-file=../../.env scripts/bmc60-onchain.ts                 dry run of every step
//   node --env-file=../../.env scripts/bmc60-onchain.ts --step 1        dry run of step 1
//   node --env-file=../../.env scripts/bmc60-onchain.ts --step 1 --send sends step 1

const LISTING = "x402-hedera-blocky402.kunal.buymychat.eth";
const PROJECT = "buymychat.kunal.buymychat.eth";
const BROKER = "broker.buymychat.eth";
/** The broker's Hedera account 0.0.11702582, as its EVM alias (mirror node). */
const BROKER_WALLET: Address = "0x0bf46da0c6b846affe63c6f4a00740bd73f03ea8";
const API = "https://buymychat.vercel.app";
const ROLE_SET_ADDRESS = 1n;
const ROLE_SET_ADDRESS_ADMIN = 1n << 128n;
const ETHERSCAN = "https://sepolia.etherscan.io/tx/";

const resolverAbi = parseAbi([
  "function setAddress(bytes name, uint256 coinType, bytes addressBytes)",
  "function revokeRootRoles(uint256 roleBitmap, address account) returns (bool)",
  "function hasRootRoles(uint256 roleBitmap, address account) view returns (bool)",
]);

const client = createEnsPublicClient();
const team = privateKeyToAccount(parseEnsOwnerPrivateKey());
const args = process.argv.slice(2);
const only = args.includes("--step") ? Number(args[args.indexOf("--step") + 1]) : null;
const send = args.includes("--send");
if (send && only === null) throw new Error("--send needs --step <n>: each step gets its own OK.");

type Tx = { note: string; to: Address; data: Hex };
const resolverOf = async (name: string) => (await locateName(client, name)).resolver;
const text = (name: string, key: string) => client.getEnsText({ name, key }).catch(() => null);
const texts = async (name: string, values: Record<string, string>): Promise<Tx> => {
  const now = await Promise.all(Object.keys(values).map(async (k) => `${k}: ${JSON.stringify(await text(name, k))} -> ${JSON.stringify(values[k])}`));
  return { note: `${name} setText via multicall\n      ${now.join("\n      ")}`, ...setTextsCall(await resolverOf(name), name, values) };
};
const dnsName = (name: string): Hex => bytesToHex(packetToBytes(name));

const STEPS: Record<number, { title: string; txs: () => Promise<Tx[]> }> = {
  1: {
    title: "ask_price on the live listing, the same value as its price",
    txs: async () => {
      const price = await text(LISTING, "eth.buymychat.price");
      if (!price) throw new Error(`${LISTING} has no price record to copy.`);
      return [await texts(LISTING, { [RECORD_KEYS.askPrice]: price })];
    },
  },
  2: { title: "remove the live listing's old price record (BMC-49 reads ask_price first)", txs: async () => [await texts(LISTING, { "eth.buymychat.price": "" })] },
  3: { title: "our project's members", txs: async () => [await texts(PROJECT, { [RECORD_KEYS.members]: "kunal.buymychat.eth,tyra.buymychat.eth" })] },
  4: {
    title: "seller url records: ?owner= -> ?seller=",
    txs: async () => Promise.all(["kunal.buymychat.eth", "tyra.buymychat.eth"].map((n) => texts(n, { url: `${API}/api/listings?seller=${n}` }))),
  },
  5: {
    title: "broker.buymychat.eth's ETH address -> the broker's Hedera account",
    txs: async () => [{
      note: `${BROKER} setAddress(60) ${await client.getEnsAddress({ name: BROKER })} -> ${BROKER_WALLET}`,
      to: await resolverOf(BROKER),
      data: encodeFunctionData({ abi: resolverAbi, functionName: "setAddress", args: [dnsName(BROKER), 60n, BROKER_WALLET] }),
    }],
  },
  6: {
    title: "lock kunal's and tyra's ETH addresses: the team wallet gives up the address role on their resolvers",
    txs: async () =>
      Promise.all(["kunal.buymychat.eth", "tyra.buymychat.eth"].map(async (n) => ({
        note: `${n} (address ${await client.getEnsAddress({ name: n })}) revokeRootRoles(SET_ADDRESS + admin, team)`,
        to: await resolverOf(n),
        data: encodeFunctionData({ abi: resolverAbi, functionName: "revokeRootRoles", args: [ROLE_SET_ADDRESS | ROLE_SET_ADDRESS_ADMIN, team.address] }),
      }))),
  },
  7: {
    title: "clear the old hedera_account records (only after a live sale has paid a seller's name)",
    txs: async () => Promise.all([LISTING, BROKER, "kunal.buymychat.eth"].map((n) => texts(n, { "eth.buymychat.hedera_account": "" }))),
  },
};

const fees = await sepoliaFees(client);
console.log(`From the team wallet ${team.address}, fee cap ${formatGwei(fees.maxFeePerGas)} gwei.${send ? "" : " Dry run: nothing is sent."}`);
const wallet = createWalletClient({ account: team, chain: sepolia, transport: http(resolveEnsRpcUrl()) });
for (const [n, step] of Object.entries(STEPS)) {
  if (only !== null && Number(n) !== only) continue;
  console.log(`\nStep ${n}: ${step.title}`);
  for (const tx of await step.txs()) {
    console.log(`  to ${tx.to}\n    ${tx.note}\n    data ${tx.data.slice(0, 74)}… (${(tx.data.length - 2) / 2} bytes)`);
    const gas = await client.estimateGas({ account: team.address, to: tx.to, data: tx.data });
    console.log(`    simulated OK, about ${gas} gas`);
    if (!send) continue;
    const hash = await wallet.sendTransaction({ to: tx.to, data: tx.data, ...(await sepoliaFees(client)) });
    const receipt = await client.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error(`Reverted: ${ETHERSCAN}${hash}`);
    console.log(`    sent: ${ETHERSCAN}${hash}`);
  }
}
