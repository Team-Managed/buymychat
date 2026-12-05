import test from "node:test";
import assert from "node:assert/strict";
import { decodePaymentRequiredHeader, decodePaymentSignatureHeader, encodePaymentSignatureHeader } from "@x402/core/http";
import { x402ResourceServer, type FacilitatorClient } from "@x402/core/server";
import type { PaymentPayload, PaymentRequirements } from "@x402/core/types";
import { ExactHederaScheme } from "@x402/hedera/exact/server";
import { generatePrivateKey } from "viem/accounts";
import { BROKER_ENS, brokerPayer, handleBrokerAsk, type BrokerDeps } from "../src/broker.ts";
import { handlePaid, type ListingRecords } from "../src/paid.ts";
import { rankListings, replaceFeature } from "../src/store.ts";
import { testSql } from "./helpers.ts";

const at = "2026-12-05T10:00:00.000Z";
const ORIGIN = "https://buymychat.vercel.app";
const RATE = { cents: 134_940, hbars: 30_000 }; // about $0.045 per HBAR
const BROKER_ACCOUNT = "0.0.900";
const listing = (label: string) => `${label}.kunal.buymychat.eth`;
const RECORDS: Record<string, ListingRecords> = {
  [BROKER_ENS]: { price: "0.05", packPrice: null, payTo: BROKER_ACCOUNT, synthetic: "false", parent: null },
  [listing("hbar")]: { price: "0.01", packPrice: null, payTo: "0.0.101", synthetic: "false", parent: null },
  [listing("fees")]: { price: "0.01", packPrice: null, payTo: "0.0.102", synthetic: "true", parent: null },
  [listing("costly")]: { price: "0.04", packPrice: null, payTo: "0.0.103", synthetic: "false", parent: null },
};

async function published() {
  const sql = await testSql();
  const feature = (label: string, nodes: Array<[id: string, title: string, body: string]>) =>
    replaceFeature(sql, {
      owner: "kunal.buymychat.eth",
      featureId: nodes[0]![0],
      project: "buymychat.kunal.buymychat.eth",
      listing: listing(label),
      synthetic: label === "fees",
      contentHash: `0x${label}`,
      nodes: nodes.map(([id, title, body]) => ({ id, type: id === nodes[0]![0] ? "feature" : "decision", title, body, data: {}, createdAt: at })),
      edges: [],
      provenance: [],
    });
  await feature("hbar", [["f-hbar", "Pay x402 in HBAR on Hedera", "PAID BODY"], ["d-hbar", "Settle in HBAR, not USDC", "PAID BODY: association"]]);
  await feature("fees", [["f-fees", "Blocky402 pays the Hedera fees", "PAID BODY"]]);
  await feature("costly", [["f-costly", "Hedera mainnet launch", "PAID BODY"]]);
  await feature("other", [["f-other", "Redaction rules", "PAID BODY mentions hedera"]]);
  return sql;
}

/** A facilitator that answers like Blocky402, with a new transaction per settlement. */
function blocky402Stub(payer: string) {
  const calls: string[] = [];
  const client: FacilitatorClient = {
    getSupported: async () => ({ kinds: [{ x402Version: 2, scheme: "exact", network: "hedera:testnet", extra: { feePayer: "0.0.7162784" } }], extensions: [], signers: {} }),
    verify: async () => (calls.push("verify"), { isValid: true, payer }),
    settle: async () => (calls.push("settle"), { success: true, transaction: `0.0.7162784@1796457000.${calls.length}`, network: "hedera:testnet", payer }),
  };
  return { calls, seller: new x402ResourceServer(client).register("hedera:testnet", new ExactHederaScheme()) };
}

/** OpenAI: a listing answer cites the first node it was shown; the broker's merge cites both slices and one made-up id. */
function openAiStub(merged: string, seen: string[] = []): typeof fetch {
  return (async (_url: string, init: RequestInit) => {
    const request = JSON.parse(String(init.body)) as { messages: Array<{ content: string }> };
    const merging = request.messages[0]!.content.startsWith("You merge");
    seen.push(merging ? "merge" : "answer");
    const answer = merging ? merged : `Answer [node:${(JSON.parse(request.messages[1]!.content) as { nodes: Array<{ id: string }> }).nodes[0]!.id}].`;
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ answer }) } }], usage: { prompt_tokens: 900, completion_tokens: 60 } });
  }) as typeof fetch;
}

