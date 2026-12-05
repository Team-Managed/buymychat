// BMC-79: tries migration 011 on the real database inside one transaction that always rolls back, runs the live code's
// store queries (from the commit production runs) and this branch's against it, then tries 006b (when it isn't applied
// yet) and 011b and runs this branch's again. It never commits. Run from packages/agents, with DATABASE_URL set:
//   node --conditions=react-server scripts/check-011.ts [git ref of the live code, default: merge-base with origin/main]
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Client, neonConfig } from "@neondatabase/serverless";
import { migrate, type Sql } from "../src/db.ts";
import * as store from "../src/store.ts";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
neonConfig.webSocketConstructor ??= globalThis.WebSocket;

// The live code's store module, from git, without its server-only marker. It sits next to src/ so its package imports
// resolve; its ./db.ts import is types only.
const ref = process.argv[2] ?? execFileSync("git", ["merge-base", "HEAD", "origin/main"], { encoding: "utf8" }).trim();
const dir = fs.mkdtempSync(path.join(import.meta.dirname, ".check-011-"));
let old: Record<string, (...args: unknown[]) => Promise<any>>;
try {
  const liveText = execFileSync("git", ["show", `${ref}:packages/agents/src/store.ts`], { encoding: "utf8" });
  fs.writeFileSync(path.join(dir, "store.ts"), liveText.replace('import "server-only";', ""));
  old = await import(path.join(dir, "store.ts"));
} finally {
  fs.rmSync(dir, { recursive: true, force: true }); // loaded already; never left in the checkout
}

const client = new Client(url);
await client.connect();
// One session, one outer transaction. A "transaction" inside it is a savepoint, so the outer one can still roll back.
const sql: Sql = {
  query: async (text, params = []) => (await client.query(text, params as unknown[])).rows,
  transaction: async (statements) => {
    await client.query("SAVEPOINT step");
    try {
      for (const [text, params] of statements) await client.query(text, params);
      await client.query("RELEASE SAVEPOINT step");
    } catch (error) {
      await client.query("ROLLBACK TO SAVEPOINT step");
      throw error;
    }
  },
};

const hasLabel = async () =>
  (await sql.query("SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'listings' AND column_name = 'label'")).length > 0;
const count = async (query: string) => Number((await sql.query(query))[0]!.n);

let failed = 0;
async function check(name: string, run: () => Promise<unknown>): Promise<void> {
  try {
    const detail = await run();
    console.log(`pass  ${name}${detail === undefined ? "" : `  (${detail})`}`);
  } catch (error) {
    failed++;
    console.log(`FAIL  ${name}  ${error instanceof Error ? error.message : String(error)}`);
  }
}
const expect = (ok: unknown, message: string) => {
  if (!ok) throw new Error(message);
};

const SELLER = "check-011.bmc79.invalid";
const OLD = `old.${SELLER}`;
const NEW = `new.${SELLER}`;
// The live code writes featureId and the top node's type feature; this branch writes label and type listing.
const rows = (listing: string, fresh: boolean) => ({
  seller: SELLER,
  ...(fresh ? { label: "l-check" } : { featureId: "f-check" }),
  project: `p.${SELLER}`,
  listing,
  synthetic: true,
  contentHash: "0xcheck",
  nodes: [
    { id: fresh ? "l-check" : "f-check", type: fresh ? "listing" : "feature", title: "[Synthetic] check-011 listing", body: "", data: {}, createdAt: new Date().toISOString() },
    { id: "d-check", type: "decision", title: "[Synthetic] check-011 decision", body: "zzcheckword", data: {}, createdAt: new Date().toISOString() },
  ],
  edges: [{ src: "d-check", dst: fresh ? "l-check" : "f-check", type: "DECIDED_FOR" }],
  provenance: [{ nodeId: "d-check", chatHash: "hash-check", messageId: "m1", quote: "q" }],
});

