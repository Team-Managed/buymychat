import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MIRROR_URL, saveDevice, type DeviceFile } from "@buymychat/wallet";
import { SIGNED_TYPES, SIGNING_DOMAIN } from "@buymychat/vault";
import { recoverTypedDataAddress } from "viem";
import { encodePaymentRequiredHeader, encodePaymentResponseHeader } from "@x402/core/http";
import type { PaymentPayload } from "@x402/core/types";
import { BROKER } from "buymychat-mcp/buyer";
import { cliWords, createSession, priceArgv, type Context } from "../src/commands.ts";

// A stand-in API, ENS and mirror node: one listing selling an Ask at $0.01 and Chats at $1, with 1 HBAR = $0.05.
const LISTING = "notes.seller.buymychat.eth";
const WALLET = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"; // Hardhat account 1: a throwaway test address
const API = "https://api.test";

function setup(options: { answer?: boolean; env?: NodeJS.ProcessEnv; owned?: boolean } = {}) {
  const records: Record<string, string> = { url: `${API}/api/l/${LISTING}`, "eth.buymychat.ask_price": "0.01", "eth.buymychat.chats_price": "1", "eth.buymychat.pack_price": "0.25" };
  const state = { payments: 0, asked: [] as string[], printed: [] as string[], urls: [] as string[], signed: [] as boolean[], bodies: [] as Array<{ url: string; body: unknown }> };
  const fetchFn = (async (input: string, init?: RequestInit) => {
    const url = String(input);
    state.urls.push(url);
    if (url === `${MIRROR_URL}/network/exchangerate`) return Response.json({ current_rate: { cent_equivalent: 5, hbar_equivalent: 1 } });
    if (url === `${MIRROR_URL}/accounts/0.0.900`) return Response.json({ account: "0.0.900", evm_address: WALLET.toLowerCase(), balance: { balance: 0 } });
    if (url === `${MIRROR_URL}/accounts/0.0.200`) return Response.json({ account: "0.0.200", balance: { balance: 100e8 } });
    if (url.startsWith(`${API}/api/listings?`)) return Response.json({ listings: [{ listing: LISTING, title: "Notes", seller: "seller.buymychat.eth", synthetic: true, nodeCount: 3, publishedAt: "2026-12-06T01:00:00Z" }] });
    if (url === `${API}/api/withdraw`) {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      state.bodies.push({ url, body });
      return Response.json({ ok: true, listing: body.listing, ...(body.chat ? { chat: body.chat } : {}) });
    }
    if (url.startsWith(`${API}/api/sales?`)) return Response.json({ sales: [{ listing: LISTING, kind: "ask", amount: "20000000", createdAt: "2026-12-06T02:00:00Z", hashscan: "https://hashscan.io/testnet/transaction/x" }], next: "41" });
    const product = url.endsWith("/chats") ? "chats" : url.endsWith("/pack") ? "pack" : "ask";
    state.signed.push(new Headers(init?.headers).has("BUYMYCHAT-SIGNATURE"));
    if (product === "pack" && options.owned && new Headers(init?.headers).has("BUYMYCHAT-SIGNATURE")) return Response.json({ listing: LISTING, markdown: "# Notes v2", nodes: [] });
    if (!new Headers(init?.headers).has("PAYMENT-SIGNATURE")) {
      const accepted = { scheme: "exact", network: "hedera:testnet" as const, asset: "0.0.0", amount: { chats: "2000000000", pack: "500000000", ask: "20000000" }[product], payTo: "0.0.900", maxTimeoutSeconds: 120, extra: {} };
      const required = encodePaymentRequiredHeader({ x402Version: 2, error: "Payment required", resource: { url, description: "", mimeType: "application/json" }, accepts: [accepted] });
      return Response.json({ error: "Payment required" }, { status: 402, headers: { "PAYMENT-REQUIRED": required } });
    }
    const settled = encodePaymentResponseHeader({ success: true, transaction: "0.0.200@1796500000.000000001", network: "hedera:testnet", payer: "0.0.200" });
    const body = product === "chats" ? { listing: LISTING, licence: "buymychat-chats-v1", licenceText: "# Licence", count: 2, records: [{ id: "a" }, { id: "b" }], synthetic: true } : { answer: "Use HBAR [node:a1]\u001b]52;c;cm0gLXJm\u0007", citations: [{ nodeId: "a1", type: "fix", title: "Pay in HBAR" }] };
    return Response.json(body, { headers: { "PAYMENT-RESPONSE": settled } });
  }) as typeof fetch;
  const device: DeviceFile = {
    privateKey: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d", // Hardhat account 1's test key, never funded
    address: WALLET,
    createdAt: "",
    name: "buyer.buymychat.eth",
    approval: { owner: WALLET, device: WALLET, expiresAt: 2_000_000_000, signature: "0x00" },
    pocket: "0.0.200",
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bmc-cli-"));
  const ctx: Context = {
    // Asks go to the Broker (BMC-92): here it answers at the same stand-in route and is paid at the same address.
    ens: { text: async (name, key) => (name === LISTING || name === BROKER ? (records[key] ?? null) : null), address: async (name) => (name === "seller.buymychat.eth" || name === BROKER ? WALLET : null) },
    fetchFn,
    env: { BUYMYCHAT_API_URL: API, ...options.env },
    device: () => device,
    pay: async (_device, accepted, resource) => {
      state.payments++;
      return { x402Version: 2, accepted, resource, payload: { transaction: "signed" } } as PaymentPayload;
    },
    confirm: async (question) => {
      state.asked.push(question);
      return options.answer ?? true;
    },
    print: (line) => state.printed.push(line),
    dir,
  };
  return { session: createSession(ctx), state, dir };
}

test("ask shows the exact HBAR price and pays only after a yes; --yes skips the question", async () => {
  const declined = setup({ answer: false });
  await assert.rejects(declined.session.run(["ask", "How do I pay?"]), /Not paid/);
  assert.deepEqual(declined.state.asked, ["Pay 0.2 HBAR from this device's pocket for the Broker's answer across all listings?"]);
  assert.equal(declined.state.payments, 0);

  const { session, state } = setup();
  assert.equal(await session.run(["ask", "How do I pay?", "--yes"]), 0);
  assert.deepEqual(state.asked, []);
  assert.equal(state.payments, 1);
  assert.doesNotMatch(state.printed.join("\n"), /\u001b\]52/); // a seller's escape code never reaches the terminal
  assert.match(state.printed.join("\n"), /\\u001b\]52;c;cm0gLXJm\\u0007/);
  assert.match(state.printed.join("\n"), /Use HBAR[\s\S]*Pay in HBAR[\s\S]*Paid 0\.2 HBAR \(\$0\.01\): https:\/\/hashscan\.io\/testnet\/transaction\/0\.0\.200@/);
});

