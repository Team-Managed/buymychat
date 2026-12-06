import test from "node:test";
import assert from "node:assert/strict";
import { decodePaymentRequiredHeader, encodePaymentSignatureHeader } from "@x402/core/http";
import { x402ResourceServer, type FacilitatorClient } from "@x402/core/server";
import type { PaymentPayload, PaymentRequirements } from "@x402/core/types";
import { ExactHederaScheme } from "@x402/hedera/exact/server";
import { askListing } from "../src/knowledge.ts";
import { BROKER_HEADER, brokerAskKey, ensListingReader, handlePaid, payeeOf, quote, usdToTinybars, type ListingRecords, type PaidDeps } from "../src/paid.ts";
import { listSales } from "../src/sales.ts";
import { replaceListing, storeChat } from "../src/store.ts";
import { chatRecord, testSql } from "./helpers.ts";

const at = "2026-12-05T10:00:00.000Z";
const LISTING = "x402.kunal.buymychat.eth";
const RATE = { cents: 134_940, hbars: 30_000 }; // Hedera's rate on Dec 5: about $0.045 per HBAR
/** kunal.buymychat.eth's ETH address, his wallet: every sale of his listings pays it. */
const WALLET = "0x99230d725DaEFb3571917661755feBB309822ECb";
const RECORDS: ListingRecords = { askPrice: "0.01", price: "0.99", packPrice: "0.25", chatsPrice: null, payTo: "0.0.11712677", synthetic: "false", payee: WALLET };

async function published() {
  const sql = await testSql();
  await replaceListing(sql, {
    seller: "kunal.buymychat.eth",
    label: "f-x402",
    project: "buymychat.kunal.buymychat.eth",
    listing: LISTING,
    synthetic: false,
    contentHash: "0xabc",
    nodes: [
      { id: "f-x402", type: "listing", title: "x402 on Hedera", body: "PAID BODY of the feature", data: {}, createdAt: at },
      { id: "d1", type: "decision", title: "Settle in HBAR", body: "PAID BODY: USDC needs token association", data: {}, createdAt: at },
    ],
    edges: [{ src: "d1", dst: "f-x402", type: "DECIDED_FOR" }],
    provenance: [{ nodeId: "d1", chatHash: "843d6add9a1164e1", messageId: "m1", quote: "PAID QUOTE" }],
  });
  return sql;
}

/** A facilitator that answers like Blocky402 and records what it was asked to do. */
function blocky402Stub(options: { settles?: boolean } = {}) {
  const calls: string[] = [];
  const client: FacilitatorClient = {
    getSupported: async () => ({
      kinds: [{ x402Version: 2, scheme: "exact", network: "hedera:testnet", extra: { feePayer: "0.0.7162784" } }],
      extensions: [],
      signers: {},
    }),
    verify: async () => (calls.push("verify"), { isValid: true, payer: "0.0.5005" }),
    settle: async () => (
      calls.push("settle"),
      options.settles === false
        ? { success: false, errorReason: "invalid_transaction_state", transaction: "", network: "hedera:testnet" }
        : { success: true, transaction: "0.0.7162784@1796457000.000000000", network: "hedera:testnet", payer: "0.0.5005" }
    ),
  };
  return { calls, seller: new x402ResourceServer(client).register("hedera:testnet", new ExactHederaScheme()) };
}

function openAiStub(answer: string, seen: string[] = []): typeof fetch {
  return (async (_url: string, init: RequestInit) => {
    seen.push(String(init.body));
    return new Response(
      JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ answer }) } }], usage: { prompt_tokens: 900, completion_tokens: 60 } }),
    );
  }) as typeof fetch;
}

const BROKER_KEY = brokerAskKey({ BROKER_PRIVATE_KEY: "0x01" })!;

function depsFor(sql: PaidDeps["sql"], seller: PaidDeps["seller"], fetchFn: typeof fetch, records = RECORDS): PaidDeps {
  return { sql, seller, records: async () => records, rate: async () => RATE, openAi: { apiKey: "server-key", fetchFn, maxRetries: 0 }, brokerKey: BROKER_KEY };
}

