import test from "node:test";
import assert from "node:assert/strict";
import { getNodes, getPreview, listListings, replaceFeature, searchNodes, type FeatureRows } from "../src/store.ts";
import { testSql } from "./helpers.ts";

const at = "2026-12-05T10:00:00.000Z";

function feature(overrides: Partial<FeatureRows> = {}): FeatureRows {
  return {
    owner: "kunal.buymychat.eth",
    featureId: "f-x402",
    project: "buymychat.kunal.buymychat.eth",
    listing: "x402.kunal.buymychat.eth",
    synthetic: false,
    contentHash: "0xabc",
    nodes: [
      { id: "f-x402", type: "feature", title: "x402 on Hedera", body: "", data: {}, createdAt: at },
      { id: "d1", type: "decision", title: "Settle in HBAR", body: "SECRET BODY: USDC needs token association", data: { chosen: "HBAR" }, createdAt: at },
      { id: "x1", type: "fix", title: "Facilitator rejects USDC", body: "SECRET BODY: associate the token first", data: {}, createdAt: at },
    ],
    edges: [{ src: "d1", dst: "f-x402", type: "DECIDED_FOR" }],
    provenance: [{ nodeId: "d1", sessionHash: "843d6add9a1164e1", messageId: "m1", quote: "we settle in HBAR" }],
    ...overrides,
  };
}

test("free helpers return titles only; bodies and quotes come only from getNodes", async (t) => {
  const sql = await testSql();
  t.after(() => sql.close());
  await replaceFeature(sql, feature(), new Date(at));

  const listings = await listListings(sql);
  assert.deepEqual(listings, [
    { listing: "x402.kunal.buymychat.eth", owner: "kunal.buymychat.eth", featureId: "f-x402", project: "buymychat.kunal.buymychat.eth", title: "x402 on Hedera", synthetic: false, nodeCount: 3, publishedAt: at },
  ]);
  const preview = await getPreview(sql, "x402.kunal.buymychat.eth");
  assert.deepEqual(preview?.nodes.map((n) => n.id), ["d1", "f-x402", "x1"]);
  assert.deepEqual(preview?.edges, [{ src: "d1", dst: "f-x402", type: "DECIDED_FOR" }]);
  assert.equal(await getPreview(sql, "missing.kunal.buymychat.eth"), null);

  const hits = await searchNodes(sql, "needs token association");
  assert.deepEqual(hits.map((h) => h.id), ["d1", "x1"]); // matched on the body, most matching words first...
  for (const free of [listings, preview, hits]) {
    assert.equal(JSON.stringify(free).includes("SECRET BODY"), false); // ...but never returned it
    assert.equal(JSON.stringify(free).includes("we settle in HBAR"), false);
  }

  const [paid] = await getNodes(sql, "x402.kunal.buymychat.eth", ["d1"]);
  assert.equal(paid?.body, "SECRET BODY: USDC needs token association");
  assert.deepEqual(paid?.quotes, [{ sessionHash: "843d6add9a1164e1", messageId: "m1", quote: "we settle in HBAR" }]);
});

test("a full-sentence question finds its node, though no node holds every word of it", async (t) => {
  const sql = await testSql();
  t.after(() => sql.close());
  await replaceFeature(sql, feature(), new Date(at));
  // Matching every word (websearch_to_tsquery) found nothing here, so paid answers fell back to the oldest nodes.
  const hits = await searchNodes(sql, "How do I get paid when the facilitator rejects my USDC payment?", { listing: "x402.kunal.buymychat.eth" });
  assert.equal(hits[0]?.id, "x1");
  assert.deepEqual(await searchNodes(sql, "the and of"), []); // only stop words: no hits, so the caller's fallback applies
});

test("republishing a feature replaces its rows and leaves other creators untouched", async (t) => {
  const sql = await testSql();
  t.after(() => sql.close());
  await replaceFeature(sql, feature());
  // Another creator uses the same node IDs: keys are per creator and feature, so nothing collides.
  await replaceFeature(sql, feature({ owner: "tyra.buymychat.eth", listing: "x402.tyra.buymychat.eth" }));

  // After a split, the feature keeps only the decision.
  await replaceFeature(sql, feature({ nodes: feature().nodes.slice(0, 2), contentHash: "0xdef" }));

  assert.deepEqual((await getNodes(sql, "x402.kunal.buymychat.eth")).map((n) => n.id), ["d1", "f-x402"]);
  assert.deepEqual((await getNodes(sql, "x402.tyra.buymychat.eth")).map((n) => n.id), ["d1", "f-x402", "x1"]);
  const [kept] = await sql.query("SELECT content_hash FROM features WHERE owner = 'kunal.buymychat.eth'");

  // One project page joins both creators' listings.
  await replaceFeature(sql, feature({ owner: "tyra.buymychat.eth", featureId: "f-other", project: "other.tyra.buymychat.eth", listing: "a.tyra.buymychat.eth" }));
  assert.deepEqual((await listListings(sql, { project: "buymychat.kunal.buymychat.eth" })).map((l) => l.listing), ["x402.kunal.buymychat.eth", "x402.tyra.buymychat.eth"]);
  assert.equal(kept?.content_hash, "0xdef");

  // A failing insert rolls the whole replace back.
  await assert.rejects(replaceFeature(sql, feature({ edges: [{ src: "d1", dst: "gone", type: "SOLVES" }] })));
  assert.equal((await getNodes(sql, "x402.kunal.buymychat.eth")).length, 2);
});
