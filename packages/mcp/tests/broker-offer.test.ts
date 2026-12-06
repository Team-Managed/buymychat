import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MIRROR_URL, type DeviceFile } from "@buymychat/wallet";
import { encodePaymentRequiredHeader, encodePaymentResponseHeader } from "@x402/core/http";
import type { PaymentPayload } from "@x402/core/types";
import { BROKER, createBuyer, type Ens } from "../src/buyer.ts";

// The Broker's price follows the Asks it buys (BMC-93): the client checks each listed Ask against ENS and the price rule
// before it signs anything. Stand-in rate: 1 HBAR = $0.05, so $0.01 is 0.2 HBAR.
const CHEAP = "notes.seller.buymychat.eth";
const COSTLY = "deep.seller.buymychat.eth";
const BROKER_WALLET = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"; // Hardhat account 1: a throwaway test address
const ASK_PRICES: Record<string, string> = { [CHEAP]: "0.01", [COSTLY]: "0.10" };

function setup(offer: { amount: string; asks?: Array<{ listing: string; priceUsd: string }> }, env: NodeJS.ProcessEnv = {}) {
  const ens: Ens = {
    text: async (name, key) =>
      name === BROKER
        ? ({ url: "https://api.test/api/broker", "eth.buymychat.price": "0.05" } as Record<string, string>)[key] ?? null
        : key === "eth.buymychat.ask_price" ? (ASK_PRICES[name] ?? null) : null,
    address: async (name) => (name === BROKER ? BROKER_WALLET : null),
  };
  const state = { payments: 0 };
  const fetchFn = (async (input: string, init?: RequestInit) => {
    const url = String(input);
    if (url === `${MIRROR_URL}/network/exchangerate`) return Response.json({ current_rate: { cent_equivalent: 5, hbar_equivalent: 1 } });
    if (url === `${MIRROR_URL}/accounts/0.0.900`) return Response.json({ account: "0.0.900", evm_address: BROKER_WALLET.toLowerCase(), balance: { balance: 0 } });
    if (url === `${MIRROR_URL}/accounts/0.0.200`) return Response.json({ account: "0.0.200", balance: { balance: 100e8 } });
    if (url !== "https://api.test/api/broker/ask") return new Response("{}", { status: 404 });
    if (!new Headers(init?.headers).has("PAYMENT-SIGNATURE")) {
      const accepted = { scheme: "exact", network: "hedera:testnet" as const, asset: "0.0.0", amount: offer.amount, payTo: "0.0.900", maxTimeoutSeconds: 120, extra: { paymentFlow: "upfront", ...(offer.asks ? { brokerAsks: offer.asks, brokerFloorUsd: "0.05", brokerSharePercent: 70 } : {}) } };
      return Response.json({ error: "Payment required" }, { status: 402, headers: { "PAYMENT-REQUIRED": encodePaymentRequiredHeader({ x402Version: 2, error: "Payment required", resource: { url, description: "", mimeType: "application/json" }, accepts: [accepted] }) } });
    }
    const settled = encodePaymentResponseHeader({ success: true, transaction: "0.0.200@1796500000.000000001", network: "hedera:testnet", payer: "0.0.200" });
    return Response.json({ answer: "Merged [node:a1]", citations: [] }, { headers: { "PAYMENT-RESPONSE": settled } });
  }) as typeof fetch;
  const device: DeviceFile = {
    privateKey: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d", // Hardhat account 1's test key, never funded
    address: BROKER_WALLET,
    createdAt: "",
    name: "buyer.buymychat.eth",
    approval: { owner: BROKER_WALLET, device: BROKER_WALLET, expiresAt: 2_000_000_000, signature: "0x00" },
    pocket: "0.0.200",
  };
  const buyer = createBuyer({
    ens,
    fetchFn,
    env,
    device: () => device,
    pay: async (_device, accepted, resource) => (state.payments++, { x402Version: 2, accepted, resource, payload: { transaction: "signed" } } as PaymentPayload),
    log: () => {},
    dir: fs.mkdtempSync(path.join(os.tmpdir(), "bmc-broker-offer-")),
  });
  return { buyer, state };
}

