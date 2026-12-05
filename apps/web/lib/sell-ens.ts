import {
  createPublicClient,
  createWalletClient,
  custom,
  encodeAbiParameters,
  encodeFunctionData,
  bytesToHex,
  isAddressEqual,
  keccak256,
  parseEventLogs,
  parseAbi,
  stringToHex,
  zeroAddress,
  type Address,
  type Hash,
} from "viem";
import { normalize, namehash, packetToBytes } from "viem/ens";
import { sepolia } from "viem/chains";
import { getAddress } from "viem";
import { publicApiUrl } from "@/lib/public-api";
import { switchMetaMaskToSepolia } from "@/lib/browser-wallet";

// ENSv2 Sepolia addresses verified by the repo's BMC-55 deployment helper and the ENS deployment table.
const ETH_REGISTRY: Address = "0xD4eBcbBdF463C9c45784603Db0dDD499BC44A8B4";
const VERIFIABLE_FACTORY: Address = "0xDa70306C98E97eCe36F997a21368e53298572991";
const USER_REGISTRY_IMPL: Address = "0x0822d199699f0a9d378617817a1439663234a126";
const PERMISSIONED_RESOLVER_IMPL: Address = "0x115eb53F0c60696633855F90b138178Fb40b2b2C";
const ALL_ROLES = BigInt("0x1111111111111111111111111111111111111111111111111111111111111111");
// Same per-name registry permissions used by the repo's verified ENSv2 helper.
const LISTING_NAME_ROLES = [12, 16, 20, 24].reduce(
  (roles, bit) => roles | (BigInt(1) << BigInt(bit)) | ((BigInt(1) << BigInt(bit)) << BigInt(128)),
  (BigInt(1) << BigInt(28)) << BigInt(128),
);

const registryAbi = parseAbi([
  "function getSubregistry(string label) view returns (address)",
  "function getResolver(string label) view returns (address)",
  "function findOwner(string label) view returns (address)",
  "function findExpiry(string label) view returns (uint64)",
  "function findTokenId(string label) view returns (uint256)",
  "function register(string label, address owner, address registry, address resolver, uint256 roleBitmap, uint64 expiry) returns (uint256)",
  "function setSubregistry(uint256 anyId, address registry)",
  "function setResolver(uint256 anyId, address resolver)",
]);

const factoryAbi = parseAbi([
  "function predictProxyAddress(address deployer, uint256 salt) view returns (address)",
  "function deployProxy(address implementation, uint256 salt, bytes data) returns (address)",
  "function verifyContract(address proxy) view returns (address implementation)",
  "event ProxyDeployed(address indexed sender, address indexed proxyAddress, uint256 salt, address implementation)",
]);

const userRegistryInitAbi = parseAbi([
  "function initialize((address account, uint256 roleBitmap)[] grants)",
]);

const resolverAbi = parseAbi([
  "function initialize((address account, uint256 roleBitmap)[] grants, bytes[] calls)",
  "function setText(bytes name, string key, string value)",
  "function multicall(bytes[] calls) returns (bytes[])",
]);

export type ListingRecordInput = {
  owner: string;
  label: string;
  title: string;
  project: string;
  askPrice: string;
  packPrice: string;
  tags: string;
  synthetic: boolean;
  payoutAccount: string;
};

export type ListingRecordWrite = {
  listing: string;
  resolver: Address;
  transactions: Hash[];
};

async function writeAndWait(
  wallet: ReturnType<typeof createWalletClient>,
  client: ReturnType<typeof createPublicClient>,
  input: { address: Address; abi: readonly unknown[]; functionName: string; args: readonly unknown[] },
): Promise<{ hash: Hash; receipt: Awaited<ReturnType<typeof client.waitForTransactionReceipt>> }> {
  const hash = await wallet.writeContract(input as never);
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`ENS transaction failed: https://sepolia.etherscan.io/tx/${hash}`);
  return { hash, receipt };
}

