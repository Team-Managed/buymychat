import test from "node:test";
import assert from "node:assert/strict";
import { isAddressEqual } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { signWithdraw } from "@buymychat/vault";
import type { ControllerCheck } from "../src/auth.ts";
import { withDevices } from "../src/devices.ts";
import { handleListings, handlePreview } from "../src/free.ts";
import { quote } from "../src/paid.ts";
import { handleWithdraw } from "../src/publish.ts";
import { recordSale } from "../src/sales.ts";
import { getChatsDatasheet, getChatsRecords, isWithdrawn, replaceListing, storeChat } from "../src/store.ts";
import { chatRecord, testSql } from "./helpers.ts";

// Withdraw (BMC-80): a seller takes a listing, or one chat of it, off sale, from any client.

// Throwaway test keys (Hardhat accounts 0 to 2). Never fund them.
const WALLET = privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
const DEVICE = privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d");
const STRANGER = privateKeyToAccount("0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a");

const SELLER = "kunal.buymychat.eth";
const A = `x402.${SELLER}`;
const B = `ens.${SELLER}`;
const at = "2026-12-05T10:00:00.000Z";
const RECORDS = { askPrice: "0.01", price: null, packPrice: "0.25", chatsPrice: "1", payTo: "0.0.11712677", synthetic: "false" };

// Stands in for ENS: the wallet holds kunal.buymychat.eth, and the stranger holds mallory.buymychat.eth.
const ens: ControllerCheck = async (name, signer) =>
  (name === SELLER && isAddressEqual(signer, WALLET.address)) || (name === "mallory.buymychat.eth" && isAddressEqual(signer, STRANGER.address));

const publish = (sql: Awaited<ReturnType<typeof testSql>>, listing: string, featureId: string) =>
  replaceListing(sql, {
    seller: SELLER,
    featureId,
    project: "buymychat.kunal.buymychat.eth",
    listing,
    synthetic: false,
    contentHash: "0xabc",
    nodes: [
      { id: featureId, type: "feature", title: `Title of ${featureId}`, body: "PAID BODY", data: {}, createdAt: at },
      { id: "d1", type: "decision", title: "A decision", body: "LEAKED SECRET", data: {}, createdAt: at },
    ],
    edges: [{ src: "d1", dst: featureId, type: "DECIDED_FOR" }],
    provenance: [{ nodeId: "d1", chatHash: "c1", messageId: "m1", quote: "LEAKED QUOTE" }],
  });

async function setup() {
  const sql = await testSql();
  await publish(sql, A, "f-a");
  await publish(sql, B, "f-b");
  // c1 is in both listings' Chats (their nodes quote it), c2 is linked to A only.
  const stats = { source: "claude-code", turns: 2, toolCalls: 0, inputTokens: 5, outputTokens: 3, redactions: 1, bytes: 100 };
  for (const [listing, chat] of [[A, "c1"], [A, "c2"], [B, "c1"]] as const) {
    await storeChat(sql, { seller: SELLER, listing, chatHash: chat, records: [chatRecord(chat) as never], sha256: "s", stats, synthetic: false });
  }
  await sql.query("INSERT INTO devices (device, owner, expires_at, signature, registered_at) VALUES ($1, $2, now() + interval '30 days', '0x', now())", [
    DEVICE.address.toLowerCase(),
    WALLET.address.toLowerCase(),
  ]);
  await recordSale(sql, { listing: A, kind: "pack", amount: "1", asset: "0.0.0", payerAccount: "0.0.5005", payTo: "0.0.6006", txId: "0.0.1@1.1" });
  const withdraw = async (body: unknown) => handleWithdraw(body, { sql, verify: { isController: withDevices(ens, () => sql) } });
  const links = async () => (await sql.query("SELECT listing, chat_hash FROM listing_chats ORDER BY listing, chat_hash")).map((r) => `${r.listing}:${r.chat_hash}`);
  const chats = async () => (await sql.query("SELECT chat_hash FROM chats ORDER BY chat_hash")).map((r) => r.chat_hash);
  return { sql, withdraw, links, chats };
}

