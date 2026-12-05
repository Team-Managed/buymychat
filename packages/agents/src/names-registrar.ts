import fs from "node:fs";
import { createWalletClient, formatEther, formatGwei, http, parseAbi, parseEther, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import {
  createEnsPublicClient,
  DEFAULT_ENS_PARENT_NAME,
  parseEnsOwnerPrivateKey,
  REGISTRY_ROLES,
  resolveEnsRpcUrl,
  resolveSubregistryAddress,
  sepoliaFees,
} from "./ens.ts";

// One-time setup for free names (BMC-59). The server registers <label>.buymychat.eth with its own key,
// ENS_REGISTRAR_PRIVATE_KEY, never with the team wallet. This script gives that key the registrar role on
// buymychat.eth's registry (an Enhanced Access Control root role, and only that one) plus a little Sepolia ETH for
// gas, both sent from the team wallet (ENS_OWNER_PRIVATE_KEY). Run it on the admin laptop:
//   pnpm --filter @buymychat/agents names:registrar          prints what it would send, sends nothing
//   pnpm --filter @buymychat/agents names:registrar --send   sends it
// If .env has no ENS_REGISTRAR_PRIVATE_KEY yet, it writes a new one there without printing it; copy it to Vercel env.
// Steps that are already done are skipped, so it can run again.

/** A claim is about 2.9M gas; at Sepolia's usual fraction of a gwei this pays for hundreds. */
const FUND = parseEther("0.002");
const ETHERSCAN = "https://sepolia.etherscan.io";
const send = process.argv.includes("--send");

const registryAbi = parseAbi([
  "function hasRootRoles(uint256 roleBitmap, address account) view returns (bool)",
  "function grantRootRoles(uint256 roleBitmap, address account) returns (bool)",
]);

if (!process.env.ENS_REGISTRAR_PRIVATE_KEY?.trim()) {
  const key = generatePrivateKey();
  const line = `\n# Free names (BMC-59): the server's registrar key. Copy it to Vercel env; never commit it.\nENS_REGISTRAR_PRIVATE_KEY=${key}\n`;
  fs.appendFileSync(new URL("../../../.env", import.meta.url), line, { mode: 0o600 });
  process.env.ENS_REGISTRAR_PRIVATE_KEY = key;
  console.log("Wrote a new ENS_REGISTRAR_PRIVATE_KEY to .env.");
}

const team = privateKeyToAccount(parseEnsOwnerPrivateKey());
const registrar = privateKeyToAccount(parseEnsOwnerPrivateKey(process.env.ENS_REGISTRAR_PRIVATE_KEY)).address;
if (registrar === team.address) throw new Error("ENS_REGISTRAR_PRIVATE_KEY must not be the team wallet's key.");
const parent = process.env.ENS_PARENT_NAME?.trim() || DEFAULT_ENS_PARENT_NAME;
const client = createEnsPublicClient();
const registry = await resolveSubregistryAddress(parent, { client });
if (!registry) throw new Error(`${parent} has no registry on Sepolia.`);

const grant = { account: team, address: registry, abi: registryAbi, functionName: "grantRootRoles", args: [REGISTRY_ROLES.ROLE_REGISTRAR, registrar] } as const;
const hasRole = await client.readContract({ address: registry, abi: registryAbi, functionName: "hasRootRoles", args: [REGISTRY_ROLES.ROLE_REGISTRAR, registrar] });
const balance = await client.getBalance({ address: registrar });
const topUp = balance < FUND ? FUND - balance : 0n;
const fees = await sepoliaFees(client);

console.log(`Team wallet ${team.address} (${formatEther(await client.getBalance({ address: team.address }))} ETH)`);
console.log(`Registrar key ${registrar} (${formatEther(balance)} ETH), ${parent} registry ${registry}`);
console.log(`Fee cap ${formatGwei(fees.maxFeePerGas)} gwei`);
if (hasRole) {
  console.log("1. Registrar role: already granted; skipped.");
} else {
  // Simulating proves the team wallet may grant it before anything is sent.
  await client.simulateContract(grant);
  const gas = await client.estimateContractGas(grant);
  console.log(`1. ${registry}.grantRootRoles(1 = ROLE_REGISTRAR, ${registrar}) from ${team.address}, about ${gas} gas`);
}
if (topUp === 0n) console.log("2. Gas money: the key already has enough; skipped.");
else console.log(`2. Send ${formatEther(topUp)} Sepolia ETH from ${team.address} to ${registrar}`);

if (!send) {
  console.log("Dry run: nothing was sent. Add --send to send the steps above.");
} else {
  const wallet = createWalletClient({ account: team, chain: sepolia, transport: http(resolveEnsRpcUrl()) });
  const confirm = async (step: string, hash: Hex) => {
    const receipt = await client.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error(`${step} reverted: ${ETHERSCAN}/tx/${hash}`);
    console.log(`${step}: ${ETHERSCAN}/tx/${hash}`);
  };
  if (!hasRole) await confirm("Registrar role granted", await wallet.writeContract({ ...grant, ...(await sepoliaFees(client)) }));
  if (topUp > 0n) await confirm("Key funded", await wallet.sendTransaction({ to: registrar, value: topUp, ...(await sepoliaFees(client)) }));
  const granted = await client.readContract({ address: registry, abi: registryAbi, functionName: "hasRootRoles", args: [REGISTRY_ROLES.ROLE_REGISTRAR, registrar] });
  console.log(`Check: registrar role ${granted}, key balance ${formatEther(await client.getBalance({ address: registrar }))} ETH`);
  if (!granted) throw new Error("The registrar role isn't granted; see above.");
}
