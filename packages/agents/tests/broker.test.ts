import test from "node:test";
import assert from "node:assert/strict";
import { decodePaymentRequiredHeader, decodePaymentSignatureHeader, encodePaymentSignatureHeader } from "@x402/core/http";
import { x402ResourceServer, type FacilitatorClient } from "@x402/core/server";
import type { PaymentPayload, PaymentRequirements } from "@x402/core/types";
import { ExactHederaScheme } from "@x402/hedera/exact/server";
import { generatePrivateKey } from "viem/accounts";
import { BROKER_ENS, brokerPayer, brokerPrice, handleBrokerAsk, type BrokerDeps } from "../src/broker.ts";
import { hbar, readLedger, recordEntries } from "../src/ledger.ts";
import { brokerAskKey, handlePaid, type ListingRecords } from "../src/paid.ts";
import { listSales } from "../src/sales.ts";
import { rankListings, replaceListing } from "../src/store.ts";
import { testSql } from "./helpers.ts";

const at = "2026-12-05T10:00:00.000Z";
const ORIGIN = "https://buymychat.vercel.app";
const RATE = { cents: 134_940, hbars: 30_000 }; // about $0.045 per HBAR
const BROKER_ACCOUNT = "0.0.900";
/** The broker account's EVM alias, which broker.buymychat.eth's ETH address must be. */
const BROKER_WALLET = "0x0bf46da0c6b846affe63c6f4a00740bd73f03ea8";
const listing = (label: string) => `${label}.kunal.buymychat.eth`;
const RECORDS: Record<string, ListingRecords> = {
  [BROKER_ENS]: { askPrice: null, price: "0.05", packPrice: null, chatsPrice: null, payTo: null, synthetic: "false", payee: BROKER_WALLET },
  [listing("hbar")]: { askPrice: null, price: "0.01", packPrice: null, chatsPrice: null, payTo: "0.0.101", synthetic: "false" },
  [listing("fees")]: { askPrice: null, price: "0.01", packPrice: null, chatsPrice: null, payTo: "0.0.102", synthetic: "true" },
  // Above 70% of the broker's $0.05 floor: the broker still buys it and charges more (BMC-93).
  [listing("costly")]: { askPrice: null, price: "0.04", packPrice: null, chatsPrice: null, payTo: "0.0.103", synthetic: "false" },
};

async function published() {
  const sql = await testSql();
  const feature = (label: string, nodes: Array<[id: string, title: string, body: string]>) =>
    replaceListing(sql, {
      seller: "kunal.buymychat.eth",
      label: nodes[0]![0],
      project: "buymychat.kunal.buymychat.eth",
      listing: listing(label),
      synthetic: label === "fees",
      contentHash: `0x${label}`,
      nodes: nodes.map(([id, title, body]) => ({ id, type: id === nodes[0]![0] ? "listing" : "decision", title, body, data: {}, createdAt: at })),
      edges: [],
      provenance: [],
    });
  await feature("hbar", [["f-hbar", "Pay x402 in HBAR on Hedera", "PAID BODY"], ["d-hbar", "Settle in HBAR, not USDC", "PAID BODY: association"]]);
  await feature("fees", [["f-fees", "Blocky402 pays the Hedera fees", "PAID BODY"]]);
  await feature("costly", [["f-costly", "Hedera mainnet launch", "PAID BODY"]]);
  await feature("other", [["f-other", "Redaction rules", "PAID BODY mentions hedera"]]);
  return sql;
}