test("the session's spend cap counts every purchase, and its error speaks to CLI users", async () => {
  const { session, state } = setup({ env: { BUYMYCHAT_MAX_SPEND: "0.01" } });
  await session.run(["ask", "One", "--yes"]);
  const error = await session.run(["ask", "Two", "--yes"]).catch((e: Error) => e);
  assert.match(cliWords(String((error as Error).message)), /over its \$0\.01 cap \(BUYMYCHAT_MAX_SPEND\)\. Run again with a higher BUYMYCHAT_MAX_SPEND/);
  assert.equal(state.payments, 1);
});

test("a device that skipped funding is sent to the connect page, not to topup, which only draws on the budget (BMC-90)", () => {
  const said = cliWords("This device's pocket isn't funded yet, so it can't pay. Call topup to fund it in MetaMask.");
  assert.equal(said, "This device's pocket isn't funded yet, so it can't pay. Run: buymychat connect, and fund it on the page.");
});

test("buy chats saves the records as JSONL with the licence beside it", async () => {
  const { session, state, dir } = setup({ env: { BUYMYCHAT_MAX_SPEND: "5" } });
  assert.equal(await session.run(["buy", LISTING, "chats", "--yes", "--json"]), 0);
  const out = JSON.parse(state.printed.join("\n"));
  assert.equal(out.saved, path.join(dir, ".buymychat", "chats", "notes-seller-buymychat-eth.jsonl"));
  assert.equal(fs.readFileSync(out.saved, "utf8"), '{"id":"a"}\n{"id":"b"}\n');
  assert.equal(fs.readFileSync(out.licence, "utf8"), "buymychat-chats-v1\n\n# Licence\n");
});

