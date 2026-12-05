import type { GraphNode } from "@buymychat/vault";
import {
  bytesToHex,
  createPublicClient,
  createWalletClient,
  decodeFunctionResult,
  encodeFunctionData,
  getAddress,
  hexToBytes,
  http,
  isAddressEqual,
  keccak256,
  parseAbi,
  toBytes,
  zeroAddress,
  type Address,
  type Hex,
  type PublicClient,
  type Transport,
  type WalletClient,
} from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { sepolia, type Chain } from "viem/chains";
import {
  getEnsAddress,
  getEnsResolver,
  getEnsText,
  namehash,
  normalize,
  packetToBytes,
} from "viem/ens";

export const DEFAULT_ENS_PARENT_NAME = "buymychat.eth";
export const DEFAULT_SEPOLIA_RPC_URL = "https://ethereum-sepolia-rpc.publicnode.com";
export const DEFAULT_ENS_CACHE_TTL_MS = 60_000;
export const HEDERA_TESTNET_EVM_CHAIN_ID = 296;
export const ETH_COIN_TYPE = 60n;

export const EAC_ALL_ROLES =
  0x1111111111111111111111111111111111111111111111111111111111111111n;

export const REGISTRY_ROLES = {
  ROLE_REGISTRAR: 1n << 0n,
  ROLE_REGISTRAR_ADMIN: (1n << 0n) << 128n,
  ROLE_REGISTER_RESERVED: 1n << 4n,
  ROLE_REGISTER_RESERVED_ADMIN: (1n << 4n) << 128n,
  ROLE_SET_PARENT: 1n << 8n,
  ROLE_SET_PARENT_ADMIN: (1n << 8n) << 128n,
  ROLE_UNREGISTER: 1n << 12n,
  ROLE_UNREGISTER_ADMIN: (1n << 12n) << 128n,
  ROLE_RENEW: 1n << 16n,
  ROLE_RENEW_ADMIN: (1n << 16n) << 128n,
  ROLE_SET_SUBREGISTRY: 1n << 20n,
  ROLE_SET_SUBREGISTRY_ADMIN: (1n << 20n) << 128n,
  ROLE_SET_RESOLVER: 1n << 24n,
  ROLE_SET_RESOLVER_ADMIN: (1n << 24n) << 128n,
  ROLE_CAN_TRANSFER_ADMIN: (1n << 28n) << 128n,
} as const;

export const DEFAULT_SUBNAME_ROLES =
  REGISTRY_ROLES.ROLE_UNREGISTER |
  REGISTRY_ROLES.ROLE_UNREGISTER_ADMIN |
  REGISTRY_ROLES.ROLE_RENEW |
  REGISTRY_ROLES.ROLE_RENEW_ADMIN |
  REGISTRY_ROLES.ROLE_SET_SUBREGISTRY |
  REGISTRY_ROLES.ROLE_SET_SUBREGISTRY_ADMIN |
  REGISTRY_ROLES.ROLE_SET_RESOLVER |
  REGISTRY_ROLES.ROLE_SET_RESOLVER_ADMIN |
  REGISTRY_ROLES.ROLE_CAN_TRANSFER_ADMIN;

export const RESOLVER_ROLES = {
  ROLE_SET_ADDRESS: 1n << 0n,
  ROLE_SET_ADDRESS_ADMIN: (1n << 0n) << 128n,
  ROLE_SET_TEXT: 1n << 4n,
  ROLE_SET_TEXT_ADMIN: (1n << 4n) << 128n,
  ROLE_SET_CONTENTHASH: 1n << 8n,
  ROLE_SET_CONTENTHASH_ADMIN: (1n << 8n) << 128n,
  ROLE_SET_ABI: 1n << 12n,
  ROLE_SET_ABI_ADMIN: (1n << 12n) << 128n,
  ROLE_SET_INTERFACE: 1n << 16n,
  ROLE_SET_INTERFACE_ADMIN: (1n << 16n) << 128n,
  ROLE_SET_NAME: 1n << 20n,
  ROLE_SET_NAME_ADMIN: (1n << 20n) << 128n,
  ROLE_SET_DATA: 1n << 24n,
  ROLE_SET_DATA_ADMIN: (1n << 24n) << 128n,
  ROLE_LINK: 1n << 28n,
  ROLE_LINK_ADMIN: (1n << 28n) << 128n,
} as const;

/**
 * Verified live Sepolia ENSv2 contract addresses (queried from on-chain
 * `buymychat.eth` deployment and Sepolia UniversalResolver).
 */
export const SEPOLIA_ENS_CONTRACTS = {
  universalResolver: sepolia.contracts.ensUniversalResolver.address,
  ethRegistry: "0xD4eBcbBdF463C9c45784603Db0dDD499BC44A8B4" as Address,
  verifiableFactory: "0xDa70306C98E97eCe36F997a21368e53298572991" as Address,
  userRegistryImpl: "0x0822d199699f0a9D378617817a1439663234a126" as Address,
  permissionedResolverImpl: "0x115eb53F0c60696633855F90b138178Fb40b2b2C" as Address,
} as const;

export const ENS_TEXT_KEYS = {
  description: "description",
  url: "url",
  agentContext: "agent-context",
  mcpEndpoint: "agent-endpoint[mcp]",
  a2aEndpoint: "agent-endpoint[a2a]",
  feature: "eth.buymychat.feature",
  price: "eth.buymychat.price",
  packPrice: "eth.buymychat.pack_price",
  tags: "eth.buymychat.tags",
  synthetic: "eth.buymychat.synthetic",
  parent: "eth.buymychat.parent",
  listings: "eth.buymychat.listings",
  hederaAccount: "eth.buymychat.hedera_account",
  hederaAsset: "eth.buymychat.hedera_asset",
} as const;

export const STANDARD_READ_KEYS: readonly string[] = [
  ENS_TEXT_KEYS.description,
  ENS_TEXT_KEYS.url,
  ENS_TEXT_KEYS.agentContext,
  ENS_TEXT_KEYS.mcpEndpoint,
  ENS_TEXT_KEYS.a2aEndpoint,
  ENS_TEXT_KEYS.feature,
  ENS_TEXT_KEYS.price,
  ENS_TEXT_KEYS.packPrice,
  ENS_TEXT_KEYS.tags,
  ENS_TEXT_KEYS.synthetic,
  ENS_TEXT_KEYS.parent,
  ENS_TEXT_KEYS.listings,
  ENS_TEXT_KEYS.hederaAccount,
  ENS_TEXT_KEYS.hederaAsset,
];

const REGISTRY_READ_ABI = parseAbi([
  "function getParent() view returns (address, string)",
  "function getSubregistry(string label) view returns (address)",
  "function getResolver(string label) view returns (address)",
  "function findOwner(string label) view returns (address)",
  "function findExpiry(string label) view returns (uint64)",
  "function findTokenId(string label) view returns (uint256)",
  "function hasRoles(uint256 anyId, uint256 roleBitmap, address account) view returns (bool)",
  "function hasRootRoles(uint256 roleBitmap, address account) view returns (bool)",
  "event LabelRegistered(uint256 indexed tokenId, bytes32 indexed labelHash, string label, address owner, uint64 expiry, address indexed sender)",
]);

const REGISTRY_WRITE_ABI = parseAbi([
  "function initialize((address account, uint256 roleBitmap)[] grants)",
  "function register(string label, address owner, address registry, address resolver, uint256 roleBitmap, uint64 expiry) returns (uint256)",
  "function setSubregistry(uint256 anyId, address registry)",
  "function setResolver(uint256 anyId, address resolver)",
  "function setParent(address parent, string label)",
  "function grantRoles(uint256 anyId, uint256 roleBitmap, address account) returns (bool)",
  "function grantRootRoles(uint256 roleBitmap, address account) returns (bool)",
  "function revokeRoles(uint256 anyId, uint256 roleBitmap, address account) returns (bool)",
  "function revokeRootRoles(uint256 roleBitmap, address account) returns (bool)",
]);

const VERIFIABLE_FACTORY_ABI = parseAbi([
  "function predictProxyAddress(address deployer, uint256 salt) view returns (address)",
  "function deployProxy(address implementation, uint256 salt, bytes data) returns (address)",
]);

const PERMISSIONED_RESOLVER_ABI = parseAbi([
  "function initialize((address account, uint256 roleBitmap)[] grants, bytes[] calls)",
  "function setAddress(bytes name, uint256 coinType, bytes addressBytes)",
  "function setText(bytes name, string key, string value)",
  "function setData(bytes name, string key, bytes value)",
  "function multicall(bytes[] calls) returns (bytes[])",
  "function grantSetterRoles(bytes setter, address account) returns (bool)",
  "function grantRootRoles(uint256 roleBitmap, address account) returns (bool)",
  "function revokeRoles(uint256 resource, uint256 roleBitmap, address account) returns (bool)",
  "function revokeRootRoles(uint256 roleBitmap, address account) returns (bool)",
  "function hasRoles(uint256 resource, uint256 roleBitmap, address account) view returns (bool)",
  "function hasRootRoles(uint256 roleBitmap, address account) view returns (bool)",
]);

const RESOLVE_ABI = parseAbi([
  "function resolve(bytes name, bytes data) view returns (bytes)",
]);

const DATA_RESOLVER_ABI = parseAbi([
  "function data(bytes32 node, string key) view returns (bytes)",
]);

const UNIVERSAL_RESOLVER_ABI = parseAbi([
  "function resolveWithGateways(bytes name, bytes data, string[] gateways) view returns (bytes, address)",
]);

export type EnsClientOptions = {
  rpcUrl?: string;
  transport?: Transport;
  client?: PublicClient<Transport, Chain>;
};

export type EnsRecordSnapshot = {
  resolver: Address | null;
  address: Address | null;
  texts: Record<string, string | null>;
  datas?: Record<string, Hex | null>;
};

export type EnsListingRecord = {
  ens: string;
  featureId: string | null;
  summary: string | null;
  url: string | null;
  priceUsd: string | null;
  packPriceUsd: string | null;
  tags: string[];
  synthetic: boolean;
  parent: string | null;
  agentContext: string | null;
  mcpEndpoint: string | null;
  hederaAccountId: string | null;
  hederaAssetId: string | null;
  resolver: Address | null;
  address: Address | null;
};

export type EnsAgentRecord = {
  ens: string;
  summary: string | null;
  url: string | null;
  agentContext: string | null;
  mcpEndpoint: string | null;
  a2aEndpoint: string | null;
  synthetic: boolean;
  listings: string[];
  hederaAccountId: string | null;
  hederaAssetId: string | null;
  resolver: Address | null;
  address: Address | null;
};

export type EnsPaymentPreferenceEntry = {
  chainId: number;
  address: Address | null;
};

export type EnsPaymentPreferenceInput = {
  chainId: number;
  address?: Address | null;
};

export type EnsCacheEntry<T> = {
  value: T;
  expiresAt: number;
};

export type EnsReadCache<T> = {
  getOrLoad: (key: string, loader: () => Promise<T>) => Promise<T>;
  delete: (key: string) => void;
  clear: () => void;
};

export function createEnsReadCache<T>(
  ttlMs: number = DEFAULT_ENS_CACHE_TTL_MS,
  now: () => number = () => Date.now(),
): EnsReadCache<T> {
  const entries = new Map<string, EnsCacheEntry<T>>();
  return {
    async getOrLoad(key: string, loader: () => Promise<T>): Promise<T> {
      const currentTime = now();
      const cached = entries.get(key);
      if (cached && currentTime < cached.expiresAt) {
        return cached.value;
      }
      const value = await loader();
      entries.set(key, { value, expiresAt: currentTime + ttlMs });
      return value;
    },
    delete(key: string): void {
      entries.delete(key);
    },
    clear(): void {
      entries.clear();
    },
  };
}

export function resolveEnsRpcUrl(configured?: string): string {
  const trimmed = configured?.trim();
  if (trimmed) return trimmed;
  const fromEnv = process.env.SEPOLIA_RPC_URL?.trim();
  return fromEnv || DEFAULT_SEPOLIA_RPC_URL;
}

export function createEnsPublicClient(options: EnsClientOptions = {}): PublicClient<Transport, Chain> {
  if (options.client) {
    return options.client;
  }
  return createPublicClient({
    chain: sepolia,
    transport: options.transport ?? http(resolveEnsRpcUrl(options.rpcUrl)),
  });
}

export function normalizeEnsName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error("ENS name must not be empty.");
  }
  return normalize(trimmed);
}

export function splitParentAndLabel(fullName: string): { label: string; parent: string } {
  const normalized = normalizeEnsName(fullName);
  const dotIndex = normalized.indexOf(".");
  if (dotIndex <= 0 || dotIndex === normalized.length - 1) {
    throw new Error(`ENS name "${fullName}" must include a label and a parent domain.`);
  }
  return {
    label: normalized.slice(0, dotIndex),
    parent: normalized.slice(dotIndex + 1),
  };
}

export function dnsEncodeEnsName(name: string): Hex {
  return bytesToHex(packetToBytes(normalizeEnsName(name)));
}

function uintToMinimalBytes(value: number): Uint8Array {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`Chain ID must be a non-negative integer, got: ${value}`);
  }
  if (value === 0) return new Uint8Array([0]);
  let hex = value.toString(16);
  if (hex.length % 2 === 1) hex = `0${hex}`;
  return hexToBytes(`0x${hex}`);
}