/** A facilitator that answers like Blocky402, with a new transaction per settlement. `log` records the order across stubs. */
function blocky402Stub(payer: string, log: string[] = [], options: { settles?: boolean } = {}) {
  const calls: string[] = [];
  const record = (call: string) => (calls.push(call), log.push(`${payer}:${call}`));
  const client: FacilitatorClient = {
    getSupported: async () => ({ kinds: [{ x402Version: 2, scheme: "exact", network: "hedera:testnet", extra: { feePayer: "0.0.7162784" } }], extensions: [], signers: {} }),
    verify: async () => (record("verify"), { isValid: true, payer }),
    settle: async () => (
      record("settle"),
      options.settles === false
        ? { success: false, errorReason: "insufficient_payer_balance", transaction: "", network: "hedera:testnet" }
        : { success: true, transaction: `0.0.7162784@1796457000.${calls.length}`, network: "hedera:testnet", payer }
    ),
  };
  return { calls, seller: new x402ResourceServer(client).register("hedera:testnet", new ExactHederaScheme()) };
}

/** OpenAI: a listing answer cites the first node it was shown; the broker's merge cites both Asks and one made-up id. */
function openAiStub(merged: string, seen: string[] = []): typeof fetch {
  return (async (_url: string, init: RequestInit) => {
    const request = JSON.parse(String(init.body)) as { messages: Array<{ content: string }> };
    const merging = request.messages[0]!.content.startsWith("You merge");
    seen.push(merging ? "merge" : "answer");
    const answer = merging ? merged : `Answer [node:${(JSON.parse(request.messages[1]!.content) as { nodes: Array<{ id: string }> }).nodes[0]!.id}].`;
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ answer }) } }], usage: { prompt_tokens: 900, completion_tokens: 60 } });
  }) as typeof fetch;
}

function setup(sql: Awaited<ReturnType<typeof published>>, options: { merged?: string; records?: typeof RECORDS; buyerSettles?: boolean; answersFail?: boolean; failNode?: string } = {}) {
  const records = options.records ?? RECORDS;
  const log: string[] = [];
  const listings = blocky402Stub(BROKER_ACCOUNT, log);
  const broker = blocky402Stub("0.0.5005", log, { settles: options.buyerSettles });
  const seen: string[] = [];
  const working = openAiStub(options.merged ?? "HBAR [node:f-hbar], fees [node:f-fees], [node:made-up].", seen);
  const model = options.answersFail
    ? ((async () => new Response("{}", { status: 500 })) as typeof fetch)
    : options.failNode // one listing's answer fails: its node's text reaches the model only in its own Ask
      ? ((async (url: string, init: RequestInit) => (String(init.body).includes(options.failNode!) ? new Response("{}", { status: 500 }) : working(url, init))) as typeof fetch)
      : working;
  const openAi = { apiKey: "server-key", fetchFn: model, maxRetries: 0 };
  // The broker's secret; listings sell Asks only to requests carrying the key derived from it (BMC-92).
  const brokerEnv = { BROKER_ACCOUNT_ID: BROKER_ACCOUNT, BROKER_PRIVATE_KEY: generatePrivateKey() };
  const shared = { sql, records: async (name: string) => records[name]!, rate: async () => RATE, openAi, brokerKey: brokerAskKey(brokerEnv) };
  const askPayments: string[] = [];
  // The broker's HTTP calls: the listing routes run in-process, and the mirror node shows the broker's balance.
  const fetchFn = (async (url: string, init?: RequestInit) => {
    const route = /^https:\/\/buymychat\.vercel\.app\/api\/l\/([^/]+)\/ask$/.exec(url);
    if (route) {
      const payment = new Headers(init?.headers).get("PAYMENT-SIGNATURE");
      if (payment) askPayments.push(payment);
      return handlePaid(new Request(url, init), decodeURIComponent(route[1]!), "ask", { ...shared, seller: listings.seller });
    }
    if (url.endsWith(`/accounts/${BROKER_ACCOUNT}`) || url.endsWith(`/accounts/${BROKER_WALLET}`)) return Response.json({ account: BROKER_ACCOUNT, balance: { balance: 10e8 } });
    if (url.includes("/accounts/0x")) return new Response("{}", { status: 404 });
    throw new Error(`unexpected fetch ${url}`);
  }) as typeof fetch;
  const payer = brokerPayer(brokerEnv);
  const refunds: Array<[to: string, tinybars: bigint]> = [];
  const refund = async (_payer: unknown, to: string, tinybars: bigint) => (refunds.push([to, tinybars]), "0.0.11702582@1796457999.000000001");
  const deps: BrokerDeps = { ...shared, seller: broker.seller, payer, fetchFn, refund };
  return { deps, listings, broker, seen, askPayments, log, refunds };
}

