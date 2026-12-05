import test from "node:test";
import assert from "node:assert/strict";
import { handleSales } from "../src/free.ts";
import { countSales, recordSale, type NewSale, type Sale } from "../src/sales.ts";
import { replaceListing } from "../src/store.ts";
import { testSql } from "./helpers.ts";

const at = "2026-12-05T10:00:00.000Z";

async function withListings() {
  const sql = await testSql();
  for (const seller of ["kunal.buymychat.eth", "tyra.buymychat.eth"]) {
    await replaceListing(sql, {
      seller,
      featureId: "f-x402",
      project: "buymychat.kunal.buymychat.eth",
      listing: `x402.${seller}`,
      synthetic: false,
      contentHash: "0xabc",
      nodes: [{ id: "f-x402", type: "feature", title: "x402 on Hedera", body: "PAID BODY", data: {}, createdAt: at }],
      edges: [],
      provenance: [],
    });
  }
  return sql;
}

let tx = 0;
const sale = (listing: string, payerAccount: string, kind: NewSale["kind"] = "ask"): NewSale => ({
  listing,
  kind,
  amount: "22232104",
  asset: "0.0.0",
  payerAccount,
  payTo: "0.0.6006",
  txId: `0.0.7162784@1796457000.${String(++tx).padStart(9, "0")}`,
});

test("GET /api/sales filters by listing, seller and payer, newest first, 50 a page, with HashScan links", async (t) => {
  const sql = await withListings();
  t.after(() => sql.close());
  await recordSale(sql, sale("x402.kunal.buymychat.eth", "0.0.5005"));
  await recordSale(sql, sale("x402.tyra.buymychat.eth", "0.0.5005", "pack"));
  await recordSale(sql, sale("broker.buymychat.eth", "0.0.7007", "broker"));
  const repeated = sale("x402.kunal.buymychat.eth", "0.0.7007");
  await recordSale(sql, repeated);
  await recordSale(sql, repeated); // the same transaction is one sale

  const listed = async (filters: Parameters<typeof handleSales>[1]) => {
    const result = await handleSales(sql, filters);
    assert.equal(result.status, 200, JSON.stringify(result.body));
    return result.body as { sales: Sale[]; next: string | null };
  };
  assert.equal(await countSales(sql), 4);
  const all = await listed({});
  assert.deepEqual(all.sales.map((s) => s.listing), ["x402.kunal.buymychat.eth", "broker.buymychat.eth", "x402.tyra.buymychat.eth", "x402.kunal.buymychat.eth"]);
  assert.equal(all.next, null);
  assert.equal(all.sales[0]!.hashscan, `https://hashscan.io/testnet/transaction/${repeated.txId}`);
  assert.deepEqual(
    { ...all.sales[0]!, id: undefined, createdAt: undefined, hashscan: undefined },
    { ...repeated, id: undefined, createdAt: undefined, hashscan: undefined },
  );

  assert.deepEqual((await listed({ listing: "X402.kunal.buymychat.eth" })).sales.map((s) => s.payerAccount), ["0.0.7007", "0.0.5005"]);
  assert.deepEqual((await listed({ seller: "tyra.buymychat.eth" })).sales.map((s) => s.kind), ["pack"]);
  assert.deepEqual((await listed({ payer: "0.0.5005" })).sales.map((s) => s.listing), ["x402.tyra.buymychat.eth", "x402.kunal.buymychat.eth"]);
  assert.deepEqual((await listed({ seller: "kunal.buymychat.eth", payer: "0.0.5005" })).sales.length, 1);

  for (let i = 0; i < 51; i++) await recordSale(sql, sale("x402.kunal.buymychat.eth", "0.0.8008"));
  const first = await listed({ payer: "0.0.8008" });
  assert.equal(first.sales.length, 50);
  assert.ok(first.next);
  const second = await listed({ payer: "0.0.8008", before: first.next! });
  assert.deepEqual([second.sales.length, second.next], [1, null]);
  assert.equal((await listed({ before: first.next! })).sales.length, 5, "the next page carries on below the cursor");

  assert.equal((await handleSales(sql, { before: "1; DROP TABLE sales" })).status, 400);
  assert.equal((await listed({ payer: "0.0.8008", before: "" })).sales.length, 50, "an empty before is the first page");
});