function setup(sql: Awaited<ReturnType<typeof published>>, options: { merged?: string; records?: typeof RECORDS } = {}) {
  const records = options.records ?? RECORDS;
  const listings = blocky402Stub(BROKER_ACCOUNT);
  const broker = blocky402Stub("0.0.5005");
  const seen: string[] = [];
  const openAi = { apiKey: "server-key", fetchFn: openAiStub(options.merged ?? "HBAR [node:f-hbar], fees [node:f-fees], [node:made-up].", seen), maxRetries: 0 };
  const shared = { sql, records: async (name: string) => records[name]!, rate: async () => RATE, openAi };
  const slicePayments: string[] = [];
  // The broker's HTTP calls: the listing routes run in-process, and the mirror node shows the broker's balance.
  const fetchFn = (async (url: string, init?: RequestInit) => {
    const route = /^https:\/\/buymychat\.vercel\.app\/api\/l\/([^/]+)\/ask$/.exec(url);
    if (route) {
      const payment = new Headers(init?.headers).get("PAYMENT-SIGNATURE");
      if (payment) slicePayments.push(payment);
      return handlePaid(new Request(url, init), decodeURIComponent(route[1]!), "ask", { ...shared, seller: listings.seller });
    }
    if (url.endsWith(`/accounts/${BROKER_ACCOUNT}`)) return Response.json({ account: BROKER_ACCOUNT, balance: { balance: 10e8 } });
    throw new Error(`unexpected fetch ${url}`);
  }) as typeof fetch;
  const payer = brokerPayer({ BROKER_ACCOUNT_ID: BROKER_ACCOUNT, BROKER_PRIVATE_KEY: generatePrivateKey() });
  const deps: BrokerDeps = { ...shared, seller: broker.seller, payer, fetchFn };
  return { deps, listings, broker, seen, slicePayments };
}

const ask = (body: unknown, headers: Record<string, string> = {}) =>
  new Request(`${ORIGIN}/api/broker/ask`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });

/** What the buyer's client sends after the broker's 402. */
let signed = 0;
function paymentFor(requirements: PaymentRequirements): string {
  const payload: PaymentPayload = { x402Version: 2, resource: { url: "", description: "", mimeType: "" }, accepted: requirements, payload: { transaction: `buyer-${++signed}` } };
  return encodePaymentSignatureHeader(payload);
}

test("discovery ranks listings by their node titles only, best match first", async (t) => {
  const sql = await published();
  t.after(() => sql.close());
  assert.deepEqual(await rankListings(sql, "How do I pay in HBAR on Hedera?", 5), [listing("hbar"), listing("fees"), listing("costly")]);
  assert.deepEqual(await rankListings(sql, "How do I pay in HBAR on Hedera?", 1), [listing("hbar")]);
  assert.deepEqual(await rankListings(sql, "association", 5), []); // a word only a paid body holds
  assert.deepEqual(await rankListings(sql, "how is it?", 5), []); // stop words only
});

test("free checks run before the buyer is asked to pay; the 402 carries the broker's ENS price and own account", async (t) => {
  const sql = await published();
  t.after(() => sql.close());
  const { deps, seen, listings } = setup(sql);

  assert.equal((await handleBrokerAsk(ask({}), deps)).status, 400);
  assert.equal((await handleBrokerAsk(ask({ question: "x".repeat(2_001) }), deps)).status, 413);
  for (const maxSlices of [0, 4, 1.5, "2"]) assert.equal((await handleBrokerAsk(ask({ question: "HBAR", maxSlices }), deps)).status, 400);
  assert.equal((await handleBrokerAsk(ask({ question: "HBAR" }), { ...deps, payer: null })).status, 503);
  assert.equal((await handleBrokerAsk(ask({ question: "kubernetes" }), deps)).status, 404);
  const elsewhere = { ...RECORDS, [BROKER_ENS]: { ...RECORDS[BROKER_ENS]!, payTo: "0.0.999" } };
  assert.equal((await handleBrokerAsk(ask({ question: "HBAR" }), setup(sql, { records: elsewhere }).deps)).status, 503);

  const response = await handleBrokerAsk(ask({ question: "HBAR" }), deps);
  assert.equal(response.status, 402);
  const offered = decodePaymentRequiredHeader(response.headers.get("PAYMENT-REQUIRED")!).accepts[0]!;
  assert.equal(offered.payTo, BROKER_ACCOUNT);
  assert.equal(offered.amount, "111160516"); // $0.05 at the rate, rounded up
  assert.deepEqual(seen, []); // nothing bought or merged without a payment
  assert.deepEqual(listings.calls, []);
});

