import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chatHash, claudeCodeProjectDir, markMessagesImported, openGraphDb, upsertEdge, upsertNode, upsertProvenance, SIGNING_DOMAIN } from "@buymychat/vault";
import type { DeviceFile } from "@buymychat/wallet";
import { recoverTypedDataAddress, toHex } from "viem";
import { createBuyer, type Ens } from "../src/buyer.ts";
import { chatTitle, createSeller, listingLabel, type SellerDeps } from "../src/seller.ts";

// A stand-in API and ENS, and a draft listing "demo" in a temporary project: its own node, a chat, one clean decision
// and one whose quote still holds an email address.
const API = "https://api.test";
const SELLER = "seller.buymychat.eth";
const WALLET = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"; // Hardhat account 1: a throwaway test address
const LISTING = `demo.${SELLER}`;

type Setup = { members?: Record<string, string>; published?: string[]; prices?: Record<string, string>; modelCall?: SellerDeps["modelCall"] };

function setup(options: Setup = {}) {
  const ens: Ens = {
    text: async (name, key) => (key === "eth.buymychat.members" ? (options.members?.[name] ?? null) : name === LISTING ? (options.prices?.[key] ?? null) : null),
    address: async () => null,
  };
  const sent: Array<{ url: string; body: Record<string, unknown> | null }> = [];
  const fetchFn = (async (input: string, init?: RequestInit) => {
    const url = String(input);
    sent.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url === `${API}/api/l/${LISTING}/preview`) {
      return options.published ? Response.json({ nodes: options.published.map((id) => ({ id })) }) : Response.json({ error: "not published" }, { status: 404 });
    }
    if (url === `${API}/api/publish`) return Response.json({ listing: LISTING, nodes: 3 });
    if (url === `${API}/api/withdraw`) return Response.json({ ok: true });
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
  // Every name looks registered on Sepolia, held by the seller's wallet, with that address as its resolver too.
  const ensClient = { readContract: async () => WALLET } as never;
  const signed: Array<{ title: string; calls: Array<{ to: string; data: string }> }> = [];
  const sign = async (input: { title: string; calls: Array<{ to: string; data: string }>; onUrl?: (url: string) => void }) => {
    signed.push(input);
    input.onUrl?.("http://127.0.0.1:1/token");
    return [];
  };
  const seller = createSeller({ ...deps, ensClient, sign: sign as never, ...(options.modelCall ? { modelCall: options.modelCall } : {}) }, createBuyer(deps));
  return { seller, sent, dir, signed };
}

test("labels are one normalized ENS label", () => {
  assert.equal(listingLabel("x402-hedera"), "x402-hedera");
  assert.throws(() => listingLabel("Has.Dots"), /isn't a listing label/);
  assert.throws(() => listingLabel("UPPER"), /isn't a listing label/);
  assert.throws(() => listingLabel("my app", "project"), /isn't a project label/);
  assert.throws(() => listingLabel("café"), /isn't a listing label/); // valid ENS, but publish's records rule refuses it
});

test("a bad price or link is refused before anything is published", async () => {
  const { seller, sent } = setup();
  await seller.reviewSet("demo", ["demo", "c1", "d1"], "approved");
  await assert.rejects(seller.publish({ listing: "demo", askPrice: "0" }), /positive USD amount/);
  await assert.rejects(seller.publish({ listing: "demo", links: [{ label: "Docs", url: "http://insecure.test" }] }), /https/);
  assert.equal(sent.filter((request) => request.url.endsWith("/api/publish")).length, 0);
});

test("a chat is imported once, from Claude Code or Codex; its nodes move to another listing and each listing publishes its own", async (t) => {
  // The model finds nothing new here; the nodes to move are the ones setup() drafted.
  const tasks: string[] = [];
  const modelCall = (async (task: string) => {
    tasks.push(task);
    const answer = task === "redact" ? { findings: [], tokens: [] } : { decisions: [], deadEnds: [], fixes: [], files: [], libraries: [] };
    return { finishReason: "stop", content: JSON.stringify(answer), refusal: undefined, inputTokens: 1, outputTokens: 1 };
  }) as unknown as SellerDeps["modelCall"];
  const { seller, dir, sent } = setup({ modelCall });
  const saved = { claude: process.env.CLAUDE_CONFIG_DIR, codex: process.env.CODEX_HOME };
  t.after(() => {
    for (const [name, value] of [["CLAUDE_CONFIG_DIR", saved.claude], ["CODEX_HOME", saved.codex]] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  process.env.CLAUDE_CONFIG_DIR = path.join(dir, "claude");
  process.env.CODEX_HOME = path.join(dir, "codex");
  const chats = claudeCodeProjectDir(dir);
  fs.mkdirSync(chats, { recursive: true });
  fs.writeFileSync(path.join(chats, "s1.jsonl"), JSON.stringify({ type: "user", uuid: "u1", sessionId: "s1", cwd: dir, message: { role: "user", content: "hi" } }) + "\n");
  // A synthetic Codex chat, run in this project.
  fs.mkdirSync(path.join(dir, "codex", "sessions"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "codex", "sessions", "rollout-2026-12-06T10-00-00-x.jsonl"),
    [
      { type: "session_meta", payload: { id: "cx1", cwd: dir } },
      { type: "response_item", payload: { type: "message", id: "cu1", role: "user", content: [{ type: "input_text", text: "Why HBAR?" }] } },
    ].map((line) => JSON.stringify(line)).join("\n") + "\n",
  );
  const listed = (await seller.importChats("demo")) as { chats: Array<{ id: string; source: string; title?: string }> };
  const hash = chatHash("claude-code", "s1");
  assert.deepEqual(listed.chats.map((chat) => [chat.id, chat.source]).sort(), [[chatHash("codex", "cx1"), "codex"], [hash, "claude-code"]].sort());
  assert.deepEqual(Object.fromEntries(listed.chats.map((chat) => [chat.source, chat.title])), { "claude-code": "hi", codex: "Why HBAR?" });
  const onlyCodex = (await seller.importChats("demo", undefined, undefined, undefined, "codex")) as { chats: Array<{ id: string }> };
  assert.deepEqual(onlyCodex.chats.map((chat) => chat.id), [chatHash("codex", "cx1")]);

  const first = (await seller.importChats("demo", undefined, ["s1", chatHash("codex", "cx1")])) as { imported: Array<{ note?: string }> };
  assert.equal(first.imported.length, 2);
  assert.ok(tasks.includes("redact") && tasks.includes("extract"), "the first import reads both chats");
  tasks.length = 0;
  // The same chat into another listing: nothing new to read, so no model call, and the new listing is made.
  const again = (await seller.importChats("other", "Another listing", ["s1"])) as { imported: Array<{ note?: string }> };
  assert.match(String(again.imported[0]?.note), /Already imported, with no new messages/);
  assert.deepEqual(tasks, [], "no model call");
  assert.equal(sent.some((call) => call.url.includes("/api/model/")), false);

  const moved = await seller.reviewMove(["d1"], "other");
  assert.equal(moved.listing, "other");
  assert.deepEqual((await seller.reviewList("demo")).nodes!.map((node) => node.id).sort(), ["c1", "d2", "demo"]);
  await assert.rejects(seller.reviewMove(["c1"], "other"), /Can't move c1/);

  // Each listing publishes only its own nodes. The chat goes only where an approved node quotes it: d1, now in other.
  await seller.reviewSet("demo", ["demo", "c1"], "approved");
  await seller.reviewSet("other", ["other", "c1", "d1"], "approved");
  await seller.publish({ listing: "demo", askPrice: "0.05" });
  await seller.publish({ listing: "other", askPrice: "0.05" });
  const bodies = sent.filter((request) => request.url.endsWith("/api/publish")).map((request) => request.body!);
  assert.deepEqual(
    bodies.map((body) => [body.listing, (body.nodes as Array<{ id: string }>).map((node) => node.id).sort()]),
    [[LISTING, ["demo"]], [`other.${SELLER}`, ["c1", "d1", "other"]]],
  );
});

test("import's chat titles: the agent's own title first, else the first typed message, redacted and cut short", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bmc-mcp-title-"));
  const file = path.join(dir, "s2.jsonl");
  const line = (record: object) => JSON.stringify({ sessionId: "s2", cwd: dir, ...record });
  const user = (uuid: string, content: string) => line({ type: "user", uuid, message: { role: "user", content } });
  const chat = { sessionId: "s2", chatHash: chatHash("claude-code", "s2"), projectId: "p", transcriptPath: file, source: "claude-code" as const };
  // A command wrapper is skipped; the first typed message is redacted, made one line and cut to 80 characters.
  fs.writeFileSync(file, [user("u1", "<command-name>/clear</command-name>"), user("u2", `Mail dev@example.com about the\n${"very ".repeat(30)}long plan`)].join("\n") + "\n");
  const typed = chatTitle(chat, { repoRoot: dir });
  assert.ok(typed);
  assert.ok(typed.startsWith("Mail ") && !typed.includes("dev@example.com") && !typed.includes("\n"), typed);
  assert.ok(typed.length <= 80 && typed.endsWith("…"), typed);
  // Rules-only redaction runs before a title is returned: an email, a home path and a key-like string never show.
  const secrets = path.join(dir, "s3.jsonl");
  fs.writeFileSync(secrets, user("u3", "Mail dev@example.com, open /Users/alice/notes.md, key sk-proj-ABCDEF1234567890abcd").replaceAll('"s2"', '"s3"') + "\n");
  assert.equal(
    chatTitle({ ...chat, sessionId: "s3", transcriptPath: secrets }, { repoRoot: dir }),
    "Mail [REDACTED:email], open [REDACTED:path], key [REDACTED:secret]",
  );
  // So does a discovered title.
  assert.equal(chatTitle({ ...chat, title: "Ask ops@example.com" }, { repoRoot: dir }), "Ask [REDACTED:email]");
  // Claude Code's own title wins, the latest one; a discovered title (Antigravity's) wins over both.
  fs.appendFileSync(file, [line({ type: "ai-title", aiTitle: "Old title" }), line({ type: "ai-title", aiTitle: "Pay sellers in HBAR" })].join("\n") + "\n");
  assert.equal(chatTitle(chat, { repoRoot: dir }), "Pay sellers in HBAR");
  assert.equal(chatTitle({ ...chat, title: "Antigravity's own" }, { repoRoot: dir }), "Antigravity's own");
  // A chat that can't be read gets no title instead of failing the list.
  assert.equal(chatTitle({ ...chat, transcriptPath: path.join(dir, "missing.jsonl") }, { repoRoot: dir }), undefined);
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
  // Then the seller's wallet writes the records, on a local MetaMask page.
  assert.match(String(done.ens), /Write demo\.seller\.buymychat\.eth's ENS records: open http:\/\/127\.0\.0\.1:1\/token .* on 0x7099/);
});

test("price writes only the prices that change, and returns the MetaMask link", async () => {
  const { seller, signed } = setup({ prices: { "eth.buymychat.ask_price": "0.01", "eth.buymychat.pack_price": "0.25" } });
  assert.match(await seller.price({ listing: "demo", askPrice: "0.05", packPrice: "0.250" }), /Change demo\.seller\.buymychat\.eth's prices: open http/);
  const data = signed[0]!.calls[0]!.data;
  assert.ok(data.includes(toHex("0.05").slice(2)), "the new Ask price");
  assert.ok(!data.includes(toHex("0.25").slice(2)), "the unchanged Pack price isn't rewritten");
  await assert.rejects(seller.price({ listing: "demo" }), /at least one price/);
});

test("price with nothing to change builds no transaction (BMC-87)", async () => {
  const { seller, signed } = setup({ prices: { "eth.buymychat.ask_price": "0.01" } });
  await assert.rejects(seller.price({ listing: "demo", askPrice: "0.01", chatsPrice: "" }), /Nothing to change: demo\.seller\.buymychat\.eth already has these prices/);
  assert.equal(signed.length, 0);
});

test("project_create and project_members return the MetaMask link with the right member list", async () => {
  const { seller, signed } = setup({ members: { "team.seller.buymychat.eth": "seller.buymychat.eth,old.buymychat.eth" } });
  assert.match(await seller.projectCreate({ label: "my-app", members: ["tyra.buymychat.eth"] }), /Create the project my-app\.seller\.buymychat\.eth: open http/);
  assert.ok(signed[0]!.calls.at(-1)!.data.includes(toHex("seller.buymychat.eth,tyra.buymychat.eth").slice(2)), "the seller is the first member");
  await assert.rejects(seller.projectCreate({ label: "team" }), /already a project/);

  assert.match(await seller.projectMembers({ project: "team.seller.buymychat.eth", add: ["tyra.buymychat.eth"], remove: ["old.buymychat.eth"] }), /seller\.buymychat\.eth, old\.buymychat\.eth → seller\.buymychat\.eth, tyra\.buymychat\.eth/);
  assert.ok(signed[1]!.calls[0]!.data.includes(toHex("seller.buymychat.eth,tyra.buymychat.eth").slice(2)));
  await assert.rejects(seller.projectMembers({ project: "team.seller.buymychat.eth", remove: ["seller.buymychat.eth", "old.buymychat.eth"] }), /at least one member/);
});

test("withdraw sends the seller's signed Withdraw, and clears the ENS records only when asked", async () => {
  const { seller, sent, signed } = setup();
  const reply = await seller.withdraw("demo");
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
  assert.match(String(reply.ens), /ENS records stay/);
  assert.equal(signed.length, 0);
  assert.match(String((await seller.withdraw("demo", undefined, true)).ens), /Clear demo\.seller\.buymychat\.eth's ENS records: open http/);
});

test("sales show the product and HashScan link, never the amount", async () => {
  const { seller } = setup();
  const reply = await seller.sales();
  assert.equal(reply.count, 1);
  assert.deepEqual(Object.keys(reply.sales[0]!).sort(), ["at", "hashscan", "listing", "product"]);
});

test("a bad price is reported before the connection check, so an agent that isn't connected still learns it", async () => {
  const ens: Ens = { text: async () => null, address: async () => null };
  const deps = { ens, fetchFn: (async () => Response.json({})) as typeof fetch, env: { BUYMYCHAT_API_URL: API }, device: () => null, log: () => {} };
  const seller = createSeller(deps, createBuyer(deps));
  await assert.rejects(seller.price({ listing: "demo", askPrice: "free" }), /The Ask price "free" must be a positive USD amount/);
  await assert.rejects(seller.publish({ listing: "demo", packPrice: "0" }), /The Pack price "0" must be a positive USD amount/);
  await assert.rejects(seller.price({ listing: "demo", askPrice: "0.05" }), /isn't connected yet/);
});

test("a device connected without a name can't sell until its wallet has one, and is told how to get one (BMC-90)", async () => {
  const ens: Ens = { text: async () => null, address: async () => null };
  const device = {
    privateKey: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d" as const, // Hardhat account 1's test key, never funded
    address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8" as const,
    createdAt: "",
    approval: { owner: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8" as const, device: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8" as const, expiresAt: 2_000_000_000, signature: "0x00" as const },
  };
  // The API says the wallet has no name yet.
  const fetchFn = (async (url: string) => (String(url).endsWith("/api/devices") ? Response.json({ name: null }) : Response.json({}))) as typeof fetch;
  const deps = { ens, fetchFn, env: { BUYMYCHAT_API_URL: API }, device: () => device, save: () => {}, log: () => {} };
  const seller = createSeller(deps, createBuyer(deps));
  await assert.rejects(seller.myListings(), /Selling needs your own <label>\.buymychat\.eth name.*call connect with claimLabel/);
  await assert.rejects(seller.price({ listing: "demo", askPrice: "0.05" }), /Selling needs your own <label>\.buymychat\.eth name/);
});