const ask = (body: unknown, headers: Record<string, string> = {}) =>
  new Request(`${ORIGIN}/api/broker/ask`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });

/** $0.04 at the stand-in rate, and the broker's price for it and two $0.01 Asks: their sum over 70%, rounded up. */
const COSTLY_ASK = "88928413";
const PRICE_OF_THREE = ((2n * 22_232_104n + 88_928_413n) * 100n + 69n) / 70n + "";

/** What the buyer's client sends after the broker's 402. */
let signed = 0;
function paymentFor(requirements: PaymentRequirements): string {
  const payload: PaymentPayload = { x402Version: 2, resource: { url: "", description: "", mimeType: "" }, accepted: requirements, payload: { transaction: `buyer-${++signed}` } };
  return encodePaymentSignatureHeader(payload);
}

test("the broker's price is its Asks' cost over the 70% share, rounded up, and never under its floor (BMC-93)", () => {
  const floor = { amount: 111_160_516n, priceUsd: "0.05" };
  assert.deepEqual(brokerPrice(floor, [{ amount: 22_232_104n, priceUsd: "0.01" }]), floor);
  // A $0.10 Ask alone: $0.14285715, in tinybars from its own amount.
  assert.deepEqual(brokerPrice(floor, [{ amount: 222_321_040n, priceUsd: "0.10" }]), { amount: 317_601_486n, priceUsd: "0.14285715" });
  assert.deepEqual(brokerPrice(floor, [{ amount: 222_321_040n, priceUsd: "0.07" }, { amount: 22_232_104n, priceUsd: "0.0000001" }]).priceUsd, "0.10000015");
});

test("discovery ranks listings by their node titles only, best match first", async (t) => {
  const sql = await published();
  t.after(() => sql.close());
  assert.deepEqual(await rankListings(sql, "How do I pay in HBAR on Hedera?", 5), [listing("hbar"), listing("fees"), listing("costly")]);
  assert.deepEqual(await rankListings(sql, "How do I pay in HBAR on Hedera?", 1), [listing("hbar")]);
  assert.deepEqual(await rankListings(sql, "association", 5), []); // a word only a paid body holds
  assert.deepEqual(await rankListings(sql, "how is it?", 5), []); // stop words only
});

