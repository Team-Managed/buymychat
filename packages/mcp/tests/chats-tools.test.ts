import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chatHash, claudeCodeProjectDir, SIGNED_TYPES, SIGNING_DOMAIN, type callModel } from "@buymychat/vault";
import type { DeviceFile } from "@buymychat/wallet";
import { recoverTypedDataAddress } from "viem";
import { createBuyer, type Ens } from "../src/buyer.ts";
import { createChatsTools } from "../src/chats-tools.ts";
import { createSeller } from "../src/seller.ts";

// One of the project's Claude Code chats, a stand-in API and a model that finds nothing to redact.
const API = "https://api.test";
const SELLER = "seller.buymychat.eth";
const WALLET = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"; // Hardhat account 1: a throwaway test address

function setup(t: test.TestContext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bmc-mcp-chats-"));
  process.env.CLAUDE_CONFIG_DIR = path.join(dir, "claude");
  t.after(() => {
    delete process.env.CLAUDE_CONFIG_DIR;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const folder = claudeCodeProjectDir(dir);
  fs.mkdirSync(folder, { recursive: true });
  const line = (role: "user" | "assistant", uuid: string, parentUuid: string | null, content: string) =>
    JSON.stringify({ type: role, uuid, parentUuid, sessionId: "s1", cwd: dir, timestamp: "2026-12-06T01:00:00Z", message: { role, content } });
  fs.writeFileSync(path.join(folder, "s1.jsonl"), [line("user", "u1", null, "Why pay in HBAR?"), line("assistant", "a1", "u1", "The facilitator only takes HBAR.")].join("\n") + "\n");

  const sent: Array<{ url: string; body: Record<string, unknown> }> = [];
  const fetchFn = (async (input: string, init?: RequestInit) => {
    sent.push({ url: String(input), body: JSON.parse(String(init?.body ?? "null")) });
    return Response.json({ ok: true, listing: `demo.${SELLER}`, chatHash: chatHash("claude-code", "s1"), bytes: 1, listingBytes: 1 });
  }) as typeof fetch;
  const ens: Ens = { text: async () => null, address: async () => null };
  const device: DeviceFile = {
    privateKey: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d", // Hardhat account 1's test key, never funded
    address: WALLET,
    createdAt: "",
    name: SELLER,
    approval: { owner: WALLET, device: WALLET, expiresAt: 2_000_000_000, signature: "0x00" },
  };
  const deps = { ens, fetchFn, env: { BUYMYCHAT_API_URL: API }, device: () => device, log: () => {}, dir };
  const modelCall = (async () => ({ content: JSON.stringify({ findings: [], tokens: [] }), finishReason: "stop", inputTokens: 1, outputTokens: 1 })) as unknown as typeof callModel;
  const chats = createChatsTools({ seller: createSeller(deps, createBuyer(deps)), fetchFn, modelCall });
  return { chats, sent, dir };
}

test("chats_prepare writes the reviewed file and its sha256 on this machine, and uploads nothing", async (t) => {
  const { chats, sent, dir } = setup(t);
  const prepared = (await chats.prepare("s1")) as { chat: string; sha256: string; file: string; review: string; warning: string };
  assert.equal(prepared.chat, chatHash("claude-code", "s1"));
  assert.match(prepared.sha256, /^[0-9a-f]{64}$/);
  assert.ok(fs.existsSync(path.join(dir, prepared.file)) && fs.existsSync(path.join(dir, prepared.review)));
  assert.match(prepared.warning, /sells the whole chat/);
  assert.equal(sent.length, 0, "nothing leaves before approval");
  await assert.rejects(chats.prepare("someone-else"), /isn't one of this project's chats/);
});

test("chats_approve needs the exact prepared file, then records the consent and uploads it signed by this device", async (t) => {
  const { chats, sent, dir } = setup(t);
  const { chat, sha256, file } = (await chats.prepare("s1")) as { chat: string; sha256: string; file: string };
  const approve = (overrides: Partial<{ listing: string; chat: string; sha256: string; consent: string[] }> = {}) =>
    chats.approve({ listing: "demo", chat, sha256, consent: ["Kunal"], ...overrides });

  await assert.rejects(approve({ chat: "../../etc/passwd" }), /isn't a chat id/);
  await assert.rejects(approve({ sha256: "0".repeat(64) }), /sha256 changed since chats_prepare/);
  fs.appendFileSync(path.join(dir, file), "edited\n");
  await assert.rejects(approve(), /sha256 changed since chats_prepare/, "a file edited after the user saw it");
  assert.equal(sent.length, 0);

  const { sha256: fresh } = (await chats.prepare("s1")) as { sha256: string };
  await assert.rejects(approve({ sha256: fresh, consent: [] }), /Name everyone in the chat/);
  const done = await approve({ sha256: fresh });
  assert.equal(done.ok, true);
  assert.deepEqual(done.consent, ["Kunal"]);

  assert.deepEqual(sent.map((s) => s.url), [`${API}/api/publish/chat`]);
  const body = sent[0]!.body as { seller: string; listing: string; chatHash: string; sha256: string; contentHash: `0x${string}`; signedAt: number; signature: `0x${string}` };
  assert.deepEqual([body.seller, body.listing, body.chatHash, body.sha256], [SELLER, `demo.${SELLER}`, chat, fresh]);
  const signer = await recoverTypedDataAddress({
    domain: SIGNING_DOMAIN,
    types: SIGNED_TYPES,
    primaryType: "PublishChat",
    message: { seller: body.seller, listing: body.listing, chatHash: body.chatHash, contentHash: body.contentHash, signedAt: BigInt(body.signedAt) },
    signature: body.signature,
  });
  assert.equal(signer, WALLET);
  const approvals = JSON.parse(fs.readFileSync(path.join(dir, "data", "chat-approvals.json"), "utf8")) as Array<{ chatHash: string; sha256: string }>;
  assert.deepEqual(approvals.map((a) => [a.chatHash, a.sha256]), [[chat, fresh]], "the same approvals file as the CLI");
});