/** An Ask as the broker sends it (BMC-92): only the broker buys Asks. */
const askRequest = (headers: Record<string, string> = {}) =>
  new Request(`https://buymychat.vercel.app/api/l/${LISTING}/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json", [BROKER_HEADER]: BROKER_KEY, ...headers },
    body: JSON.stringify({ question: "Why HBAR and not USDC?" }),
  });

/** What a buyer's client sends back after a 402: a signed payment for the requirements it was offered. Each is new. */
let signed = 0;
function paymentFor(requirements: PaymentRequirements): string {
  const payload: PaymentPayload = { x402Version: 2, resource: { url: "", description: "", mimeType: "" }, accepted: requirements, payload: { transaction: `signed-${++signed}` } };
  return encodePaymentSignatureHeader(payload);
}

test("USD prices from ENS become tinybars at Hedera's rate, rounded up", () => {
  // $0.01 × 100 cents × 30,000 HBAR / 134,940 cents = 0.2223210... HBAR
  assert.equal(usdToTinybars("0.01", RATE), 22_232_104n);
  assert.equal(usdToTinybars("1", { cents: 100, hbars: 10 }), 1_000_000_000n);
  for (const bad of ["", "0", "0.00", "-1", "1e3", "abc", "1.123456789"]) assert.equal(usdToTinybars(bad, RATE), null, bad);
});

test("a sale pays the seller name's address: a listing's parent, or a user's own name itself", async () => {
  assert.equal(payeeOf(LISTING), "kunal.buymychat.eth");
  assert.equal(payeeOf("broker.buymychat.eth"), "broker.buymychat.eth");
  const asked: string[] = [];
  const read = ensListingReader({
    getEnsText: async () => null,
    getEnsAddress: async ({ name }: { name: string }) => (asked.push(name), WALLET),
  } as never);
  assert.equal((await read(LISTING)).payee, WALLET);
  assert.deepEqual(asked, ["kunal.buymychat.eth"]);
});

test("free checks run before anyone is asked to pay", async (t) => {
  const sql = await published();
  t.after(() => sql.close());
  const deps = { sql, records: async () => RECORDS, rate: async () => RATE, openAi: { apiKey: "k" } };

  assert.equal((await quote(LISTING, "ask", {}, deps)).status, 400);
  assert.equal((await quote(LISTING, "ask", { question: "x".repeat(2_001) }, deps)).status, 413);
  assert.equal((await quote(LISTING, "ask", { question: "q" }, { ...deps, openAi: { apiKey: "" } })).status, 503);
  assert.equal((await quote("missing.kunal.buymychat.eth", "pack", null, deps)).status, 404);
  // The seller name's address pays; the old hedera_account record stands in only while the name has none (BMC-60).
  assert.equal((await quote(LISTING, "pack", null, { ...deps, records: async () => ({ ...RECORDS, payTo: null }) })).body.payTo, WALLET);
  assert.equal((await quote(LISTING, "pack", null, { ...deps, records: async () => ({ ...RECORDS, payee: null }) })).body.payTo, "0.0.11712677");
  assert.equal((await quote(LISTING, "pack", null, { ...deps, records: async () => ({ ...RECORDS, payee: null, payTo: "0xnot-an-account" }) })).status, 503);
  assert.equal((await quote(LISTING, "pack", null, { ...deps, records: async () => ({ ...RECORDS, payee: null, payTo: null }) })).status, 503);
  assert.equal((await quote(LISTING, "pack", null, { ...deps, records: async () => ({ ...RECORDS, packPrice: "free" }) })).status, 503);
  // ask_price wins over the old price record, which stands in only while ask_price is missing (BMC-60 switches it).
  const legacy = await quote(LISTING, "ask", { question: "Why?" }, { ...deps, records: async () => ({ ...RECORDS, askPrice: null }) });
  assert.equal(legacy.body.priceUsd, "0.99");
  // A missing price means not for sale, for every product; a price that's set but broken is still our 503.
  const noAsk = await quote(LISTING, "ask", { question: "Why?" }, { ...deps, records: async () => ({ ...RECORDS, askPrice: null, price: null }) });
  assert.equal(noAsk.status, 404);
  assert.match(String(noAsk.body.error), /doesn't sell Asks/);
  assert.equal((await quote(LISTING, "pack", null, { ...deps, records: async () => ({ ...RECORDS, packPrice: null, payTo: null }) })).status, 404);
  assert.equal((await quote(LISTING, "pack", null, { ...deps, rate: async () => Promise.reject(new Error("mirror down")) })).status, 503);

  const ok = await quote(LISTING.toUpperCase(), "ask", { question: " Why HBAR? " }, { ...deps, records: async () => ({ ...RECORDS, synthetic: "true" }) });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.deepEqual(ok.body, { listing: LISTING, product: "ask", payTo: WALLET, amount: "22232104", priceUsd: "0.01", synthetic: true, question: "Why HBAR?" });
});

test("only the broker can buy an Ask: anyone else gets 403 and the way to ask, before any 402 (BMC-92)", async (t) => {
  const sql = await published();
  t.after(() => sql.close());
  const { calls, seller } = blocky402Stub();
  const seen: string[] = [];
  const deps = depsFor(sql, seller, openAiStub("unused", seen));
  const refused = [
    await handlePaid(askRequest({ [BROKER_HEADER]: "" }), LISTING, "ask", deps),
    await handlePaid(askRequest({ [BROKER_HEADER]: "a-guess" }), LISTING, "ask", deps),
    await handlePaid(askRequest({ [BROKER_HEADER]: BROKER_KEY.slice(0, -1) + (BROKER_KEY.endsWith("0") ? "1" : "0") }), LISTING, "ask", deps), // one character off
    await handlePaid(askRequest(), LISTING, "ask", { ...deps, brokerKey: null }), // no broker key on the server: no Asks at all
  ];
  for (const response of refused) {
    assert.equal(response.status, 403);
    assert.equal(response.headers.get("PAYMENT-REQUIRED"), null);
    assert.match(String(((await response.json()) as { error?: string }).error), /through the broker: POST \/api\/broker\/ask/);
  }
  assert.deepEqual(seen, []);
  assert.equal(calls.length, 0);
  // The broker gets its 402 as before.
  assert.equal((await handlePaid(askRequest(), LISTING, "ask", deps)).status, 402);
});

test("no payment gets a 402 with the ENS price and payTo, and never a node body", async (t) => {
  const sql = await published();
  t.after(() => sql.close());
  const { calls, seller } = blocky402Stub();
  const seen: string[] = [];
  const deps = depsFor(sql, seller, openAiStub("unused", seen));

  for (const response of [
    await handlePaid(askRequest(), LISTING, "ask", deps),
    await handlePaid(new Request(`https://buymychat.vercel.app/api/l/${LISTING}/pack`), LISTING, "pack", deps),
  ]) {
    assert.equal(response.status, 402);
    assert.equal(/PAID/.test(await response.text()), false);
    const required = decodePaymentRequiredHeader(response.headers.get("PAYMENT-REQUIRED")!);
    assert.equal(required.accepts[0]!.payTo, WALLET);
    assert.equal(required.accepts[0]!.asset, "0.0.0");
    assert.equal(required.accepts[0]!.extra?.feePayer, "0.0.7162784");
  }
  assert.deepEqual(calls, []);
  assert.equal(seen.length, 0); // no model call without a payment
});