test("the seller withdraws a listing: every route says withdrawn, its chats go, its sales stay", async (t) => {
  const { sql, withdraw, links, chats } = await setup();
  t.after(() => sql.close());

  const result = await withdraw(await signWithdraw({ seller: SELLER, listing: A }, WALLET));
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.deepEqual(result.body, { ok: true, listing: A });

  const preview = await handlePreview(sql, A);
  assert.deepEqual([preview.status, preview.body.error], [404, `${A} is withdrawn`]);
  // The paid routes refuse it before anyone is asked to pay.
  const quoted = await quote(A, "pack", null, { sql, records: async () => RECORDS, rate: async () => ({ cents: 100, hbars: 10 }) });
  assert.deepEqual([quoted.status, quoted.body.error], [404, `${A} is withdrawn`]);
  const listed = (await handleListings(sql)).body.listings as Array<{ listing: string }>;
  assert.deepEqual(listed.map((l) => l.listing), [B]);
  // c2 was only A's, so it's deleted; c1 is still linked from B.
  assert.deepEqual(await links(), [`${B}:c1`]);
  assert.deepEqual(await chats(), ["c1"]);
  assert.equal((await sql.query("SELECT count(*)::int AS n FROM sales WHERE listing = $1", [A]))[0]!.n, 1, "the sales history stays");
  // The point of withdrawing a leak: no body, edge or quote of the listing is left anywhere in the store.
  for (const table of ["nodes", "edges", "provenance"]) {
    assert.equal((await sql.query(`SELECT count(*)::int AS n FROM ${table} WHERE seller = $1 AND feature_id = 'f-a'`, [SELLER]))[0]!.n, 0, table);
  }
  assert.equal((await sql.query("SELECT count(*)::int AS n FROM nodes WHERE feature_id = 'f-b'"))[0]!.n, 2, "B is untouched");

  // Withdrawing again does nothing and still answers 200.
  assert.equal((await withdraw(await signWithdraw({ seller: SELLER, listing: A }, WALLET))).status, 200);
  assert.equal(await isWithdrawn(sql, A), true);
  // A name that was never published stays "not published", not "withdrawn".
  const never = `never.${SELLER}`;
  assert.equal((await withdraw(await signWithdraw({ seller: SELLER, listing: never }, WALLET))).status, 200);
  assert.match(String((await handlePreview(sql, never)).body.error), /not published/);
});

test("a connected device of the seller may withdraw; nobody else can, and a stale signature gets 401", async (t) => {
  const { sql, withdraw } = await setup();
  t.after(() => sql.close());

  assert.equal((await withdraw(await signWithdraw({ seller: SELLER, listing: A }, STRANGER))).status, 403, "a stranger's key");
  // Mallory signs with her own key for her own name, but the listing is Kunal's.
  assert.equal((await withdraw(await signWithdraw({ seller: "mallory.buymychat.eth", listing: A }, STRANGER))).status, 400);
  assert.equal((await withdraw(await signWithdraw({ seller: SELLER, listing: A }, WALLET, new Date(Date.now() - 6 * 60_000)))).status, 401);
  const signed = await signWithdraw({ seller: SELLER, listing: A, chat: "c1" }, WALLET);
  assert.equal((await withdraw({ ...signed, chat: "" })).status, 403, "a chat withdraw can't be turned into a listing withdraw");
  assert.equal((await withdraw({ seller: SELLER, listing: A })).status, 400, "unsigned");
  assert.equal((await handlePreview(sql, A)).status, 200, "still on sale after all of that");

  assert.equal((await withdraw(await signWithdraw({ seller: SELLER, listing: A }, DEVICE))).status, 200, "the seller's connected device");
  assert.equal((await handlePreview(sql, A)).status, 404);
});

test("withdrawing a chat removes it from that listing only, and deletes it once no listing links it", async (t) => {
  const { sql, withdraw, links, chats } = await setup();
  t.after(() => sql.close());
  assert.equal((await getChatsDatasheet(sql, A))?.count, 1);
  assert.deepEqual((await getChatsRecords(sql, A)).map((r) => r.id), ["c1"]);

  const result = await withdraw(await signWithdraw({ seller: SELLER, listing: A, chat: "c1" }, WALLET));
  assert.deepEqual([result.status, result.body], [200, { ok: true, listing: A, chat: "c1" }]);
  assert.deepEqual(await links(), [`${B}:c1`, `${A}:c2`]);
  assert.deepEqual(await chats(), ["c1", "c2"], "B still sells c1");
  // Gone from A's Chats download and datasheet, still in B's.
  assert.equal(await getChatsDatasheet(sql, A), null);
  assert.deepEqual(await getChatsRecords(sql, A), []);
  assert.equal((await getChatsDatasheet(sql, B))?.count, 1);

  assert.equal((await withdraw(await signWithdraw({ seller: SELLER, listing: B, chat: "c1" }, WALLET))).status, 200);
  assert.deepEqual(await chats(), ["c2"]);
  assert.equal((await withdraw(await signWithdraw({ seller: SELLER, listing: B, chat: "c1" }, WALLET))).status, 200, "again: nothing to do");
  assert.equal((await handlePreview(sql, A)).status, 200, "the listing itself stays on sale");
});

test("publishing a withdrawn listing again puts it back on sale", async (t) => {
  const { sql, withdraw } = await setup();
  t.after(() => sql.close());
  await withdraw(await signWithdraw({ seller: SELLER, listing: A }, WALLET));
  await publish(sql, A, "f-a");
  assert.equal((await handlePreview(sql, A)).status, 200);
  assert.equal(await isWithdrawn(sql, A), false);
});
