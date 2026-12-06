import test from "node:test";
import assert from "node:assert/strict";
import { decodePaymentRequiredHeader, encodePaymentSignatureHeader } from "@x402/core/http";
import { x402ResourceServer, type FacilitatorClient } from "@x402/core/server";
import type { PaymentPayload } from "@x402/core/types";
import { ExactHederaScheme } from "@x402/hedera/exact/server";
import type { Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { signDownload } from "@buymychat/vault";
import { handleSales } from "../src/free.ts";
import { BROKER_HEADER, brokerAskKey, handlePaid, mirrorAccountAlias, type ListingRecords, type PaidDeps } from "../src/paid.ts";
import type { Sale } from "../src/sales.ts";
import { replaceListing, storeChat, withdrawListing } from "../src/store.ts";
import { chatRecord, testSql } from "./helpers.ts";

// Download again (BMC-76): a purchase belongs to the buyer's wallet, and every connected device of that wallet can
// download a Pack again, free, at its current version.

// Throwaway test keys (Hardhat accounts 0 to 3). Never fund them.
const WALLET = privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
const LAPTOP = privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d");
const BROWSER = privateKeyToAccount("0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a");
const STRANGER = privateKeyToAccount("0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6");
const STRANGER_WALLET = "0x00000000000000000000000000000000000000aa";

const at = "2026-12-05T10:00:00.000Z";
const LISTING = "x402.kunal.buymychat.eth";
const RECORDS: ListingRecords = { askPrice: "0.01", price: null, packPrice: "0.25", chatsPrice: null, payTo: "0.0.11712677", synthetic: "false" };
// Pockets: 0.0.5005 is the laptop's, 0.0.6006 the browser's, 0.0.7007 a plain x402 agent's (no alias).
const ALIASES: Record<string, Address> = { "0.0.5005": LAPTOP.address, "0.0.6006": BROWSER.address };

async function setup() {
  const sql = await testSql();
  await publish(sql, "PAID BODY v1");
  const device = (address: Address, owner: string, revoked = false) =>
    sql.query("INSERT INTO devices (device, owner, expires_at, signature, registered_at, revoked_at) VALUES ($1, $2, now() + interval '30 days', '0x', now(), $3)", [
      address.toLowerCase(),
      owner.toLowerCase(),
      revoked ? new Date() : null,
    ]);
  await device(LAPTOP.address, WALLET.address);
  await device(BROWSER.address, WALLET.address);
  await device(STRANGER.address, STRANGER_WALLET);
  return sql;
}

function publish(sql: Awaited<ReturnType<typeof testSql>>, body: string) {
  return replaceListing(sql, {
    seller: "kunal.buymychat.eth",
    label: "f-x402",
    project: "buymychat.kunal.buymychat.eth",
    listing: LISTING,
    synthetic: false,
    contentHash: "0xabc",
    nodes: [{ id: "f-x402", type: "listing", title: "x402 on Hedera", body, data: {}, createdAt: at }],
    edges: [],
    provenance: [],
  });
}

/** Blocky402 that settles every payment as paid by `payer`, and counts what it was asked. */
function facilitator(payer: () => string) {
  const calls: string[] = [];
  let tx = 0;
  const client: FacilitatorClient = {
    getSupported: async () => ({ kinds: [{ x402Version: 2, scheme: "exact", network: "hedera:testnet", extra: { feePayer: "0.0.7162784" } }], extensions: [], signers: {} }),
    verify: async () => (calls.push("verify"), { isValid: true, payer: payer() }),
    settle: async () => (calls.push("settle"), { success: true, transaction: `0.0.7162784@1796457000.${String(++tx).padStart(9, "0")}`, network: "hedera:testnet", payer: payer() }),
  };
  return { calls, seller: new x402ResourceServer(client).register("hedera:testnet", new ExactHederaScheme()) };
}

function deps(sql: PaidDeps["sql"], seller: PaidDeps["seller"], accountAlias: PaidDeps["accountAlias"] = async (account) => ALIASES[account] ?? null): PaidDeps {
  const openAi = { apiKey: "k", maxRetries: 0, fetchFn: (async () => new Response(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: '{"answer":"HBAR [node:f-x402]"}' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }))) as typeof fetch };
  return { sql, seller, records: async () => RECORDS, rate: async () => ({ cents: 100, hbars: 10 }), openAi, accountAlias, brokerKey: BROKER_KEY };
}