let rolledBack = false;
try {
  if (await hasLabel()) throw new Error("Refusing: listings already has a label column, so 011 has run.");
  await sql.query("BEGIN");
  const before = { listings: await count("SELECT count(*)::int AS n FROM listings"), nodes: await count("SELECT count(*)::int AS n FROM nodes") };
  const [real] = await sql.query("SELECT listing FROM listings ORDER BY published_at DESC LIMIT 1");
  const has006b = (await sql.query("SELECT 1 FROM schema_migrations WHERE name = '006b_drop_old_names.sql'")).length > 0;
  console.log(`live code from ${ref.slice(0, 12)}; ${before.listings} listings, ${before.nodes} nodes; 006b ${has006b ? "applied" : "not applied"}`);

  await check("migrate up to 011_listing_label.sql", async () => (await migrate(sql, "011_listing_label.sql")).join(", "));
  await check("rows kept, every label equals feature_id, no top node left with type feature", async () => {
    expect((await count("SELECT count(*)::int AS n FROM listings")) === before.listings, "listings count changed");
    expect((await count("SELECT count(*)::int AS n FROM nodes")) === before.nodes, "nodes count changed");
    for (const table of ["listings", "nodes", "edges", "provenance"]) {
      expect((await count(`SELECT count(*)::int AS n FROM ${table} WHERE label IS DISTINCT FROM feature_id`)) === 0, `${table} label differs`);
    }
    expect((await count("SELECT count(*)::int AS n FROM nodes WHERE type = 'feature'")) === 0, "type feature left");
    return `${before.listings} listings, ${before.nodes} nodes`;
  });

  const liveChecks = async (label: string) => {
    await check(`${label}: publish (replaceListing, featureId, type feature)`, () => old.replaceListing!(sql, rows(OLD, false)));
    await check(`${label}: listListings ?seller=`, async () => expect((await old.listListings!(sql, { seller: SELLER })).some((l: any) => l.listing === OLD), "missing"));
    await check(`${label}: listListings all`, async () => (await old.listListings!(sql)).length);
    await check(`${label}: preview and title`, async () => {
      const preview = await old.getPreview!(sql, OLD);
      expect(preview?.nodes.length === 2 && preview.feature.title === "[Synthetic] check-011 listing", "wrong preview");
    });
    await check(`${label}: getNodes (paid ask and pack)`, async () => expect((await old.getNodes!(sql, OLD)).find((n: any) => n.id === "d-check")?.quotes.length === 1, "quote missing"));
    if (real) await check(`${label}: getNodes on ${real.listing}`, async () => (await old.getNodes!(sql, String(real.listing))).length);
    await check(`${label}: searchNodes and rankListings`, async () => {
      expect((await old.searchNodes!(sql, "zzcheckword", { listing: OLD })).length === 1, "search");
      expect((await old.rankListings!(sql, "check-011 decision", 2_000)).includes(OLD), "rank");
    });
    await check(`${label}: countOtherListings`, async () => JSON.stringify(await old.countOtherListings!(sql, SELLER, "other")));
    await check(`${label}: listingQuotesChat (Chats upload)`, async () => expect(await old.listingQuotesChat!(sql, OLD, "hash-check"), "chat not quoted"));
  };
  const newChecks = async (label: string) => {
    await check(`${label}: publish (replaceListing, label, type listing)`, () => store.replaceListing(sql, rows(NEW, true) as never));
    await check(`${label}: listListings ?seller=`, async () => expect((await store.listListings(sql, { seller: SELLER })).some((l) => l.listing === NEW && l.label === "l-check"), "missing"));
    await check(`${label}: listListings all`, async () => (await store.listListings(sql)).length);
    await check(`${label}: preview and title`, async () => {
      const preview = await store.getPreview(sql, NEW);
      expect(preview?.nodes.length === 2 && preview.listing.title === "[Synthetic] check-011 listing", "wrong preview");
    });
    await check(`${label}: getNodes (paid ask and pack)`, async () => expect((await store.getNodes(sql, NEW)).find((n) => n.id === "d-check")?.quotes.length === 1, "quote missing"));
    if (real) await check(`${label}: getNodes on ${real.listing}`, async () => (await store.getNodes(sql, String(real.listing))).length);
    await check(`${label}: the live code's listing reads by label`, async () => expect((await store.getPreview(sql, OLD))?.listing.label === "f-check", "old listing unreadable"));
    await check(`${label}: searchNodes and rankListings`, async () => {
      expect((await store.searchNodes(sql, "zzcheckword", { listing: NEW })).length === 1, "search");
      expect((await store.rankListings(sql, "check-011 decision", 2_000)).includes(NEW), "rank");
    });
    await check(`${label}: countOtherListings`, async () => JSON.stringify(await store.countOtherListings(sql, SELLER, "other")));
    await check(`${label}: listingQuotesChat (Chats upload)`, async () => expect(await store.listingQuotesChat(sql, NEW, "hash-check"), "chat not quoted"));
  };

  await liveChecks("live code after 011");
  await newChecks("new code after 011");
  if (!has006b) await check("migrate 006b_drop_old_names.sql", async () => (await migrate(sql, "006b_drop_old_names.sql")).join(", "));
  await check("migrate 011b_drop_feature_id.sql", async () => (await migrate(sql, "011b_drop_feature_id.sql")).join(", "));
  await newChecks("new code after 011b");
} finally {
  try {
    await client.query("ROLLBACK");
    rolledBack = !(await hasLabel());
  } finally {
    await client.end();
  }
  console.log(rolledBack ? "Rolled back: the database is as it was (listings has no label column)." : "WARNING: could not confirm the rollback. Check the database now.");
}
console.log(failed ? `${failed} check(s) failed.` : "All checks passed.");
process.exitCode = failed || !rolledBack ? 1 : 0;
