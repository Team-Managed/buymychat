import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openGraphDb, upsertEdge, upsertNode, upsertProvenance } from "../src/db.ts";
import { recoverTypedDataAddress } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { runCli } from "../src/cli.ts";
import { buildPublishBody, defaultProjectName } from "../src/publish.ts";
import { SIGNED_TYPES, SIGNING_DOMAIN, type SignedPublish } from "../src/sign.ts";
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

  const node = (id: string, type: NodeType, status: NodeStatus, body = `${id} body`, listing: string | null = "feat") =>
    upsertNode(db, { id, type, title: `${id} title`, body, status, synthetic: false, data: { k: id }, createdAt: "2026-12-05T10:00:00Z", listing });
  node("feat", "feature", "approved");
  node("sess", "chat", "approved", "sess body", null);
  node("dec", "decision", "approved");
  node("prop", "decision", "proposed", "PROPOSED BODY");
  node("rej", "dead_end", "rejected", "REJECTED BODY");
  upsertEdge(db, { src: "sess", dst: "feat", type: "BUILT_IN" });
  upsertEdge(db, { src: "dec", dst: "feat", type: "DECIDED_FOR" });
  upsertEdge(db, { src: "prop", dst: "feat", type: "DECIDED_FOR" });
  upsertEdge(db, { src: "rej", dst: "sess", type: "FAILED_IN" });
  upsertProvenance(db, { nodeId: "dec", chatHash: "843d6add9a1164e1", messageId: "m1", quote: "q".repeat(500) });
  upsertProvenance(db, { nodeId: "prop", chatHash: "843d6add9a1164e1", messageId: "m2", quote: "PROPOSED QUOTE" });
  upsertProvenance(db, { nodeId: "sess", chatHash: "843d6add9a1164e1", messageId: "m0", quote: "sess title" });

  const body = buildPublishBody(db, "feat", { seller: "kunal.buymychat.eth", project: "buymychat.kunal.buymychat.eth" });

  assert.deepEqual(body.nodes.map((n) => n.id).sort(), ["dec", "feat", "sess"]);
  assert.deepEqual(body.edges.map((e) => `${e.src}>${e.dst}`).sort(), ["dec>feat", "sess>feat"]);
  assert.deepEqual(body.provenance.map((p) => p.nodeId), ["sess", "dec"]);
  assert.ok(body.provenance[1]!.quote!.length <= 240);
  assert.deepEqual(Object.keys(body.provenance[0]!).sort(), ["chatHash", "messageId", "nodeId", "quote"]);
  const json = JSON.stringify(body);
  for (const leaked of ["PROPOSED", "REJECTED", "status", "approved"]) {
    assert.equal(json.includes(leaked), false, leaked);
  }
  assert.deepEqual(Object.keys(body.nodes[0]!).sort(), ["body", "createdAt", "data", "id", "title", "type"]);
  assert.deepEqual(Object.keys(body).sort(), ["edges", "label", "listing", "nodes", "project", "provenance", "seller", "synthetic"]);
  // The label is the listing's id, so the listing is always named <label>.<seller>.
  assert.deepEqual([body.label, body.listing, body.seller], ["feat", "feat.kunal.buymychat.eth", "kunal.buymychat.eth"]);

  assert.throws(() => buildPublishBody(db, "feat", { seller: "kunal.buymychat.eth", project: "My App" }), /normalized ENS name/);
  for (const label of ["Feat", "a.feat", ""]) {
    assert.throws(() => buildPublishBody(db, label, { seller: "kunal.buymychat.eth", project: "buymychat.kunal.buymychat.eth" }), /must be one ENS label/);
  }
  node("feat2", "feature", "proposed", "", "feat2");
  node("dec2", "decision", "approved", "", "feat2");
  upsertEdge(db, { src: "dec2", dst: "feat2", type: "DECIDED_FOR" });
  assert.throws(() => buildPublishBody(db, "feat2", { seller: "kunal.buymychat.eth", project: "buymychat.kunal.buymychat.eth" }), /Approve the listing's top node feat2/);
  assert.throws(() => buildPublishBody(db, "nothing-approved", { seller: "kunal.buymychat.eth", project: "buymychat.kunal.buymychat.eth" }), /no approved nodes/);
});