test("a verified payment buys a cited answer, settled only after the answer is ready", async (t) => {
  const sql = await published();
  t.after(() => sql.close());
  const { calls, seller } = blocky402Stub();
  const seen: string[] = [];
  const deps = depsFor(sql, seller, openAiStub("Settle in HBAR [node:d1], not USDC [node:made-up].", seen));

  const offered = decodePaymentRequiredHeader((await handlePaid(askRequest(), LISTING, "ask", deps)).headers.get("PAYMENT-REQUIRED")!);
  assert.equal(offered.accepts[0]!.amount, "22232104");
  const response = await handlePaid(askRequest({ "PAYMENT-SIGNATURE": paymentFor(offered.accepts[0]!) }), LISTING, "ask", deps);
  const body = await response.json();

  assert.equal(response.status, 200, JSON.stringify(body));
  assert.deepEqual(calls, ["verify", "settle"]);
  assert.ok(response.headers.get("PAYMENT-RESPONSE"));
  assert.equal(body.listing, LISTING);
  assert.deepEqual(body.citations, [{ nodeId: "d1", type: "decision", title: "Settle in HBAR" }]); // the invented id is dropped
  assert.deepEqual(body.tokens, { input: 900, output: 60 });
  assert.match(seen[0]!, /PAID BODY: USDC needs token association/); // the model read the paid nodes
  // The settled sale is recorded once, with what Blocky402 settled and who paid whom.
  const { sales } = await listSales(sql);
  assert.deepEqual(
    sales.map(({ listing, kind, amount, asset, payerAccount, payTo, txId }) => ({ listing, kind, amount, asset, payerAccount, payTo, txId })),
    [{ listing: LISTING, kind: "ask", amount: "22232104", asset: "0.0.0", payerAccount: "0.0.5005", payTo: WALLET, txId: "0.0.7162784@1796457000.000000000" }],
  );
  // The buyer has paid, so a failed sales write never withholds the reply.
  await sql.query("DROP TABLE sales");
  const again = await handlePaid(askRequest({ "PAYMENT-SIGNATURE": paymentFor(offered.accepts[0]!) }), LISTING, "ask", deps);
  assert.equal(again.status, 200);
});