test("free checks run before the buyer is asked to pay; the 402 carries the broker's price, its Asks and own account", async (t) => {
  const sql = await published();
  t.after(() => sql.close());
  const { deps, seen, listings } = setup(sql);

  assert.equal((await handleBrokerAsk(ask({}), deps)).status, 400);
  assert.equal((await handleBrokerAsk(ask({ question: "x".repeat(2_001) }), deps)).status, 413);
  for (const maxAsks of [0, 4, 1.5, "2"]) assert.equal((await handleBrokerAsk(ask({ question: "HBAR", maxAsks }), deps)).status, 400);
  assert.equal((await handleBrokerAsk(ask({ question: "HBAR" }), { ...deps, payer: null })).status, 503);
  assert.equal((await handleBrokerAsk(ask({ question: "kubernetes" }), deps)).status, 404);
  // The broker's name must resolve to its own account: another address, or another old payout record, is refused.
  const elsewhere = { ...RECORDS, [BROKER_ENS]: { ...RECORDS[BROKER_ENS]!, payee: "0x64a5e52b3e0412f5A094a1A810f83491fC743c5b" } };
  assert.equal((await handleBrokerAsk(ask({ question: "HBAR" }), setup(sql, { records: elsewhere }).deps)).status, 503);
  const oldRecord = (payTo: string) => ({ ...RECORDS, [BROKER_ENS]: { ...RECORDS[BROKER_ENS]!, payee: null, payTo } });
  assert.equal((await handleBrokerAsk(ask({ question: "HBAR" }), setup(sql, { records: oldRecord("0.0.999") }).deps)).status, 503);
  assert.equal((await handleBrokerAsk(ask({ question: "HBAR" }), setup(sql, { records: oldRecord(BROKER_ACCOUNT) }).deps)).status, 402);

  const response = await handleBrokerAsk(ask({ question: "HBAR" }), deps);
  assert.equal(response.status, 402);
  const offered = decodePaymentRequiredHeader(response.headers.get("PAYMENT-REQUIRED")!).accepts[0]!;
  assert.equal(offered.payTo, BROKER_WALLET);
  assert.equal(offered.amount, "111160516"); // one $0.01 Ask over the 70% share is under the floor: $0.05 at the rate, rounded up
  // The Asks it will buy, for the buyer's client to check against ENS before paying (BMC-93).
  assert.deepEqual(offered.extra?.brokerAsks, [{ listing: listing("hbar"), amount: "22232104", priceUsd: "0.01" }]);
  assert.equal(offered.extra?.brokerFloorUsd, "0.05");
  assert.equal(offered.extra?.brokerSharePercent, 70);
  assert.deepEqual(seen, []); // nothing bought or merged without a payment
  assert.deepEqual(listings.calls, []);
});

test("a paid question buys the best Asks at any price, one payment each, priced over the 70% share, with every spend booked", async (t) => {
  const sql = await published();
  t.after(() => sql.close());
  const { deps, broker, listings, seen, askPayments, log } = setup(sql);
  const offered = decodePaymentRequiredHeader((await handleBrokerAsk(ask({ question: "Paying HBAR on Hedera" }), deps)).headers.get("PAYMENT-REQUIRED")!);
  assert.equal(offered.accepts[0]!.extra?.paymentFlow, "upfront");
  // Two $0.01 Asks and the $0.04 one: $0.06 over the 70% share is $0.08571429, above the $0.05 floor (BMC-93).
  assert.equal(offered.accepts[0]!.amount, PRICE_OF_THREE);
  assert.match(offered.resource?.description ?? "", /\(\$0\.08571429\)$/);
  assert.deepEqual((offered.accepts[0]!.extra?.brokerAsks as Array<{ listing: string }>).map((a) => a.listing), [listing("hbar"), listing("fees"), listing("costly")]);
  const response = await handleBrokerAsk(ask({ question: "Paying HBAR on Hedera" }, { "PAYMENT-SIGNATURE": paymentFor(offered.accepts[0]!) }), deps);
  const body = await response.json();

  assert.equal(response.status, 200, JSON.stringify(body));
  assert.deepEqual(broker.calls, ["settle"]); // the buyer pays once,
  assert.equal(log[0], "0.0.5005:settle"); // before the broker buys any Ask
  assert.equal(body.answer, "[Synthetic] HBAR [node:f-hbar], fees [node:f-fees], [node:made-up]."); // the fees Ask is synthetic
  assert.equal(body.synthetic, true);
  assert.deepEqual(body.citations, [
    { listing: listing("hbar"), nodeId: "f-hbar", title: "Pay x402 in HBAR on Hedera" },
    { listing: listing("fees"), nodeId: "f-fees", title: "Blocky402 pays the Hedera fees" },
  ]);
  // All three were bought, the $0.04 one too, each with its own payment.
  assert.deepEqual(body.spent.map((s: { listing: string; amount: string }) => [s.listing, s.amount]).sort(), [
    [listing("costly"), hbar(COSTLY_ASK)],
    [listing("fees"), "0.22232104"],
    [listing("hbar"), "0.22232104"],
  ]);
  assert.equal(new Set(body.spent.map((s: { txId: string }) => s.txId)).size, 3);
  assert.equal(new Set(askPayments).size, 3);
  const paidTo = askPayments.map((p) => decodePaymentSignatureHeader(p).accepted.payTo).sort();
  assert.deepEqual(paidTo, ["0.0.101", "0.0.102", "0.0.103"]);
  assert.deepEqual(listings.calls.sort(), ["settle", "settle", "settle", "verify", "verify", "verify"]);
  assert.deepEqual(seen.sort(), ["answer", "answer", "answer", "merge"]);

  const ledger = await readLedger(sql);
  assert.deepEqual(ledger.entries.map((e) => [e.kind, e.counterparty]).sort(), [
    ["earn", "0.0.5005"],
    ["offchain_cost", "openai"],
    ["spend", "0.0.101"],
    ["spend", "0.0.102"],
    ["spend", "0.0.103"],
  ]);
  // The price earned, three Asks spent, and 900 + 60 tokens of gpt-6-luna ($0.00012): the broker keeps 30% less the model.
  const spent = 2n * 22_232_104n + BigInt(COSTLY_ASK);
  assert.equal(ledger.totals.earn, hbar(BigInt(PRICE_OF_THREE)));
  assert.equal(ledger.totals.spend, hbar(spent));
  assert.equal(ledger.totals.net, hbar(BigInt(PRICE_OF_THREE) - spent - 266_786n));
  // Sales: the buyer's purchase from the broker, and the broker's own purchase of each Ask.
  const { sales } = await listSales(sql);
  assert.deepEqual(sales.map((s) => [s.kind, s.listing, s.payerAccount, s.payTo, s.amount]).sort(), [
    ["ask", listing("costly"), BROKER_ACCOUNT, "0.0.103", COSTLY_ASK],
    ["ask", listing("fees"), BROKER_ACCOUNT, "0.0.102", "22232104"],
    ["ask", listing("hbar"), BROKER_ACCOUNT, "0.0.101", "22232104"],
    ["broker", BROKER_ENS, "0.0.5005", BROKER_WALLET, PRICE_OF_THREE],
  ]);
});