// Asks are sold only to the broker (BMC-92), so the Asks here come with its key.
const BROKER_KEY = brokerAskKey({ BROKER_PRIVATE_KEY: "0x01" })!;

const url = (product: string) => `https://buymychat.vercel.app/api/l/${LISTING}/${product}`;
const packRequest = (headers: Record<string, string> = {}) => new Request(url("pack"), { headers });

let signed = 0;
/** Gets the 402, then pays it: the paid request a buyer's client sends. */
async function buy(product: "pack" | "ask" | "chats", d: PaidDeps): Promise<Response> {
  const init = product === "ask" ? { method: "POST", headers: { "Content-Type": "application/json", [BROKER_HEADER]: BROKER_KEY }, body: JSON.stringify({ question: "Why HBAR?" }) } : {};
  const offered = decodePaymentRequiredHeader((await handlePaid(new Request(url(product), init), LISTING, product, d)).headers.get("PAYMENT-REQUIRED")!);
  const payload: PaymentPayload = { x402Version: 2, resource: { url: "", description: "", mimeType: "" }, accepted: offered.accepts[0]!, payload: { transaction: `signed-${++signed}` } };
  const paid = new Request(url(product), { ...init, headers: { ...(init.headers ?? {}), "PAYMENT-SIGNATURE": encodePaymentSignatureHeader(payload) } });
  return handlePaid(paid, LISTING, product, d);
}

const wallets = async (sql: PaidDeps["sql"]) => (await sql.query("SELECT buyer_wallet FROM sales ORDER BY id")).map((r) => r.buyer_wallet);

test("a settled sale stores the wallet behind the paying pocket, Asks too; a plain x402 buyer gets none", async (t) => {
  const sql = await setup();
  t.after(() => sql.close());
  let payer = "0.0.5005";
  const { seller } = facilitator(() => payer);

  assert.equal((await buy("pack", deps(sql, seller))).status, 200);
  assert.equal((await buy("ask", deps(sql, seller))).status, 200);
  payer = "0.0.7007";
  assert.equal((await buy("pack", deps(sql, seller))).status, 200);
  // The mirror node is down: no wallet, and the buyer still gets what they paid for.
  payer = "0.0.6006";
  assert.equal((await buy("pack", deps(sql, seller, () => Promise.reject(new Error("mirror down"))))).status, 200);
  // A device whose 30-day approval lapsed still pays from its pocket, and the purchase is still the wallet's.
  await sql.query("UPDATE devices SET expires_at = now() - interval '1 day' WHERE device = $1", [BROWSER.address.toLowerCase()]);
  assert.equal((await buy("pack", deps(sql, seller))).status, 200);
  const wallet = WALLET.address.toLowerCase();
  assert.deepEqual(await wallets(sql), [wallet, wallet, null, null, wallet]);
});

test("the mirror node's evm_address is the pocket's device; a missing account throws, so the sale stores no wallet", async () => {
  const mirror = (async (input: string) => {
    const account = String(input).split("/").at(-1);
    if (account === "0.0.5005") return Response.json({ account, evm_address: LAPTOP.address.toLowerCase() });
    if (account === "0.0.7007") return Response.json({ account, evm_address: "0x0000000000000000000000000000000000001b5f" });
    return Response.json({ _status: { messages: [{ message: "Not found" }] } }, { status: 404 });
  }) as typeof fetch;
  const alias = mirrorAccountAlias(mirror);
  assert.equal(await alias("0.0.5005"), LAPTOP.address);
  assert.equal((await alias("0.0.7007"))?.toLowerCase(), "0x0000000000000000000000000000000000001b5f", "a plain account's long-zero address, which no device has");
  await assert.rejects(alias("0.0.9999"), /404/);
});