test("a paid question buys one answer from each matching listing, one payment each, and merges them into one cited answer", async (t) => {
  const sql = await published();
  t.after(() => sql.close());
  const { deps, broker, listings, seen, slicePayments } = setup(sql);
  const offered = decodePaymentRequiredHeader((await handleBrokerAsk(ask({ question: "Paying HBAR on Hedera" }), deps)).headers.get("PAYMENT-REQUIRED")!);
  const response = await handleBrokerAsk(ask({ question: "Paying HBAR on Hedera" }, { "PAYMENT-SIGNATURE": paymentFor(offered.accepts[0]!) }), deps);
  const body = await response.json();

  assert.equal(response.status, 200, JSON.stringify(body));
  assert.deepEqual(broker.calls, ["verify", "settle"]); // the buyer pays once, after the answer is ready
  assert.equal(body.answer, "[Synthetic] HBAR [node:f-hbar], fees [node:f-fees], [node:made-up]."); // the fees slice is synthetic
  assert.equal(body.synthetic, true);
  assert.deepEqual(body.citations, [
    { listing: listing("hbar"), nodeId: "f-hbar", title: "Pay x402 in HBAR on Hedera" },
    { listing: listing("fees"), nodeId: "f-fees", title: "Blocky402 pays the Hedera fees" },
  ]);
  assert.equal(new Set(body.spent.map((s: { txId: string }) => s.txId)).size, 3);
  assert.equal(new Set(slicePayments).size, 3);
  const paidTo = slicePayments.map((p) => decodePaymentSignatureHeader(p).accepted.payTo).sort();
  assert.deepEqual(paidTo, ["0.0.101", "0.0.102", "0.0.103"]);
  assert.deepEqual(listings.calls.sort(), ["settle", "settle", "settle", "verify", "verify", "verify"]);
  assert.deepEqual(seen.sort(), ["answer", "answer", "answer", "merge"]);
});

test("if no slice can be bought, the buyer isn't charged", async (t) => {
  const sql = await published();
  t.after(() => sql.close());
  const noPayout = Object.fromEntries(Object.entries(RECORDS).map(([name, r]) => [name, name === BROKER_ENS ? r : { ...r, payTo: null }]));
  const { deps, broker, seen } = setup(sql, { records: noPayout });
  const offered = decodePaymentRequiredHeader((await handleBrokerAsk(ask({ question: "HBAR" }), deps)).headers.get("PAYMENT-REQUIRED")!);
  const response = await handleBrokerAsk(ask({ question: "HBAR" }, { "PAYMENT-SIGNATURE": paymentFor(offered.accepts[0]!) }), deps);

  assert.equal(response.status, 503);
  assert.deepEqual(broker.calls, ["verify"]);
  assert.deepEqual(seen, []);
});

test("if the merge fails, the buyer still gets the slices as sold", async (t) => {
  const sql = await published();
  t.after(() => sql.close());
  const { deps } = setup(sql);
  const failingMerge = (async (url: string, init: RequestInit) =>
    String(init.body).includes("You merge") ? new Response("{}", { status: 500 }) : deps.openAi!.fetchFn!(url, init)) as typeof fetch;
  const offered = decodePaymentRequiredHeader((await handleBrokerAsk(ask({ question: "x402", maxSlices: 1 }), deps)).headers.get("PAYMENT-REQUIRED")!);
  const response = await handleBrokerAsk(
    ask({ question: "x402", maxSlices: 1 }, { "PAYMENT-SIGNATURE": paymentFor(offered.accepts[0]!) }),
    { ...deps, openAi: { ...deps.openAi!, fetchFn: failingMerge } },
  );
  const body = await response.json();

  assert.equal(response.status, 200, JSON.stringify(body));
  assert.equal(body.answer, `From ${listing("hbar")}:\nAnswer [node:f-hbar].`);
  assert.deepEqual(body.citations, [{ listing: listing("hbar"), nodeId: "f-hbar", title: "Pay x402 in HBAR on Hedera" }]);
});