test("listings and sales read this device's name; --json prints the raw reply; unknown flags and products stop", async () => {
  const { session, state } = setup();
  await session.run(["listings"]);
  assert.match(state.urls.find((u) => u.includes("/api/listings"))!, /seller=buyer\.buymychat\.eth/);
  assert.match(state.printed.join("\n"), /\[Synthetic\] Notes[\s\S]*Ask \$0\.01 · Pack \$0\.25 · Chats \$1/);
  state.printed.length = 0;
  await session.run(["sales", "--json"]);
  assert.equal(JSON.parse(state.printed.join("\n")).next, "41");
  await assert.rejects(session.run(["sales", "--seller", "x"]), /Unknown option '--seller'/);
  await assert.rejects(session.run(["buy", LISTING, "everything"]), /buy <listing> pack\|chats/);
  await session.run(["purchases", "--json"]);
  assert.match(state.urls.at(-1)!, new RegExp(`/api/sales\\?buyer=${WALLET}$`));
  assert.equal(await session.run(["import"]), null); // the vault's CLI runs it
});

test("a Pack this wallet already bought comes again free; download never pays for one it didn't buy", async () => {
  const owned = setup({ owned: true });
  assert.equal(await owned.session.run(["download", LISTING, "pack"]), 0);
  assert.equal(owned.state.payments, 0);
  assert.match(owned.state.printed.join("\n"), /downloaded again for free/);
  // The Pack's full notes sit beside the short summary (BMC-77).
  assert.match(fs.readFileSync(path.join(owned.dir, ".buymychat", "packs", "notes-seller-buymychat-eth.reference.md"), "utf8"), /# Notes v2/);
  // buy sends the same signature, so buying again never charges twice.
  owned.state.printed.length = 0;
  await owned.session.run(["buy", LISTING, "pack"]);
  assert.deepEqual([owned.state.payments, owned.state.asked], [0, []]);
  assert.match(owned.state.printed.join("\n"), /already bought it/);

  const stranger = setup();
  await assert.rejects(stranger.session.run(["download", LISTING, "pack"]), /hasn't bought notes\.seller\.buymychat\.eth's pack, so there's nothing to download again\. Buy it with buymychat buy/);
  assert.deepEqual([stranger.state.payments, stranger.state.asked], [0, []]);
  assert.ok(stranger.state.signed.every(Boolean));
});

test("withdraw asks first, then posts the seller's signed withdrawal; a no withdraws nothing", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "bmc-cli-home-"));
  const key = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"; // Hardhat account 1's test key
  saveDevice({ privateKey: key, address: WALLET, createdAt: "", name: "seller.buymychat.eth", approval: { owner: WALLET, device: WALLET, expiresAt: 2_000_000_000, signature: "0x00" } }, { dir: path.join(home, "buymychat") });
  const env = { XDG_CONFIG_HOME: home, SELLER_ENS_NAME: "seller.buymychat.eth" };

  const declined = setup({ answer: false, env });
  await assert.rejects(declined.session.run(["withdraw", "notes"]), /Nothing was withdrawn/);
  assert.match(declined.state.asked[0]!, /Withdraw notes\.seller\.buymychat\.eth\? It comes off sale for everyone/);
  assert.equal(declined.state.urls.some((u) => u.endsWith("/api/withdraw")), false);

  const { session, state } = setup({ env });
  await session.run(["withdraw", "notes", "--chat", "aaaa0000aaaa0000"]);
  assert.match(state.asked[0]!, /Take chat aaaa0000aaaa0000 out of notes\.seller\.buymychat\.eth's Chats\?/);
  const sent = state.bodies.find((b) => b.url === `${API}/api/withdraw`)!.body as Record<string, unknown>;
  assert.deepEqual([sent.seller, sent.listing, sent.chat], ["seller.buymychat.eth", "notes.seller.buymychat.eth", "aaaa0000aaaa0000"]);
  const signer = await recoverTypedDataAddress({ domain: SIGNING_DOMAIN, types: SIGNED_TYPES, primaryType: "Withdraw", message: { seller: "seller.buymychat.eth", listing: "notes.seller.buymychat.eth", chat: "aaaa0000aaaa0000", signedAt: BigInt(sent.signedAt as number) }, signature: sent.signature as `0x${string}` });
  assert.equal(signer, WALLET);
  fs.rmSync(home, { recursive: true, force: true });
});

test("price names only the prices given, and --pack \"\" stops selling the Pack", () => {
  assert.equal(priceArgv("notes.seller.buymychat.eth", {}), null);
  assert.deepEqual(priceArgv("notes.seller.buymychat.eth", { ask: "0.02" }), ["price", "notes.seller.buymychat.eth", "--ask", "0.02"]);
  assert.deepEqual(priceArgv("notes.seller.buymychat.eth", { pack: "", chats: "1" }), ["price", "notes.seller.buymychat.eth", "--pack", "", "--chats", "1"]);
});