test("if no listing can sell, the buyer is never charged and nothing is booked", async (t) => {
  const sql = await published();
  t.after(() => sql.close());
  const noPayout = Object.fromEntries(Object.entries(RECORDS).map(([name, r]) => [name, name === BROKER_ENS ? r : { ...r, payTo: null }]));
  const { deps, broker, seen } = setup(sql, { records: noPayout });
  // The Asks are priced before any 402 (BMC-93), so the buyer is never even asked to pay.
  const response = await handleBrokerAsk(ask({ question: "HBAR" }), deps);

  assert.equal(response.status, 503);
  assert.equal(response.headers.get("PAYMENT-REQUIRED"), null);
  assert.match((await response.json()).error, /not charged/);
  assert.deepEqual(broker.calls, []);
  assert.deepEqual(seen, []);
  assert.deepEqual((await readLedger(sql)).entries, []);
});

test("a payment that doesn't settle (replayed, or drained after signing) buys nothing", async (t) => {
  const sql = await published();
  t.after(() => sql.close());
  const { deps, askPayments, seen } = setup(sql, { buyerSettles: false });
  const offered = decodePaymentRequiredHeader((await handleBrokerAsk(ask({ question: "HBAR" }), deps)).headers.get("PAYMENT-REQUIRED")!);
  const response = await handleBrokerAsk(ask({ question: "HBAR" }, { "PAYMENT-SIGNATURE": paymentFor(offered.accepts[0]!) }), deps);

  assert.equal(response.status, 402);
  assert.deepEqual(askPayments, []);
  assert.deepEqual(seen, []);
  assert.deepEqual((await readLedger(sql)).entries, []);
  assert.deepEqual((await listSales(sql)).sales, []);
});