test("GET /api/sales?buyer= lists a wallet's purchases from all its devices", async (t) => {
  const sql = await setup();
  t.after(() => sql.close());
  let payer = "0.0.5005";
  const { seller } = facilitator(() => payer);
  await buy("pack", deps(sql, seller));
  payer = "0.0.6006";
  await buy("ask", deps(sql, seller));
  payer = "0.0.7007";
  await buy("ask", deps(sql, seller));

  const listed = await handleSales(sql, { buyer: WALLET.address }); // checksummed in, lowercase stored
  assert.equal(listed.status, 200, JSON.stringify(listed.body));
  const { sales } = listed.body as { sales: Sale[] };
  assert.deepEqual(sales.map((s) => [s.kind, s.payerAccount]), [["ask", "0.0.6006"], ["pack", "0.0.5005"]]);
  assert.equal(((await handleSales(sql, { buyer: STRANGER_WALLET })).body as { sales: Sale[] }).sales.length, 0);
  assert.equal((await handleSales(sql, { buyer: "kunal.buymychat.eth" })).status, 400);
});

test("any connected device of the buying wallet downloads the Pack again, free, at its current version", async (t) => {
  const sql = await setup();
  t.after(() => sql.close());
  const { calls, seller } = facilitator(() => "0.0.5005");
  const d = deps(sql, seller);
  assert.equal((await buy("pack", d)).status, 200); // bought on the laptop
  await publish(sql, "PAID BODY v2"); // the seller publishes a new version
  calls.length = 0;

  const again = await handlePaid(packRequest(await signDownload(LISTING, "pack", BROWSER)), LISTING, "pack", d);
  const pack = await again.json();
  assert.equal(again.status, 200, JSON.stringify(pack));
  assert.equal(pack.body, "PAID BODY v2");
  assert.deepEqual(calls, [], "no payment was asked for");
  assert.equal(again.headers.get("PAYMENT-RESPONSE"), null);
  // Upper case in the path, as the route receives it, still matches the lowercase signed name.
  assert.equal((await handlePaid(packRequest(await signDownload(LISTING, "pack", LAPTOP)), LISTING.toUpperCase(), "pack", d)).status, 200);
  assert.equal((await sql.query("SELECT count(*)::int AS n FROM sales"))[0]!.n, 1, "a free download records no sale");
});

test("other wallets, disconnected devices, old or mismatched signatures and Asks get the normal 402", async (t) => {
  const sql = await setup();
  t.after(() => sql.close());
  const { seller } = facilitator(() => "0.0.5005");
  const d = deps(sql, seller);
  assert.equal((await buy("pack", d)).status, 200);
  assert.equal((await buy("ask", d)).status, 200);
  const status = async (headers: Record<string, string>, product: "pack" | "ask" = "pack") => {
    const init = product === "ask" ? { method: "POST", headers: { ...headers, "Content-Type": "application/json", [BROKER_HEADER]: BROKER_KEY }, body: JSON.stringify({ question: "Why HBAR?" }) } : { headers };
    return (await handlePaid(new Request(url(product), init), LISTING, product, d)).status;
  };

  assert.equal(await status(await signDownload(LISTING, "pack", STRANGER)), 402, "a device of another wallet");
  assert.equal(await status(await signDownload(LISTING, "pack", WALLET)), 402, "the wallet itself is not a device");
  assert.equal(await status(await signDownload(LISTING, "pack", LAPTOP, new Date(Date.now() - 6 * 60_000))), 402, "older than 5 minutes");
  assert.equal(await status(await signDownload(LISTING, "pack", LAPTOP, new Date(Date.now() + 2 * 60_000))), 402, "from the future");
  assert.equal(await status(await signDownload("other.kunal.buymychat.eth", "pack", LAPTOP)), 402, "signed for another listing");
  assert.equal(await status(await signDownload(LISTING, "chats", LAPTOP)), 402, "signed for another product");
  assert.equal(await status({ "BUYMYCHAT-SIGNED-AT": "1", "BUYMYCHAT-SIGNATURE": "0xdead" }), 402, "garbage");
  assert.equal(await status(await signDownload(LISTING, "pack", LAPTOP), "ask"), 402, "Asks are never served again");

  await sql.query("UPDATE devices SET revoked_at = now() WHERE device = $1", [BROWSER.address.toLowerCase()]);
  assert.equal(await status(await signDownload(LISTING, "pack", BROWSER)), 402, "a disconnected device");
  assert.equal(await status(await signDownload(LISTING, "pack", LAPTOP)), 200, "the wallet's other device still works");
});