// $0.01 + $0.10 = $0.11, over 70%: $0.15714286, or 0.2 + 2 HBAR = 220,000,000 tinybars over 70% = 314,285,715.
const BOTH = [{ listing: CHEAP, priceUsd: "0.01" }, { listing: COSTLY, priceUsd: "0.10" }];

test("a Broker offer priced from the Asks it lists is paid, and the spend cap counts its real price", async () => {
  const { buyer, state } = setup({ amount: "314285715", asks: BOTH });
  const reply = await buyer.ask("How do pockets pay?");
  assert.equal(reply.paid?.usd, "0.15714286");
  assert.equal(reply.paid?.hbar, 3.14285715);
  assert.equal(state.payments, 1);

  const capped = setup({ amount: "314285715", asks: BOTH }, { BUYMYCHAT_MAX_SPEND: "0.10" });
  await assert.rejects(capped.buyer.ask("Q"), /\$0\.15714286 would take this session's spending to \$0\.15714286, over its \$0\.1 cap/);
  assert.equal(capped.state.payments, 0);
});

test("cheap Asks cost the Broker's ENS price, the floor", async () => {
  const { buyer } = setup({ amount: "100000000", asks: [{ listing: CHEAP, priceUsd: "0.01" }] });
  assert.equal((await buyer.ask("Q")).paid?.usd, "0.05");
});

test("a Broker offer above its own rule, or listing an Ask at a price ENS doesn't show, is refused before signing", async () => {
  const over = setup({ amount: "320000000", asks: BOTH }); // about 2% over the rule
  await assert.rejects(over.buyer.ask("Q"), /Not paid: broker\.buymychat\.eth asks 3\.2 HBAR, but the Asks it lists over its 70% share \(at least its ENS price, \$0\.05\) come to 3\.14285715 HBAR/);
  assert.equal(over.state.payments, 0);

  const misquoted = setup({ amount: "314285715", asks: [{ listing: CHEAP, priceUsd: "0.01" }, { listing: COSTLY, priceUsd: "0.05" }] });
  await assert.rejects(misquoted.buyer.ask("Q"), /Not paid: the Broker would buy deep\.seller\.buymychat\.eth's Ask at \$0\.05, but its ENS price is \$0\.10/);
  const unlisted = setup({ amount: "314285715", asks: [{ listing: "gone.seller.buymychat.eth", priceUsd: "0.10" }] });
  await assert.rejects(unlisted.buyer.ask("Q"), /its ENS price is not set/);
  const garbled = setup({ amount: "100000000", asks: [{ listing: CHEAP, priceUsd: "cheap" }] });
  await assert.rejects(garbled.buyer.ask("Q"), /in a form this client can't check/);
  // The same real Ask listed three times, or more than three Asks, would inflate the price: refused (BMC-93 review).
  const tripled = setup({ amount: "952857145", asks: [BOTH[1]!, BOTH[1]!, BOTH[1]!] });
  await assert.rejects(tripled.buyer.ask("Q"), /a listing twice or more than 3/);
  const four = setup({ amount: "400000000", asks: [BOTH[0]!, BOTH[1]!, { listing: "a.seller.buymychat.eth", priceUsd: "0.01" }, { listing: "b.seller.buymychat.eth", priceUsd: "0.01" }] });
  await assert.rejects(four.buyer.ask("Q"), /a listing twice or more than 3/);
  for (const { state } of [misquoted, unlisted, garbled, tripled, four]) assert.equal(state.payments, 0);
});

test("a Broker from before BMC-93 lists no Asks and is held to its ENS price", async () => {
  assert.equal((await setup({ amount: "100000000" }).buyer.ask("Q")).paid?.usd, "0.05");
  await assert.rejects(setup({ amount: "314285715" }).buyer.ask("Q"), /its ENS price is \$0\.05, 1 HBAR/);
});
