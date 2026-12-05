import { encodeFunctionData, keccak256, toBytes, zeroAddress } from "viem";
import { ALL_ROLES, DNS_NAME, ETH_REGISTRY, factoryAbi, LABEL, NAME_ROLES, PAYOUT, PERMISSIONED_RESOLVER_IMPL, registryAbi, resolverAbi, VERIFIABLE_FACTORY } from "./ens.ts";
import { keys, NAME, pub, readState, saveState, send, txUrl } from "./sepolia.ts";

// Step 2 (BMC-55): give the governed account control of governed.buymychat.eth's records. The name gets its own ENSv2
// PermissionedResolver. The admin sets the first records, registers the name, then gives up its own resolver roles, so
// from then on only the governed account can change any record, including the ETH address that receives payouts.
// The name's registry token stays with the admin: ENSv2 names are ERC-1155 tokens, and Bloxchain's BasicAccount
// rejects every call it doesn't define (Account.fallback reverts NotSupported), including onERC1155Received.
// Each part is skipped when it's already done, so the script can be run again.

const { owner } = keys();
const state = readState();
const account = state.account;
if (!account) throw new Error("Run deploy.ts first.");

const resolverSalt = BigInt(keccak256(toBytes(`buymychat:resolver:${NAME}`)));
const resolver = await pub.readContract({ address: VERIFIABLE_FACTORY, abi: factoryAbi, functionName: "predictProxyAddress", args: [owner.address, resolverSalt] });
const resolverCode = await pub.getCode({ address: resolver });
if (!resolverCode || resolverCode === "0x") {
  const grants = [{ account: owner.address, roleBitmap: ALL_ROLES }, { account, roleBitmap: ALL_ROLES }];
  state.txs.resolver = await send(owner, {
    address: VERIFIABLE_FACTORY,
    abi: factoryAbi,
    functionName: "deployProxy",
    args: [PERMISSIONED_RESOLVER_IMPL, resolverSalt, encodeFunctionData({ abi: resolverAbi, functionName: "initialize", args: [grants, []] })],
  });
  saveState({ ...state, resolver });
}

// Load-balanced RPCs can lag a block behind; wait until the new resolver is visible before reading it.
for (let i = 0; i < 10 && !(await pub.getCode({ address: resolver })); i++) await new Promise((r) => setTimeout(r, 2000));

const adminHoldsResolver = await pub.readContract({ address: resolver, abi: resolverAbi, functionName: "hasRootRoles", args: [ALL_ROLES, owner.address] });
if (adminHoldsResolver && !state.txs.records) {
  // A demo name, so it's labelled synthetic everywhere (AGENTS.md rule 1).
  const records = [
    encodeFunctionData({ abi: resolverAbi, functionName: "setAddress", args: [DNS_NAME, 60n, PAYOUT] }),
    encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [DNS_NAME, "description", "Demo name held by a Bloxchain governed account (BMC-55)."] }),
    encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [DNS_NAME, "eth.buymychat.price", "0.05"] }),
    encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [DNS_NAME, "eth.buymychat.synthetic", "true"] }),
  ];
  state.txs.records = await send(owner, { address: resolver, abi: resolverAbi, functionName: "multicall", args: [records] });
  saveState({ ...state, resolver });
}

const parentRegistry = await pub.readContract({ address: ETH_REGISTRY, abi: registryAbi, functionName: "getSubregistry", args: ["buymychat"] });
const current = await pub.readContract({ address: parentRegistry, abi: registryAbi, functionName: "findOwner", args: [LABEL] });
if (current === zeroAddress) {
  const expiry = await pub.readContract({ address: ETH_REGISTRY, abi: registryAbi, functionName: "findExpiry", args: ["buymychat"] });
  state.txs.register = await send(owner, {
    address: parentRegistry,
    abi: registryAbi,
    functionName: "register",
    args: [LABEL, owner.address, zeroAddress, resolver, NAME_ROLES, expiry],
  });
  saveState({ ...state, resolver });
}

if (adminHoldsResolver) {
  state.txs.handOver = await send(owner, { address: resolver, abi: resolverAbi, functionName: "revokeRootRoles", args: [ALL_ROLES, owner.address] });
}
saveState({ ...state, resolver });

const check = {
  name: NAME,
  owner: await pub.readContract({ address: parentRegistry, abi: registryAbi, functionName: "findOwner", args: [LABEL] }),
  resolver,
  ethAddress: await pub.getEnsAddress({ name: NAME }),
  price: await pub.getEnsText({ name: NAME, key: "eth.buymychat.price" }),
  accountHoldsResolver: await pub.readContract({ address: resolver, abi: resolverAbi, functionName: "hasRootRoles", args: [ALL_ROLES, account] }),
  adminHoldsResolver: await pub.readContract({ address: resolver, abi: resolverAbi, functionName: "hasRootRoles", args: [ALL_ROLES, owner.address] }),
  txs: Object.fromEntries(Object.entries(state.txs).map(([step, hash]) => [step, txUrl(hash)])),
};
console.log(JSON.stringify(check, null, 2));
if (check.owner !== owner.address || check.ethAddress !== PAYOUT || !check.accountHoldsResolver || check.adminHoldsResolver) {
  throw new Error("The name isn't fully handed over yet; see above.");
}