test("if every Ask fails after the buyer paid, the buyer is refunded and both sides are booked", async (t) => {
  const sql = await published();
  t.after(() => sql.close());
  const { deps, refunds } = setup(sql, { answersFail: true }); // the listing priced fine, then its answer model failed
  const offered = decodePaymentRequiredHeader((await handleBrokerAsk(ask({ question: "HBAR" }), deps)).headers.get("PAYMENT-REQUIRED")!);
  const response = await handleBrokerAsk(ask({ question: "HBAR" }, { "PAYMENT-SIGNATURE": paymentFor(offered.accepts[0]!) }), deps);

  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /refunded in 0\.0\.11702582@/);
  assert.deepEqual(refunds, [["0.0.5005", 111_160_516n]]);
  const ledger = await readLedger(sql);
  assert.deepEqual(ledger.entries.map((e) => [e.kind, e.counterparty]).sort(), [["earn", "0.0.5005"], ["spend", "0.0.5005"]]);
  assert.equal(ledger.totals.net, "0.00000000");
  // The refund is booked in the ledger only: a refunded sale is no sale.
  assert.deepEqual((await listSales(sql)).sales, []);
});

test("listings that can't sell yet don't crowd out ones that can", async (t) => {
  const sql = await published();
  t.after(() => sql.close());
  const unpriced = { ...RECORDS, [listing("hbar")]: { ...RECORDS[listing("hbar")]!, price: null } };
  const { deps } = setup(sql, { records: unpriced });
  const question = { question: "Paying HBAR on Hedera", maxAsks: 1 };
  const offered = decodePaymentRequiredHeader((await handleBrokerAsk(ask(question), deps)).headers.get("PAYMENT-REQUIRED")!);
  const body = await (await handleBrokerAsk(ask(question, { "PAYMENT-SIGNATURE": paymentFor(offered.accepts[0]!) }), deps)).json();

  assert.deepEqual(body.spent.map((s: { listing: string }) => s.listing), [listing("fees")]); // the best match has no price yet
});

test("if the merge fails, the buyer still gets the Asks as sold, and no model cost is booked", async (t) => {
  const sql = await published();
  t.after(() => sql.close());
  const { deps } = setup(sql);
  const failingMerge = (async (url: string, init: RequestInit) =>
    String(init.body).includes("You merge") ? new Response("{}", { status: 500 }) : deps.openAi!.fetchFn!(url, init)) as typeof fetch;
  const offered = decodePaymentRequiredHeader((await handleBrokerAsk(ask({ question: "x402", maxAsks: 1 }), deps)).headers.get("PAYMENT-REQUIRED")!);
  const response = await handleBrokerAsk(
    ask({ question: "x402", maxAsks: 1 }, { "PAYMENT-SIGNATURE": paymentFor(offered.accepts[0]!) }),
    { ...deps, openAi: { ...deps.openAi!, fetchFn: failingMerge } },
  );
  const body = await response.json();

  assert.equal(response.status, 200, JSON.stringify(body));
  assert.equal(body.answer, `From ${listing("hbar")}:\nAnswer [node:f-hbar].`);
  assert.deepEqual(body.citations, [{ listing: listing("hbar"), nodeId: "f-hbar", title: "Pay x402 in HBAR on Hedera" }]);
  assert.deepEqual((await readLedger(sql)).entries.map((e) => e.kind).sort(), ["earn", "spend"]);
});

test("ledger amounts are exact HBAR, and totals cover every entry", async (t) => {
  const sql = await testSql();
  t.after(() => sql.close());
  assert.equal(hbar(1n), "0.00000001");
  assert.equal(hbar("12345678901"), "123.45678901");
  assert.equal(hbar(-150_000_000n), "-1.50000000");
  const entry = { v: 1, token: "HBAR", counterparty: "0.0.1", txId: "", listing: BROKER_ENS, note: "", ts: at } as const;
  await recordEntries(sql, [
    { ...entry, kind: "earn", amount: "0.5" },
    { ...entry, kind: "spend", amount: "0.2" },
    { ...entry, kind: "offchain_cost", amount: "0.00000001" },
  ]);
  const ledger = await readLedger(sql);
  assert.equal(ledger.entries.length, 3);
  assert.equal(ledger.entries[0]!.ts, at);
  assert.deepEqual(ledger.totals, { token: "HBAR", earn: "0.50000000", spend: "0.20000000", offchain_cost: "0.00000001", net: "0.29999999" });
});

