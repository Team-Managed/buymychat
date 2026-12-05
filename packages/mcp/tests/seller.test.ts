import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chatHash, claudeCodeProjectDir, markMessagesImported, openGraphDb, upsertEdge, upsertNode, upsertProvenance, SIGNING_DOMAIN } from "@buymychat/vault";
import type { DeviceFile } from "@buymychat/wallet";
import { recoverTypedDataAddress } from "viem";
import { createBuyer, type Ens } from "../src/buyer.ts";
import { checkExtras, checkPrices, createSeller, listingLabel } from "../src/seller.ts";

// A stand-in API and ENS, and a draft listing "demo" in a temporary project: its own node, a chat, one clean decision
// and one whose quote still holds an email address.
const API = "https://api.test";
const SELLER = "seller.buymychat.eth";
const WALLET = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"; // Hardhat account 1: a throwaway test address
const LISTING = `demo.${SELLER}`;

type Setup = { members?: Record<string, string>; published?: string[]; withdrawStatus?: number };

function setup(options: Setup = {}) {
  const ens: Ens = { text: async (name, key) => (key === "eth.buymychat.members" ? (options.members?.[name] ?? null) : null), address: async () => null };
  const sent: Array<{ url: string; body: Record<string, unknown> | null }> = [];
  const fetchFn = (async (input: string, init?: RequestInit) => {
    const url = String(input);
    sent.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url === `${API}/api/l/${LISTING}/preview`) {
      return options.published ? Response.json({ nodes: options.published.map((id) => ({ id })) }) : Response.json({ error: "not published" }, { status: 404 });
    }
    if (url === `${API}/api/publish`) return Response.json({ listing: LISTING, nodes: 3 });
    if (url === `${API}/api/withdraw`) return Response.json({ ok: true }, { status: options.withdrawStatus ?? 200 });
    if (url.startsWith(`${API}/api/sales?`)) return Response.json({ sales: [{ listing: LISTING, kind: "ask", amount: "21826913", createdAt: "2026-12-06T00:00:00Z", hashscan: "https://hashscan.io/testnet/transaction/x" }] });
    return Response.json({ error: "not found" }, { status: 404 });
  }) as typeof fetch;
  const device: DeviceFile = {
    privateKey: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d", // Hardhat account 1's test key, never funded
    address: WALLET,
    createdAt: "",
    name: SELLER,
    approval: { owner: WALLET, device: WALLET, expiresAt: 2_000_000_000, signature: "0x00" },
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bmc-mcp-seller-"));
  const db = openGraphDb(undefined, dir);
  upsertNode(db, { id: "demo", type: "listing", title: "Demo listing", listing: "demo" });
  upsertNode(db, { id: "c1", type: "chat", title: "A chat" });
  upsertNode(db, { id: "d1", type: "decision", title: "Pay in HBAR", body: "Because the facilitator only takes HBAR.", listing: "demo" });
  upsertNode(db, { id: "d2", type: "decision", title: "Mail the team", listing: "demo" });
  upsertProvenance(db, { nodeId: "c1", chatHash: "h1", messageId: "m0", quote: "A chat" });
  upsertEdge(db, { src: "c1", dst: "demo", type: "BUILT_IN" });
  upsertEdge(db, { src: "c1", dst: "d1", type: "DECIDED_FOR" });
  upsertEdge(db, { src: "c1", dst: "d2", type: "DECIDED_FOR" });
  upsertProvenance(db, { nodeId: "d1", chatHash: "h1", messageId: "m1", quote: "Only [REDACTED:name] said HBAR works." });
  upsertProvenance(db, { nodeId: "d2", chatHash: "h1", messageId: "m2", quote: "Write to dev@example.com about it." });
  db.close();
  const deps = { ens, fetchFn, env: { BUYMYCHAT_API_URL: API }, device: () => device, log: () => {}, dir };
  const seller = createSeller(deps, createBuyer(deps));
  return { seller, sent, dir };
}

