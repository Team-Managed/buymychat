import test from "node:test";
import assert from "node:assert/strict";
import { isAddressEqual } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { signPublish, type PublishBody } from "@buymychat/vault";
import { handlePublish } from "../src/publish.ts";
import { getPreview, replaceListing } from "../src/store.ts";
import { testSql } from "./helpers.ts";

// Throwaway test keys (Hardhat accounts 0 and 1). Never fund them.
const SELLER_KEY = privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
const STRANGER = privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d");
const isController = async (owner: string, signer: `0x${string}`) =>
  owner === "kunal.buymychat.eth" && isAddressEqual(signer, SELLER_KEY.address);

const body: PublishBody = {
  seller: "kunal.buymychat.eth",
  label: "x402",
  project: "buymychat.kunal.buymychat.eth",
  listing: "x402.kunal.buymychat.eth",
  synthetic: false,
  nodes: [
    { id: "x402", type: "listing", title: "x402 on Hedera", body: "", data: {}, createdAt: "2026-12-05T10:00:00Z" },
    { id: "dec", type: "decision", title: "Settle in HBAR", body: "why", data: {}, createdAt: "2026-12-05T10:00:00Z" },
  ],
  edges: [{ src: "dec", dst: "x402", type: "DECIDED_FOR" }],
  provenance: [{ nodeId: "dec", chatHash: "843d6add9a1164e1", messageId: "m1", quote: "settle in HBAR" }],
};

test("POST /api/publish stores a signed feature, and refuses strangers and dangling edges", async (t) => {
  const sql = await testSql();
  t.after(() => sql.close());
  const deps = { sql, verify: { isController, isMember: async () => true } };

  const ok = await handlePublish(await signPublish(body, SELLER_KEY), deps);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.deepEqual((await getPreview(sql, "x402.kunal.buymychat.eth"))?.nodes.map((n) => n.title), ["Settle in HBAR", "x402 on Hedera"]);

  assert.equal((await handlePublish(await signPublish(body, STRANGER), deps)).status, 403);
  const dangling = await signPublish({ ...body, edges: [{ src: "dec", dst: "gone", type: "SOLVES" }] }, SELLER_KEY);
  assert.equal((await handlePublish(dangling, deps)).status, 400);
  const longQuote = await signPublish({ ...body, provenance: [{ ...body.provenance[0]!, quote: "q".repeat(241) }] }, SELLER_KEY);
  assert.equal((await handlePublish(longQuote, deps)).status, 400);
  assert.equal((await handlePublish("not json", deps)).status, 400);
  // The listing's title comes from its top node, so a publish without it, or with it under another type, is refused.
  for (const nodes of [body.nodes.slice(1), [{ ...body.nodes[0]!, type: "decision" as const }, body.nodes[1]!]]) {
    const missing = await handlePublish(await signPublish({ ...body, nodes }, SELLER_KEY), deps);
    assert.deepEqual([missing.status, missing.body.error], [400, "The listing's top node is missing from this publish: a node with id x402 and type listing."]);
  }

  // A listing published before BMC-79 may hold a name whose first part isn't its label; a new label can't take it.
  await replaceListing(sql, { ...body, label: "f-legacy", listing: "legacy.kunal.buymychat.eth", nodes: [], edges: [], provenance: [], contentHash: "0x" });
  const legacy = { ...body, label: "legacy", listing: "legacy.kunal.buymychat.eth", nodes: [{ ...body.nodes[0]!, id: "legacy" }], edges: [], provenance: [] };
  assert.equal((await handlePublish(await signPublish(legacy, SELLER_KEY), deps)).status, 409);
});

test("publish limits: request size, listings per seller and listings in the store; republishing always passes", async (t) => {
  const sql = await testSql();
  t.after(() => sql.close());
  const limits = { maxBytes: 4_000, maxListingsPerSeller: 1, maxListingsTotal: 2 };
  const deps = { sql, verify: { isController, isMember: async () => true }, limits };
  assert.equal((await handlePublish(await signPublish(body, SELLER_KEY), deps)).status, 200);
  assert.equal((await handlePublish(await signPublish({ ...body, synthetic: true }, SELLER_KEY), deps)).status, 200); // republish
  const second = { ...body, label: "second", listing: "second.kunal.buymychat.eth", nodes: [{ ...body.nodes[0]!, id: "second" }], edges: [], provenance: [] };
  assert.equal((await handlePublish(await signPublish(second, SELLER_KEY), deps)).status, 403);
  const huge = { ...body, nodes: [{ ...body.nodes[0]!, body: "x".repeat(5_000) }], edges: [], provenance: [] };
  assert.equal((await handlePublish(await signPublish(huge, SELLER_KEY), deps)).status, 413);
  await replaceListing(sql, { ...second, seller: "tyra.buymychat.eth", listing: "second.tyra.buymychat.eth", contentHash: "0x" });
  const third = await signPublish({ ...second, label: "third", listing: "third.kunal.buymychat.eth", nodes: [{ ...body.nodes[0]!, id: "third" }] }, SELLER_KEY);
  assert.equal((await handlePublish(third, { ...deps, limits: { ...limits, maxListingsPerSeller: 10 } })).status, 503);
});

test("a malformed node, edge or quote gets a 400 that names it, not a 500", async (t) => {
  const sql = await testSql();
  t.after(() => sql.close());
  const deps = { sql, verify: { isController, isMember: async () => true } };
  const [feat, dec] = body.nodes as [PublishBody["nodes"][0], PublishBody["nodes"][0]];
  const cases: Array<[string, Partial<PublishBody>, RegExp]> = [
    ["node without data", { nodes: [feat, { ...dec, data: undefined as never }] }, /nodes\[1\]\.data/],
    ["bad date", { nodes: [feat, { ...dec, createdAt: "yesterday" }] }, /nodes\[1\]\.createdAt/],
    ["edge missing dst", { edges: [{ src: "dec", type: "SOLVES" } as never] }, /edges\[0\]\.dst/],
    ["unknown node type", { nodes: [feat, { ...dec, type: "secret" as never }] }, /nodes_type_check/],
    ["duplicate node id", { nodes: [feat, dec, { ...dec }] }, /nodes_pkey/],
  ];
  for (const [name, change, error] of cases) {
    const result = await handlePublish(await signPublish({ ...body, ...change }, SELLER_KEY), deps);
    assert.equal(result.status, 400, name);
    assert.match(String(result.body.error), error, name);
  }
});