export function hederaEntityToEvmAddress(accountId: string): Address {
  const match = accountId.trim().match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!match) {
    throw new Error(`Invalid Hedera entity ID: "${accountId}"`);
  }
  const shard = BigInt(match[1]!);
  const realm = BigInt(match[2]!);
  const num = BigInt(match[3]!);
  if (shard >= 2n ** 32n || realm >= 2n ** 64n || num >= 2n ** 64n) {
    throw new Error(`Hedera entity ID out of 20-byte EVM range: "${accountId}"`);
  }
  const shardHex = shard.toString(16).padStart(8, "0");
  const realmHex = realm.toString(16).padStart(16, "0");
  const numHex = num.toString(16).padStart(16, "0");
  return getAddress(`0x${shardHex}${realmHex}${numHex}`);
}

/**
 * Encodes an ERC-7930 Chain Identifier (`eip155:<chainId>`, zero address length).
 */
export function encodeErc7930ChainId(chainId: number): Hex {
  const chainRef = uintToMinimalBytes(chainId);
  const out = new Uint8Array(6 + chainRef.length);
  // Version 1 (0x0001), ChainType EVM (0x0000)
  out[0] = 0x00;
  out[1] = 0x01;
  out[2] = 0x00;
  out[3] = 0x00;
  out[4] = chainRef.length;
  out.set(chainRef, 5);
  out[5 + chainRef.length] = 0x00;
  return bytesToHex(out);
}

/**
 * Encodes an ERC-7930 Interoperable Address for an EVM chain and 20-byte address.
 */
export function encodeErc7930EvmAddress(chainId: number, address: Address): Hex {
  const normalizedAddr = getAddress(address);
  const addrBytes = hexToBytes(normalizedAddr);
  const chainRef = uintToMinimalBytes(chainId);
  const out = new Uint8Array(6 + chainRef.length + addrBytes.length);
  out[0] = 0x00;
  out[1] = 0x01;
  out[2] = 0x00;
  out[3] = 0x00;
  out[4] = chainRef.length;
  out.set(chainRef, 5);
  out[5 + chainRef.length] = addrBytes.length;
  out.set(addrBytes, 6 + chainRef.length);
  return bytesToHex(out);
}

export function formatEnsip25Key(registryInteroperableOrAddress: string, agentId: string): string {
  const registry = registryInteroperableOrAddress.trim();
  const id = agentId.trim();
  if (!registry || !id) {
    throw new Error("ENSIP-25 key requires both registry and agentId.");
  }
  return `agent-registration[${registry}][${id}]`;
}

export function formatEnsip28AccountKey(chainId: number, index = 0): string {
  if (!Number.isInteger(index) || index < 0) {
    throw new Error(`ENSIP-28 account index must be a non-negative integer, got: ${index}`);
  }
  return `account[${encodeErc7930ChainId(chainId)}][${index}]`;
}

export function encodeEnsip31PaymentPreference(entries: EnsPaymentPreferenceInput[]): Hex {
  if (entries.length === 0) return "0x";
  const parts = entries.map((entry) =>
    hexToBytes(
      entry.address
        ? encodeErc7930EvmAddress(entry.chainId, entry.address)
        : encodeErc7930ChainId(entry.chainId),
    ),
  );
  const totalLen = parts.reduce((sum, part) => sum + part.length, 0);
  const combined = new Uint8Array(totalLen);
  let offset = 0;
  for (const part of parts) {
    combined.set(part, offset);
    offset += part.length;
  }
  return bytesToHex(combined);
}

export function decodeEnsip31PaymentPreference(encoded: Hex): EnsPaymentPreferenceEntry[] {
  const bytes = hexToBytes(encoded);
  const entries: EnsPaymentPreferenceEntry[] = [];
  let offset = 0;
  while (offset < bytes.length) {
    if (offset + 6 > bytes.length) {
      throw new Error("Truncated ERC-7930 entry in payment-preference data.");
    }
    const version = (bytes[offset]! << 8) | bytes[offset + 1]!;
    const chainType = (bytes[offset + 2]! << 8) | bytes[offset + 3]!;
    if (version !== 1 || chainType !== 0) {
      throw new Error(`Unsupported ERC-7930 entry version=${version} chainType=${chainType}`);
    }
    const chainRefLen = bytes[offset + 4]!;
    const chainRefEnd = offset + 5 + chainRefLen;
    if (chainRefEnd >= bytes.length) {
      throw new Error("Truncated ERC-7930 chain reference.");
    }
    let chainId = 0;
    for (let i = offset + 5; i < chainRefEnd; i++) {
      chainId = chainId * 256 + bytes[i]!;
    }
    const addrLen = bytes[chainRefEnd]!;
    const addrEnd = chainRefEnd + 1 + addrLen;
    if (addrEnd > bytes.length) {
      throw new Error("Truncated ERC-7930 address payload.");
    }
    const address =
      addrLen === 0 ? null : getAddress(bytesToHex(bytes.slice(chainRefEnd + 1, addrEnd)));
    entries.push({ chainId, address });
    offset = addrEnd;
  }
  return entries;
}

export function parseUsdDecimalString(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) {
    throw new Error(`Invalid USD decimal price: "${raw}"`);
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`Invalid USD decimal price: "${raw}"`);
  }
  return value;
}

// A feature title as an ENS label: lowercase letters, digits and dashes, at most 64 characters.
function slugifyPackName(title: string): string {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);
  return slug || "feature-pack";
}

// Where our hosted app lives. Every URL the seed or publishListing writes points at a route here that exists
// (/api/l/<name>, /api/broker, /api/listings?owner=<name>), never at a made-up host.
function hostedAppUrl(): string {
  return (cleanText(process.env.BUYMYCHAT_API_URL) ?? "https://buymychat.vercel.app").replace(/\/+$/, "");
}

