import test from "node:test";
import assert from "node:assert/strict";
import { decodeFunctionData, parseAbi, type Address } from "viem";
import { dnsEncodeEnsName, REGISTRY_ROLES, RESOLVER_ROLES } from "../src/ens.ts";
import { FREE_NAME_ROLES, lockedResolverInit } from "../src/names.ts";

const WALLET: Address = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
const resolverAbi = parseAbi([
  "function initialize((address account, uint256 roleBitmap)[] grants, bytes[] calls)",
  "function setAddress(bytes name, uint256 coinType, bytes addressBytes)",
]);
const ROLE_UPGRADE = 1n << 124n;
const ADMIN = (role: bigint) => role << 128n;

test("a free name's resolver sets the ETH address to the wallet and grants it text roles only", () => {
  const init = decodeFunctionData({ abi: resolverAbi, data: lockedResolverInit("alice.buymychat.eth", WALLET) });
  assert.equal(init.functionName, "initialize");
  const [grants, calls] = init.args as unknown as [Array<{ account: Address; roleBitmap: bigint }>, `0x${string}`[]];
  assert.deepEqual(grants.map((grant) => grant.account), [WALLET]);
  const roles = grants[0]!.roleBitmap;
  assert.equal(roles, RESOLVER_ROLES.ROLE_SET_TEXT | RESOLVER_ROLES.ROLE_SET_TEXT_ADMIN);
  // Nobody may change the address, grant that right, or swap the resolver's code.
  for (const role of [RESOLVER_ROLES.ROLE_SET_ADDRESS, ADMIN(RESOLVER_ROLES.ROLE_SET_ADDRESS), ROLE_UPGRADE, ADMIN(ROLE_UPGRADE)]) {
    assert.equal(roles & role, 0n);
  }
  assert.equal(calls.length, 1);
  const setAddress = decodeFunctionData({ abi: resolverAbi, data: calls[0]! });
  assert.deepEqual(setAddress.args, [dnsEncodeEnsName("alice.buymychat.eth"), 60n, WALLET.toLowerCase()]);
});

test("the wallet can't point its name at another resolver, transfer it or unregister it", () => {
  for (const role of [REGISTRY_ROLES.ROLE_SET_RESOLVER, REGISTRY_ROLES.ROLE_SET_RESOLVER_ADMIN, REGISTRY_ROLES.ROLE_CAN_TRANSFER_ADMIN, REGISTRY_ROLES.ROLE_UNREGISTER]) {
    assert.equal(FREE_NAME_ROLES & role, 0n);
  }
  assert.equal(FREE_NAME_ROLES & REGISTRY_ROLES.ROLE_SET_SUBREGISTRY, REGISTRY_ROLES.ROLE_SET_SUBREGISTRY);
});