test("a wallet that bought only an Ask, or nothing, pays for the Pack", async (t) => {
  const sql = await setup();
  t.after(() => sql.close());
  const { seller } = facilitator(() => "0.0.5005");
  const d = deps(sql, seller);
  assert.equal((await handlePaid(packRequest(await signDownload(LISTING, "pack", LAPTOP)), LISTING, "pack", d)).status, 402);
  assert.equal((await buy("ask", d)).status, 200);
  assert.equal((await handlePaid(packRequest(await signDownload(LISTING, "pack", LAPTOP)), LISTING, "pack", d)).status, 402);
});

test("withdrawn content is gone, for earlier buyers too", async (t) => {
  const sql = await setup();
  t.after(() => sql.close());
  const { seller } = facilitator(() => "0.0.5005");
  const d = deps(sql, seller);
  assert.equal((await buy("pack", d)).status, 200);
  await withdrawListing(sql, "kunal.buymychat.eth", LISTING); // BMC-80: its rows go, its sales stay
  const gone = await handlePaid(packRequest(await signDownload(LISTING, "pack", LAPTOP)), LISTING, "pack", d);
  assert.equal(gone.status, 404);
  assert.match((await gone.json()).error, /withdrawn/);
});

test("Chats bought once download again too, as Chats and not as a Pack", async (t) => {
  const sql = await setup();
  t.after(() => sql.close());
  const chat = "aaaa0000aaaa0000";
  await replaceListing(sql, {
    seller: "kunal.buymychat.eth",
    label: "f-x402",
    project: "buymychat.kunal.buymychat.eth",
    listing: LISTING,
    synthetic: false,
    contentHash: "0xabc",
    nodes: [{ id: "f-x402", type: "listing", title: "x402 on Hedera", body: "PAID BODY", data: {}, createdAt: at }],
    edges: [],
    provenance: [{ nodeId: "f-x402", chatHash: chat, messageId: "m1", quote: "q" }],
  });
  const stats = { source: "claude-code", turns: 2, toolCalls: 0, inputTokens: 5, outputTokens: 3, redactions: 1, bytes: 10 };
  await storeChat(sql, { seller: "kunal.buymychat.eth", listing: LISTING, chatHash: chat, records: [chatRecord(chat) as never], sha256: "s", stats, synthetic: false });
  const { calls, seller } = facilitator(() => "0.0.5005");
  const d = { ...deps(sql, seller), records: async () => ({ ...RECORDS, chatsPrice: "2.50" }) };
  assert.equal((await buy("chats", d)).status, 200); // bought on the laptop
  calls.length = 0;

  const again = await handlePaid(new Request(url("chats"), { headers: await signDownload(LISTING, "chats", BROWSER) }), LISTING, "chats", d);
  const body = await again.json();
  assert.equal(again.status, 200, JSON.stringify(body));
  assert.deepEqual(body.records.map((r: { id: string }) => r.id), [chat]);
  assert.equal("nodes" in body, false, "Chats, not the Pack");
  assert.deepEqual(calls, [], "no payment was asked for");
});
