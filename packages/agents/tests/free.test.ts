import test from "node:test";
import assert from "node:assert/strict";
import { handleListings, handlePreview, handleProject, handleSales, liveProject, sellerParam } from "../src/free.ts";
import { recordSale } from "../src/sales.ts";
import { replaceListing } from "../src/store.ts";
import { testSql } from "./helpers.ts";

const at = "2026-12-05T10:00:00.000Z";

test("every free route returns titles only: no node body or quote ever comes back", async (t) => {
  const sql = await testSql();
  t.after(() => sql.close());
  await replaceListing(sql, {
    seller: "kunal.buymychat.eth",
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
    provenance: [{ nodeId: "d1", chatHash: "843d6add9a1164e1", messageId: "m1", quote: "PAID QUOTE" }],
  });
  await recordSale(sql, { listing: "x402.kunal.buymychat.eth", kind: "ask", amount: "22232104", asset: "0.0.0", payerAccount: "0.0.5005", payTo: "0.0.6006", txId: "0.0.1@1.1" });

  const results = [
    await handleListings(sql),
    await handleListings(sql, { project: "buymychat.kunal.buymychat.eth" }),
    await handlePreview(sql, "X402.kunal.buymychat.eth"),
    await handleProject(sql, "buymychat.kunal.buymychat.eth"),
    await handleListings(sql, { q: "HBAR" }),
    await handleListings(sql, { seller: "kunal.buymychat.eth" }),
    await handleSales(sql),
    await handleSales(sql, { seller: "kunal.buymychat.eth" }),
  ];
  for (const result of results) {
    assert.equal(result.status, 200);
    assert.equal(/PAID/.test(JSON.stringify(result.body)), false, JSON.stringify(result.body));
  }
  assert.deepEqual((results[2]!.body.nodes as Array<{ title: string }>).map((n) => n.title).sort(), ["Settle in HBAR", "x402 on Hedera"]);
  assert.equal((await handlePreview(sql, "missing.kunal.buymychat.eth")).status, 404);
  assert.equal((await handleProject(sql, "nothing.kunal.buymychat.eth")).status, 404);
  // A search for a word that only a paid body or quote holds finds nothing.
  for (const q of ["body", "PAID", "quote"]) assert.deepEqual((await handleListings(sql, { q })).body.listings, [], q);
});

test("a search matches titles only, best match first, and ?seller= narrows to one seller", async (t) => {
  const sql = await testSql();
  t.after(() => sql.close());
  const feature = (seller: string, label: string, title: string, body: string) =>
    replaceListing(sql, {
      seller,
      featureId: `f-${label}`,
      project: "buymychat.kunal.buymychat.eth",
      listing: `${label}.${seller}`,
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
  assert.deepEqual(await names({ q: "Hedera", seller: "Kunal.buymychat.eth" }), ["x402.kunal.buymychat.eth"]);
  assert.deepEqual(await names({ seller: "tyra.buymychat.eth" }), ["ens.tyra.buymychat.eth"]);
  // ?owner= is another name for ?seller=, because the seeded names' ENS url records still link to it.
  assert.equal(sellerParam(new URLSearchParams("owner=tyra.buymychat.eth")), "tyra.buymychat.eth");
  assert.equal(sellerParam(new URLSearchParams("seller=a.eth&owner=b.eth")), "a.eth");
  assert.equal(sellerParam(new URLSearchParams("q=x")), undefined);
  assert.deepEqual((await names({ q: "  " })).length, 2, "a blank search lists everything");
  assert.equal((await handleListings(sql, { q: "x".repeat(201) })).status, 400);
});

test("liveProject shows the stored project only while the seller is still a member", async () => {
  const project = "buymychat.kunal.buymychat.eth";
  const seller = "tyra.buymychat.eth";
  const asked: string[] = [];
  const members = (names: string[]) => async (name: string, who: string) => (asked.push(name), names.includes(who));
  assert.equal(await liveProject(project, seller, members([seller])), project);
  assert.equal(await liveProject(project, seller, members(["kunal.buymychat.eth"])), null);
  assert.equal(await liveProject(project, seller, async () => { throw new Error("ENS down"); }), null);
  assert.equal(await liveProject("", seller, members([seller])), null);
  assert.deepEqual(asked, ["buymychat.kunal.buymychat.eth", "buymychat.kunal.buymychat.eth"]);
});

test("a removed member's listing leaves the project filter and loses its tag, but stays listed", async (t) => {
  const sql = await testSql();
  t.after(() => sql.close());
  const PROJECT = "buymychat.kunal.buymychat.eth";
  const listing = (seller: string, label: string) => ({
    seller,
    featureId: `f-${label}`,
    project: PROJECT,
    listing: `${label}.${seller}`,
    synthetic: false,
    contentHash: "0xabc",
    nodes: [{ id: `f-${label}`, type: "feature", title: label, body: "", data: {}, createdAt: at }],
    edges: [],
    provenance: [],
  });
  await replaceListing(sql, listing("kunal.buymychat.eth", "x402"));
  await replaceListing(sql, listing("tyra.buymychat.eth", "web"));
  // Tyra was removed from the project's members after she published.
  const isMember = async (project: string, seller: string) => project === PROJECT && seller === "kunal.buymychat.eth";

  const filtered = (await handleListings(sql, { project: PROJECT }, isMember)).body as { listings: Array<{ listing: string }> };
  assert.deepEqual(filtered.listings.map((l) => l.listing), ["x402.kunal.buymychat.eth"]);
  const project = (await handleProject(sql, PROJECT, isMember)).body as { sellers: string[] };
  assert.deepEqual(project.sellers, ["kunal.buymychat.eth"]);
  const all = (await handleListings(sql, {}, isMember)).body as { listings: Array<{ listing: string; project: string | null }> };
  assert.deepEqual(all.listings.map((l) => [l.listing, l.project]).sort(), [["web.tyra.buymychat.eth", null], ["x402.kunal.buymychat.eth", PROJECT]]);
});