function cleanText(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseCommaList(value: string | null | undefined): string[] {
  const cleaned = cleanText(value);
  if (!cleaned) return [];
  return cleaned
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseSyntheticFlag(value: string | null | undefined): boolean {
  const cleaned = cleanText(value);
  if (!cleaned) return false;
  if (cleaned === "true") return true;
  if (cleaned === "false") return false;
  throw new Error(`Invalid eth.buymychat.synthetic value: "${value}"`);
}

export function parseListingRecords(name: string, snapshot: EnsRecordSnapshot): EnsListingRecord {
  const ens = normalizeEnsName(name);
  const t = snapshot.texts;
  const priceRaw = cleanText(t[ENS_TEXT_KEYS.price]);
  const packPriceRaw = cleanText(t[ENS_TEXT_KEYS.packPrice]);
  if (priceRaw !== null) parseUsdDecimalString(priceRaw);
  if (packPriceRaw !== null) parseUsdDecimalString(packPriceRaw);

  return {
    ens,
    featureId: cleanText(t[ENS_TEXT_KEYS.feature]),
    summary: cleanText(t[ENS_TEXT_KEYS.description]),
    url: cleanText(t[ENS_TEXT_KEYS.url]),
    priceUsd: priceRaw,
    packPriceUsd: packPriceRaw,
    tags: parseCommaList(t[ENS_TEXT_KEYS.tags]),
    synthetic: parseSyntheticFlag(t[ENS_TEXT_KEYS.synthetic]),
    parent: cleanText(t[ENS_TEXT_KEYS.parent]),
    agentContext: cleanText(t[ENS_TEXT_KEYS.agentContext]),
    mcpEndpoint: cleanText(t[ENS_TEXT_KEYS.mcpEndpoint]),
    hederaAccountId: cleanText(t[ENS_TEXT_KEYS.hederaAccount]),
    hederaAssetId: cleanText(t[ENS_TEXT_KEYS.hederaAsset]),
    resolver: snapshot.resolver,
    address: snapshot.address,
  };
}

export function parseAgentRecords(name: string, snapshot: EnsRecordSnapshot): EnsAgentRecord {
  const ens = normalizeEnsName(name);
  const t = snapshot.texts;
  return {
    ens,
    summary: cleanText(t[ENS_TEXT_KEYS.description]),
    url: cleanText(t[ENS_TEXT_KEYS.url]),
    agentContext: cleanText(t[ENS_TEXT_KEYS.agentContext]),
    mcpEndpoint: cleanText(t[ENS_TEXT_KEYS.mcpEndpoint]),
    a2aEndpoint: cleanText(t[ENS_TEXT_KEYS.a2aEndpoint]),
    synthetic: parseSyntheticFlag(t[ENS_TEXT_KEYS.synthetic]),
    listings: parseCommaList(t[ENS_TEXT_KEYS.listings]),
    hederaAccountId: cleanText(t[ENS_TEXT_KEYS.hederaAccount]),
    hederaAssetId: cleanText(t[ENS_TEXT_KEYS.hederaAsset]),
    resolver: snapshot.resolver,
    address: snapshot.address,
  };
}

const defaultTextCache = createEnsReadCache<string | null>(DEFAULT_ENS_CACHE_TTL_MS);

export async function readResolverAddress(
  name: string,
  options: EnsClientOptions = {},
): Promise<Address | null> {
  const client = createEnsPublicClient(options);
  const resolver = await getEnsResolver(client, { name: normalizeEnsName(name) });
  return resolver && resolver !== zeroAddress ? resolver : null;
}

export async function readAddressRecord(
  name: string,
  options: EnsClientOptions = {},
): Promise<Address | null> {
  const client = createEnsPublicClient(options);
  return getEnsAddress(client, { name: normalizeEnsName(name) });
}

export async function readTextRecord(
  name: string,
  key: string,
  options: EnsClientOptions & { cache?: EnsReadCache<string | null> | false } = {},
): Promise<string | null> {
  const normalized = normalizeEnsName(name);
  const load = async (): Promise<string | null> => {
    const client = createEnsPublicClient(options);
    return getEnsText(client, { name: normalized, key });
  };

  if (options.cache === false) {
    return load();
  }
  const cache = options.cache ?? defaultTextCache;
  return cache.getOrLoad(`${normalized}\0${key}`, load);
}

export async function readDataRecord(
  name: string,
  key: string,
  options: EnsClientOptions = {},
): Promise<Hex | null> {
  const client = createEnsPublicClient(options);
  const normalized = normalizeEnsName(name);
  const calldata = encodeFunctionData({
    abi: DATA_RESOLVER_ABI,
    functionName: "data",
    args: [namehash(normalized), key],
  });
  const dnsName = dnsEncodeEnsName(normalized);
  const resolver = await readResolverAddress(normalized, { client });
  if (!resolver) return null;

  let rawResult: Hex;
  try {
    rawResult = await client.readContract({
      address: resolver,
      abi: RESOLVE_ABI,
      functionName: "resolve",
      args: [dnsName, calldata],
    });
  } catch {
    const [urResult] = await client.readContract({
      address: SEPOLIA_ENS_CONTRACTS.universalResolver,
      abi: UNIVERSAL_RESOLVER_ABI,
      functionName: "resolveWithGateways",
      args: [dnsName, calldata, ["x-batch-gateway:true"]],
    });
    rawResult = urResult;
  }

  if (!rawResult || rawResult === "0x") return null;
  const decoded = decodeFunctionResult({
    abi: DATA_RESOLVER_ABI,
    functionName: "data",
    data: rawResult,
  });
  return decoded === "0x" ? null : decoded;
}

export async function readRawRecords(
  name: string,
  keys: readonly string[] = STANDARD_READ_KEYS,
  options: EnsClientOptions & { dataKeys?: readonly string[]; useCache?: boolean } = {},
): Promise<EnsRecordSnapshot> {
  const client = createEnsPublicClient(options);
  const normalized = normalizeEnsName(name);
  const cacheOpt = options.useCache ? defaultTextCache : false;

  const [resolver, address, textValues, dataValues] = await Promise.all([
    readResolverAddress(normalized, { client }),
    readAddressRecord(normalized, { client }),
    Promise.all(
      keys.map(async (key) => [key, await readTextRecord(normalized, key, { client, cache: cacheOpt })] as const),
    ),
    Promise.all(
      (options.dataKeys ?? []).map(
        async (key) => [key, await readDataRecord(normalized, key, { client })] as const,
      ),
    ),
  ]);

  const texts: Record<string, string | null> = {};
  for (const [key, val] of textValues) {
    texts[key] = val;
  }
  const datas: Record<string, Hex | null> = {};
  for (const [key, val] of dataValues) {
    datas[key] = val;
  }

  return {
    resolver,
    address,
    texts,
    ...(options.dataKeys && options.dataKeys.length > 0 ? { datas } : {}),
  };
}

export async function readListing(
  name: string,
  options: EnsClientOptions & { useCache?: boolean } = {},
): Promise<EnsListingRecord | null> {
  const normalized = normalizeEnsName(name);
  const snapshot = await readRawRecords(normalized, STANDARD_READ_KEYS, options);
  const parsed = parseListingRecords(normalized, snapshot);
  const hasListingData =
    parsed.featureId !== null ||
    parsed.priceUsd !== null ||
    parsed.packPriceUsd !== null ||
    parsed.summary !== null ||
    parsed.url !== null;
  if (!parsed.resolver && !parsed.address && !hasListingData) {
    return null;
  }
  return parsed;
}

export async function readAgent(
  name: string,
  options: EnsClientOptions & { useCache?: boolean } = {},
): Promise<EnsAgentRecord | null> {
  const normalized = normalizeEnsName(name);
  const snapshot = await readRawRecords(normalized, STANDARD_READ_KEYS, options);
  const parsed = parseAgentRecords(normalized, snapshot);
  if (!parsed.resolver && !parsed.address && !parsed.agentContext && !parsed.summary) {
    return null;
  }
  return parsed;
}

export async function readListingPrices(
  name: string,
  options: EnsClientOptions = {},
): Promise<{ askPriceUsd: number | null; packPriceUsd: number | null }> {
  const [askRaw, packRaw] = await Promise.all([
    readTextRecord(name, ENS_TEXT_KEYS.price, options),
    readTextRecord(name, ENS_TEXT_KEYS.packPrice, options),
  ]);
  return {
    askPriceUsd: parseUsdDecimalString(askRaw),
    packPriceUsd: parseUsdDecimalString(packRaw),
  };
}

/**
 * Resolves the ENSv2 `UserRegistry` managing direct subnames of `name`
 * by walking from `ETHRegistry` down through each label's `getSubregistry`.
 */
export async function resolveSubregistryAddress(
  name: string,
  options: EnsClientOptions & { ethRegistry?: Address } = {},
): Promise<Address | null> {
  const client = createEnsPublicClient(options);
  const normalized = normalizeEnsName(name);
  const labels = normalized.split(".");
  if (labels.length < 2 || labels[labels.length - 1] !== "eth") {
    throw new Error(`Only .eth names are supported on Sepolia ETHRegistry, got: "${name}"`);
  }

  let registry: Address = options.ethRegistry ?? SEPOLIA_ENS_CONTRACTS.ethRegistry;
  for (let i = labels.length - 2; i >= 0; i--) {
    const label = labels[i]!;
    const subregistry = await client.readContract({
      address: registry,
      abi: REGISTRY_READ_ABI,
      functionName: "getSubregistry",
      args: [label],
    });
    if (!subregistry || subregistry === zeroAddress) {
      return null;
    }
    registry = subregistry;
  }
  return registry;
}

const LOG_LOOKBACK_BLOCKS = 4_000n;
const LOG_CHUNK_SIZE_BLOCKS = 4_000n;

async function readRegisteredLabelsFromRegistry(
  client: PublicClient<Transport, Chain>,
  registry: Address,
  fromBlock?: bigint,
): Promise<string[]> {
  const event = REGISTRY_READ_ABI.find(
    (item): item is Extract<(typeof REGISTRY_READ_ABI)[number], { type: "event"; name: "LabelRegistered" }> =>
      item.type === "event" && item.name === "LabelRegistered",
  );
  if (!event) return [];
  const latestBlock = await client.getBlockNumber();
  const safeEndBlock = latestBlock > 2n ? latestBlock - 2n : latestBlock;
  const startBlock =
    fromBlock !== undefined
      ? fromBlock <= safeEndBlock
        ? fromBlock
        : safeEndBlock
      : safeEndBlock > LOG_LOOKBACK_BLOCKS
        ? safeEndBlock - LOG_LOOKBACK_BLOCKS
        : 0n;

  const chunks: Array<{ from: bigint; to: bigint | "latest" }> = [];
  for (let cursor = startBlock; cursor <= safeEndBlock; cursor += LOG_CHUNK_SIZE_BLOCKS) {
    const nextEnd = cursor + LOG_CHUNK_SIZE_BLOCKS - 1n;
    const isLast = nextEnd >= safeEndBlock;
    chunks.push({ from: cursor, to: isLast ? "latest" : nextEnd });
  }

  const chunkLogs = await Promise.all(
    chunks.map((chunk) =>
      client.getLogs({
        address: registry,
        event,
        fromBlock: chunk.from,
        toBlock: chunk.to,
      }),
    ),
  );

  const labels = new Set<string>();
  for (const logs of chunkLogs) {
    for (const log of logs) {
      const label = log.args.label;
      if (typeof label === "string" && label.trim().length > 0) {
        labels.add(label.trim());
      }
    }
  }
  return [...labels];
}

export async function discoverSubnames(
  parentName: string = process.env.ENS_PARENT_NAME?.trim() || DEFAULT_ENS_PARENT_NAME,
  options: EnsClientOptions & { fromBlock?: bigint; recursive?: boolean } = {},
): Promise<string[]> {
  const client = createEnsPublicClient(options);
  const visited = new Set<string>();
  const discovered = new Set<string>();

  async function visit(name: string): Promise<void> {
    const parent = normalizeEnsName(name);
    if (visited.has(parent)) return;
    visited.add(parent);

    const resolver = await readResolverAddress(parent, { client });
    const indexedRaw = resolver
      ? await readTextRecord(parent, ENS_TEXT_KEYS.listings, { client, cache: false })
      : null;
    const indexed = parseCommaList(indexedRaw);
    for (const candidate of indexed) {
      const child = normalizeEnsName(candidate);
      discovered.add(child);
      if (options.recursive !== false && child !== parent) {
        await visit(child);
      }
    }

    const subregistry = await resolveSubregistryAddress(parent, { client });
    if (subregistry) {
      const labels = await readRegisteredLabelsFromRegistry(
        client,
        subregistry,
        options.fromBlock,
      );
      for (const label of labels) {
        const child = normalizeEnsName(`${label}.${parent}`);
        discovered.add(child);
        if (options.recursive !== false) {
          await visit(child);
        }
      }
    }
  }

  await visit(parentName);
  return [...discovered].sort();
}

export type EnsWriteOptions = EnsClientOptions & {
  privateKey?: string;
  walletClient?: WalletClient<Transport, Chain, PrivateKeyAccount>;
  ethRegistry?: Address;
};

export type EnsureRegistryResult = {
  parentName: string;
  registryAddress: Address;
  deployed: boolean;
  txHashes: Hex[];
};

export type EnsureResolverResult = {
  name: string;
  resolverAddress: Address;
  deployed: boolean;
  txHashes: Hex[];
};

export type CreateSubnameOptions = EnsWriteOptions & {
  owner?: Address;
  resolver?: Address;
  dedicatedResolver?: boolean;
  roleBitmap?: bigint;
  expiry?: bigint;
  setAddress?: boolean;
};

export type CreateSubnameResult = {
  name: string;
  parent: string;
  label: string;
  parentRegistry: Address;
  resolver: Address;
  tokenId: bigint;
  owner: Address;
  created: boolean;
  txHashes: Hex[];
};

export function parseEnsOwnerPrivateKey(rawKey?: string): Hex {
  const source = rawKey ?? process.env.ENS_OWNER_PRIVATE_KEY ?? "";
  const trimmed = source.trim().replace(/^0x/i, "");
  if (!/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    throw new Error(
      "ENS private key must be a 64-character hex string (set ENS_OWNER_PRIVATE_KEY or pass privateKey).",
    );
  }
  return `0x${trimmed.toLowerCase()}` as Hex;
}

export function createEnsWalletClient(
  options: EnsWriteOptions = {},
): WalletClient<Transport, Chain, PrivateKeyAccount> {
  if (options.walletClient) {
    return options.walletClient;
  }
  const account = privateKeyToAccount(parseEnsOwnerPrivateKey(options.privateKey));
  return createWalletClient({
    account,
    chain: sepolia,
    transport: options.transport ?? http(resolveEnsRpcUrl(options.rpcUrl)),
  });
}

export function deriveDeterministicSalt(purpose: string, ensName: string): bigint {
  return BigInt(keccak256(toBytes(`${purpose.trim()}:${normalizeEnsName(ensName)}`)));
}

export function buildDeployUserRegistryCalldata(owner: Address): Hex {
  return encodeFunctionData({
    abi: REGISTRY_WRITE_ABI,
    functionName: "initialize",
    args: [[{ account: getAddress(owner), roleBitmap: EAC_ALL_ROLES }]],
  });
}

export function buildDeployPermissionedResolverCalldata(
  owners: Address | readonly Address[],
  calls: readonly Hex[] = [],
): Hex {
  const list = Array.isArray(owners) ? owners : [owners];
  const unique = [...new Set(list.map((addr) => getAddress(addr)))];
  return encodeFunctionData({
    abi: PERMISSIONED_RESOLVER_ABI,
    functionName: "initialize",
    args: [unique.map((account) => ({ account, roleBitmap: EAC_ALL_ROLES })), [...calls]],
  });
}

async function resolveRegistryLocation(
  client: PublicClient<Transport, Chain>,
  name: string,
  ethRegistry: Address = SEPOLIA_ENS_CONTRACTS.ethRegistry,
): Promise<{ parentRegistry: Address; label: string; tokenId: bigint; expiry: bigint; owner: Address; resolver: Address; subregistry: Address }> {
  const normalized = normalizeEnsName(name);
  const labels = normalized.split(".");
  if (labels.length < 2 || labels[labels.length - 1] !== "eth") {
    throw new Error(`Only .eth names are supported on Sepolia ETHRegistry, got: "${name}"`);
  }

  let currentRegistry = ethRegistry;
  for (let i = labels.length - 2; i >= 1; i--) {
    const label = labels[i]!;
    const nextRegistry = await client.readContract({
      address: currentRegistry,
      abi: REGISTRY_READ_ABI,
      functionName: "getSubregistry",
      args: [label],
    });
    if (!nextRegistry || nextRegistry === zeroAddress) {
      throw new Error(`Parent "${labels.slice(i).join(".")}" has no subregistry yet.`);
    }
    currentRegistry = nextRegistry;
  }

  const leafLabel = labels[0]!;
  const [tokenId, expiry, owner, resolver, subregistry] = await Promise.all([
    client.readContract({
      address: currentRegistry,
      abi: REGISTRY_READ_ABI,
      functionName: "findTokenId",
      args: [leafLabel],
    }),
    client.readContract({
      address: currentRegistry,
      abi: REGISTRY_READ_ABI,
      functionName: "findExpiry",
      args: [leafLabel],
    }),
    client.readContract({
      address: currentRegistry,
      abi: REGISTRY_READ_ABI,
      functionName: "findOwner",
      args: [leafLabel],
    }),
    client.readContract({
      address: currentRegistry,
      abi: REGISTRY_READ_ABI,
      functionName: "getResolver",
      args: [leafLabel],
    }),
    client.readContract({
      address: currentRegistry,
      abi: REGISTRY_READ_ABI,
      functionName: "getSubregistry",
      args: [leafLabel],
    }),
  ]);

  return {
    parentRegistry: currentRegistry,
    label: leafLabel,
    tokenId,
    expiry,
    owner,
    resolver,
    subregistry,
  };
}

async function sleepMs(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForRpcBlock(
  publicClient: PublicClient<Transport, Chain>,
  minBlockNumber: bigint,
  maxAttempts = 10,
): Promise<void> {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const current = await publicClient.getBlockNumber();
    if (current >= minBlockNumber) return;
    await sleepMs(750);
  }
}

async function waitForContractCode(
  publicClient: PublicClient<Transport, Chain>,
  address: Address,
  maxAttempts = 12,
): Promise<void> {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const code = await publicClient.getCode({ address });
    if (code && code !== "0x") return;
    await sleepMs(1000);
  }
  throw new Error(`Deployed contract code not visible yet at ${address}`);
}

async function sendAndConfirm(
  publicClient: PublicClient<Transport, Chain>,
  walletClient: WalletClient<Transport, Chain, PrivateKeyAccount>,
  params: Parameters<WalletClient<Transport, Chain, PrivateKeyAccount>["writeContract"]>[0],
): Promise<Hex> {
  const hash = await walletClient.writeContract(params);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") {
    throw new Error(`Sepolia transaction reverted: ${hash}`);
  }
  await waitForRpcBlock(publicClient, receipt.blockNumber);
  return hash;
}

export async function ensureUserRegistry(
  parentName: string,
  options: EnsWriteOptions = {},
): Promise<EnsureRegistryResult> {
  const publicClient = createEnsPublicClient(options);
  const walletClient = createEnsWalletClient(options);
  const normalized = normalizeEnsName(parentName);
  const location = await resolveRegistryLocation(
    publicClient,
    normalized,
    options.ethRegistry ?? SEPOLIA_ENS_CONTRACTS.ethRegistry,
  );

  if (location.subregistry !== zeroAddress) {
    return {
      parentName: normalized,
      registryAddress: location.subregistry,
      deployed: false,
      txHashes: [],
    };
  }

  const txHashes: Hex[] = [];
  const deployer = walletClient.account.address;
  const salt = deriveDeterministicSalt("buymychat:user-registry", normalized);
  const predicted = await publicClient.readContract({
    address: SEPOLIA_ENS_CONTRACTS.verifiableFactory,
    abi: VERIFIABLE_FACTORY_ABI,
    functionName: "predictProxyAddress",
    args: [deployer, salt],
  });

  const existingCode = await publicClient.getCode({ address: predicted });
  let deployed = false;
  if (!existingCode || existingCode === "0x") {
    deployed = true;
    txHashes.push(
      await sendAndConfirm(publicClient, walletClient, {
        address: SEPOLIA_ENS_CONTRACTS.verifiableFactory,
        abi: VERIFIABLE_FACTORY_ABI,
        functionName: "deployProxy",
        args: [
          SEPOLIA_ENS_CONTRACTS.userRegistryImpl,
          salt,
          buildDeployUserRegistryCalldata(deployer),
        ],
      }),
    );
    await waitForContractCode(publicClient, predicted);
  }

  let currentParent = zeroAddress as Address;
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      [currentParent] = await publicClient.readContract({
        address: predicted,
        abi: REGISTRY_READ_ABI,
        functionName: "getParent",
      });
      break;
    } catch (err) {
      if (attempt === 5) throw err;
      await sleepMs(1000);
    }
  }
  if (currentParent === zeroAddress) {
    txHashes.push(
      await sendAndConfirm(publicClient, walletClient, {
        address: predicted,
        abi: REGISTRY_WRITE_ABI,
        functionName: "setParent",
        args: [location.parentRegistry, location.label],
      }),
    );
  }

  txHashes.push(
    await sendAndConfirm(publicClient, walletClient, {
      address: location.parentRegistry,
      abi: REGISTRY_WRITE_ABI,
      functionName: "setSubregistry",
      args: [location.tokenId, predicted],
    }),
  );

  return {
    parentName: normalized,
    registryAddress: predicted,
    deployed,
    txHashes,
  };
}

