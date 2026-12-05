import test from "node:test";
import assert from "node:assert/strict";
import { handleListings, handlePreview, handleProject } from "../src/free.ts";
import { replaceFeature } from "../src/store.ts";
import { testSql } from "./helpers.ts";

const at = "2026-12-05T10:00:00.000Z";

test("every free route returns titles only: no node body or quote ever comes back", async (t) => {
  const sql = await testSql();
  t.after(() => sql.close());
  await replaceFeature(sql, {
    owner: "kunal.buymychat.eth",
    featureId: "f-x402",
    project: "buymychat.kunal.buymychat.eth",
    listing: "x402.kunal.buymychat.eth",
    synthetic: false,
    contentHash: "0xabc",
    nodes: [
      { id: "f-x402", type: "feature", title: "x402 on Hedera", body: "PAID BODY of the feature", data: { secret: "PAID DATA" }, createdAt: at },
      { id: "d1", type: "decision", title: "Settle in HBAR", body: "PAID BODY of the decision", data: {}, createdAt: at },
    ],
    edges: [{ src: "d1", dst: "f-x402", type: "DECIDED_FOR" }],
    provenance: [{ nodeId: "d1", sessionHash: "843d6add9a1164e1", messageId: "m1", quote: "PAID QUOTE" }],
  });

  const results = [
    await handleListings(sql),
    await handleListings(sql, { project: "buymychat.kunal.buymychat.eth" }),
    await handlePreview(sql, "X402.kunal.buymychat.eth"),
    await handleProject(sql, "buymychat.kunal.buymychat.eth"),
  ];
  for (const result of results) {
    assert.equal(result.status, 200);
    assert.equal(/PAID/.test(JSON.stringify(result.body)), false, JSON.stringify(result.body));
  }
  assert.deepEqual((results[2]!.body.nodes as Array<{ title: string }>).map((n) => n.title).sort(), ["Settle in HBAR", "x402 on Hedera"]);
  assert.equal((await handlePreview(sql, "missing.kunal.buymychat.eth")).status, 404);
  assert.equal((await handleProject(sql, "nothing.kunal.buymychat.eth")).status, 404);
});

test("a search matches titles only, best match first, and ?owner= narrows to one creator", async (t) => {
  const sql = await testSql();
  t.after(() => sql.close());
  const feature = (owner: string, label: string, title: string, body: string) =>
    replaceFeature(sql, {
      owner,
      featureId: `f-${label}`,
      project: "buymychat.kunal.buymychat.eth",
      listing: `${label}.${owner}`,
      synthetic: false,
      contentHash: "0xabc",
      nodes: [
        { id: `f-${label}`, type: "feature", title, body, data: {}, createdAt: at },
        { id: `d-${label}`, type: "decision", title: `${title} decision`, body, data: {}, createdAt: at },
      ],
      edges: [],
      provenance: [],
    });
  await feature("kunal.buymychat.eth", "x402", "x402 payments on Hedera", "settles in tinybars");
  await feature("tyra.buymychat.eth", "ens", "ENS records for payouts", "Hedera account in a text record");
  const names = async (filters: Parameters<typeof handleListings>[1]) => {
    const result = await handleListings(sql, filters);
    assert.equal(result.status, 200);
    return (result.body.listings as Array<{ listing: string }>).map((l) => l.listing);
  };

  assert.deepEqual(await names({ q: "hedera payouts" }), ["ens.tyra.buymychat.eth", "x402.kunal.buymychat.eth"]);
  assert.deepEqual(await names({ q: "tinybars" }), [], "a word only in a body never matches");
  assert.deepEqual(await names({ q: "Hedera", owner: "Kunal.buymychat.eth" }), ["x402.kunal.buymychat.eth"]);
  assert.deepEqual(await names({ owner: "tyra.buymychat.eth" }), ["ens.tyra.buymychat.eth"]);
  assert.deepEqual((await names({ q: "  " })).length, 2, "a blank search lists everything");
  assert.equal((await handleListings(sql, { q: "x".repeat(201) })).status, 400);
});