test("labels, prices and links are checked before anything is sent", () => {
  assert.equal(listingLabel("x402-hedera"), "x402-hedera");
  assert.throws(() => listingLabel("Has.Dots"), /isn't a listing label/);
  assert.throws(() => listingLabel("UPPER"), /isn't a listing label/);
  assert.deepEqual(checkPrices({ askPrice: "0.05", packPrice: undefined }), { askPrice: "0.05" });
  assert.throws(() => checkPrices({ askPrice: "0" }), /above 0/);
  assert.throws(() => checkPrices({ chatsPrice: "0.00001" }), /at most 4 decimals/);
  assert.deepEqual(checkExtras({ github: "Team-Managed/buymychat" }), { github: "https://github.com/Team-Managed/buymychat" });
  assert.equal(checkExtras({ github: "https://github.com/a/b.git" }).github, "https://github.com/a/b");
  assert.throws(() => checkExtras({ links: [{ label: "Docs", url: "http://insecure.test" }] }), /https/);
});

test("a chat already imported is never read again, and its nodes move to another listing with review_move", async () => {
  const { seller, dir, sent } = setup();
  process.env.CLAUDE_CONFIG_DIR = path.join(dir, "claude");
  const chats = claudeCodeProjectDir(dir);
  fs.mkdirSync(chats, { recursive: true });
  fs.writeFileSync(path.join(chats, "s1.jsonl"), JSON.stringify({ type: "user", uuid: "u1", sessionId: "s1", cwd: dir, message: { role: "user", content: "hi" } }) + "\n");
  const listed = (await seller.importChats("demo")) as { chats: Array<{ id: string }> };
  const hash = chatHash("claude-code", "s1");
  assert.deepEqual(listed.chats.map((chat) => chat.id), [hash]);

  const db = openGraphDb(undefined, dir);
  markMessagesImported(db, hash, ["u1"]); // imported earlier, into another listing
  upsertNode(db, { id: "other", type: "listing", title: "Another listing", listing: "other" });
  db.close();
  const again = (await seller.importChats("demo", undefined, ["s1"])) as { imported: Array<{ note?: string }> };
  assert.match(String(again.imported[0]?.note), /Already imported, with no new messages/);
  assert.equal(sent.some((call) => call.url.includes("/api/model/")), false, "no model call");

  const moved = await seller.reviewMove(["d1"], "other");
  assert.deepEqual([moved.listing, moved.stillProposed], ["other", 3]); // other, d1 and the chat d1 quotes
  assert.deepEqual((await seller.reviewList("demo")).nodes!.map((node) => node.id).sort(), ["c1", "d2", "demo"]);
  await assert.rejects(seller.reviewMove(["c1"], "other"), /Can't move c1/);
  delete process.env.CLAUDE_CONFIG_DIR;
});

test("review lists proposed nodes with their quotes, and approval needs a clean leak scan", async () => {
  const { seller } = setup();
  const list = await seller.reviewList("demo");
  assert.equal(list.proposed, 4);
  const d1 = list.nodes!.find((node) => node.id === "d1")!;
  assert.deepEqual(d1.quotes, [{ chat: "h1", quote: "Only [REDACTED:name] said HBAR works.", redacted: ["name"] }]);
  assert.match(String(list.nodes!.find((node) => node.id === "d2")!.cannotApprove), /email address/);

  // A node that isn't in the listing changes nothing, even next to valid ones.
  await assert.rejects(seller.reviewSet("demo", ["d1", "nope"], "approved"), /nope is not part of/);
  assert.equal((await seller.reviewList("demo")).proposed, 4);

  const approved = (await seller.reviewSet("demo", ["demo", "c1", "d1", "d2"], "approved")) as Record<string, unknown>;
  assert.equal(approved.approved, 3);
  assert.match(String(approved.refused), /Can't approve d2/);
  assert.equal((await seller.reviewSet("demo", ["d2"], "rejected")).stillProposed, 0);
});

test("publish refuses a project that doesn't list the seller, and a label that is a project", async () => {
  const { seller, sent } = setup({ members: { "team.other.buymychat.eth": "other.buymychat.eth" } });
  await assert.rejects(seller.publish({ listing: "demo", project: "team.other.buymychat.eth" }), /isn't a member of team\.other/);
  await assert.rejects(seller.publish({ listing: "demo", project: "nothing.other.buymychat.eth" }), /isn't a project/);
  const clash = setup({ members: { [LISTING]: SELLER } });
  await assert.rejects(clash.seller.publish({ listing: "demo" }), /is a project, so it can't also be a listing/);
  assert.equal([...sent, ...clash.sent].filter((request) => request.url.endsWith("/api/publish")).length, 0);
});

test("publish warns before replacing published nodes the draft lacks, then sends the signed approved nodes", async () => {
  const { seller, sent } = setup({ published: ["demo", "old-node"] });
  await seller.reviewSet("demo", ["demo", "c1", "d1"], "approved");
  const warned = await seller.publish({ listing: "demo", askPrice: "0.05" });
  assert.equal(warned.published, false);
  assert.match(String(warned.warning), /1 node\(s\) that this draft doesn't have/);
  assert.equal(sent.filter((request) => request.url.endsWith("/api/publish")).length, 0);

  const done = (await seller.publish({ listing: "demo", askPrice: "0.05", replace: true })) as Record<string, unknown>;
  assert.equal(done.published, true);
  const body = sent.find((request) => request.url.endsWith("/api/publish"))!.body!;
  assert.equal(body.listing, LISTING);
  assert.deepEqual((body.nodes as Array<{ id: string }>).map((node) => node.id).sort(), ["c1", "d1", "demo"]);
  assert.match(String(done.records), /isn't available in this version yet, so nothing was written/);
});

test("withdraw sends BMC-80's Withdraw message signed by this device, and says so when the route isn't there yet", async () => {
  const { seller, sent } = setup();
  await seller.withdraw("demo");
  const body = sent.find((request) => request.url.endsWith("/api/withdraw"))!.body as Record<string, string | number>;
  const signer = await recoverTypedDataAddress({
    domain: SIGNING_DOMAIN,
    types: { Withdraw: [{ name: "seller", type: "string" }, { name: "listing", type: "string" }, { name: "chat", type: "string" }, { name: "signedAt", type: "uint256" }] },
    primaryType: "Withdraw",
    message: { seller: String(body.seller), listing: String(body.listing), chat: String(body.chat), signedAt: BigInt(body.signedAt!) },
    signature: body.signature as `0x${string}`,
  });
  assert.equal(signer, WALLET);
  assert.equal(body.listing, LISTING);

  const missing = setup({ withdrawStatus: 404 });
  assert.match(String(await missing.seller.withdraw("demo")), /isn't available on our API yet, so nothing was withdrawn/);
});

test("sales show the product and HashScan link, never the amount", async () => {
  const { seller } = setup();
  const reply = await seller.sales();
  assert.equal(reply.count, 1);
  assert.deepEqual(Object.keys(reply.sales[0]!).sort(), ["at", "hashscan", "listing", "product"]);
});