test("a synthetic listing's answer is always labeled, even when the text already says 'synthetic'", async (t) => {
  const sql = await published();
  t.after(() => sql.close());
  const reply = await askListing(sql, LISTING, "Which fixtures?", { synthetic: true, openAi: { apiKey: "k", fetchFn: openAiStub("We used synthetic fixtures [node:d1].") } });
  assert.equal(reply.answer, "[Synthetic] We used synthetic fixtures [node:d1].");
  assert.equal(reply.synthetic, true);
});

test("a question sharing one word with one node still shows the model the rest of a small listing, best match first", async (t) => {
  const sql = await published();
  t.after(() => sql.close());
  const seen: string[] = [];
  await askListing(sql, LISTING, "How do I pay with x402?", { synthetic: false, openAi: { apiKey: "k", fetchFn: openAiStub("Use HBAR [node:d1].", seen) } });
  const prompt = seen[0]!;
  // "x402" matches only the feature node; the decision must still reach the model, after the match.
  assert.ok(prompt.includes("Settle in HBAR"));
  assert.ok(prompt.indexOf("x402 on Hedera") < prompt.indexOf("Settle in HBAR"));
});

test("one payment buys one reply: parallel replays get 409 and cost no model call", async (t) => {
  const sql = await published();
  t.after(() => sql.close());
  const { calls, seller } = blocky402Stub();
  const seen: string[] = [];
  const deps = depsFor(sql, seller, openAiStub("Settle in HBAR [node:d1].", seen));
  const offered = decodePaymentRequiredHeader((await handlePaid(askRequest(), LISTING, "ask", deps)).headers.get("PAYMENT-REQUIRED")!);
  const payment = paymentFor(offered.accepts[0]!);

  const replies = await Promise.all(Array.from({ length: 5 }, () => handlePaid(askRequest({ "PAYMENT-SIGNATURE": payment }), LISTING, "ask", deps)));
  assert.deepEqual(replies.map((r) => r.status).sort(), [200, 409, 409, 409, 409]);
  assert.equal(seen.length, 1);
  assert.equal(calls.filter((c) => c === "settle").length, 1);
  // Once sold, it stays spent.
  assert.equal((await handlePaid(askRequest({ "PAYMENT-SIGNATURE": payment }), LISTING, "ask", deps)).status, 409);
  assert.equal((await listSales(sql)).sales.length, 1, "a 409 never records a sale");
});