async function deployedProxy(
  client: ReturnType<typeof createPublicClient>,
  wallet: ReturnType<typeof createWalletClient>,
  account: Address,
  implementation: Address,
  salt: bigint,
  initData: `0x${string}`,
): Promise<{ address: Address; hash: Hash | null }> {
  const predicted = await client.readContract({
    address: VERIFIABLE_FACTORY,
    abi: factoryAbi,
    functionName: "predictProxyAddress",
    args: [account, salt],
  });
  const code = await client.getCode({ address: predicted });
  if (code && code !== "0x") {
    const existingImplementation = await client.readContract({
      address: VERIFIABLE_FACTORY,
      abi: factoryAbi,
      functionName: "verifyContract",
      args: [predicted],
    });
    if (!isAddressEqual(existingImplementation, implementation)) {
      throw new Error("The predicted ENS proxy exists with an unexpected implementation. No records were changed.");
    }
    return { address: predicted, hash: null };
  }

  const { hash, receipt } = await writeAndWait(wallet, client, {
    address: VERIFIABLE_FACTORY,
    abi: factoryAbi,
    functionName: "deployProxy",
    args: [implementation, salt, initData],
  });
  const eventAbi = parseAbi(["event ProxyDeployed(address indexed sender, address indexed proxyAddress, uint256 salt, address implementation)"]);
  const event = parseEventLogs({ abi: eventAbi, eventName: "ProxyDeployed", logs: receipt.logs })[0];
  const address = event?.args.proxyAddress;
  if (!address) throw new Error("ENS proxy deployed, but its address could not be read from the transaction receipt.");
  return { address, hash };
}

async function parentRegistryFor(
  client: ReturnType<typeof createPublicClient>,
  ownerName: string,
): Promise<{ registry: Address; ownerLabel: string }> {
  const labels = normalize(ownerName).split(".");
  if (labels.at(-1) !== "eth") throw new Error("Only Sepolia .eth creator names can publish ENS listings.");
  const path = labels.slice(0, -1).reverse();
  const ownerLabel = path.pop();
  if (!ownerLabel) throw new Error("Enter a complete creator ENS name.");
  let registry: Address = ETH_REGISTRY;
  for (const label of path) {
    const next = await client.readContract({ address: registry, abi: registryAbi, functionName: "getSubregistry", args: [label] });
    if (next === zeroAddress) throw new Error(`No ENS subregistry is configured for ${label}.${ownerName}. Configure that parent name in ENS before publishing.`);
    registry = next;
  }
  return { registry, ownerLabel };
}

async function ensureOwnerSubregistry(
  client: ReturnType<typeof createPublicClient>,
  wallet: ReturnType<typeof createWalletClient>,
  account: Address,
  ownerName: string,
  parentRegistry: Address,
  ownerLabel: string,
  transactions: Hash[],
): Promise<Address> {
  let subregistry = await client.readContract({ address: parentRegistry, abi: registryAbi, functionName: "getSubregistry", args: [ownerLabel] });
  if (subregistry !== zeroAddress) return subregistry;

  const ownerTokenId = await client.readContract({ address: parentRegistry, abi: registryAbi, functionName: "findTokenId", args: [ownerLabel] });
  const salt = BigInt(keccak256(encodeAbiParameters(
    [{ type: "bytes32" }, { type: "bytes32" }, { type: "uint256" }],
    [keccak256(stringToHex("UserRegistry")), namehash(ownerName), BigInt(0)],
  )));
  const initData = encodeFunctionData({
    abi: userRegistryInitAbi,
    functionName: "initialize",
    args: [[{ account, roleBitmap: ALL_ROLES }]],
  });
  const deployment = await deployedProxy(client, wallet, account, USER_REGISTRY_IMPL, salt, initData);
  if (deployment.hash) transactions.push(deployment.hash);
  const { hash } = await writeAndWait(wallet, client, {
    address: parentRegistry,
    abi: registryAbi,
    functionName: "setSubregistry",
    args: [ownerTokenId, deployment.address],
  });
  transactions.push(hash);
  subregistry = deployment.address;
  return subregistry;
}

