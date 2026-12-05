import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openGraphDb, upsertEdge, upsertNode, upsertProvenance } from "../src/db.ts";
import { recoverTypedDataAddress } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { publishWouldRemove, runCli } from "../src/cli.ts";
import { buildPublishBody, defaultProjectName } from "../src/publish.ts";
import { SIGNED_TYPES, SIGNING_DOMAIN, type SignedPublish, type SignedPublishChat } from "../src/sign.ts";
import { approveChats } from "../src/chats.ts";
import type { NodeStatus, NodeType } from "../src/types.ts";
import { withTestDevice } from "./device-env.ts";

function testTempDir(prefix: string): string {
  const root = path.join(process.cwd(), ".test-tmp");
  fs.mkdirSync(root, { recursive: true });
  return fs.mkdtempSync(path.join(root, prefix));
}

test("the publish body holds approved nodes, edges between them and their quotes, and no other field", (t) => {
  const dir = testTempDir("vault-publish-");
  const db = openGraphDb(path.join(dir, "graph.sqlite"), dir);
  t.after(() => {
    try { db.close(); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  const node = (id: string, type: NodeType, status: NodeStatus, body = `${id} body`) =>
    upsertNode(db, { id, type, title: `${id} title`, body, status, synthetic: false, data: { k: id }, createdAt: "2026-12-05T10:00:00Z" });
  node("feat", "feature", "approved");
  node("sess", "chat", "approved");
  node("dec", "decision", "approved");
  node("prop", "decision", "proposed", "PROPOSED BODY");
  node("rej", "dead_end", "rejected", "REJECTED BODY");
  upsertEdge(db, { src: "sess", dst: "feat", type: "BUILT_IN" });
  upsertEdge(db, { src: "dec", dst: "feat", type: "DECIDED_FOR" });
  upsertEdge(db, { src: "prop", dst: "feat", type: "DECIDED_FOR" });
  upsertEdge(db, { src: "rej", dst: "sess", type: "FAILED_IN" });
  upsertProvenance(db, { nodeId: "dec", chatHash: "843d6add9a1164e1", messageId: "m1", quote: "q".repeat(500) });
  upsertProvenance(db, { nodeId: "prop", chatHash: "843d6add9a1164e1", messageId: "m2", quote: "PROPOSED QUOTE" });

  const body = buildPublishBody(db, "feat", { owner: "kunal.buymychat.eth", listing: "x402.kunal.buymychat.eth", project: "buymychat.kunal.buymychat.eth" });

  assert.deepEqual(body.nodes.map((n) => n.id).sort(), ["dec", "feat", "sess"]);
  assert.deepEqual(body.edges.map((e) => `${e.src}>${e.dst}`).sort(), ["dec>feat", "sess>feat"]);
  assert.deepEqual(body.provenance.map((p) => p.nodeId), ["dec"]);
  assert.ok(body.provenance[0]!.quote!.length <= 240);
  // The wire keeps sessionHash until BMC-79 changes the signed Publish message.
  assert.deepEqual(Object.keys(body.provenance[0]!).sort(), ["messageId", "nodeId", "quote", "sessionHash"]);
  const json = JSON.stringify(body);
  for (const leaked of ["PROPOSED", "REJECTED", "status", "approved"]) {
    assert.equal(json.includes(leaked), false, leaked);
  }
  assert.deepEqual(Object.keys(body.nodes[0]!).sort(), ["body", "createdAt", "data", "id", "title", "type"]);
  assert.deepEqual(Object.keys(body).sort(), ["edges", "featureId", "listing", "nodes", "owner", "project", "provenance", "synthetic"]);

  assert.throws(() => buildPublishBody(db, "feat", { owner: "kunal.buymychat.eth", listing: "x402.tyra.buymychat.eth", project: "buymychat.kunal.buymychat.eth" }), /subname/);
  assert.throws(() => buildPublishBody(db, "feat", { owner: "kunal.buymychat.eth", listing: "x402.kunal.buymychat.eth", project: "My App" }), /normalized ENS name/);
  assert.throws(() => buildPublishBody(db, "feat", { owner: "kunal.buymychat.eth", listing: "X402.kunal.buymychat.eth", project: "buymychat.kunal.buymychat.eth" }), /normalized ENS name/);
  node("feat2", "feature", "proposed");
  node("dec2", "decision", "approved");
  upsertEdge(db, { src: "dec2", dst: "feat2", type: "DECIDED_FOR" });
  assert.throws(() => buildPublishBody(db, "feat2", { owner: "kunal.buymychat.eth", listing: "b.kunal.buymychat.eth", project: "buymychat.kunal.buymychat.eth" }), /Approve the listing's own node feat2/);
  assert.throws(() => buildPublishBody(db, "nothing-approved", { owner: "kunal.buymychat.eth", listing: "a.kunal.buymychat.eth", project: "buymychat.kunal.buymychat.eth" }), /no approved nodes/);
});

test("a quote cut at 240 characters never ends in half an emoji", (t) => {
  const dir = testTempDir("vault-publish-emoji-");
  const db = openGraphDb(path.join(dir, "graph.sqlite"), dir);
  t.after(() => {
    try { db.close(); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  upsertNode(db, { id: "feat", type: "feature", title: "f", body: "", status: "approved", synthetic: false, data: {}, createdAt: "2026-12-05T10:00:00Z" });
  // The emoji starts at UTF-16 index 239, so a plain slice(0, 240) keeps only its first half.
  upsertProvenance(db, { nodeId: "feat", chatHash: "843d6add9a1164e1", messageId: "m1", quote: "a".repeat(239) + "\u{1F600} tail" });
  const body = buildPublishBody(db, "feat", { owner: "kunal.buymychat.eth", listing: "x402.kunal.buymychat.eth", project: "buymychat.kunal.buymychat.eth" });
  const quote = body.provenance[0]!.quote!;
  assert.equal(quote.isWellFormed(), true);
  assert.ok(quote.length <= 240);
});

test("project names are ENS names under the seller, whatever the package is called", () => {
  assert.equal(defaultProjectName("buymychat", "kunal.buymychat.eth"), "buymychat.kunal.buymychat.eth");
  assert.equal(defaultProjectName("@Acme/Web App", "alice.eth"), "acme-web-app.alice.eth");
});

test("vault publish signs the approved feature with the device key and posts it to the API", async (t) => {
  const dir = testTempDir("vault-publish-cli-");
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "buymychat" }));
  const db = openGraphDb(path.join(dir, "data", "graph.sqlite"), dir);
  upsertNode(db, { id: "feat", type: "feature", title: "x402", body: "", status: "approved", synthetic: false, data: {}, createdAt: "2026-12-05T10:00:00Z" });
  upsertNode(db, { id: "prop", type: "decision", title: "draft", body: "PROPOSED", status: "proposed", synthetic: false, data: {}, createdAt: "2026-12-05T10:00:00Z" });
  upsertEdge(db, { src: "prop", dst: "feat", type: "DECIDED_FOR" });
  db.close();

  const KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"; // Hardhat account 0, test only
  // The name comes from SELLER_ENS_NAME when set, lowercased.
  withTestDevice(t, KEY, { BUYMYCHAT_API_URL: "https://api.test/", SELLER_ENS_NAME: "Kunal.buymychat.eth" });

  let sent: { url: string; body: SignedPublish } | undefined;
  const fetchFn = (async (url: string, init: RequestInit) => {
    if (url.endsWith("/preview")) return Response.json({ error: "not published" }, { status: 404 });
    sent = { url, body: JSON.parse(String(init.body)) };
    return new Response(JSON.stringify({ ok: true, listing: "x402.kunal.buymychat.eth" }));
  }) as typeof fetch;
  const logs: string[] = [];
  const origLog = console.log;
  console.log = (...args: unknown[]) => logs.push(args.map(String).join(" "));
  try {
    // The feature ID may come after the flags.
    assert.equal(await runCli(["publish", "--listing", "x402.kunal.buymychat.eth", "--repo", dir, "feat"], { fetchFn }), 0);
  } finally {
    console.log = origLog;
  }

  assert.equal(sent?.url, "https://api.test/api/publish");
  assert.equal(sent?.body.project, "buymychat.kunal.buymychat.eth");
  assert.deepEqual(sent?.body.nodes.map((n) => n.id), ["feat"]);
  assert.equal(JSON.stringify(sent).includes("PROPOSED"), false);
  assert.equal(JSON.stringify(sent).includes(KEY.slice(2)), false); // the key signs, it is never sent
  const signer = await recoverTypedDataAddress({
    domain: SIGNING_DOMAIN,
    types: SIGNED_TYPES,
    primaryType: "Publish",
    message: { owner: sent!.body.owner, featureId: "feat", contentHash: sent!.body.contentHash, signedAt: BigInt(sent!.body.signedAt) },
    signature: sent!.body.signature,
  });
  assert.equal(signer, privateKeyToAccount(KEY).address);
  assert.match(logs.join("\n"), /"ok": true/);
});

test("buymychat publish <label> publishes <label>.<seller>, and --project takes a label or a whole name", async (t) => {
  const dir = testTempDir("vault-publish-label-");
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const db = openGraphDb(path.join(dir, "data", "graph.sqlite"), dir);
  upsertNode(db, { id: "feat", type: "feature", title: "x402", body: "", status: "approved", synthetic: false, data: {}, createdAt: "2026-12-05T10:00:00Z" });
  db.close();
  withTestDevice(t, "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80", { BUYMYCHAT_API_URL: "https://api.test", SELLER_ENS_NAME: "kunal.buymychat.eth" });
  const sent: Array<{ listing: string; project: string }> = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    if (url.endsWith("/preview")) return Response.json({ error: "not published" }, { status: 404 });
    sent.push(JSON.parse(String(init.body)));
    return Response.json({ ok: true });
  }) as typeof fetch;
  const origLog = console.log;
  console.log = () => {};
  try {
    assert.equal(await runCli(["publish", "feat", "--project", "tools", "--repo", dir], { fetchFn }), 0);
    assert.equal(await runCli(["publish", "feat", "--project", "buymychat.tyra.buymychat.eth", "--repo", dir], { fetchFn }), 0);
  } finally {
    console.log = origLog;
  }
  assert.deepEqual(sent.map((b) => [b.listing, b.project]), [
    ["feat.kunal.buymychat.eth", "tools.kunal.buymychat.eth"],
    ["feat.kunal.buymychat.eth", "buymychat.tyra.buymychat.eth"],
  ]);
});

test("vault publish then uploads each approved chat its nodes quote, one signed request each", async (t) => {
  const dir = testTempDir("vault-publish-chats-");
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "buymychat" }));
  const db = openGraphDb(path.join(dir, "data", "graph.sqlite"), dir);
  upsertNode(db, { id: "feat", type: "feature", title: "x402", body: "", status: "approved", synthetic: false, data: {}, createdAt: "2026-12-05T10:00:00Z" });
  upsertNode(db, { id: "dec", type: "decision", title: "HBAR", body: "", status: "approved", synthetic: false, data: {}, createdAt: "2026-12-05T10:00:00Z" });
  upsertEdge(db, { src: "dec", dst: "feat", type: "DECIDED_FOR" });
  for (const chatHash of ["aaaa0000aaaa0000", "bbbb0000bbbb0000", "cccc0000cccc0000"]) {
    upsertProvenance(db, { nodeId: "dec", chatHash, messageId: `m-${chatHash}`, quote: "q" });
  }
  db.close();
  // Approved as is, approved then edited, and never approved.
  const chats = { dir: path.join(dir, "data", "chats"), approvalsPath: path.join(dir, "data", "chat-approvals.json") };
  fs.mkdirSync(chats.dir, { recursive: true });
  for (const chatHash of ["aaaa0000aaaa0000", "bbbb0000bbbb0000", "cccc0000cccc0000"]) {
    fs.writeFileSync(path.join(chats.dir, `${chatHash}.jsonl`), `{"id":"${chatHash}"}\n`);
  }
  approveChats("aaaa0000aaaa0000", ["Kunal"], chats);
  approveChats("bbbb0000bbbb0000", ["Kunal"], chats);
  fs.appendFileSync(path.join(chats.dir, "bbbb0000bbbb0000.jsonl"), "edited\n");

  const KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"; // Hardhat account 0, test only
  withTestDevice(t, KEY, { BUYMYCHAT_API_URL: "https://api.test/", SELLER_ENS_NAME: "kunal.buymychat.eth" });
  const sent: Array<{ url: string; body: SignedPublishChat }> = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    if (url.endsWith("/preview")) return Response.json({ error: "not published" }, { status: 404 });
    sent.push({ url, body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify({ ok: true }));
  }) as typeof fetch;
  const logs: string[] = [];
  const origLog = console.log;
  console.log = (...args: unknown[]) => logs.push(args.map(String).join(" "));
  let code: number;
  try {
    code = await runCli(["publish", "feat", "--listing", "x402.kunal.buymychat.eth", "--repo", dir], { fetchFn });
  } finally {
    console.log = origLog;
  }

  assert.equal(code, 1, "a changed chat is reported, so the run fails");
  const uploads = sent.filter((s) => s.url === "https://api.test/api/publish/chat");
  assert.deepEqual(uploads.map((u) => u.body.chatHash), ["aaaa0000aaaa0000"]);
  const upload = uploads[0]!.body;
  assert.equal(upload.jsonl, '{"id":"aaaa0000aaaa0000"}\n');
  const signer = await recoverTypedDataAddress({
    domain: SIGNING_DOMAIN,
    types: SIGNED_TYPES,
    primaryType: "PublishChat",
    message: { seller: "kunal.buymychat.eth", listing: "x402.kunal.buymychat.eth", chatHash: upload.chatHash, contentHash: upload.contentHash, signedAt: BigInt(upload.signedAt) },
    signature: upload.signature,
  });
  assert.equal(signer, privateKeyToAccount(KEY).address);
  const report = JSON.parse(logs.join("\n")) as { chats: Array<{ chatHash: string; uploaded: boolean; reason?: string }> };
  assert.deepEqual(
    report.chats.map((c) => [c.chatHash, c.uploaded, c.reason ?? null]),
    [["aaaa0000aaaa0000", true, null], ["bbbb0000bbbb0000", false, "the file changed after it was approved"], ["cccc0000cccc0000", false, "not approved"]],
  );
});