export async function ensurePermissionedResolver(
  name: string,
  options: EnsWriteOptions & { owner?: Address; forceDeploy?: boolean } = {},
): Promise<EnsureResolverResult> {
  const publicClient = createEnsPublicClient(options);
  const walletClient = createEnsWalletClient(options);
  const normalized = normalizeEnsName(name);

  if (!options.forceDeploy) {
    const location = await resolveRegistryLocation(
      publicClient,
      normalized,
      options.ethRegistry ?? SEPOLIA_ENS_CONTRACTS.ethRegistry,
    ).catch(() => null);
    if (location && location.resolver !== zeroAddress) {
      return {
        name: normalized,
        resolverAddress: location.resolver,
        deployed: false,
        txHashes: [],
      };
    }
  }

  const deployer = walletClient.account.address;
  const resolverOwners: Address[] = options.owner ? [deployer, getAddress(options.owner)] : [deployer];
  const salt = deriveDeterministicSalt("buymychat:resolver", normalized);
  const predicted = await publicClient.readContract({
    address: SEPOLIA_ENS_CONTRACTS.verifiableFactory,
    abi: VERIFIABLE_FACTORY_ABI,
    functionName: "predictProxyAddress",
    args: [deployer, salt],
  });

  const txHashes: Hex[] = [];
  const existingCode = await publicClient.getCode({ address: predicted });
  let deployed = false;
  if (!existingCode || existingCode === "0x") {
    deployed = true;
    txHashes.push(
      await sendAndConfirm(publicClient, walletClient, {
        address: SEPOLIA_ENS_CONTRACTS.verifiableFactory,
        abi: VERIFIABLE_FACTORY_ABI,
        functionName: "deployProxy",
        args: [
          SEPOLIA_ENS_CONTRACTS.permissionedResolverImpl,
          salt,
          buildDeployPermissionedResolverCalldata(resolverOwners),
        ],
      }),
    );
    await waitForContractCode(publicClient, predicted);
  }

  return {
    name: normalized,
    resolverAddress: predicted,
    deployed,
    txHashes,
  };
}

export async function createSubname(
  fullName: string,
  options: CreateSubnameOptions = {},
): Promise<CreateSubnameResult> {
  const publicClient = createEnsPublicClient(options);
  const walletClient = createEnsWalletClient(options);
  const normalized = normalizeEnsName(fullName);
  const { label, parent } = splitParentAndLabel(normalized);
  const ethRegistry = options.ethRegistry ?? SEPOLIA_ENS_CONTRACTS.ethRegistry;

  const txHashes: Hex[] = [];
  if (parent.split(".").length > 2) {
    const parentLocCheck = await resolveRegistryLocation(publicClient, parent, ethRegistry).catch(
      () => null,
    );
    const nowSec = BigInt(Math.floor(Date.now() / 1000));
    if (!parentLocCheck || parentLocCheck.owner === zeroAddress || parentLocCheck.expiry <= nowSec) {
      const parentCreated = await createSubname(parent, {
        client: publicClient,
        walletClient,
        ethRegistry,
        dedicatedResolver: true,
      });
      txHashes.push(...parentCreated.txHashes);
    }
  }
  const parentLoc = await resolveRegistryLocation(publicClient, parent, ethRegistry);
  const parentSubregistryResult = await ensureUserRegistry(parent, {
    client: publicClient,
    walletClient,
    ethRegistry,
  });
  txHashes.push(...parentSubregistryResult.txHashes);
  const parentSubregistry = parentSubregistryResult.registryAddress;

  const targetOwner = options.owner ? getAddress(options.owner) : walletClient.account.address;
  const nowSeconds = BigInt(Math.floor(Date.now() / 1000));
  const [existingOwner, existingExpiry, existingResolver, existingTokenId] = await Promise.all([
    publicClient.readContract({
      address: parentSubregistry,
      abi: REGISTRY_READ_ABI,
      functionName: "findOwner",
      args: [label],
    }),
    publicClient.readContract({
      address: parentSubregistry,
      abi: REGISTRY_READ_ABI,
      functionName: "findExpiry",
      args: [label],
    }),
    publicClient.readContract({
      address: parentSubregistry,
      abi: REGISTRY_READ_ABI,
      functionName: "getResolver",
      args: [label],
    }),
    publicClient.readContract({
      address: parentSubregistry,
      abi: REGISTRY_READ_ABI,
      functionName: "findTokenId",
      args: [label],
    }),
  ]);

  let resolverAddress: Address;
  if (options.resolver) {
    resolverAddress = getAddress(options.resolver);
  } else if (existingResolver && existingResolver !== zeroAddress) {
    resolverAddress = existingResolver;
  } else if (options.dedicatedResolver) {
    const res = await ensurePermissionedResolver(normalized, {
      client: publicClient,
      walletClient,
      owner: targetOwner,
      forceDeploy: true,
    });
    txHashes.push(...res.txHashes);
    resolverAddress = res.resolverAddress;
  } else {
    const parentResolver = parentLoc.resolver !== zeroAddress ? parentLoc.resolver : null;
    if (parentResolver) {
      resolverAddress = parentResolver;
    } else {
      const res = await ensurePermissionedResolver(normalized, {
        client: publicClient,
        walletClient,
        owner: targetOwner,
      });
      txHashes.push(...res.txHashes);
      resolverAddress = res.resolverAddress;
    }
  }

  if (existingOwner !== zeroAddress && existingExpiry > nowSeconds) {
    if (existingResolver !== resolverAddress) {
      txHashes.push(
        await sendAndConfirm(publicClient, walletClient, {
          address: parentSubregistry,
          abi: REGISTRY_WRITE_ABI,
          functionName: "setResolver",
          args: [existingTokenId, resolverAddress],
        }),
      );
    }
    return {
      name: normalized,
      parent,
      label,
      parentRegistry: parentSubregistry,
      resolver: resolverAddress,
      tokenId: existingTokenId,
      owner: existingOwner,
      created: false,
      txHashes,
    };
  }

  const defaultExpiry =
    parentLoc.expiry > nowSeconds ? parentLoc.expiry : nowSeconds + 365n * 86_400n;
  const expiry =
    options.expiry !== undefined
      ? parentLoc.expiry > nowSeconds && options.expiry > parentLoc.expiry
        ? parentLoc.expiry
        : options.expiry
      : defaultExpiry;

  txHashes.push(
    await sendAndConfirm(publicClient, walletClient, {
      address: parentSubregistry,
      abi: REGISTRY_WRITE_ABI,
      functionName: "register",
      args: [
        label,
        targetOwner,
        zeroAddress,
        resolverAddress,
        options.roleBitmap ?? DEFAULT_SUBNAME_ROLES,
        expiry,
      ],
    }),
  );

  let tokenId = 0n;
  for (let attempt = 0; attempt < 6; attempt++) {
    tokenId = await publicClient.readContract({
      address: parentSubregistry,
      abi: REGISTRY_READ_ABI,
      functionName: "findTokenId",
      args: [label],
    });
    if (tokenId !== 0n || attempt === 5) break;
    await sleepMs(1000);
  }

  if (options.setAddress !== false) {
    txHashes.push(
      await sendAndConfirm(publicClient, walletClient, {
        address: resolverAddress,
        abi: PERMISSIONED_RESOLVER_ABI,
        functionName: "setAddress",
        args: [dnsEncodeEnsName(normalized), ETH_COIN_TYPE, targetOwner],
      }),
    );
  }

  return {
    name: normalized,
    parent,
    label,
    parentRegistry: parentSubregistry,
    resolver: resolverAddress,
    tokenId,
    owner: targetOwner,
    created: true,
    txHashes,
  };
}

export type FeatureNodeLike = Pick<GraphNode, "id" | "type" | "title" | "body" | "synthetic"> & {
  status?: GraphNode["status"];
  data?: Record<string, unknown>;
  createdAt?: string;
};

export type PublishListingOverrides = {
  agentEns?: string;
  label?: string;
  priceUsd?: string;
  packPriceUsd?: string;
  url?: string;
  description?: string;
  agentContext?: string;
  mcpEndpoint?: string;
  a2aEndpoint?: string;
  tags?: readonly string[];
  parent?: string | null;
  hederaAccountId?: string;
  hederaAssetId?: string;
  evmAddress?: Address;
  synthetic?: boolean;
  chainId?: number;
  paymentChainId?: number;
};

export type PublishListingInput = {
  featureId: string;
  title: string;
  summary?: string | null;
  agentEns?: string;
  label?: string;
  priceUsd: string;
  packPriceUsd?: string | null;
  url?: string | null;
  agentContext?: string | null;
  mcpEndpoint?: string | null;
  a2aEndpoint?: string | null;
  tags?: readonly string[];
  synthetic?: boolean;
  parent?: string | null;
  hederaAccountId?: string | null;
  hederaAssetId?: string | null;
  evmAddress?: Address | null;
  chainId?: number;
  paymentChainId?: number;
};

export type ListingRecordsPreview = {
  ens: string;
  parentAgentEns: string;
  label: string;
  texts: Record<string, string>;
  datas: Record<string, Hex>;
  address: Address | null;
};

export type RecordBatchInput = {
  texts?: Record<string, string>;
  datas?: Record<string, Hex>;
  address?: Address | null;
  coinType?: bigint;
};

export type SetRecordResult = {
  name: string;
  resolver: Address;
  key: string;
  value: string;
  txHash: Hex;
};

export type SetDataRecordResult = {
  name: string;
  resolver: Address;
  key: string;
  value: Hex;
  txHash: Hex;
};

export type SetRecordsBatchResult = {
  name: string;
  resolver: Address;
  callCount: number;
  txHash: Hex | null;
};

export type PublishListingOptions = EnsWriteOptions &
  CreateSubnameOptions & {
    updateParentIndex?: boolean;
    parentListingsIndexName?: string;
  };

export type PublishListingResult = {
  ens: string;
  parentAgentEns: string;
  subname: CreateSubnameResult;
  preview: ListingRecordsPreview;
  recordsTxHash: Hex | null;
  parentIndexTxHash: Hex | null;
  txHashes: Hex[];
};

// A price the paid routes can charge: the same rule as usdToTinybars in paid.ts (positive, at most 9 digits before the
// point and 8 after). Anything else would publish a listing that answers 503 to every buyer.
function assertChargeableUsd(raw: string, field: string): string {
  if (!/^\d{1,9}(?:\.\d{1,8})?$/.test(raw) || !/[1-9]/.test(raw)) {
    throw new Error(`Invalid ${field}: "${raw}". Use a positive USD amount with at most 8 decimals.`);
  }
  return raw;
}

function ensureValidSubnameLabel(rawLabel: string): string {
  const cleaned = rawLabel
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63)
    .replace(/-+$/g, "");
  if (!cleaned) {
    throw new Error(`Invalid ENS subname label: "${rawLabel}"`);
  }
  return cleaned;
}

function normalizeTags(rawTags?: readonly string[]): string[] {
  if (!rawTags) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tag of rawTags) {
    const cleaned = tag.trim().toLowerCase();
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
  }
  return out;
}