test("project members --add and --remove rewrite the members record from the seller's wallet", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "bmc-cli-home-"));
  saveDevice({ privateKey: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d", address: WALLET, createdAt: "", name: "seller.buymychat.eth", approval: { owner: WALLET, device: WALLET, expiresAt: 2_000_000_000, signature: "0x00" } }, { dir: path.join(home, "buymychat") });
  const { state } = setup();
  const signed: Array<{ title: string; calls: number; wallet: string }> = [];
  // A stand-in Sepolia: every name exists, with the same resolver.
  const resolver = "0x0000000000000000000000000000000000000abc";
  const chain = { readContract: async ({ functionName }: { functionName: string }) => (functionName === "findExpiry" ? 0n : resolver) } as never;
  const withEns = createSession({
    ens: { text: async (name, key) => (name === "tools.seller.buymychat.eth" && key === "eth.buymychat.members" ? "seller.buymychat.eth,bob.buymychat.eth" : null), address: async () => null },
    fetchFn: fetch,
    env: { XDG_CONFIG_HOME: home, SELLER_ENS_NAME: "seller.buymychat.eth", BUYMYCHAT_API_URL: API },
    device: () => null,
    confirm: async () => true,
    print: (line) => state.printed.push(line),
    chain,
    sign: async (title, calls, wallet) => (signed.push({ title, calls: calls.length, wallet }), ["0xaa"]),
  });
  state.printed.length = 0;
  await withEns.run(["project", "members", "tools", "--add", "carol.buymychat.eth", "--remove", "bob.buymychat.eth", "--json"]);
  const out = JSON.parse(state.printed.join("\n"));
  assert.deepEqual(out.members, ["seller.buymychat.eth", "carol.buymychat.eth"]);
  assert.deepEqual(signed, [{ title: "Change the members of tools.seller.buymychat.eth", calls: 1, wallet: WALLET }]);
  assert.deepEqual(out.transactions, ["https://sepolia.etherscan.io/tx/0xaa"]);
  fs.rmSync(home, { recursive: true, force: true });
});

test("project create builds the project's records with the seller as first member and sends them from the wallet", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "bmc-cli-home-"));
  saveDevice({ privateKey: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d", address: WALLET, createdAt: "", name: "seller.buymychat.eth", approval: { owner: WALLET, device: WALLET, expiresAt: 2_000_000_000, signature: "0x00" } }, { dir: path.join(home, "buymychat") });
  const printed: string[] = [];
  const signed: string[] = [];
  const asked: string[] = [];
  const session = createSession({
    ens: { text: async () => null, address: async () => null },
    // GET /api/l/<name> answers 404: the project's name isn't taken by a listing.
    fetchFn: (async (url: string) => (asked.push(String(url)), Response.json({ error: "not published" }, { status: 404 }))) as typeof fetch,
    env: { XDG_CONFIG_HOME: home, SELLER_ENS_NAME: "seller.buymychat.eth", BUYMYCHAT_API_URL: API },
    device: () => null,
    confirm: async () => true,
    print: (line) => printed.push(line),
    // A stand-in Sepolia where the seller's wallet already holds every name, with one resolver.
    chain: { readContract: async ({ functionName }: { functionName: string }) => (functionName === "findExpiry" ? 0n : functionName === "findOwner" ? WALLET : "0x0000000000000000000000000000000000000abc") } as never,
    sign: async (title, calls, wallet) => (signed.push(`${title} (${calls.length} call) from ${wallet}`), ["0xbb"]),
  });
  await session.run(["project", "create", "tools", "--members", "bob.buymychat.eth", "--json"]);
  const out = JSON.parse(printed.join("\n"));
  assert.equal(out.project, "tools.seller.buymychat.eth");
  assert.deepEqual(out.members, ["seller.buymychat.eth", "bob.buymychat.eth"]);
  assert.deepEqual(signed, [`Create the project tools.seller.buymychat.eth (1 call) from ${WALLET}`]);
  assert.deepEqual(asked, [`${API}/api/l/tools.seller.buymychat.eth`]);
  fs.rmSync(home, { recursive: true, force: true });
});

test("asking one listing explains that Asks go through the Broker, and pays nothing (BMC-92)", async () => {
  const { session, state } = setup();
  await assert.rejects(session.run(["ask", LISTING, "How do I pay?", "--yes"]), /Asks are sold through the Broker[\s\S]*buymychat ask "How do I pay\?"[\s\S]*buy .* pack/);
  assert.equal(state.payments, 0);
});