test("a mistyped command stops with an error instead of falling back to a paid ingest", async () => {
  await assert.rejects(runCli(["publish"]), /Usage: buymychat publish/);
  await assert.rejects(runCli(["--source", "claude-code"]), /Unknown command "--source"/);
  await assert.rejects(runCli([]), /Name a command first/);
  await assert.rejects(runCli(["trajectory"]), /Usage: buymychat chats/);
  await assert.rejects(runCli(["chats", "exprot"]), /Usage: buymychat chats/);
  await assert.rejects(runCli(["ingest", "oops"]), /Unknown argument "oops"/);
  await assert.rejects(runCli(["publish", "feat", "extra"]), /Unknown argument "extra"/);
});

test("publish warns before it replaces nodes the store holds and the draft lacks, and goes ahead only with --yes", async (t) => {
  const dir = testTempDir("vault-publish-warn-");
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const db = openGraphDb(path.join(dir, "data", "graph.sqlite"), dir);
  upsertNode(db, { id: "feat", type: "feature", title: "x402", body: "", status: "approved", synthetic: false, data: {}, createdAt: "2026-12-05T10:00:00Z" });
  db.close();
  withTestDevice(t, "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80", { BUYMYCHAT_API_URL: "https://api.test", SELLER_ENS_NAME: "kunal.buymychat.eth" });
  const published: string[] = [];
  const fetchFn = (async (url: string) => {
    if (url === "https://api.test/api/l/feat.kunal.buymychat.eth/preview") {
      return Response.json({ nodes: [{ id: "feat", type: "feature", title: "x402" }, { id: "old", type: "fix", title: "A fix from another laptop" }] });
    }
    published.push(url);
    return Response.json({ ok: true });
  }) as typeof fetch;
  assert.deepEqual(await publishWouldRemove("https://api.test", "feat.kunal.buymychat.eth", ["feat"], fetchFn), [{ id: "old", type: "fix", title: "A fix from another laptop" }]);
  // Tests run without a terminal, so the prompt can't be shown: publish refuses and names the node.
  await assert.rejects(runCli(["publish", "feat", "--repo", dir], { fetchFn }), /1 node\(s\) your local draft doesn't have[\s\S]*old fix: A fix from another laptop[\s\S]*--yes/);
  assert.deepEqual(published, []);
  const origLog = console.log;
  console.log = () => {};
  try {
    assert.equal(await runCli(["publish", "feat", "--yes", "--repo", dir], { fetchFn }), 0);
  } finally {
    console.log = origLog;
  }
  assert.deepEqual(published, ["https://api.test/api/publish"]);
});