function validateHttpUrl(rawUrl: string, fieldName: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error(`${fieldName} must not be empty.`);
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid ${fieldName}: "${rawUrl}"`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`${fieldName} must use http or https protocol, got "${parsed.protocol}"`);
  }
  return trimmed;
}

function dataStringField(data: Record<string, unknown> | undefined, key: string): string | null {
  if (!data) return null;
  return cleanText(typeof data[key] === "string" ? data[key] : null);
}

function dataTagsField(data: Record<string, unknown> | undefined): string[] {
  if (!data) return [];
  const raw = data.tags;
  if (Array.isArray(raw)) {
    return raw.filter((item): item is string => typeof item === "string");
  }
  if (typeof raw === "string") {
    return parseCommaList(raw);
  }
  return [];
}

function isFeatureNodeLike(
  value: FeatureNodeLike | PublishListingInput,
): value is FeatureNodeLike {
  return "type" in value && !("featureId" in value);
}

function unwrapFeatureTitle(rawTitle: string): string {
  const trimmed = rawTitle.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const parsed = JSON.parse(trimmed) as { feature?: unknown };
      if (typeof parsed.feature === "string" && parsed.feature.trim()) {
        return parsed.feature.trim();
      }
    } catch {
      // Keep original string when title is not valid JSON.
    }
  }
  return trimmed;
}

export function listingInputFromFeatureNode(
  feature: FeatureNodeLike,
  overrides: PublishListingOverrides = {},
): PublishListingInput {
  if (feature.type !== "feature") {
    throw new Error(`Expected a feature node, received type "${feature.type}".`);
  }
  const featureId = cleanText(feature.id);
  if (!featureId) {
    throw new Error("Feature node id must not be empty.");
  }

  const priceUsd =
    cleanText(overrides.priceUsd) ??
    dataStringField(feature.data, "priceUsd") ??
    cleanText(process.env.BUYMYCHAT_DEFAULT_ASK_PRICE_USD);
  if (!priceUsd) {
    throw new Error(
      `Listing priceUsd is required for feature "${featureId}" (never guess or hardcode prices).`,
    );
  }

  const url =
    cleanText(overrides.url) ??
    dataStringField(feature.data, "url") ??
    cleanText(process.env.BUYMYCHAT_AGENT_PUBLIC_URL);

  const agentEns =
    cleanText(overrides.agentEns) ??
    dataStringField(feature.data, "agentEns") ??
    cleanText(process.env.ENS_AGENT_NAME) ??
    cleanText(process.env.ENS_PARENT_NAME) ??
    DEFAULT_ENS_PARENT_NAME;

  const packPriceUsd =
    overrides.packPriceUsd !== undefined
      ? cleanText(overrides.packPriceUsd)
      : dataStringField(feature.data, "packPriceUsd");

  const parent =
    overrides.parent !== undefined
      ? cleanText(overrides.parent)
      : dataStringField(feature.data, "parent");

  const hederaAccountId =
    overrides.hederaAccountId !== undefined
      ? cleanText(overrides.hederaAccountId)
      : dataStringField(feature.data, "hederaAccountId") ??
        cleanText(process.env.CREATOR_HEDERA_ACCOUNT_ID) ??
        cleanText(process.env.CREATOR_ACCOUNT_ID);

  const hederaAssetId =
    overrides.hederaAssetId !== undefined
      ? cleanText(overrides.hederaAssetId)
      : dataStringField(feature.data, "hederaAssetId");

  const resolvedTitle = unwrapFeatureTitle(feature.title) || featureId;

  return {
    featureId,
    title: resolvedTitle,
    summary: cleanText(overrides.description) ?? cleanText(feature.body) ?? resolvedTitle,
    agentEns,
    label: cleanText(overrides.label) ?? ensureValidSubnameLabel(slugifyPackName(resolvedTitle)),
    priceUsd,
    packPriceUsd,
    url,
    agentContext:
      overrides.agentContext !== undefined
        ? cleanText(overrides.agentContext)
        : dataStringField(feature.data, "agentContext"),
    mcpEndpoint:
      overrides.mcpEndpoint !== undefined
        ? cleanText(overrides.mcpEndpoint)
        : dataStringField(feature.data, "mcpEndpoint"),
    a2aEndpoint:
      overrides.a2aEndpoint !== undefined
        ? cleanText(overrides.a2aEndpoint)
        : dataStringField(feature.data, "a2aEndpoint"),
    tags: overrides.tags ?? dataTagsField(feature.data),
    synthetic: overrides.synthetic ?? Boolean(feature.synthetic),
    parent,
    hederaAccountId,
    hederaAssetId,
    evmAddress: overrides.evmAddress ?? null,
    chainId: overrides.chainId,
    paymentChainId: overrides.paymentChainId,
  };
}

export function buildListingRecordsPreview(input: PublishListingInput): ListingRecordsPreview {
  const featureId = cleanText(input.featureId);
  if (!featureId) {
    throw new Error("Listing featureId must not be empty.");
  }

  const parentAgentEns = normalizeEnsName(
    cleanText(input.agentEns) ??
      cleanText(process.env.ENS_AGENT_NAME) ??
      cleanText(process.env.ENS_PARENT_NAME) ??
      DEFAULT_ENS_PARENT_NAME,
  );

  const rawLabel = cleanText(input.label) ?? slugifyPackName(input.title);
  const label = ensureValidSubnameLabel(rawLabel);
  const ens = normalizeEnsName(`${label}.${parentAgentEns}`);

  const priceRaw = assertChargeableUsd(cleanText(input.priceUsd) ?? "", "listing price");
  const packPriceRaw = cleanText(input.packPriceUsd);
  if (packPriceRaw !== null) assertChargeableUsd(packPriceRaw, "listing pack price");

  const url = validateHttpUrl(cleanText(input.url) ?? `${hostedAppUrl()}/api/l/${ens}`, "listing url");
  const description = cleanText(input.summary) ?? (cleanText(input.title) || featureId);

  const texts: Record<string, string> = {
    [ENS_TEXT_KEYS.description]: description,
    [ENS_TEXT_KEYS.url]: url,
    [ENS_TEXT_KEYS.feature]: featureId,
    [ENS_TEXT_KEYS.price]: priceRaw,
    [ENS_TEXT_KEYS.synthetic]: input.synthetic ? "true" : "false",
  };

  if (packPriceRaw !== null) {
    texts[ENS_TEXT_KEYS.packPrice] = packPriceRaw;
  }

  const tags = normalizeTags(input.tags);
  if (tags.length > 0) {
    texts[ENS_TEXT_KEYS.tags] = tags.join(",");
  }

  const parent = cleanText(input.parent);
  if (parent !== null) {
    texts[ENS_TEXT_KEYS.parent] = parent;
  }

  const agentContext = cleanText(input.agentContext);
  if (agentContext !== null) {
    texts[ENS_TEXT_KEYS.agentContext] = validateHttpUrl(agentContext, "agent-context url");
  }

  const mcpEndpoint = cleanText(input.mcpEndpoint);
  if (mcpEndpoint !== null) {
    texts[ENS_TEXT_KEYS.mcpEndpoint] = validateHttpUrl(mcpEndpoint, "agent-endpoint[mcp] url");
  }

  const a2aEndpoint = cleanText(input.a2aEndpoint);
  if (a2aEndpoint !== null) {
    texts[ENS_TEXT_KEYS.a2aEndpoint] = validateHttpUrl(a2aEndpoint, "agent-endpoint[a2a] url");
  }

  const hederaAccountId = cleanText(input.hederaAccountId);
  if (hederaAccountId !== null) {
    hederaEntityToEvmAddress(hederaAccountId);
    texts[ENS_TEXT_KEYS.hederaAccount] = hederaAccountId;
  }

  const hederaAssetId = cleanText(input.hederaAssetId);
  if (hederaAssetId !== null) {
    texts[ENS_TEXT_KEYS.hederaAsset] = hederaAssetId;
  }

  const resolvedAddress = input.evmAddress
    ? getAddress(input.evmAddress)
    : hederaAccountId
      ? hederaEntityToEvmAddress(hederaAccountId)
      : null;

  const datas: Record<string, Hex> = {};
  if (resolvedAddress) {
    const paymentChainId =
      input.paymentChainId ?? input.chainId ?? HEDERA_TESTNET_EVM_CHAIN_ID;
    datas["payment-preference"] = encodeEnsip31PaymentPreference([
      { chainId: paymentChainId, address: resolvedAddress },
    ]);
    datas[formatEnsip28AccountKey(paymentChainId, 0)] =
      resolvedAddress.toLowerCase() as Hex;
  }

  return {
    ens,
    parentAgentEns,
    label,
    texts,
    datas,
    address: resolvedAddress,
  };
}

export function mergeListingsIndex(
  existingRaw: string | null | undefined,
  listingEns: string,
): string {
  const seen = new Set<string>();
  for (const item of parseCommaList(existingRaw)) {
    seen.add(normalizeEnsName(item));
  }
  seen.add(normalizeEnsName(listingEns));
  return [...seen].join(",");
}

export function buildRecordsBatchCalls(name: string, batch: RecordBatchInput): Hex[] {
  const dnsName = dnsEncodeEnsName(name);
  const calls: Hex[] = [];

  if (batch.texts) {
    for (const [key, value] of Object.entries(batch.texts)) {
      if (!key.trim()) {
        throw new Error("ENS text record key must not be empty.");
      }
      calls.push(
        encodeFunctionData({
          abi: PERMISSIONED_RESOLVER_ABI,
          functionName: "setText",
          args: [dnsName, key, value],
        }),
      );
    }
  }

  if (batch.datas) {
    for (const [key, value] of Object.entries(batch.datas)) {
      if (!key.trim()) {
        throw new Error("ENS data record key must not be empty.");
      }
      calls.push(
        encodeFunctionData({
          abi: PERMISSIONED_RESOLVER_ABI,
          functionName: "setData",
          args: [dnsName, key, value],
        }),
      );
    }
  }

  if (batch.address) {
    calls.push(
      encodeFunctionData({
        abi: PERMISSIONED_RESOLVER_ABI,
        functionName: "setAddress",
        args: [dnsName, batch.coinType ?? ETH_COIN_TYPE, getAddress(batch.address)],
      }),
    );
  }

  return calls;
}

function invalidateTextCacheKeys(
  normalizedName: string,
  keys: readonly string[],
  customCache?: EnsReadCache<string | null> | false,
): void {
  for (const key of keys) {
    const cacheKey = `${normalizedName}\0${key}`;
    defaultTextCache.delete(cacheKey);
    if (customCache && customCache !== defaultTextCache) {
      customCache.delete(cacheKey);
    }
  }
}

async function resolveWriteResolver(
  publicClient: PublicClient<Transport, Chain>,
  normalizedName: string,
  explicitResolver?: Address,
): Promise<Address> {
  if (explicitResolver && explicitResolver !== zeroAddress) {
    return explicitResolver;
  }
  const resolver = await readResolverAddress(normalizedName, { client: publicClient });
  if (!resolver) {
    throw new Error(`No ENS resolver is set for "${normalizedName}".`);
  }
  return resolver;
}

export async function setRecord(
  name: string,
  key: string,
  value: string,
  options: EnsWriteOptions & {
    resolver?: Address;
    cache?: EnsReadCache<string | null> | false;
  } = {},
): Promise<SetRecordResult> {
  if (!key.trim()) {
    throw new Error("ENS text record key must not be empty.");
  }
  const normalized = normalizeEnsName(name);
  const publicClient = createEnsPublicClient(options);
  const walletClient = createEnsWalletClient(options);
  const resolver = await resolveWriteResolver(publicClient, normalized, options.resolver);

  const txHash = await sendAndConfirm(publicClient, walletClient, {
    address: resolver,
    abi: PERMISSIONED_RESOLVER_ABI,
    functionName: "setText",
    args: [dnsEncodeEnsName(normalized), key, value],
  });

  invalidateTextCacheKeys(normalized, [key], options.cache);

  return {
    name: normalized,
    resolver,
    key,
    value,
    txHash,
  };
}

export async function setDataRecord(
  name: string,
  key: string,
  value: Hex,
  options: EnsWriteOptions & { resolver?: Address } = {},
): Promise<SetDataRecordResult> {
  if (!key.trim()) {
    throw new Error("ENS data record key must not be empty.");
  }
  const normalized = normalizeEnsName(name);
  const publicClient = createEnsPublicClient(options);
  const walletClient = createEnsWalletClient(options);
  const resolver = await resolveWriteResolver(publicClient, normalized, options.resolver);

  const txHash = await sendAndConfirm(publicClient, walletClient, {
    address: resolver,
    abi: PERMISSIONED_RESOLVER_ABI,
    functionName: "setData",
    args: [dnsEncodeEnsName(normalized), key, value],
  });

  return {
    name: normalized,
    resolver,
    key,
    value,
    txHash,
  };
}

export async function setRecordsBatch(
  name: string,
  batch: RecordBatchInput,
  options: EnsWriteOptions & {
    resolver?: Address;
    cache?: EnsReadCache<string | null> | false;
  } = {},
): Promise<SetRecordsBatchResult> {
  const normalized = normalizeEnsName(name);
  const publicClient = createEnsPublicClient(options);
  const walletClient = createEnsWalletClient(options);
  const resolver = await resolveWriteResolver(publicClient, normalized, options.resolver);
  const calls = buildRecordsBatchCalls(normalized, batch);

  if (calls.length === 0) {
    return {
      name: normalized,
      resolver,
      callCount: 0,
      txHash: null,
    };
  }

  const txHash = await sendAndConfirm(publicClient, walletClient, {
    address: resolver,
    abi: PERMISSIONED_RESOLVER_ABI,
    functionName: "multicall",
    args: [calls],
  });

  if (batch.texts) {
    invalidateTextCacheKeys(normalized, Object.keys(batch.texts), options.cache);
  }

  return {
    name: normalized,
    resolver,
    callCount: calls.length,
    txHash,
  };
}

export async function publishListing(
  featureOrInput: FeatureNodeLike | PublishListingInput,
  options: PublishListingOptions & PublishListingOverrides = {},
): Promise<PublishListingResult> {
  const publicClient = createEnsPublicClient(options);
  const walletClient = createEnsWalletClient(options);

  const input = isFeatureNodeLike(featureOrInput)
    ? listingInputFromFeatureNode(featureOrInput, options)
    : featureOrInput;

  const preview = buildListingRecordsPreview(input);
  const txHashes: Hex[] = [];

  const subname = await createSubname(preview.ens, {
    ...options,
    client: publicClient,
    walletClient,
    setAddress: options.setAddress ?? true,
  });
  txHashes.push(...subname.txHashes);

  const batchResult = await setRecordsBatch(
    preview.ens,
    {
      texts: preview.texts,
      datas: preview.datas,
    },
    {
      client: publicClient,
      walletClient,
      resolver: subname.resolver,
    },
  );
  if (batchResult.txHash) {
    txHashes.push(batchResult.txHash);
  }

  let parentIndexTxHash: Hex | null = null;
  if (options.updateParentIndex !== false) {
    const parentIndexName = normalizeEnsName(
      options.parentListingsIndexName ?? preview.parentAgentEns,
    );
    const existingIndexResolver = await readResolverAddress(parentIndexName, {
      client: publicClient,
    });
    const existingIndex = existingIndexResolver
      ? await readTextRecord(parentIndexName, ENS_TEXT_KEYS.listings, {
          client: publicClient,
          cache: false,
        })
      : null;
    const nextIndex = mergeListingsIndex(existingIndex, preview.ens);
    if (nextIndex !== (existingIndex?.trim() ?? "")) {
      const idxResult = await setRecord(
        parentIndexName,
        ENS_TEXT_KEYS.listings,
        nextIndex,
        {
          client: publicClient,
          walletClient,
        },
      );
      parentIndexTxHash = idxResult.txHash;
      txHashes.push(parentIndexTxHash);
    }
  }

  return {
    ens: preview.ens,
    parentAgentEns: preview.parentAgentEns,
    subname,
    preview,
    recordsTxHash: batchResult.txHash,
    parentIndexTxHash,
    txHashes,
  };
}

export async function listListings(
  options: EnsClientOptions & { parentName?: string; fromBlock?: bigint; useCache?: boolean } = {},
): Promise<EnsListingRecord[]> {
  const client = createEnsPublicClient(options);
  const parentName =
    options.parentName?.trim() ||
    process.env.ENS_PARENT_NAME?.trim() ||
    DEFAULT_ENS_PARENT_NAME;
  const candidates = await discoverSubnames(parentName, {
    client,
    fromBlock: options.fromBlock,
    recursive: true,
  });
  const records = await Promise.all(
    candidates.map((name) => readListing(name, { client, useCache: options.useCache })),
  );
  return records.filter(
    (rec): rec is EnsListingRecord =>
      rec !== null && (rec.featureId !== null || rec.priceUsd !== null || rec.packPriceUsd !== null),
  );
}

export type SeedAgentSpec = {
  label: string;
  ens: string;
  dedicatedResolver: boolean;
  createSubregistry: boolean;
  synthetic: boolean;
  owner?: Address;
  texts: Record<string, string>;
  datas: Record<string, Hex>;
  address: Address | null;
};

export type SeedTreePlan = {
  parentName: string;
  agents: SeedAgentSpec[];
  listings: ListingRecordsPreview[];
};

export type SeedTreePlanOptions = {
  parentName?: string;
  brokerUrl?: string;
  brokerAgentContext?: string;
  mcpEndpoint?: string;
  brokerHederaAccountId?: string | null;
  brokerOwner?: Address;
  kunalUrl?: string;
  kunalAgentContext?: string;
  kunalHederaAccountId?: string | null;
  kunalOwner?: Address;
  tyraUrl?: string;
  tyraAgentContext?: string;
  tyraHederaAccountId?: string | null;
  tyraOwner?: Address;
  minalUrl?: string;
  minalAgentContext?: string;
  minalHederaAccountId?: string | null;
  minalOwner?: Address;
  reviewerUrl?: string;
  reviewerHederaAccountId?: string | null;
  reviewerOwner?: Address;
  paymentChainId?: number;
  listings?: Array<FeatureNodeLike | PublishListingInput>;
  listingOverrides?: PublishListingOverrides;
};

const SEEDED_LABELS = ["broker", "tyra", "kunal", "minal", "reviewer"] as const;

/** Turns `--owner <name>=<address>` pairs into the plan's `<label>Owner` options. Only our seeded names are allowed. */
export function ownerOptionsFromFlags(
  pairs: ReadonlyArray<{ ens: string; account: Address }>,
  parentName: string = cleanText(process.env.ENS_PARENT_NAME) ?? DEFAULT_ENS_PARENT_NAME,
): Partial<SeedTreePlanOptions> {
  const parent = normalizeEnsName(parentName);
  const out: Partial<SeedTreePlanOptions> = {};
  for (const { ens, account } of pairs) {
    const label = SEEDED_LABELS.find((l) => normalizeEnsName(ens) === `${l}.${parent}`);
    if (!label) {
      throw new Error(`--owner only works for the seeded names (${SEEDED_LABELS.map((l) => `${l}.${parent}`).join(", ")}), got "${ens}".`);
    }
    out[`${label}Owner`] = getAddress(account);
  }
  return out;
}

export type SeedEnsTreeOptions = EnsWriteOptions &
  SeedTreePlanOptions & {
    forceRecords?: boolean;
  };

export type SeededAgentOutcome = {
  ens: string;
  created: boolean;
  resolver: Address;
  subregistry: Address | null;
  updatedTexts: string[];
  updatedDatas: string[];
  updatedAddress: Address | null;
  txHashes: Hex[];
};

export type SeedEnsTreeResult = {
  parentName: string;
  parentSubregistry: Address;
  agents: SeededAgentOutcome[];
  listings: PublishListingResult[];
  txHashes: Hex[];
};

function buildSeedAgentSpec(input: {
  label: string;
  parentName: string;
  description: string;
  url: string;
  agentContext?: string | null;
  mcpEndpoint?: string | null;
  a2aEndpoint?: string | null;
  synthetic: boolean;
  dedicatedResolver: boolean;
  createSubregistry: boolean;
  hederaAccountId?: string | null;
  hederaAssetId?: string | null;
  owner?: Address;
  paymentChainId: number;
}): SeedAgentSpec {
  const label = ensureValidSubnameLabel(input.label);
  const ens = normalizeEnsName(`${label}.${input.parentName}`);
  const validatedUrl = validateHttpUrl(input.url, `${ens} url`);

  const texts: Record<string, string> = {
    [ENS_TEXT_KEYS.description]: input.description.trim(),
    [ENS_TEXT_KEYS.url]: validatedUrl,
    [ENS_TEXT_KEYS.synthetic]: input.synthetic ? "true" : "false",
  };

  const agentContext = cleanText(input.agentContext);
  if (agentContext !== null) {
    texts[ENS_TEXT_KEYS.agentContext] = validateHttpUrl(agentContext, `${ens} agent-context`);
  }

  const mcpEndpoint = cleanText(input.mcpEndpoint);
  if (mcpEndpoint !== null) {
    texts[ENS_TEXT_KEYS.mcpEndpoint] = validateHttpUrl(
      mcpEndpoint,
      `${ens} agent-endpoint[mcp]`,
    );
  }

  const a2aEndpoint = cleanText(input.a2aEndpoint);
  if (a2aEndpoint !== null) {
    texts[ENS_TEXT_KEYS.a2aEndpoint] = validateHttpUrl(
      a2aEndpoint,
      `${ens} agent-endpoint[a2a]`,
    );
  }

  const hederaAccountId = cleanText(input.hederaAccountId);
  let resolvedAddress: Address | null = input.owner ? getAddress(input.owner) : null;
  if (hederaAccountId !== null) {
    const derived = hederaEntityToEvmAddress(hederaAccountId);
    if (!resolvedAddress) resolvedAddress = derived;
    texts[ENS_TEXT_KEYS.hederaAccount] = hederaAccountId;
  }

  const hederaAssetId = cleanText(input.hederaAssetId);
  if (hederaAssetId !== null) {
    texts[ENS_TEXT_KEYS.hederaAsset] = hederaAssetId;
  }

  // Payment data records come only from a Hedera account. The owner's MetaMask address is not a payout account.
  const datas: Record<string, Hex> = {};
  if (hederaAccountId !== null) {
    const payAddr = hederaEntityToEvmAddress(hederaAccountId);
    datas["payment-preference"] = encodeEnsip31PaymentPreference([
      { chainId: input.paymentChainId, address: payAddr },
    ]);
    datas[formatEnsip28AccountKey(input.paymentChainId, 0)] = payAddr.toLowerCase() as Hex;
  }

  return {
    label,
    ens,
    dedicatedResolver: input.dedicatedResolver,
    createSubregistry: input.createSubregistry,
    synthetic: input.synthetic,
    owner: input.owner,
    texts,
    datas,
    address: resolvedAddress,
  };
}

export function buildSeedTreePlan(options: SeedTreePlanOptions = {}): SeedTreePlan {
  const parentName = normalizeEnsName(
    cleanText(options.parentName) ??
      cleanText(process.env.ENS_PARENT_NAME) ??
      DEFAULT_ENS_PARENT_NAME,
  );
  const paymentChainId = options.paymentChainId ?? HEDERA_TESTNET_EVM_CHAIN_ID;

  const app = hostedAppUrl();
  const brokerUrl =
    cleanText(options.brokerUrl) ??
    cleanText(process.env.BUYMYCHAT_BROKER_URL) ??
    `${app}/api/broker`;
  const kunalUrl =
    cleanText(options.kunalUrl) ??
    cleanText(process.env.BUYMYCHAT_KUNAL_URL) ??
    `${app}/api/listings?owner=kunal.${parentName}`;
  const tyraUrl =
    cleanText(options.tyraUrl) ??
    cleanText(process.env.BUYMYCHAT_TYRA_URL) ??
    `${app}/api/listings?owner=tyra.${parentName}`;
  const minalUrl =
    cleanText(options.minalUrl) ??
    cleanText(process.env.BUYMYCHAT_MINAL_URL) ??
    `${app}/api/listings?owner=minal.${parentName}`;
  const reviewerUrl =
    cleanText(options.reviewerUrl) ?? `${app}/api/listings?owner=reviewer.${parentName}`;

  const brokerHederaAccountId =
    options.brokerHederaAccountId !== undefined
      ? cleanText(options.brokerHederaAccountId)
      : cleanText(process.env.BROKER_ACCOUNT_ID);
  const kunalHederaAccountId =
    options.kunalHederaAccountId !== undefined
      ? cleanText(options.kunalHederaAccountId)
      : cleanText(process.env.CREATOR_HEDERA_ACCOUNT_ID) ??
        cleanText(process.env.CREATOR_ACCOUNT_ID);
  const tyraHederaAccountId =
    options.tyraHederaAccountId !== undefined
      ? cleanText(options.tyraHederaAccountId)
      : cleanText(process.env.TYRA_ACCOUNT_ID);
  const minalHederaAccountId =
    options.minalHederaAccountId !== undefined
      ? cleanText(options.minalHederaAccountId)
      : cleanText(process.env.MINAL_ACCOUNT_ID);

  const agents: SeedAgentSpec[] = [
    buildSeedAgentSpec({
      label: "broker",
      parentName,
      description:
        "BuyMyChat discovery and escrow broker coordinator on Hedera testnet",
      url: brokerUrl,
      agentContext: cleanText(options.brokerAgentContext),
      mcpEndpoint: cleanText(options.mcpEndpoint) ?? cleanText(process.env.BUYMYCHAT_MCP_ENDPOINT),
      synthetic: false,
      dedicatedResolver: true,
      createSubregistry: false,
      hederaAccountId: brokerHederaAccountId,
      owner: options.brokerOwner,
      paymentChainId,
    }),
    buildSeedAgentSpec({
      label: "tyra",
      parentName,
      description:
        "Knowledge agent serving Tyra's approved engineering sessions and feature packs",
      url: tyraUrl,
      agentContext: cleanText(options.tyraAgentContext),
      synthetic: false,
      dedicatedResolver: true,
      createSubregistry: true,
      hederaAccountId: tyraHederaAccountId,
      owner: options.tyraOwner,
      paymentChainId,
    }),
    buildSeedAgentSpec({
      label: "kunal",
      parentName,
      description:
        "Knowledge agent serving Kunal's approved engineering sessions and feature packs",
      url: kunalUrl,
      agentContext: cleanText(options.kunalAgentContext),
      synthetic: false,
      dedicatedResolver: true,
      createSubregistry: true,
      hederaAccountId: kunalHederaAccountId,
      owner: options.kunalOwner,
      paymentChainId,
    }),
    buildSeedAgentSpec({
      label: "minal",
      parentName,
      description:
        "[SYNTHETIC] Demo knowledge agent seeded from synthetic hackathon fixtures",
      url: minalUrl,
      agentContext: cleanText(options.minalAgentContext),
      synthetic: true,
      dedicatedResolver: true,
      createSubregistry: true,
      hederaAccountId: minalHederaAccountId,
      owner: options.minalOwner,
      paymentChainId,
    }),
    buildSeedAgentSpec({
      label: "reviewer",
      parentName,
      description:
        "[SYNTHETIC] Demo reviewer agent seeded from synthetic hackathon fixtures",
      url: reviewerUrl,
      synthetic: true,
      dedicatedResolver: true,
      createSubregistry: false,
      hederaAccountId: options.reviewerHederaAccountId,
      owner: options.reviewerOwner,
      paymentChainId,
    }),
  ];

  const kunalEns = normalizeEnsName(`kunal.${parentName}`);
  const listings: ListingRecordsPreview[] = [];
  for (const item of options.listings ?? []) {
    const input = isFeatureNodeLike(item)
      ? listingInputFromFeatureNode(item, {
          agentEns: kunalEns,
          hederaAccountId: kunalHederaAccountId ?? undefined,
          ...options.listingOverrides,
        })
      : item;
    listings.push(buildListingRecordsPreview(input));
  }

  return {
    parentName,
    agents,
    listings,
  };
}

function diffTextRecords(
  existing: Record<string, string | null>,
  desired: Record<string, string>,
  force?: boolean,
): Record<string, string> {
  if (force) return { ...desired };
  const dirty: Record<string, string> = {};
  for (const [key, value] of Object.entries(desired)) {
    if (existing[key] !== value) {
      dirty[key] = value;
    }
  }
  return dirty;
}

function diffDataRecords(
  existing: Record<string, Hex | null> | undefined,
  desired: Record<string, Hex>,
  force?: boolean,
): Record<string, Hex> {
  if (force) return { ...desired };
  const dirty: Record<string, Hex> = {};
  for (const [key, value] of Object.entries(desired)) {
    const current = existing?.[key]?.toLowerCase() ?? null;
    if (current !== value.toLowerCase()) {
      dirty[key] = value;
    }
  }
  return dirty;
}

export async function seedBuymychatEnsTree(
  options: SeedEnsTreeOptions = {},
): Promise<SeedEnsTreeResult> {
  const plan = buildSeedTreePlan(options);
  const publicClient = createEnsPublicClient(options);
  const walletClient = createEnsWalletClient(options);
  const txHashes: Hex[] = [];

  const parentReg = await ensureUserRegistry(plan.parentName, {
    ...options,
    client: publicClient,
    walletClient,
  });
  txHashes.push(...parentReg.txHashes);

  const agentOutcomes: SeededAgentOutcome[] = [];
  for (const agent of plan.agents) {
    const agentTxHashes: Hex[] = [];
    const sub = await createSubname(agent.ens, {
      ...options,
      client: publicClient,
      walletClient,
      owner: agent.owner,
      dedicatedResolver: agent.dedicatedResolver,
      setAddress: true,
    });
    agentTxHashes.push(...sub.txHashes);

    let subregistryAddress: Address | null = null;
    if (agent.createSubregistry) {
      const subreg = await ensureUserRegistry(agent.ens, {
        ...options,
        client: publicClient,
        walletClient,
      });
      subregistryAddress = subreg.registryAddress;
      agentTxHashes.push(...subreg.txHashes);
    }

    const textKeys = Object.keys(agent.texts);
    const dataKeys = Object.keys(agent.datas);
    const existing = await readRawRecords(agent.ens, textKeys, {
      client: publicClient,
      dataKeys,
      useCache: false,
    });

    const dirtyTexts = diffTextRecords(existing.texts, agent.texts, options.forceRecords);
    const dirtyDatas = diffDataRecords(existing.datas, agent.datas, options.forceRecords);
    const updatedTexts = Object.keys(dirtyTexts);
    const updatedDatas = Object.keys(dirtyDatas);
    // The ETH address record is what the API trusts as the name's owner (auth.ts). Set it when --owner gives one.
    const updatedAddress =
      agent.owner && !(existing.address && isAddressEqual(existing.address, agent.owner)) ? agent.owner : null;

    if (updatedTexts.length > 0 || updatedDatas.length > 0 || updatedAddress) {
      const batch = await setRecordsBatch(
        agent.ens,
        { texts: dirtyTexts, datas: dirtyDatas, address: updatedAddress },
        { client: publicClient, walletClient, resolver: sub.resolver },
      );
      if (batch.txHash) {
        agentTxHashes.push(batch.txHash);
      }
    }

    txHashes.push(...agentTxHashes);
    agentOutcomes.push({
      ens: agent.ens,
      created: sub.created,
      resolver: sub.resolver,
      subregistry: subregistryAddress,
      updatedTexts,
      updatedDatas,
      updatedAddress,
      txHashes: agentTxHashes,
    });
  }

  const listingOutcomes: PublishListingResult[] = [];
  for (const listing of plan.listings) {
    const listingTxHashes: Hex[] = [];
    const sub = await createSubname(listing.ens, {
      ...options,
      client: publicClient,
      walletClient,
      setAddress: true,
    });
    listingTxHashes.push(...sub.txHashes);

    const textKeys = Object.keys(listing.texts);
    const dataKeys = Object.keys(listing.datas);
    const existing = await readRawRecords(listing.ens, textKeys, {
      client: publicClient,
      dataKeys,
      useCache: false,
    });

    const dirtyTexts = diffTextRecords(existing.texts, listing.texts, options.forceRecords);
    const dirtyDatas = diffDataRecords(existing.datas, listing.datas, options.forceRecords);

    let recordsTxHash: Hex | null = null;
    if (Object.keys(dirtyTexts).length > 0 || Object.keys(dirtyDatas).length > 0) {
      const batch = await setRecordsBatch(
        listing.ens,
        { texts: dirtyTexts, datas: dirtyDatas },
        { client: publicClient, walletClient, resolver: sub.resolver },
      );
      recordsTxHash = batch.txHash;
      if (recordsTxHash) listingTxHashes.push(recordsTxHash);
    }

    const existingIndexResolver = await readResolverAddress(listing.parentAgentEns, {
      client: publicClient,
    });
    const existingIndex = existingIndexResolver
      ? await readTextRecord(listing.parentAgentEns, ENS_TEXT_KEYS.listings, {
          client: publicClient,
          cache: false,
        })
      : null;
    const nextIndex = mergeListingsIndex(existingIndex, listing.ens);
    let parentIndexTxHash: Hex | null = null;
    if (nextIndex !== (existingIndex?.trim() ?? "")) {
      const idxResult = await setRecord(
        listing.parentAgentEns,
        ENS_TEXT_KEYS.listings,
        nextIndex,
        { client: publicClient, walletClient },
      );
      parentIndexTxHash = idxResult.txHash;
      listingTxHashes.push(parentIndexTxHash);
    }

    txHashes.push(...listingTxHashes);
    listingOutcomes.push({
      ens: listing.ens,
      parentAgentEns: listing.parentAgentEns,
      subname: sub,
      preview: listing,
      recordsTxHash,
      parentIndexTxHash,
      txHashes: listingTxHashes,
    });
  }

  const creatorAgents = plan.agents.filter((a) => a.createSubregistry).map((a) => a.ens);
  if (creatorAgents.length > 0) {
    const parentResolver = await readResolverAddress(plan.parentName, { client: publicClient });
    if (parentResolver) {
      let nextParentIndex =
        (await readTextRecord(plan.parentName, ENS_TEXT_KEYS.listings, {
          client: publicClient,
          cache: false,
        })) ?? "";
      const initialNormalized = nextParentIndex.trim();
      for (const agentEns of creatorAgents) {
        nextParentIndex = mergeListingsIndex(nextParentIndex, agentEns);
      }
      if (nextParentIndex !== initialNormalized) {
        const idxRes = await setRecord(
          plan.parentName,
          ENS_TEXT_KEYS.listings,
          nextParentIndex,
          { client: publicClient, walletClient, resolver: parentResolver },
        );
        txHashes.push(idxRes.txHash);
      }
    }
  }

  return {
    parentName: plan.parentName,
    parentSubregistry: parentReg.registryAddress,
    agents: agentOutcomes,
    listings: listingOutcomes,
    txHashes,
  };
}

export const SUBTREE_REGISTRY_DELEGATION_ROLES =
  REGISTRY_ROLES.ROLE_REGISTRAR |
  REGISTRY_ROLES.ROLE_RENEW |
  REGISTRY_ROLES.ROLE_SET_RESOLVER |
  REGISTRY_ROLES.ROLE_UNREGISTER;

export const DEFAULT_DELEGATED_RESOLVER_ROOT_ROLES =
  RESOLVER_ROLES.ROLE_SET_ADDRESS |
  RESOLVER_ROLES.ROLE_SET_TEXT |
  RESOLVER_ROLES.ROLE_SET_DATA;

export const DEFAULT_DELEGATED_DATA_KEYS: readonly string[] = [
  "payment-preference",
  formatEnsip28AccountKey(HEDERA_TESTNET_EVM_CHAIN_ID, 0),
];

export type BuildDelegateResolverCallsOptions = {
  mode?: "scoped" | "root";
  rootRoleBitmap?: bigint;
  textKeys?: readonly string[];
  dataKeys?: readonly string[];
  coinTypes?: readonly bigint[];
};

export type DelegateSubtreeAccessOptions = EnsWriteOptions &
  BuildDelegateResolverCallsOptions & {
    parentName?: string;
    includeSubregistry?: boolean;
    registryRoleBitmap?: bigint;
  };

export type DelegateSubtreeAccessResult = {
  agentName: string;
  delegatee: Address;
  resolver: Address;
  subregistry: Address | null;
  mode: "scoped" | "root";
  resolverTxHash: Hex | null;
  subregistryTxHash: Hex | null;
  txHashes: Hex[];
};

export type RevokeSubtreeAccessResult = {
  agentName: string;
  delegatee: Address;
  resolver: Address;
  subregistry: Address | null;
  resolverTxHash: Hex | null;
  subregistryTxHash: Hex | null;
  txHashes: Hex[];
};

export type SubtreePermissionsReport = {
  agentName: string;
  account: Address;
  resolver: Address | null;
  subregistry: Address | null;
  hasRootResolverAccess: boolean;
  textPermissions: Record<string, boolean>;
  dataPermissions: Record<string, boolean>;
  addressPermission: boolean;
  subregistryRolesGranted: boolean | null;
};

export function computeResolverKeyResource(key: string): bigint {
  if (!key.trim()) {
    throw new Error("ENS resolver key must not be empty.");
  }
  return BigInt(keccak256(toBytes(key)));
}

export function computeResolverCoinTypeResource(coinType: bigint = ETH_COIN_TYPE): bigint {
  if (coinType < 0n) {
    throw new Error(`Coin type must be non-negative, got ${coinType}`);
  }
  const encoded = `0x${coinType.toString(16).padStart(64, "0")}` as Hex;
  return BigInt(keccak256(hexToBytes(encoded)));
}

export function buildTextSetterPayload(key: string): Hex {
  if (!key.trim()) {
    throw new Error("ENS text key must not be empty.");
  }
  return encodeFunctionData({
    abi: PERMISSIONED_RESOLVER_ABI,
    functionName: "setText",
    args: ["0x00", key, ""],
  });
}

export function buildDataSetterPayload(key: string): Hex {
  if (!key.trim()) {
    throw new Error("ENS data key must not be empty.");
  }
  return encodeFunctionData({
    abi: PERMISSIONED_RESOLVER_ABI,
    functionName: "setData",
    args: ["0x00", key, "0x"],
  });
}

export function buildAddressSetterPayload(coinType: bigint = ETH_COIN_TYPE): Hex {
  if (coinType < 0n) {
    throw new Error(`Coin type must be non-negative, got ${coinType}`);
  }
  return encodeFunctionData({
    abi: PERMISSIONED_RESOLVER_ABI,
    functionName: "setAddress",
    args: ["0x00", coinType, zeroAddress],
  });
}

function dedupeStringsPreserveOrder(items: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    if (!item.trim() || seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out;
}

function dedupeCoinTypesPreserveOrder(items: readonly bigint[]): bigint[] {
  const seen = new Set<bigint>();
  const out: bigint[] = [];
  for (const item of items) {
    if (seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out;
}

export function buildDelegateResolverCalls(
  delegatee: Address,
  options: BuildDelegateResolverCallsOptions = {},
): Hex[] {
  const account = getAddress(delegatee);
  if (options.mode === "root") {
    return [
      encodeFunctionData({
        abi: PERMISSIONED_RESOLVER_ABI,
        functionName: "grantRootRoles",
        args: [options.rootRoleBitmap ?? DEFAULT_DELEGATED_RESOLVER_ROOT_ROLES, account],
      }),
    ];
  }

  const textKeys = dedupeStringsPreserveOrder(options.textKeys ?? STANDARD_READ_KEYS);
  const dataKeys = dedupeStringsPreserveOrder(options.dataKeys ?? DEFAULT_DELEGATED_DATA_KEYS);
  const coinTypes = dedupeCoinTypesPreserveOrder(options.coinTypes ?? [ETH_COIN_TYPE]);

  const calls: Hex[] = [];
  for (const key of textKeys) {
    calls.push(
      encodeFunctionData({
        abi: PERMISSIONED_RESOLVER_ABI,
        functionName: "grantSetterRoles",
        args: [buildTextSetterPayload(key), account],
      }),
    );
  }
  for (const key of dataKeys) {
    calls.push(
      encodeFunctionData({
        abi: PERMISSIONED_RESOLVER_ABI,
        functionName: "grantSetterRoles",
        args: [buildDataSetterPayload(key), account],
      }),
    );
  }
  for (const coinType of coinTypes) {
    calls.push(
      encodeFunctionData({
        abi: PERMISSIONED_RESOLVER_ABI,
        functionName: "grantSetterRoles",
        args: [buildAddressSetterPayload(coinType), account],
      }),
    );
  }
  return calls;
}

async function resolveIsolatedAgentTargets(
  publicClient: PublicClient<Transport, Chain>,
  agentName: string,
  rootParentName?: string,
): Promise<{
  normalizedAgent: string;
  rootName: string;
  resolver: Address;
  subregistry: Address | null;
}> {
  const normalizedAgent = normalizeEnsName(agentName);
  const rootName = normalizeEnsName(
    cleanText(rootParentName) ??
      cleanText(process.env.ENS_PARENT_NAME) ??
      DEFAULT_ENS_PARENT_NAME,
  );
  if (normalizedAgent === rootName) {
    throw new Error(
      `Refusing subtree delegation on root domain "${rootName}"; target an agent subname instead.`,
    );
  }

  const [agentResolver, rootResolver, agentSubregistry, rootSubregistry] = await Promise.all([
    readResolverAddress(normalizedAgent, { client: publicClient }),
    readResolverAddress(rootName, { client: publicClient }),
    resolveSubregistryAddress(normalizedAgent, { client: publicClient }),
    resolveSubregistryAddress(rootName, { client: publicClient }),
  ]);

  if (!agentResolver) {
    throw new Error(`Agent "${normalizedAgent}" has no resolver deployed.`);
  }
  if (rootResolver && agentResolver.toLowerCase() === rootResolver.toLowerCase()) {
    throw new Error(
      `Refusing EAC delegation: "${normalizedAgent}" shares resolver ${agentResolver} with "${rootName}". Deploy a dedicated PermissionedResolver first.`,
    );
  }
  if (
    agentSubregistry &&
    rootSubregistry &&
    agentSubregistry.toLowerCase() === rootSubregistry.toLowerCase()
  ) {
    throw new Error(
      `Refusing EAC delegation: "${normalizedAgent}" shares UserRegistry ${agentSubregistry} with "${rootName}".`,
    );
  }

  return {
    normalizedAgent,
    rootName,
    resolver: agentResolver,
    subregistry: agentSubregistry,
  };
}

export async function delegateSubtreeAccess(
  agentName: string,
  delegatee: Address,
  options: DelegateSubtreeAccessOptions = {},
): Promise<DelegateSubtreeAccessResult> {
  const account = getAddress(delegatee);
  const publicClient = createEnsPublicClient(options);
  const walletClient = createEnsWalletClient(options);
  const { normalizedAgent, resolver, subregistry } = await resolveIsolatedAgentTargets(
    publicClient,
    agentName,
    options.parentName,
  );

  const mode = options.mode ?? "scoped";
  const txHashes: Hex[] = [];
  let resolverTxHash: Hex | null = null;

  if (mode === "root") {
    const roleBitmap = options.rootRoleBitmap ?? DEFAULT_DELEGATED_RESOLVER_ROOT_ROLES;
    const alreadyRoot = await publicClient.readContract({
      address: resolver,
      abi: PERMISSIONED_RESOLVER_ABI,
      functionName: "hasRootRoles",
      args: [roleBitmap, account],
    });
    if (!alreadyRoot) {
      const calls = buildDelegateResolverCalls(account, {
        mode: "root",
        rootRoleBitmap: roleBitmap,
      });
      resolverTxHash = await sendAndConfirm(publicClient, walletClient, {
        address: resolver,
        abi: PERMISSIONED_RESOLVER_ABI,
        functionName: "multicall",
        args: [calls],
      });
      txHashes.push(resolverTxHash);
    }
  } else {
    const textKeys = dedupeStringsPreserveOrder(options.textKeys ?? STANDARD_READ_KEYS);
    const dataKeys = dedupeStringsPreserveOrder(options.dataKeys ?? DEFAULT_DELEGATED_DATA_KEYS);
    const coinTypes = dedupeCoinTypesPreserveOrder(options.coinTypes ?? [ETH_COIN_TYPE]);

    const [textChecks, dataChecks, coinChecks] = await Promise.all([
      Promise.all(
        textKeys.map(async (key) => ({
          key,
          granted: await publicClient.readContract({
            address: resolver,
            abi: PERMISSIONED_RESOLVER_ABI,
            functionName: "hasRoles",
            args: [computeResolverKeyResource(key), RESOLVER_ROLES.ROLE_SET_TEXT, account],
          }),
        })),
      ),
      Promise.all(
        dataKeys.map(async (key) => ({
          key,
          granted: await publicClient.readContract({
            address: resolver,
            abi: PERMISSIONED_RESOLVER_ABI,
            functionName: "hasRoles",
            args: [computeResolverKeyResource(key), RESOLVER_ROLES.ROLE_SET_DATA, account],
          }),
        })),
      ),
      Promise.all(
        coinTypes.map(async (coinType) => ({
          coinType,
          granted: await publicClient.readContract({
            address: resolver,
            abi: PERMISSIONED_RESOLVER_ABI,
            functionName: "hasRoles",
            args: [
              computeResolverCoinTypeResource(coinType),
              RESOLVER_ROLES.ROLE_SET_ADDRESS,
              account,
            ],
          }),
        })),
      ),
    ]);

    const calls = buildDelegateResolverCalls(account, {
      mode: "scoped",
      textKeys: textChecks.filter((c) => !c.granted).map((c) => c.key),
      dataKeys: dataChecks.filter((c) => !c.granted).map((c) => c.key),
      coinTypes: coinChecks.filter((c) => !c.granted).map((c) => c.coinType),
    });

    if (calls.length > 0) {
      resolverTxHash = await sendAndConfirm(publicClient, walletClient, {
        address: resolver,
        abi: PERMISSIONED_RESOLVER_ABI,
        functionName: "multicall",
        args: [calls],
      });
      txHashes.push(resolverTxHash);
    }
  }

  let subregistryTxHash: Hex | null = null;
  if (options.includeSubregistry !== false && subregistry) {
    const registryRoles = options.registryRoleBitmap ?? SUBTREE_REGISTRY_DELEGATION_ROLES;
    const alreadyRegistry = await publicClient.readContract({
      address: subregistry,
      abi: REGISTRY_READ_ABI,
      functionName: "hasRootRoles",
      args: [registryRoles, account],
    });
    if (!alreadyRegistry) {
      subregistryTxHash = await sendAndConfirm(publicClient, walletClient, {
        address: subregistry,
        abi: REGISTRY_WRITE_ABI,
        functionName: "grantRootRoles",
        args: [registryRoles, account],
      });
      txHashes.push(subregistryTxHash);
    }
  }

  return {
    agentName: normalizedAgent,
    delegatee: account,
    resolver,
    subregistry,
    mode,
    resolverTxHash,
    subregistryTxHash,
    txHashes,
  };
}

export async function revokeSubtreeAccess(
  agentName: string,
  delegatee: Address,
  options: DelegateSubtreeAccessOptions = {},
): Promise<RevokeSubtreeAccessResult> {
  const account = getAddress(delegatee);
  const publicClient = createEnsPublicClient(options);
  const walletClient = createEnsWalletClient(options);
  const { normalizedAgent, resolver, subregistry } = await resolveIsolatedAgentTargets(
    publicClient,
    agentName,
    options.parentName,
  );

  const txHashes: Hex[] = [];
  const calls: Hex[] = [];

  if (options.mode === "root") {
    const roleBitmap = options.rootRoleBitmap ?? DEFAULT_DELEGATED_RESOLVER_ROOT_ROLES;
    const held = await publicClient.readContract({
      address: resolver,
      abi: PERMISSIONED_RESOLVER_ABI,
      functionName: "hasRootRoles",
      args: [roleBitmap, account],
    });
    if (held) {
      calls.push(
        encodeFunctionData({
          abi: PERMISSIONED_RESOLVER_ABI,
          functionName: "revokeRootRoles",
          args: [roleBitmap, account],
        }),
      );
    }
  } else {
    const textKeys = dedupeStringsPreserveOrder(options.textKeys ?? STANDARD_READ_KEYS);
    const dataKeys = dedupeStringsPreserveOrder(options.dataKeys ?? DEFAULT_DELEGATED_DATA_KEYS);
    const coinTypes = dedupeCoinTypesPreserveOrder(options.coinTypes ?? [ETH_COIN_TYPE]);

    for (const key of textKeys) {
      const resource = computeResolverKeyResource(key);
      const held = await publicClient.readContract({
        address: resolver,
        abi: PERMISSIONED_RESOLVER_ABI,
        functionName: "hasRoles",
        args: [resource, RESOLVER_ROLES.ROLE_SET_TEXT, account],
      });
      if (held) {
        calls.push(
          encodeFunctionData({
            abi: PERMISSIONED_RESOLVER_ABI,
            functionName: "revokeRoles",
            args: [resource, RESOLVER_ROLES.ROLE_SET_TEXT, account],
          }),
        );
      }
    }

    for (const key of dataKeys) {
      const resource = computeResolverKeyResource(key);
      const held = await publicClient.readContract({
        address: resolver,
        abi: PERMISSIONED_RESOLVER_ABI,
        functionName: "hasRoles",
        args: [resource, RESOLVER_ROLES.ROLE_SET_DATA, account],
      });
      if (held) {
        calls.push(
          encodeFunctionData({
            abi: PERMISSIONED_RESOLVER_ABI,
            functionName: "revokeRoles",
            args: [resource, RESOLVER_ROLES.ROLE_SET_DATA, account],
          }),
        );
      }
    }

    for (const coinType of coinTypes) {
      const resource = computeResolverCoinTypeResource(coinType);
      const held = await publicClient.readContract({
        address: resolver,
        abi: PERMISSIONED_RESOLVER_ABI,
        functionName: "hasRoles",
        args: [resource, RESOLVER_ROLES.ROLE_SET_ADDRESS, account],
      });
      if (held) {
        calls.push(
          encodeFunctionData({
            abi: PERMISSIONED_RESOLVER_ABI,
            functionName: "revokeRoles",
            args: [resource, RESOLVER_ROLES.ROLE_SET_ADDRESS, account],
          }),
        );
      }
    }
  }

  let resolverTxHash: Hex | null = null;
  if (calls.length > 0) {
    resolverTxHash = await sendAndConfirm(publicClient, walletClient, {
      address: resolver,
      abi: PERMISSIONED_RESOLVER_ABI,
      functionName: "multicall",
      args: [calls],
    });
    txHashes.push(resolverTxHash);
  }

  let subregistryTxHash: Hex | null = null;
  if (options.includeSubregistry !== false && subregistry) {
    const registryRoles = options.registryRoleBitmap ?? SUBTREE_REGISTRY_DELEGATION_ROLES;
    const held = await publicClient.readContract({
      address: subregistry,
      abi: REGISTRY_READ_ABI,
      functionName: "hasRootRoles",
      args: [registryRoles, account],
    });
    if (held) {
      subregistryTxHash = await sendAndConfirm(publicClient, walletClient, {
        address: subregistry,
        abi: REGISTRY_WRITE_ABI,
        functionName: "revokeRootRoles",
        args: [registryRoles, account],
      });
      txHashes.push(subregistryTxHash);
    }
  }

  return {
    agentName: normalizedAgent,
    delegatee: account,
    resolver,
    subregistry,
    resolverTxHash,
    subregistryTxHash,
    txHashes,
  };
}

export async function verifySubtreePermissions(
  agentName: string,
  account: Address,
  options: EnsClientOptions & BuildDelegateResolverCallsOptions & { registryRoleBitmap?: bigint } = {},
): Promise<SubtreePermissionsReport> {
  const normalizedAgent = normalizeEnsName(agentName);
  const target = getAddress(account);
  const client = createEnsPublicClient(options);

  const [resolver, subregistry] = await Promise.all([
    readResolverAddress(normalizedAgent, { client }),
    resolveSubregistryAddress(normalizedAgent, { client }),
  ]);

  const textKeys = dedupeStringsPreserveOrder(options.textKeys ?? STANDARD_READ_KEYS);
  const dataKeys = dedupeStringsPreserveOrder(options.dataKeys ?? DEFAULT_DELEGATED_DATA_KEYS);
  const textPermissions: Record<string, boolean> = {};
  const dataPermissions: Record<string, boolean> = {};

  if (!resolver) {
    for (const k of textKeys) textPermissions[k] = false;
    for (const k of dataKeys) dataPermissions[k] = false;
    return {
      agentName: normalizedAgent,
      account: target,
      resolver: null,
      subregistry,
      hasRootResolverAccess: false,
      textPermissions,
      dataPermissions,
      addressPermission: false,
      subregistryRolesGranted: subregistry ? false : null,
    };
  }

  const rootRoleBitmap = options.rootRoleBitmap ?? DEFAULT_DELEGATED_RESOLVER_ROOT_ROLES;
  const registryRoles = options.registryRoleBitmap ?? SUBTREE_REGISTRY_DELEGATION_ROLES;

  const [hasRootResolverAccess, textResults, dataResults, addressPermission, subregistryRolesGranted] =
    await Promise.all([
      client.readContract({
        address: resolver,
        abi: PERMISSIONED_RESOLVER_ABI,
        functionName: "hasRootRoles",
        args: [rootRoleBitmap, target],
      }),
      Promise.all(
        textKeys.map(async (key) => [
          key,
          await client.readContract({
            address: resolver,
            abi: PERMISSIONED_RESOLVER_ABI,
            functionName: "hasRoles",
            args: [computeResolverKeyResource(key), RESOLVER_ROLES.ROLE_SET_TEXT, target],
          }),
        ] as const),
      ),
      Promise.all(
        dataKeys.map(async (key) => [
          key,
          await client.readContract({
            address: resolver,
            abi: PERMISSIONED_RESOLVER_ABI,
            functionName: "hasRoles",
            args: [computeResolverKeyResource(key), RESOLVER_ROLES.ROLE_SET_DATA, target],
          }),
        ] as const),
      ),
      client.readContract({
        address: resolver,
        abi: PERMISSIONED_RESOLVER_ABI,
        functionName: "hasRoles",
        args: [computeResolverCoinTypeResource(ETH_COIN_TYPE), RESOLVER_ROLES.ROLE_SET_ADDRESS, target],
      }),
      subregistry
        ? client.readContract({
            address: subregistry,
            abi: REGISTRY_READ_ABI,
            functionName: "hasRootRoles",
            args: [registryRoles, target],
          })
        : Promise.resolve(null),
    ]);

  for (const [k, ok] of textResults) textPermissions[k] = ok;
  for (const [k, ok] of dataResults) dataPermissions[k] = ok;

  return {
    agentName: normalizedAgent,
    account: target,
    resolver,
    subregistry,
    hasRootResolverAccess,
    textPermissions,
    dataPermissions,
    addressPermission,
    subregistryRolesGranted,
  };
}
