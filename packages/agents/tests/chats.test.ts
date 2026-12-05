import test from "node:test";
import assert from "node:assert/strict";
import { isAddressEqual } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sha256Text, signPublishChat } from "@buymychat/vault";
import { handlePreview } from "../src/free.ts";
import { handlePublishChat } from "../src/publish.ts";
import { getChatsDatasheet, getChatsRecords, replaceListing, type ListingRows } from "../src/store.ts";
import { chatRecord, testSql } from "./helpers.ts";

// Throwaway test keys (Hardhat accounts 0 and 1). Never fund them.
const SELLER_KEY = privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
const STRANGER = privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d");
const SELLER = "kunal.buymychat.eth";
const LISTING = `x402.${SELLER}`;
const CHAT = "aaaa0000aaaa0000";
const isController = async (name: string, signer: `0x${string}`) => name === SELLER && isAddressEqual(signer, SELLER_KEY.address);

function listingRows(chats: string[], overrides: Partial<ListingRows> = {}): ListingRows {
  return {
    seller: SELLER,
    featureId: "feat",
    project: `buymychat.${SELLER}`,
    listing: LISTING,
    synthetic: false,
    contentHash: "0xabc",
    nodes: [
      { id: "feat", type: "feature", title: "x402 on Hedera", body: "", data: {}, createdAt: "2026-12-05T10:00:00Z" },
      { id: "dec", type: "decision", title: "Settle in HBAR", body: "why", data: {}, createdAt: "2026-12-05T10:00:00Z" },
    ],
    edges: [],
    provenance: chats.map((chatHash, i) => ({ nodeId: "dec", chatHash, messageId: `m${i}`, quote: "q" })),
    ...overrides,
  };
}

const upload = (jsonl: string, overrides: { chatHash?: string; listing?: string; sha256?: string } = {}, key = SELLER_KEY) =>
  signPublishChat({ seller: SELLER, listing: overrides.listing ?? LISTING, chatHash: overrides.chatHash ?? CHAT, sha256: overrides.sha256 ?? sha256Text(jsonl), jsonl }, key);

test("POST /api/publish/chat stores an approved chat once per seller and links it to the listing", async (t) => {
  const sql = await testSql();
  t.after(() => sql.close());
  const deps = { sql, verify: { isController } };
  const jsonl = `${JSON.stringify(chatRecord(CHAT))}\n`;

  assert.equal((await handlePublishChat(await upload(jsonl), deps)).status, 404, "the listing's nodes go first");
  await replaceListing(sql, listingRows([CHAT]));

  const ok = await handlePublishChat(await upload(jsonl), deps);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.bytes, Buffer.byteLength(JSON.stringify([chatRecord(CHAT)])));
  // A new version replaces the old one; the chat stays one row.
  const v2 = `${JSON.stringify(chatRecord(CHAT, "Why HBAR, again?"))}\n`;
  assert.equal((await handlePublishChat(await upload(v2), deps)).status, 200);
  assert.equal((await sql.query("SELECT count(*)::int AS n FROM chats"))[0]!.n, 1);
  assert.deepEqual((await getChatsRecords(sql, LISTING)).map((r) => r.messages[0]!.content), ["Why HBAR, again?"]);
  const datasheet = { count: 1, turns: 2, toolCalls: 0, inputTokens: 5, outputTokens: 3, redactions: 1, licence: "buymychat-chats-v1", sources: { "claude-code": 1 }, synthetic: false };
  assert.deepEqual(await getChatsDatasheet(sql, LISTING), datasheet);
  // The free preview carries the datasheet, never a record.
  const preview = await handlePreview(sql, LISTING);
  assert.deepEqual(preview.body.chats, datasheet);
  assert.equal(JSON.stringify(preview.body).includes("Why HBAR"), false);

  // A synthetic chat shows as synthetic before anyone pays, even in a listing that isn't (AGENTS.md rule 1).
  const dummy = `${JSON.stringify({ ...chatRecord(CHAT), synthetic: true })}\n`;
  assert.equal((await handlePublishChat(await upload(dummy), deps)).status, 200);
  assert.equal((await getChatsDatasheet(sql, LISTING))?.synthetic, true);

  // Rule 6, at read time too: once no node quotes the chat, it isn't sold with the listing.
  await replaceListing(sql, listingRows([]));
  assert.equal(await getChatsDatasheet(sql, LISTING), null);
  assert.equal("chats" in (await handlePreview(sql, LISTING)).body, false);
  assert.deepEqual(await getChatsRecords(sql, LISTING), []);
});

test("an upload is refused when it isn't the approved file, isn't quoted, isn't a chats record, leaks, or is too big", async (t) => {
  const sql = await testSql();
  t.after(() => sql.close());
  const deps = { sql, verify: { isController } };
  await replaceListing(sql, listingRows([CHAT, "bbbb0000bbbb0000"]));
  const jsonl = `${JSON.stringify(chatRecord(CHAT))}\n`;
  const status = async (signed: Promise<unknown>, extra: Partial<typeof deps & { maxChatsBytes: number }> = {}) =>
    (await handlePublishChat(await signed, { ...deps, ...extra })).status;

  assert.equal(await status(upload(jsonl, { sha256: sha256Text("the approved file") })), 409, "changed since approval");
  assert.equal(await status(upload(jsonl, {}, STRANGER)), 403, "not the seller's key");
  const other = `${JSON.stringify(chatRecord("cccc0000cccc0000"))}\n`;
  assert.equal(await status(upload(other, { chatHash: "cccc0000cccc0000" })), 403, "no node quotes it");
  assert.equal(await status(upload(`${JSON.stringify(chatRecord("bbbb0000bbbb0000"))}\n`)), 400, "another chat's records");
  assert.equal(await status(upload(`${JSON.stringify({ ...chatRecord(CHAT), format: "something-else" })}\n`)), 400);
  const leaky = `${JSON.stringify(chatRecord(CHAT, `key 0x${"ab".repeat(32)}`))}\n`;
  assert.equal(await status(upload(leaky)), 422, "the leak scanner runs again on the server");

  // 4 MB per listing, counted as the paid reply carries the records.
  const bytes = Buffer.byteLength(JSON.stringify([chatRecord(CHAT)]));
  const tooBig = await handlePublishChat(await upload(jsonl), { ...deps, maxChatsBytes: bytes - 1 });
  assert.equal(tooBig.status, 413);
  assert.match(String(tooBig.body.error), new RegExp(`${bytes - 1} bytes are left`));
  assert.equal(await status(upload(jsonl), { maxChatsBytes: bytes }), 200);
  const second = `${JSON.stringify(chatRecord("bbbb0000bbbb0000"))}\n`;
  assert.equal(await status(upload(second, { chatHash: "bbbb0000bbbb0000" }), { maxChatsBytes: bytes * 2 - 1 }), 413, "the listing's other chats count");
  assert.equal((await sql.query("SELECT count(*)::int AS n FROM chats"))[0]!.n, 1, "nothing refused is stored");
});
