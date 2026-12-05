import { fileURLToPath } from "node:url";
import { createPublicClient, createWalletClient, getAddress, http, parseAbi, parseEventLogs, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { hederaTestnet } from "viem/chains";
import { BROKER_ENS, brokerPayer } from "./broker.ts";
import {
  createEnsPublicClient,
  dnsEncodeEnsName,
  encodeErc7930EvmAddress,
  formatEnsip25Key,
  hostedAppUrl,
  normalizeEnsName,
  parseEnsOwnerPrivateKey,
  readAddressRecord,
  readResolverAddress,
  readTextRecord,
  setRecord,
  splitParentAndLabel,
} from "./ens.ts";

// On-chain agent identity (BMC-29). Registers the broker and each listing in the ERC-8004 IdentityRegistry on Hedera
// testnet, gives each listing's entry to its seller (the address the seller's name resolves to), and links each ENS
// name to its entry with an ENSIP-25 text record. Dry run by default: it simulates every call and prints it.
//   pnpm --filter @buymychat/agents agent:identity [--send] <ens name>[=<agentId>]...
// A name given as <name>=<agentId> reuses that entry, so a run that stopped halfway can be finished.

/** ERC-8004 IdentityRegistry. Same address on Hedera testnet and Sepolia (github.com/erc-8004/erc-8004-contracts). */
export const IDENTITY_REGISTRY: Address = "0x8004A818BFB912233c491871b3d84c89A494BD9e";
const REGISTRY_ABI = parseAbi([
  "function register(string agentURI) returns (uint256 agentId)",
  "function transferFrom(address from, address to, uint256 tokenId)",
  "function ownerOf(uint256 tokenId) view returns (address)",
  "function tokenURI(uint256 tokenId) view returns (string)",
  "event Registered(uint256 indexed agentId, string agentURI, address indexed owner)",
]);
const SET_TEXT_ABI = parseAbi(["function setText(bytes name, string key, string value)"]);
const DATA_URI_PREFIX = "data:application/json;base64,";

/** The ENSIP-25 key linking an ENS name to its entry: agent-registration[<ERC-7930 registry on Hedera testnet>][<id>]. */
export function ensip25Key(agentId: bigint): string {
  return formatEnsip25Key(encodeErc7930EvmAddress(hederaTestnet.id, IDENTITY_REGISTRY), agentId.toString());
}

/** The EIP-8004 registration file as a data: URI, so it lives on-chain and needs no hosting. */
export function agentUri(name: string, description: string | null, host: string): string {
  const endpoint = name === BROKER_ENS ? `${host}/api/broker` : `${host}/api/l/${name}`;
  const file = {
    type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
    name,
    description: description ?? "",
    services: [
      { name: "web", endpoint },
      { name: "ENS", endpoint: name, version: "v1" },
    ],
    x402Support: true,
    active: true,
  };
  return `${DATA_URI_PREFIX}${Buffer.from(JSON.stringify(file)).toString("base64")}`;
}

/** The ENS name an agentUri() names, or null for any other URI. */
export function agentUriName(uri: string): string | null {
  if (!uri.startsWith(DATA_URI_PREFIX)) return null;
  try {
    return JSON.parse(Buffer.from(uri.slice(DATA_URI_PREFIX.length), "base64").toString()).name ?? null;
  } catch {
    return null;
  }
}

async function main(argv: string[]): Promise<void> {
  const send = argv.includes("--send");
  const targets = argv
    .filter((arg) => arg !== "--send")
    .map((arg) => {
      const [name, id] = arg.split("=");
      return { name: normalizeEnsName(name!), agentId: id ? BigInt(id) : null };
    });
  if (!targets.length) throw new Error("Usage: agent-identity.ts [--send] <ens name>[=<agentId>]...");

  const payer = brokerPayer();
  if (!payer) throw new Error("BROKER_ACCOUNT_ID and BROKER_PRIVATE_KEY must be set: the broker pays the registrations.");
  const broker = privateKeyToAccount(payer.privateKey);
  const hedera = createPublicClient({ chain: hederaTestnet, transport: http() });
  const hederaWallet = createWalletClient({ account: broker, chain: hederaTestnet, transport: http() });
  const ens = createEnsPublicClient();
  const ensAdmin = privateKeyToAccount(parseEnsOwnerPrivateKey());
  const host = hostedAppUrl();
  const registry = { address: IDENTITY_REGISTRY, abi: REGISTRY_ABI } as const;
  const hashscan = (hash: string) => `https://hashscan.io/testnet/transaction/${hash}`;
  // shortcut: a dry run assumes ids are handed out in order, so its second register shows the next id; --send reads each real id from its receipt.
  let plannedRegisters = 0n;

  console.log(`${send ? "SEND" : "DRY RUN"}. Hedera testnet registry ${IDENTITY_REGISTRY}, payer ${payer.pocket} (${broker.address}).`);
  for (const target of targets) {
    const { name } = target;
    const isBroker = name === BROKER_ENS;
    const seller = isBroker ? null : splitParentAndLabel(name).parent;
    const owner = isBroker ? broker.address : await readAddressRecord(seller!, { client: ens });
    if (!owner) throw new Error(`${seller} has no ETH address, so ${name}'s entry has no seller to go to.`);
    console.log(`\n${name}: entry owner ${owner}${seller ? ` (${seller})` : " (the broker)"}`);

    let agentId = target.agentId;
    if (agentId !== null) {
      // A mistyped id would otherwise hand someone else's entry to this seller and link this name to it.
      const named = agentUriName(await hedera.readContract({ ...registry, functionName: "tokenURI", args: [agentId] }));
      if (named !== name) throw new Error(`Agent ${agentId} is ${named ?? "not one of ours"}, not ${name}.`);
    } else {
      const uri = agentUri(name, await readTextRecord(name, "description", { client: ens, cache: false }), host);
      const { result, request } = await hedera.simulateContract({ ...registry, functionName: "register", args: [uri], account: broker });
      console.log(`  1. Hedera register(agentURI) from ${broker.address}, agentURI ${uri.length} chars:\n     ${uri}`);
      if (send) {
        const hash = await hederaWallet.writeContract(request);
        const receipt = await hedera.waitForTransactionReceipt({ hash });
        if (receipt.status !== "success") throw new Error(`register reverted: ${hashscan(hash)}`);
        const [event] = parseEventLogs({ abi: REGISTRY_ABI, eventName: "Registered", logs: receipt.logs });
        if (!event) throw new Error(`No Registered event in ${hashscan(hash)}`);
        agentId = event.args.agentId;
        console.log(`     agentId ${agentId}: ${hashscan(hash)}`);
      } else {
        agentId = result + plannedRegisters++;
        console.log(`     simulated OK, would get agentId ${agentId}`);
      }
    }

    const currentOwner = target.agentId === null && !send ? broker.address : await hedera.readContract({ ...registry, functionName: "ownerOf", args: [agentId] });
    if (getAddress(currentOwner) !== getAddress(owner)) {
      console.log(`  2. Hedera transferFrom(${currentOwner}, ${owner}, ${agentId}) from ${broker.address}`);
      if (send) {
        const { request } = await hedera.simulateContract({ ...registry, functionName: "transferFrom", args: [currentOwner, owner, agentId], account: broker });
        const hash = await hederaWallet.writeContract(request);
        const receipt = await hedera.waitForTransactionReceipt({ hash });
        if (receipt.status !== "success") throw new Error(`transferFrom reverted: ${hashscan(hash)}`);
        console.log(`     ${hashscan(hash)}`);
      }
    }

    const key = ensip25Key(agentId);
    if ((await readTextRecord(name, key, { client: ens, cache: false })) === "1") {
      console.log(`  3. ENSIP-25 record already set: ${key}`);
      continue;
    }
    const resolver = await readResolverAddress(name, { client: ens });
    if (!resolver) throw new Error(`${name} has no resolver.`);
    console.log(`  3. Sepolia setText(${name}, "${key}", "1") on resolver ${resolver} from ${ensAdmin.address}`);
    if (send) {
      const { txHash } = await setRecord(name, key, "1");
      console.log(`     https://sepolia.etherscan.io/tx/${txHash}`);
    } else {
      await ens.simulateContract({ address: resolver, abi: SET_TEXT_ABI, functionName: "setText", args: [dnsEncodeEnsName(name), key, "1"], account: ensAdmin });
      console.log("     simulated OK");
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main(process.argv.slice(2));
}
