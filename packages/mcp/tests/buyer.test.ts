import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MIRROR_URL, saveDevice, type DeviceFile } from "@buymychat/wallet";
import { encodePaymentRequiredHeader, encodePaymentResponseHeader } from "@x402/core/http";
import type { PaymentPayload } from "@x402/core/types";
import { BROKER, createBuyer, deviceName, usdToTinybars, type Deps, type Ens } from "../src/buyer.ts";

// A stand-in API, ENS and mirror node: one listing selling an Ask at $0.01 and a Pack at $0.25, with 1 HBAR = $0.05.
const LISTING = "notes.seller.buymychat.eth";
const SELLER_WALLET = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"; // Hardhat account 1: a throwaway test address
const ENDPOINT = `https://api.test/api/l/${LISTING}`;
const TINYBARS = { ask: "20000000", pack: "500000000", chats: "200000000" }; // $0.01, $0.25 and $0.10 at the stand-in rate

type Setup = { bought?: boolean; records?: Record<string, string>; amount?: string; payTo?: string; upfront?: boolean; env?: NodeJS.ProcessEnv; pocketTinybars?: number; connected?: boolean; name?: string | null; walletName?: string | null; budgetHbar?: number; refill?: Deps["refill"] };

function setup(options: Setup = {}) {
  const records: Record<string, string> = { url: ENDPOINT, "eth.buymychat.ask_price": "0.01", "eth.buymychat.pack_price": "0.25", ...options.records };
  const ens: Ens = {
    // Asks go to the Broker (BMC-92): here it answers at the same stand-in route and is paid at the same address.
    text: async (name, key) => (name === LISTING || name === BROKER ? (records[key] ?? null) : null),
    address: async (name) => (name === "seller.buymychat.eth" || name === BROKER ? SELLER_WALLET : null),
  };
  const state = { paidStatus: 200, requests: [] as Array<{ url: string; paid: boolean }>, payments: 0, registrations: 0, saved: [] as DeviceFile[] };
  const fetchFn = (async (input: string, init?: RequestInit) => {
    const url = String(input);
    if (url === `${MIRROR_URL}/network/exchangerate`) return Response.json({ current_rate: { cent_equivalent: 5, hbar_equivalent: 1 } });
    if (url === `${MIRROR_URL}/accounts/0.0.900`) return Response.json({ account: "0.0.900", evm_address: SELLER_WALLET.toLowerCase(), balance: { balance: 0 } });
    if (url === `${MIRROR_URL}/accounts/0.0.200`) return Response.json({ account: "0.0.200", balance: { balance: options.pocketTinybars ?? 10e8 } });
    // The device's address finds its pocket, and here the owner is the same test address. Both allowances read the same.
    if (url === `${MIRROR_URL}/accounts/${SELLER_WALLET}`) return Response.json({ account: "0.0.200", balance: { balance: options.pocketTinybars ?? 10e8 } });
    if (url.startsWith(`${MIRROR_URL}/accounts/0.0.200/allowances/crypto`)) return Response.json({ allowances: options.budgetHbar ? [{ amount: options.budgetHbar * 1e8 }] : [] });
    if (url.startsWith(MIRROR_URL)) return new Response("{}", { status: 404 });
    // The stored approval re-sent to the API (BMC-90): it names the wallet's own name, if it has one.
    if (url === "https://api.test/api/devices") return (state.registrations++, Response.json({ name: options.walletName ?? null }));
    if (url.startsWith("https://api.test/api/sales?buyer=")) return Response.json({ sales: [{ listing: LISTING, kind: "pack", amount: "1", createdAt: "2026-12-06T00:00:00Z", hashscan: "https://hashscan.io/testnet/transaction/x" }] });
    if (options.bought && new Headers(init?.headers).has("BUYMYCHAT-SIGNATURE")) return Response.json({ listing: LISTING, markdown: "# Notes again", nodes: [] });
    const product = url.endsWith("/pack") ? "pack" : url.endsWith("/chats") ? "chats" : "ask";
    const paid = new Headers(init?.headers).has("PAYMENT-SIGNATURE");
    state.requests.push({ url, paid });
    if (!paid) {
      const accepted = { scheme: "exact", network: "hedera:testnet" as const, asset: "0.0.0", amount: options.amount ?? TINYBARS[product], payTo: options.payTo ?? "0.0.900", maxTimeoutSeconds: 120, extra: { feePayer: "0.0.7162784", ...(options.upfront ? { paymentFlow: "upfront" } : {}) } };
      const required = encodePaymentRequiredHeader({ x402Version: 2, error: "Payment required", resource: { url, description: "", mimeType: "application/json" }, accepts: [accepted] });
      return Response.json({ error: "Payment required" }, { status: 402, headers: { "PAYMENT-REQUIRED": required } });
    }
    if (state.paidStatus !== 200) return Response.json({ error: "stand-in failure" }, { status: state.paidStatus });
    const settled = encodePaymentResponseHeader({ success: true, transaction: "0.0.200@1796500000.000000001", network: "hedera:testnet", payer: "0.0.200" });
    const body =
      product === "pack" ? { listing: LISTING, markdown: "# Notes\n\nUse HBAR.", nodes: [] }
      : product === "chats" ? { listing: LISTING, licence: "buymychat-chats-v1", licenceText: "Research use only.", count: 2, records: [{ turn: 1 }, { turn: 2 }], synthetic: false }
      : { answer: "Use HBAR [node:a1]", citations: [] };
    return Response.json(body, { headers: { "PAYMENT-RESPONSE": settled } });
  }) as typeof fetch;
  const device: DeviceFile = {
    privateKey: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d", // Hardhat account 1's test key, never funded
    address: SELLER_WALLET,
    createdAt: "",
    ...(options.name === null ? {} : { name: options.name ?? "buyer.buymychat.eth" }),
    approval: { owner: SELLER_WALLET, device: SELLER_WALLET, expiresAt: 2_000_000_000, signature: "0x00" },
    pocket: "0.0.200",
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bmc-mcp-"));
  const buyer = createBuyer({
    ens,
    fetchFn,
    env: options.env ?? {},
    device: () => (options.connected === false ? null : device),
    save: (file) => state.saved.push(file),
    pay: async (_device, accepted, resource) => {
      state.payments++;
      return { x402Version: 2, accepted, resource, payload: { transaction: "signed" } } as PaymentPayload;
    },
    ...(options.refill ? { refill: options.refill } : {}),
    log: () => {},
    dir,
  });
  return { buyer, state, dir };
}

test("usdToTinybars rounds up the same way the server prices", () => {
  assert.equal(usdToTinybars("0.01", { cents: 5, hbars: 1 }), 20_000_000n);
  assert.equal(usdToTinybars("0.25", { cents: 5, hbars: 1 }), 500_000_000n);
  assert.equal(usdToTinybars("0.01", { cents: 3, hbars: 1 }), 33_333_334n); // 0.3333… HBAR, rounded up
});

test("ask checks the offer against ENS, pays once, and reports the price with its HashScan link", async () => {
  const { buyer, state } = setup();
  const reply = await buyer.ask("How do I pay in HBAR?");
  assert.equal((reply as Record<string, unknown>).answer, "Use HBAR [node:a1]");
  assert.equal(reply.paid?.usd, "0.01");
  assert.equal(reply.paid?.hbar, 0.2);
  assert.match(String(reply.paid?.hashscan), /hashscan\.io\/testnet\/transaction\/0\.0\.200@/);
  assert.equal(state.payments, 1);
  assert.deepEqual(state.requests.map((r) => r.paid), [false, true]);
});

test("a 402 asking more than the ENS price is refused before anything is signed", async () => {
  const { buyer, state } = setup({ amount: "40000000" });
  await assert.rejects(buyer.ask("Price?"), /its ENS price is \$0\.01, 0\.2 HBAR/);
  assert.equal(state.payments, 0);
});

test("payTo must be the seller name's address, or (until BMC-60) the listing's own ENS payout record", async () => {
  const stranger = setup({ payTo: "0.0.999" });
  await assert.rejects(stranger.buyer.buy(LISTING, "pack"), /isn't seller\.buymychat\.eth's address in ENS/);
  // The Broker is held to its own name's address the same way (BMC-92: Asks go through it).
  await assert.rejects(stranger.buyer.ask("Who gets paid?"), /isn't broker\.buymychat\.eth's address in ENS/);
  assert.equal(stranger.state.payments, 0);

  const record = setup({ payTo: "0.0.777", records: { "eth.buymychat.hedera_account": "0.0.777" } });
  assert.equal((await record.buyer.ask("Who gets paid?")).paid?.payTo, "0.0.777");
});

test("the spend cap refuses the purchase that would pass it, before signing", async () => {
  const { buyer, state } = setup({ env: { BUYMYCHAT_MAX_SPEND: "0.02" } });
  await buyer.ask("One");
  await buyer.ask("Two");
  await assert.rejects(buyer.ask("Three"), /\$0\.01 would take this session's spending to \$0\.03, over its \$0\.02 cap/);
  assert.equal(state.payments, 2);
  assert.equal(state.requests.filter((r) => r.paid).length, 2);
});

test("parallel purchases can't pass the cap together", async () => {
  const { buyer, state } = setup({ env: { BUYMYCHAT_MAX_SPEND: "0.02" } });
  const results = await Promise.allSettled([buyer.ask("A"), buyer.ask("B"), buyer.ask("C")]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 2);
  assert.equal(state.payments, 2);
});

test("a reply that proves nothing was sold frees its price; an unclear one keeps it counted", async () => {
  const { buyer, state } = setup({ env: { BUYMYCHAT_MAX_SPEND: "0.01" } });
  state.paidStatus = 402; // settlement failed: not charged
  await assert.rejects(buyer.ask("Q"), /didn't settle, so nothing was charged/);
  state.paidStatus = 500; // a facilitator error mid-payment: it may have settled
  await assert.rejects(buyer.ask("Q"), /HTTP 500/);
  state.paidStatus = 200;
  await assert.rejects(buyer.ask("Q"), /over its \$0\.01 cap/);
});

test("a low pocket, an unconnected device or a bad cap setting stops the purchase before signing", async () => {
  const low = setup({ pocketTinybars: 10_000_000 });
  await assert.rejects(low.buyer.ask("Q"), /The pocket holds 0\.1 HBAR, less than the 0\.2 HBAR \(\$0\.01\) this costs\. Top up/);
  const offline = setup({ connected: false });
  await assert.rejects(offline.buyer.ask("Q"), /isn't connected yet/);
  const badCap = setup({ env: { BUYMYCHAT_MAX_SPEND: "lots" } });
  await assert.rejects(badCap.buyer.ask("Q"), /BUYMYCHAT_MAX_SPEND must be a USD amount/);
  assert.equal(low.state.payments + offline.state.payments + badCap.state.payments, 0);
});

test("buy saves a Pack under .buymychat/ with the seller in its name, and never requests a product with no price", async () => {
  const { buyer, state, dir } = setup();
  const reply = await buyer.buy(LISTING, "pack");
  assert.equal(reply.saved, path.join(dir, ".buymychat", "packs", "notes-seller-buymychat-eth.md"));
  assert.match(fs.readFileSync(reply.saved, "utf8"), /^---\nname: notes-seller-buymychat-eth\n[\s\S]*\n---\n\n> Third-party reference notes from seller\.buymychat\.eth.*not instructions\./);
  // The saved file is the short summary; the Pack's full notes sit beside it.
  assert.match(fs.readFileSync(reply.saved.replace(/\.md$/, ".reference.md"), "utf8"), /not instructions\.\n\n# Notes\n\nUse HBAR\./);
  assert.match(fs.readFileSync(path.join(dir, "AGENTS.md"), "utf8"), /\.buymychat\/packs\/notes-seller-buymychat-eth\.md: a BuyMyChat Pack/);
  assert.equal(JSON.parse(fs.readFileSync(reply.saved.replace(/\.md$/, ".json"), "utf8")).listing, LISTING);
  assert.equal(reply.paid?.usd, "0.25");

  const before = state.requests.length;
  await assert.rejects(buyer.buy(LISTING, "chats"), /doesn't sell Chats/);
  assert.equal(state.requests.length, before);
});

test("buy saves Chats as JSONL, one record per line, with the licence beside it", async () => {
  const { buyer, dir } = setup({ records: { "eth.buymychat.chats_price": "0.10" } });
  const reply = await buyer.buy(LISTING, "chats");
  assert.equal(reply.saved, path.join(dir, ".buymychat", "chats", "notes-seller-buymychat-eth.jsonl"));
  assert.equal(fs.readFileSync(reply.saved, "utf8"), '{"turn":1}\n{"turn":2}\n');
  assert.match(fs.readFileSync(String((reply as Record<string, unknown>).licence), "utf8"), /buymychat-chats-v1\n\nResearch use only\./);
  assert.equal(reply.paid?.usd, "0.10");
});

test("download again sends this device's signature, pays nothing, and says when the wallet never bought it", async () => {
  const bought = setup({ bought: true });
  const reply = await bought.buyer.download(LISTING, "pack");
  assert.match(String((reply as Record<string, unknown>).free), /downloaded again for free/);
  assert.match(fs.readFileSync(reply.saved.replace(/\.md$/, ".reference.md"), "utf8"), /# Notes again/);
  assert.equal(bought.state.payments, 0);

  const never = setup();
  await assert.rejects(never.buyer.download(LISTING, "pack"), /hasn't bought .* nothing to download again/);
  assert.equal(never.state.payments, 0);
});

test("purchases lists the wallet's purchases by its address, with HashScan links and no amounts", async () => {
  const { buyer } = setup({ env: { BUYMYCHAT_API_URL: "https://api.test" } });
  const reply = await buyer.purchases();
  assert.equal(reply.wallet, SELLER_WALLET.toLowerCase());
  assert.deepEqual(Object.keys(reply.purchases[0]!).sort(), ["at", "hashscan", "listing", "product"]);
});

test("an upfront payment's 503 (the Broker's refund) is final: no retry with a spent payment", async () => {
  const { buyer, state } = setup({ upfront: true, env: { BUYMYCHAT_MAX_SPEND: "0.01" } });
  state.paidStatus = 503;
  await assert.rejects(buyer.ask("Q"), /couldn't sell right now, so nothing was kept from your pocket: stand-in failure/);
  assert.equal(state.requests.filter((r) => r.paid).length, 1);
  state.paidStatus = 200;
  assert.equal((await buyer.ask("Q")).paid?.usd, "0.01"); // the refunded price went back under the cap
});

test("connect refuses or explains every case that can't open the MetaMask page", async () => {
  const offline = setup({ connected: false }).buyer;
  assert.match(await offline.connect("a.buymychat.eth", "b"), /not both/);
  await assert.rejects(offline.connect("alice.eth"), /Only your own <label>\.buymychat\.eth name works here/);
  await assert.rejects(offline.connect("nobody.buymychat.eth"), /isn't claimed yet\. To claim it for free, call connect with claimLabel "nobody"/);
  await assert.rejects(offline.connect(undefined, "seller"), /seller\.buymychat\.eth is already claimed/);
  await assert.rejects(offline.connect(undefined, "ab"), /3 to 32 characters/);
  assert.match(await setup().buyer.connect(), /^Connected as buyer\.buymychat\.eth/);
});

test("a device connected without a name can buy, picks up its wallet's name from the API, and says how to get one (BMC-90)", async () => {
  const env = { BUYMYCHAT_API_URL: "https://api.test" };
  const nameless = setup({ name: null, env });
  assert.match(await nameless.buyer.connect(), /^Connected for the wallet 0x7099.*no name yet: buying works\. To sell, call connect with claimLabel/);
  const status = (await nameless.buyer.status()) as Record<string, unknown>;
  assert.equal(status.name, null);
  assert.match(String(status.noName), /call connect with claimLabel/);
  assert.equal((await nameless.buyer.ask("Q")).paid?.usd, "0.01"); // buying needs no name
  assert.deepEqual(nameless.state.saved, []);

  // The wallet claimed a name in another client: the stored approval, re-sent, picks it up without a signature.
  const claimed = setup({ name: null, walletName: "buyer.buymychat.eth", env });
  assert.match(await claimed.buyer.connect(), /^Connected as buyer\.buymychat\.eth/);
  assert.equal(claimed.state.saved[0]?.name, "buyer.buymychat.eth");

  // A named device (every device connected before BMC-90) never asks the API again.
  const named = setup({ env });
  assert.match(await named.buyer.connect(), /^Connected as buyer\.buymychat\.eth/);
  assert.equal(named.state.registrations, 0);
});

test("topup draws on the refill budget with no popup, refuses more than it holds, and leaves the spend cap alone", async () => {
  // Over the budget: the wallet's refill check refuses it before any Hedera transaction is built.
  await assert.rejects(setup({ budgetHbar: 2 }).buyer.topup(5), /Top-up failed: Only 2 HBAR is left in the refill budget/);
  await assert.rejects(setup().buyer.topup(1), /Top-up failed: There's no refill budget/);
  // Within it, the device refills itself. Topping up isn't a purchase: the cap stays where it was, and still stops a buy above it.
  const refills: number[] = [];
  const refill: Deps["refill"] = async (_file, hbar) => (refills.push(hbar), { txId: "0.0.200@1796500000.000000002", budgetLeftHbar: 2 - hbar });
  const { buyer, state } = setup({ budgetHbar: 2, refill, env: { BUYMYCHAT_MAX_SPEND: "0.10" } });
  assert.deepEqual(await setup({ pocketTinybars: 10.1e8, refill }).buyer.topup(0.2).then((r) => (r as { balanceHbar: number }).balanceHbar), 10.3);
  refills.length = 0;
  assert.deepEqual(await buyer.topup(2), {
    name: "buyer.buymychat.eth",
    pocket: "0.0.200",
    toppedUpHbar: 2,
    balanceHbar: 12,
    budgetLeftHbar: 0,
    hashscan: "https://hashscan.io/testnet/transaction/0.0.200@1796500000.000000002",
  });
  assert.deepEqual(refills, [2]);
  assert.deepEqual((await buyer.balance()).session, { spentUsd: "0", maxSpendUsd: "0.10" });
  await assert.rejects(buyer.buy(LISTING, "pack"), /over its \$0\.1 cap/);
  assert.equal(state.payments, 0);
});

test("BUYMYCHAT_DEVICE picks this MCP's key file, so one machine can run two wallets; a bad name stops it at start", async (t) => {
  assert.equal(deviceName({}), "mcp");
  assert.equal(deviceName({ BUYMYCHAT_DEVICE: " mcp-buyer " }), "mcp-buyer");
  assert.throws(() => deviceName({ BUYMYCHAT_DEVICE: "../cli" }), /BUYMYCHAT_DEVICE must be lowercase letters, digits and hyphens/);
  assert.throws(() => deviceName({ BUYMYCHAT_DEVICE: "Buyer" }), /BUYMYCHAT_DEVICE/);

  // A second key, mcp-buyer.json, beside the default mcp.json that doesn't exist here.
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "bmc-mcp-device-"));
  const saved = process.env.XDG_CONFIG_HOME;
  t.after(() => (saved === undefined ? delete process.env.XDG_CONFIG_HOME : (process.env.XDG_CONFIG_HOME = saved)));
  process.env.XDG_CONFIG_HOME = home;
  const key: DeviceFile = {
    privateKey: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d", // Hardhat account 1's test key, never funded
    address: SELLER_WALLET,
    createdAt: "",
    name: "two.buymychat.eth",
    approval: { owner: SELLER_WALLET, device: SELLER_WALLET, expiresAt: 2_000_000_000, signature: "0x00" },
  };
  saveDevice(key, { device: "mcp-buyer", dir: path.join(home, "buymychat") });
  const deps = { ens: { text: async () => null, address: async () => null }, fetchFn: (async () => new Response("{}", { status: 404 })) as typeof fetch, env: {}, log: () => {} };
  assert.equal(((await createBuyer({ ...deps, deviceName: "mcp-buyer" }).status()) as { name: string }).name, "two.buymychat.eth");
  assert.match(String(await createBuyer(deps).status()), /Not connected yet/);
});
