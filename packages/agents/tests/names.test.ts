import test from "node:test";
import assert from "node:assert/strict";
import { decodeFunctionData, keccak256, parseAbi, toHex, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { CLAIM_TYPES, DEVICE_DOMAIN } from "@buymychat/wallet/approval";
import { dnsEncodeEnsName, REGISTRY_ROLES, RESOLVER_ROLES } from "../src/ens.ts";
import { CLAIM_LIMITS, FREE_NAME_ROLES, handleClaimName, lockedResolverInit, type NameChain, type TxStatus } from "../src/names.ts";
import { testSql } from "./helpers.ts";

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

// --- POST /api/names, against a stand-in chain ---

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const nowSeconds = () => Math.floor(Date.now() / 1000);
const timing = { lockWaitMs: 5_000, settleMs: 0, pollMs: 10 };

async function claimBody(account: PrivateKeyAccount, label: string, signedAt = nowSeconds(), signer = account) {
  const signature = await signer.signTypedData({
    domain: DEVICE_DOMAIN,
    types: CLAIM_TYPES,
    primaryType: "ClaimName",
    message: { label, owner: account.address, signedAt: BigInt(signedAt) },
  });
  return { label, owner: account.address, signedAt, signature };
}

/**
 * Three transactions per claim, like the real plan. `laggingNonce` stands for an RPC node that hasn't seen the last
 * claim's transactions yet: it always answers 0, so only the stored nonce keeps claims apart.
 */
function stubChain(options: { holders?: Record<string, Address>; status?: TxStatus; laggingNonce?: boolean; failSend?: boolean } = {}) {
  const sent: Array<{ nonce: number; data: Hex }> = [];
  const statuses = new Map<Hex, TxStatus>();
  const chain: NameChain = {
    ownerOf: async (label) => options.holders?.[label] ?? null,
    plan: async (label) => ["resolver", "registry", "register"].map((part) => ({ to: WALLET, data: toHex(`${part}:${label}`) })),
    pendingNonce: async () => (options.laggingNonce ? 0 : sent.length),
    send: async (tx, nonce) => {
      await sleep(20); // a real send takes a moment, which is when two claims would interleave
      if (options.failSend) throw new Error("RPC down");
      const hash = keccak256(toHex(`${nonce}:${tx.data}`));
      sent.push({ nonce, data: tx.data });
      statuses.set(hash, options.status ?? "success");
      return hash;
    },
    status: async (hash) => statuses.get(hash) ?? "pending",
  };
  return { chain, sent, statuses };
}

const wallet = () => privateKeyToAccount(generatePrivateKey());

test("a wallet claims a free name; posting the same claim again gives the same answer", async () => {
  const sql = await testSql();
  const { chain, sent } = stubChain();
  const alice = wallet();
  const body = await claimBody(alice, "alice");
  const first = await handleClaimName(body, { sql, chain, ip: "1.2.3.4", timing });
  assert.equal(first.status, 200);
  assert.equal(first.body.name, "alice.buymychat.eth");
  assert.deepEqual(sent.map((tx) => tx.nonce), [0, 1, 2]);
  const [row] = await sql.query("SELECT owner, ip_hash, tx_hash FROM name_claims WHERE label = 'alice'");
  assert.equal(row?.owner, alice.address.toLowerCase());
  assert.equal(row?.tx_hash, first.body.txHash);
  assert.notEqual(row?.ip_hash, "1.2.3.4");

  const again = await handleClaimName(body, { sql, chain, ip: "1.2.3.4", timing });
  assert.deepEqual(again, first);
  assert.equal(sent.length, 3);
  await sql.close();
});

test("one name per wallet, and a label is never issued twice", async () => {
  const sql = await testSql();
  const { chain } = stubChain({ holders: { onchain: "0x0000000000000000000000000000000000000001" } });
  const alice = wallet();
  const bob = wallet();
  assert.equal((await handleClaimName(await claimBody(alice, "alice"), { sql, chain, ip: "a", timing })).status, 200);
  const second = await handleClaimName(await claimBody(alice, "alice2"), { sql, chain, ip: "a", timing });
  assert.equal(second.status, 409);
  assert.match(String(second.body.error), /already has alice\.buymychat\.eth/);
  assert.equal((await handleClaimName(await claimBody(bob, "alice"), { sql, chain, ip: "b", timing })).status, 409);
  // A name registered outside this table (ours, or an earlier claim) is taken too.
  assert.equal((await handleClaimName(await claimBody(bob, "onchain"), { sql, chain, ip: "b", timing })).status, 409);
  await sql.close();
});

test("labels must be one normalized label of 3 to 32 characters, and not reserved", async () => {
  const sql = await testSql();
  const { chain, sent } = stubChain();
  const alice = wallet();
  for (const label of ["al", "Alice", "a.b", "x".repeat(33), "broker", "kunal", ""]) {
    const result = await handleClaimName(await claimBody(alice, label), { sql, chain, ip: "a", timing });
    assert.equal(result.status, 400, label);
  }
  assert.equal(sent.length, 0);
  await sql.close();
});

test("the claim must be signed by the wallet it names, recently", async () => {
  const sql = await testSql();
  const { chain, sent } = stubChain();
  const alice = wallet();
  const forged = await handleClaimName(await claimBody(alice, "alice", nowSeconds(), wallet()), { sql, chain, ip: "a", timing });
  assert.equal(forged.status, 403);
  const stale = await handleClaimName(await claimBody(alice, "alice", nowSeconds() - 3600), { sql, chain, ip: "a", timing });
  assert.equal(stale.status, 403);
  assert.equal((await handleClaimName({ label: "alice" }, { sql, chain, ip: "a", timing })).status, 400);
  assert.equal(sent.length, 0);
  await sql.close();
});

test("claims are limited per IP and per day", async () => {
  const sql = await testSql();
  const { chain } = stubChain();
  for (let i = 0; i < CLAIM_LIMITS.perIpPerDay; i++) {
    assert.equal((await handleClaimName(await claimBody(wallet(), `name${i}`), { sql, chain, ip: "9.9.9.9", timing })).status, 200);
  }
  assert.equal((await handleClaimName(await claimBody(wallet(), "onemore"), { sql, chain, ip: "9.9.9.9", timing })).status, 429);
  const perDay = CLAIM_LIMITS.perDay;
  CLAIM_LIMITS.perDay = CLAIM_LIMITS.perIpPerDay;
  try {
    assert.equal((await handleClaimName(await claimBody(wallet(), "elsewhere"), { sql, chain, ip: "8.8.8.8", timing })).status, 429);
  } finally {
    CLAIM_LIMITS.perDay = perDay;
  }
  await sql.close();
});

test("a failed send or a reverted transaction frees the label for another try", async () => {
  const sql = await testSql();
  const alice = wallet();
  const down = await handleClaimName(await claimBody(alice, "alice"), { sql, chain: stubChain({ failSend: true }).chain, ip: "a", timing });
  assert.equal(down.status, 502);
  const reverted = await handleClaimName(await claimBody(alice, "alice"), { sql, chain: stubChain({ status: "reverted" }).chain, ip: "a", timing });
  assert.equal(reverted.status, 502);
  assert.equal((await sql.query("SELECT 1 FROM name_claims")).length, 0);
  assert.equal((await handleClaimName(await claimBody(alice, "alice"), { sql, chain: stubChain().chain, ip: "a", timing })).status, 200);
  await sql.close();
});

test("a claim still being mined answers 202, and 200 once it's mined", async () => {
  const sql = await testSql();
  const { chain, statuses } = stubChain({ status: "pending" });
  const body = await claimBody(wallet(), "alice");
  const first = await handleClaimName(body, { sql, chain, ip: "a", timing });
  assert.equal(first.status, 202);
  assert.equal(first.body.pending, true);
  assert.equal((await handleClaimName(body, { sql, chain, ip: "a", timing })).status, 202);
  for (const hash of statuses.keys()) statuses.set(hash, "success");
  const done = await handleClaimName(body, { sql, chain, ip: "a", timing });
  assert.deepEqual(done, { status: 200, body: { name: "alice.buymychat.eth", txHash: first.body.txHash } });
  await sql.close();
});

test("a claim the network never mined frees its label after ten minutes", async () => {
  const sql = await testSql();
  const { chain, statuses, sent } = stubChain({ status: "pending" });
  const body = await claimBody(wallet(), "alice");
  assert.equal((await handleClaimName(body, { sql, chain, ip: "a", timing })).status, 202);
  statuses.clear(); // the node no longer knows the transactions: they were dropped
  assert.equal((await handleClaimName(body, { sql, chain, ip: "a", timing })).status, 202); // not yet ten minutes
  await sql.query("UPDATE name_claims SET created_at = now() - interval '11 minutes'");
  const again = await handleClaimName(await claimBody(wallet(), "alice"), { sql, chain, ip: "b", timing });
  assert.equal(again.status, 409); // the label still belongs to the first wallet's claim
  assert.equal((await handleClaimName(body, { sql, chain, ip: "a", timing })).status, 202); // that wallet starts over
  assert.equal(sent.length, 6);
  await sql.close();
});

test("two claims at once take turns, so they never share a nonce", async () => {
  const sql = await testSql();
  const { chain, sent } = stubChain({ laggingNonce: true });
  const results = await Promise.all(
    ["alice", "bob"].map(async (label) => handleClaimName(await claimBody(wallet(), label), { sql, chain, ip: label, timing })),
  );
  assert.deepEqual(results.map((result) => result.status), [200, 200]);
  assert.deepEqual(sent.map((tx) => tx.nonce).sort(), [0, 1, 2, 3, 4, 5]);
  // Each claim's three transactions went out together, not interleaved with the other claim's.
  const labels = sent.map((tx) => Buffer.from(tx.data.slice(2), "hex").toString().split(":")[1]);
  assert.equal(new Set(labels.slice(0, 3)).size, 1);
  assert.equal(new Set(labels.slice(3)).size, 1);
  assert.notEqual(labels[0], labels[3]);
  await sql.close();
});

test("a claim that can't get its turn gives up with 503 and frees its label", async () => {
  const sql = await testSql();
  await sql.query("UPDATE name_registrar SET locked_by = 'other', locked_until = now() + interval '60 seconds'");
  const result = await handleClaimName(await claimBody(wallet(), "alice"), { sql, chain: stubChain().chain, ip: "a", timing: { ...timing, lockWaitMs: 600 } });
  assert.equal(result.status, 503);
  assert.equal((await sql.query("SELECT 1 FROM name_claims")).length, 0);
  await sql.close();
});
