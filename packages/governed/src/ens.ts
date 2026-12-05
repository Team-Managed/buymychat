import { bytesToHex, parseAbi, type Address } from "viem";
import { normalize, packetToBytes } from "viem/ens";
import { NAME } from "./sepolia.ts";

// The few ENSv2 (Sepolia) calls BMC-55 needs. Addresses and roles are the ones BMC-16 verified on chain.
// shortcut: inlined so this works before PR #7 merges; switch to BMC-16's ens.ts helpers once it has.

export const ETH_REGISTRY: Address = "0xD4eBcbBdF463C9c45784603Db0dDD499BC44A8B4";
export const VERIFIABLE_FACTORY: Address = "0xDa70306C98E97eCe36F997a21368e53298572991";
export const PERMISSIONED_RESOLVER_IMPL: Address = "0x115eb53F0c60696633855F90b138178Fb40b2b2C";

/** Every resolver role and its admin role. */
export const ALL_ROLES = 0x1111111111111111111111111111111111111111111111111111111111111111n;
/**
 * Registry roles on the name: unregister, renew, set subregistry, set resolver, each with its admin, plus transfer.
 * The registrar role (bit 0) is root-only; asking for it on a name reverts NotSupported().
 */
export const NAME_ROLES = [12n, 16n, 20n, 24n].reduce((bits, i) => bits | (1n << i) | ((1n << i) << 128n), (1n << 28n) << 128n);

/** Kunal's MetaMask: the name's ETH address record, which is also where payouts go. */
export const PAYOUT: Address = "0x99230d725DaEFb3571917661755feBB309822ECb";

export const DNS_NAME = bytesToHex(packetToBytes(normalize(NAME)));
export const LABEL = NAME.split(".")[0]!;

export const registryAbi = parseAbi([
  "function getSubregistry(string label) view returns (address)",
  "function findOwner(string label) view returns (address)",
  "function findExpiry(string label) view returns (uint64)",
  "function register(string label, address owner, address registry, address resolver, uint256 roleBitmap, uint64 expiry) returns (uint256)",
]);

export const resolverAbi = parseAbi([
  "function initialize((address account, uint256 roleBitmap)[] grants, bytes[] calls)",
  "function setAddress(bytes name, uint256 coinType, bytes addressBytes)",
  "function setText(bytes name, string key, string value)",
  "function multicall(bytes[] calls) returns (bytes[])",
  "function revokeRootRoles(uint256 roleBitmap, address account) returns (bool)",
  "function hasRootRoles(uint256 roleBitmap, address account) view returns (bool)",
]);

export const factoryAbi = parseAbi([
  "function predictProxyAddress(address deployer, uint256 salt) view returns (address)",
  "function deployProxy(address implementation, uint256 salt, bytes data) returns (address)",
]);
