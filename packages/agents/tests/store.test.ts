import test from "node:test";
import assert from "node:assert/strict";
import { getNodes, getPreview, listListings, replaceListing, searchNodes, type ListingRows } from "../src/store.ts";
import { testSql } from "./helpers.ts";

const at = "2026-12-05T10:00:00.000Z";

function feature(overrides: Partial<ListingRows> = {}): ListingRows {
  return {
    seller: "kunal.buymychat.eth",
    label: "f-x402",
    project: "buymychat.kunal.buymychat.eth",
    listing: "x402.kunal.buymychat.eth",
    synthetic: false,
    contentHash: "0xabc",
    nodes: [
      { id: "f-x402", type: "listing", title: "x402 on Hedera", body: "", data: {}, createdAt: at },
      { id: "d1", type: "decision", title: "Settle in HBAR", body: "SECRET BODY: USDC needs token association", data: { chosen: "HBAR" }, createdAt: at },
      { id: "x1", type: "fix", title: "Facilitator rejects USDC", body: "SECRET BODY: associate the token first", data: {}, createdAt: at },
    ],
    edges: [{ src: "d1", dst: "f-x402", type: "DECIDED_FOR" }],
    provenance: [{ nodeId: "d1", chatHash: "843d6add9a1164e1", messageId: "m1", quote: "we settle in HBAR" }],
    ...overrides,
  };
}

test("free helpers return titles only; bodies and quotes come only from getNodes", async (t) => {
  const sql = await testSql();
  t.after(() => sql.close());
  await replaceListing(sql, feature(), new Date(at));

  const listings = await listListings(sql);
  assert.deepEqual(listings, [
    { listing: "x402.kunal.buymychat.eth", seller: "kunal.buymychat.eth", label: "f-x402", project: "buymychat.kunal.buymychat.eth", title: "x402 on Hedera", synthetic: false, nodeCount: 3, publishedAt: at, agents: [] },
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
  assert.deepEqual(paid?.quotes, [{ chatHash: "843d6add9a1164e1", messageId: "m1", quote: "we settle in HBAR" }]);
});

test("a full-sentence question finds its node, though no node holds every word of it", async (t) => {
  const sql = await testSql();
  t.after(() => sql.close());
  await replaceListing(sql, feature(), new Date(at));
  // Matching every word (websearch_to_tsquery) found nothing here, so paid answers fell back to the oldest nodes.
  const hits = await searchNodes(sql, "How do I get paid when the facilitator rejects my USDC payment?", { listing: "x402.kunal.buymychat.eth" });
  assert.equal(hits[0]?.id, "x1");
  assert.deepEqual(await searchNodes(sql, "the and of"), []); // only stop words: no hits, so the caller's fallback applies
});

test("republishing a listing replaces its rows and leaves other sellers untouched", async (t) => {
  const sql = await testSql();
  t.after(() => sql.close());
  await replaceListing(sql, feature());
  // Another seller uses the same node IDs: keys are per seller and listing, so nothing collides.
  await replaceListing(sql, feature({ seller: "tyra.buymychat.eth", listing: "x402.tyra.buymychat.eth" }));

  // After a split, the feature keeps only the decision.
  await replaceListing(sql, feature({ nodes: feature().nodes.slice(0, 2), contentHash: "0xdef" }));

  assert.deepEqual((await getNodes(sql, "x402.kunal.buymychat.eth")).map((n) => n.id), ["d1", "f-x402"]);
  assert.deepEqual((await getNodes(sql, "x402.tyra.buymychat.eth")).map((n) => n.id), ["d1", "f-x402", "x1"]);
  const [kept] = await sql.query("SELECT content_hash FROM listings WHERE seller = 'kunal.buymychat.eth'");

  // One project page joins both sellers' listings.
  await replaceListing(sql, feature({ seller: "tyra.buymychat.eth", label: "f-other", project: "other.tyra.buymychat.eth", listing: "a.tyra.buymychat.eth" }));
  assert.deepEqual((await listListings(sql, { project: "buymychat.kunal.buymychat.eth" })).map((l) => l.listing), ["x402.kunal.buymychat.eth", "x402.tyra.buymychat.eth"]);
  assert.equal(kept?.content_hash, "0xdef");

  // A failing insert rolls the whole replace back.
  await assert.rejects(replaceListing(sql, feature({ edges: [{ src: "d1", dst: "gone", type: "SOLVES" }] })));
  assert.equal((await getNodes(sql, "x402.kunal.buymychat.eth")).length, 2);
});

test("a listing with no project is stored without one (migration 009)", async (t) => {
  const sql = await testSql();
  t.after(() => sql.close());
  await replaceListing(sql, feature({ project: "" }), new Date(at));
  const [listing] = await listListings(sql);
  assert.equal(listing?.project, null);
  assert.deepEqual(await listListings(sql, { project: "buymychat.kunal.buymychat.eth" }), []);
});

test("a listing names the coding agents its chats came from, known ones only, with Antigravity's old id mapped (BMC-94)", async (t) => {
  const sql = await testSql();
  t.after(() => sql.close());
  const chat = (id: string, source: unknown) => ({ id, type: "chat", title: `Chat ${id}`, body: "", data: { chatHash: id, source }, createdAt: at });
  const base = feature();
  await replaceListing(sql, { ...base, nodes: [...base.nodes, chat("c1", "codex"), chat("c2", "claude-code"), chat("c3", "claude-code"), chat("c4", "local-agent"), chat("c5", "made-up"), chat("c6", null)] }, new Date(at));
  const [listing] = await listListings(sql);
  assert.deepEqual(listing?.agents, ["antigravity", "claude-code", "codex"]);
  assert.deepEqual((await getPreview(sql, "x402.kunal.buymychat.eth"))?.listing.agents, ["antigravity", "claude-code", "codex"]);
});