test("a quote cut at 240 characters never ends in half an emoji", (t) => {
  const dir = testTempDir("vault-publish-emoji-");
  const db = openGraphDb(path.join(dir, "graph.sqlite"), dir);
  t.after(() => {
    try { db.close(); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  upsertNode(db, { id: "feat", type: "feature", title: "f", body: "", status: "approved", synthetic: false, data: {}, createdAt: "2026-12-05T10:00:00Z", listing: "feat" });
  // The emoji starts at UTF-16 index 239, so a plain slice(0, 240) keeps only its first half.
  upsertProvenance(db, { nodeId: "feat", chatHash: "843d6add9a1164e1", messageId: "m1", quote: "a".repeat(239) + "\u{1F600} tail" });
  const body = buildPublishBody(db, "feat", { seller: "kunal.buymychat.eth", project: "buymychat.kunal.buymychat.eth" });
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
  upsertNode(db, { id: "feat", type: "feature", title: "x402", body: "", status: "approved", synthetic: false, data: {}, createdAt: "2026-12-05T10:00:00Z", listing: "feat" });
  upsertNode(db, { id: "prop", type: "decision", title: "draft", body: "PROPOSED", status: "proposed", synthetic: false, data: {}, createdAt: "2026-12-05T10:00:00Z", listing: "feat" });
  upsertEdge(db, { src: "prop", dst: "feat", type: "DECIDED_FOR" });
  db.close();

  const KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"; // Hardhat account 0, test only
  // The name comes from SELLER_ENS_NAME when set, lowercased.
  withTestDevice(t, KEY, { BUYMYCHAT_API_URL: "https://api.test/", SELLER_ENS_NAME: "Kunal.buymychat.eth" });

  let sent: { url: string; body: SignedPublish } | undefined;
  const fetchFn = (async (url: string, init: RequestInit) => {
    sent = { url, body: JSON.parse(String(init.body)) };
    return new Response(JSON.stringify({ ok: true, listing: "x402.kunal.buymychat.eth" }));
  }) as typeof fetch;
  const logs: string[] = [];
  const origLog = console.log;
  console.log = (...args: unknown[]) => logs.push(args.map(String).join(" "));
  try {
    // The label may come after the flags. --listing may only name the listing the label already names.
    await assert.rejects(runCli(["publish", "--listing", "x402.kunal.buymychat.eth", "--repo", dir, "feat"], { fetchFn }), /named after its label: feat\.kunal\.buymychat\.eth/);
    assert.equal(Boolean(sent), false);
    assert.equal(await runCli(["publish", "--repo", dir, "feat"], { fetchFn }), 0);
  } finally {
    console.log = origLog;
  }
  assert.equal(sent?.body.listing, "feat.kunal.buymychat.eth");

  assert.equal(sent?.url, "https://api.test/api/publish");
  assert.equal(sent?.body.project, "buymychat.kunal.buymychat.eth");
  assert.deepEqual(sent?.body.nodes.map((n) => n.id), ["feat"]);
  assert.equal(JSON.stringify(sent).includes("PROPOSED"), false);
  assert.equal(JSON.stringify(sent).includes(KEY.slice(2)), false); // the key signs, it is never sent
  const signer = await recoverTypedDataAddress({
    domain: SIGNING_DOMAIN,
    types: SIGNED_TYPES,
    primaryType: "Publish",
    message: { seller: sent!.body.seller, label: "feat", contentHash: sent!.body.contentHash, signedAt: BigInt(sent!.body.signedAt) },
    signature: sent!.body.signature,
  });
  assert.equal(signer, privateKeyToAccount(KEY).address);
  assert.match(logs.join("\n"), /"ok": true/);
});

test("a mistyped command stops with an error instead of falling back to a paid ingest", async () => {
  await assert.rejects(runCli(["publish"]), /Usage: vault publish/);
  await assert.rejects(runCli(["trajectory"]), /Usage: vault trajectory/);
  await assert.rejects(runCli(["trajectory", "exprot"]), /Usage: vault trajectory/);
  await assert.rejects(runCli(["ingest", "oops"]), /Unknown argument "oops"/);
  await assert.rejects(runCli(["publish", "feat", "extra"]), /Unknown argument "extra"/);
});