test("if some picked Asks fail after the buyer paid, the price drops to what was bought and the difference is refunded (BMC-93 review)", async (t) => {
  const sql = await published();
  t.after(() => sql.close());
  const { deps, refunds } = setup(sql, { failNode: "f-costly" }); // the $0.04 listing's answer model fails, so it isn't charged
  const offered = decodePaymentRequiredHeader((await handleBrokerAsk(ask({ question: "Paying HBAR on Hedera" }), deps)).headers.get("PAYMENT-REQUIRED")!);
  assert.equal(offered.accepts[0]!.amount, PRICE_OF_THREE);
  const response = await handleBrokerAsk(ask({ question: "Paying HBAR on Hedera" }, { "PAYMENT-SIGNATURE": paymentFor(offered.accepts[0]!) }), deps);
  const body = await response.json();

  assert.equal(response.status, 200, JSON.stringify(body));
  assert.equal(body.spent.length, 2);
  // Two $0.01 Asks cost the floor, 111,160,516 tinybars, so the rest of what was paid goes back.
  const back = BigInt(PRICE_OF_THREE) - 111_160_516n;
  assert.deepEqual(refunds, [["0.0.5005", back]]);
  assert.deepEqual(body.refund, { amount: hbar(back), txId: "0.0.11702582@1796457999.000000001" });
  const ledger = await readLedger(sql);
  const refundEntry = ledger.entries.find((e) => e.kind === "spend" && e.counterparty === "0.0.5005");
  assert.equal(refundEntry?.amount, hbar(back));
});

test("a listing whose price changes between the 402 and the paid request gets the buyer a new 402, and nothing is charged or bought", async (t) => {
  const sql = await published();
  t.after(() => sql.close());
  const records = { ...RECORDS };
  const { deps, broker, askPayments, seen } = setup(sql, { records });
  const offered = decodePaymentRequiredHeader((await handleBrokerAsk(ask({ question: "Paying HBAR on Hedera" }), deps)).headers.get("PAYMENT-REQUIRED")!);
  records[listing("costly")] = { ...records[listing("costly")]!, price: "0.05" };
  const response = await handleBrokerAsk(ask({ question: "Paying HBAR on Hedera" }, { "PAYMENT-SIGNATURE": paymentFor(offered.accepts[0]!) }), deps);

  assert.equal(response.status, 402);
  assert.deepEqual(broker.calls, []);
  assert.deepEqual(askPayments, []);
  assert.deepEqual(seen, []);
  assert.deepEqual((await readLedger(sql)).entries, []);
});

test("a partial refund that fails is told to the buyer, with the amount owed (BMC-93 review)", async (t) => {
  const sql = await published();
  t.after(() => sql.close());
  const { deps } = setup(sql, { failNode: "f-costly" });
  const failing = { ...deps, refund: async () => Promise.reject(new Error("Hedera down")) };
  const offered = decodePaymentRequiredHeader((await handleBrokerAsk(ask({ question: "Paying HBAR on Hedera" }), failing)).headers.get("PAYMENT-REQUIRED")!);
  const response = await handleBrokerAsk(ask({ question: "Paying HBAR on Hedera" }, { "PAYMENT-SIGNATURE": paymentFor(offered.accepts[0]!) }), failing);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.refund.amount, hbar(BigInt(PRICE_OF_THREE) - 111_160_516n));
  assert.match(body.refund.failed, /refund of the difference failed/);
  // Nothing was paid back, so no refund is booked.
  assert.equal((await readLedger(sql)).entries.some((e) => e.kind === "spend" && e.counterparty === "0.0.5005"), false);
});