async function ensureOwnerResolver(
  client: ReturnType<typeof createPublicClient>,
  wallet: ReturnType<typeof createWalletClient>,
  account: Address,
  parentRegistry: Address,
  ownerLabel: string,
  transactions: Hash[],
): Promise<Address> {
  let resolver = await client.readContract({ address: parentRegistry, abi: registryAbi, functionName: "getResolver", args: [ownerLabel] });
  if (resolver !== zeroAddress) return resolver;

  const ownerTokenId = await client.readContract({ address: parentRegistry, abi: registryAbi, functionName: "findTokenId", args: [ownerLabel] });
  const salt = BigInt(keccak256(encodeAbiParameters(
    [{ type: "bytes32" }, { type: "address" }, { type: "uint256" }],
    [keccak256(stringToHex("OwnedResolver")), account, BigInt(0)],
  )));
  const initData = encodeFunctionData({
    abi: resolverAbi,
    functionName: "initialize",
    args: [[{ account, roleBitmap: ALL_ROLES }], []],
  });
  const deployment = await deployedProxy(client, wallet, account, PERMISSIONED_RESOLVER_IMPL, salt, initData);
  if (deployment.hash) transactions.push(deployment.hash);
  const { hash } = await writeAndWait(wallet, client, {
    address: parentRegistry,
    abi: registryAbi,
    functionName: "setResolver",
    args: [ownerTokenId, deployment.address],
  });
  transactions.push(hash);
  resolver = deployment.address;
  return resolver;
}

export async function writeListingEnsRecords(accountInput: Address, input: ListingRecordInput): Promise<ListingRecordWrite> {
  const ethereum = await switchMetaMaskToSepolia();
  const account = getAddress(accountInput);
  const client = createPublicClient({ chain: sepolia, transport: custom(ethereum as never) });
  const wallet = createWalletClient({ account, chain: sepolia, transport: custom(ethereum as never) });
  const owner = normalize(input.owner);
  const label = input.label.trim().toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) throw new Error("Use one ENS label with letters, numbers, or internal hyphens.");
  const listing = normalize(`${label}.${owner}`);
  if (!/^0\.0\.\d+$/.test(input.payoutAccount)) throw new Error("Enter the seller's Hedera account ID as 0.0.x before writing the listing records.");

  const { registry: parentRegistry, ownerLabel } = await parentRegistryFor(client, owner);
  const ownerAddress = await client.readContract({ address: parentRegistry, abi: registryAbi, functionName: "findOwner", args: [ownerLabel] });
  if (!isAddressEqual(ownerAddress, account)) throw new Error(`The connected MetaMask account does not own ${owner}.`);

  const transactions: Hash[] = [];
  const listingRegistry = await ensureOwnerSubregistry(client, wallet, account, owner, parentRegistry, ownerLabel, transactions);
  const resolver = await ensureOwnerResolver(client, wallet, account, parentRegistry, ownerLabel, transactions);
  const existingOwner = await client.readContract({ address: listingRegistry, abi: registryAbi, functionName: "findOwner", args: [label] });
  if (existingOwner === zeroAddress) {
    const expiry = await client.readContract({ address: parentRegistry, abi: registryAbi, functionName: "findExpiry", args: [ownerLabel] });
    const { hash } = await writeAndWait(wallet, client, {
      address: listingRegistry,
      abi: registryAbi,
      functionName: "register",
      args: [label, account, zeroAddress, resolver, LISTING_NAME_ROLES, expiry],
    });
    transactions.push(hash);
  } else if (!isAddressEqual(existingOwner, account)) {
    throw new Error(`${listing} is already registered to another account. Change the listing label and retry.`);
  }

  const dnsName = bytesToHex(packetToBytes(listing));
  const apiUrl = publicApiUrl(`/api/l/${encodeURIComponent(listing)}`);
  const values: Array<[string, string]> = [
    ["description", input.title],
    ["url", apiUrl],
    ["eth.buymychat.feature", input.title],
    ["eth.buymychat.price", input.askPrice],
    ["eth.buymychat.pack_price", input.packPrice],
    ["eth.buymychat.tags", input.tags.split(",").map((tag) => tag.trim()).filter(Boolean).join(",")],
    ["eth.buymychat.synthetic", String(input.synthetic)],
    ["eth.buymychat.project", normalize(input.project)],
    ["eth.buymychat.hedera_account", input.payoutAccount],
  ];
  const calls = values.map(([key, value]) => encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [dnsName, key, value] }));
  const { hash } = await writeAndWait(wallet, client, {
    address: resolver,
    abi: resolverAbi,
    functionName: "multicall",
    args: [calls],
  });
  transactions.push(hash);
  return { listing, resolver, transactions };
}