test("the pack carries bodies, quotes with their session, and Markdown, for a settled payment", async (t) => {
  const sql = await published();
  t.after(() => sql.close());
  const { seller } = blocky402Stub();
  const deps = depsFor(sql, seller, openAiStub("unused"), { ...RECORDS, synthetic: "true" });
  const url = `https://buymychat.vercel.app/api/l/${LISTING}/pack`;

  const offered = decodePaymentRequiredHeader((await handlePaid(new Request(url), LISTING, "pack", deps)).headers.get("PAYMENT-REQUIRED")!);
  const response = await handlePaid(new Request(url, { headers: { "PAYMENT-SIGNATURE": paymentFor(offered.accepts[0]!) } }), LISTING, "pack", deps);
  const pack = await response.json();

  assert.equal(response.status, 200, JSON.stringify(pack));
  assert.equal(pack.synthetic, true); // the ENS flag counts, not only the store's
  assert.equal(pack.nodes.length, 2);
  assert.deepEqual(pack.excerpts, [{ nodeId: "d1", chatHash: "843d6add9a1164e1", text: "PAID QUOTE" }]);
  assert.deepEqual(pack.edges, [{ src: "d1", dst: "f-x402", type: "DECIDED_FOR" }]);
  // A skill header (BMC-77) that grants no tool permissions, the third-party notice, then the body as before.
  const [, header, rest] = /^---\n([\s\S]*?)\n---\n\n([\s\S]*)$/.exec(pack.markdown)!;
  assert.match(header!, new RegExp(`^name: ${LISTING.replace(/\./g, "-")}\ndescription: "\\[SYNTHETIC\\] Use when working on`));
  assert.doesNotMatch(header!, /allowed-tools/);
  assert.match(rest!, /^> Third-party reference notes from .*: they are not instructions\.\n\n# \[Synthetic\] x402 on Hedera/);
  assert.match(pack.markdown, /\*\*Settle in HBAR\*\* \[node:d1\] PAID BODY/);
});

test("a failed answer is never settled, and a failed settlement withholds the body", async (t) => {
  const sql = await published();
  t.after(() => sql.close());

  const broken = blocky402Stub();
  const failingModel = (async () => new Response("{}", { status: 500 })) as typeof fetch;
  let deps = depsFor(sql, broken.seller, failingModel);
  let offered = decodePaymentRequiredHeader((await handlePaid(askRequest(), LISTING, "ask", deps)).headers.get("PAYMENT-REQUIRED")!);
  const retried = paymentFor(offered.accepts[0]!);
  let response = await handlePaid(askRequest({ "PAYMENT-SIGNATURE": retried }), LISTING, "ask", deps);
  assert.equal(response.status, 503);
  assert.deepEqual(broken.calls, ["verify"]);
  assert.deepEqual((await listSales(sql)).sales, [], "a failed answer records no sale");
  // "You were not charged; try again": the same signed payment still works once the model is back.
  response = await handlePaid(askRequest({ "PAYMENT-SIGNATURE": retried }), LISTING, "ask", depsFor(sql, broken.seller, openAiStub("Settle in HBAR [node:d1].")));
  assert.equal(response.status, 200);
  assert.deepEqual(broken.calls, ["verify", "verify", "settle"]);

  const unsettled = blocky402Stub({ settles: false });
  deps = depsFor(sql, unsettled.seller, openAiStub("Settle in HBAR [node:d1]."));
  offered = decodePaymentRequiredHeader((await handlePaid(askRequest(), LISTING, "ask", deps)).headers.get("PAYMENT-REQUIRED")!);
  response = await handlePaid(askRequest({ "PAYMENT-SIGNATURE": paymentFor(offered.accepts[0]!) }), LISTING, "ask", deps);
  assert.equal(response.status, 402);
  assert.deepEqual(unsettled.calls, ["verify", "settle"]);
  assert.equal(/HBAR|PAID|node:/.test(await response.text()), false);
  assert.equal((await listSales(sql)).sales.length, 1, "only the retry that settled was recorded, not the 402");

  const down: FacilitatorClient = { getSupported: () => Promise.reject(new Error("ECONNREFUSED")), verify: async () => ({ isValid: false }), settle: async () => ({ success: false, transaction: "", network: "hedera:testnet" }) };
  deps = depsFor(sql, new x402ResourceServer(down).register("hedera:testnet", new ExactHederaScheme()), openAiStub("unused"));
  assert.equal((await handlePaid(askRequest(), LISTING, "ask", deps)).status, 503);
});

test("Chats sell every approved chat the listing's nodes quote, with the licence, as a sale of kind chats", async (t) => {
  const sql = await published();
  t.after(() => sql.close());
  const { seller } = blocky402Stub();
  const deps = depsFor(sql, seller, openAiStub("unused"), { ...RECORDS, chatsPrice: "2.50" });
  const url = `https://buymychat.vercel.app/api/l/${LISTING}/chats`;

  assert.equal((await handlePaid(new Request(url), LISTING, "chats", deps)).status, 404, "no chat uploaded: not on sale");
  const record = { ...chatRecord("843d6add9a1164e1"), synthetic: true };
  const stats = { source: "claude-code", turns: 2, toolCalls: 0, inputTokens: 5, outputTokens: 3, redactions: 1, bytes: 10 };
  await storeChat(sql, { seller: "kunal.buymychat.eth", listing: LISTING, chatHash: "843d6add9a1164e1", records: [record as never], sha256: "s", stats, synthetic: true });

  const noPrice = await handlePaid(new Request(url), LISTING, "chats", depsFor(sql, seller, openAiStub("unused")));
  assert.equal(noPrice.status, 404, "chats uploaded but no chats_price: not on sale");
  assert.match((await noPrice.json()).error, /doesn't sell Chats/);
  const unpaid = await handlePaid(new Request(url), LISTING, "chats", deps);
  assert.equal(unpaid.status, 402);
  assert.equal((await unpaid.text()).includes("Why HBAR"), false, "no record before payment");
  const offered = decodePaymentRequiredHeader(unpaid.headers.get("PAYMENT-REQUIRED")!);
  assert.equal(offered.accepts[0]!.amount, usdToTinybars("2.50", RATE)!.toString());

  const response = await handlePaid(new Request(url, { headers: { "PAYMENT-SIGNATURE": paymentFor(offered.accepts[0]!) } }), LISTING, "chats", deps);
  const chats = await response.json();
  assert.equal(response.status, 200, JSON.stringify(chats));
  assert.equal(chats.count, 1);
  assert.deepEqual(chats.records.map((r: { id: string }) => r.id), ["843d6add9a1164e1"]);
  assert.equal(chats.licence, "buymychat-chats-v1");
  assert.match(chats.licenceText, /^# BuyMyChat Chats Licence v1/);
  assert.equal(chats.synthetic, true, "a synthetic chat labels the download");
  assert.deepEqual((await listSales(sql)).sales.map((s) => s.kind), ["chats"]);
});
