// BMC-49: tries migrations 006 and 006b on the real database inside one transaction that always rolls back, then
// runs the live code's store queries (from the commit production runs) and this branch's against it.
// It never commits. Run from packages/agents, with DATABASE_URL in the environment:
//   node --conditions=react-server scripts/check-006.ts [git ref of the live code, default: merge-base with origin/main]
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client, neonConfig } from "@neondatabase/serverless";
import { migrate, type Row, type Sql } from "../src/db.ts";
import * as sales from "../src/sales.ts";
import * as store from "../src/store.ts";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
neonConfig.webSocketConstructor ??= globalThis.WebSocket;

// The live code's store and sales modules, from git, without their server-only marker (their other imports are types).
const ref = process.argv[2] ?? execFileSync("git", ["merge-base", "HEAD", "origin/main"], { encoding: "utf8" }).trim();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "check-006-"));
async function liveModule(file: string): Promise<Record<string, (...args: never[]) => Promise<unknown>>> {
  const text = execFileSync("git", ["show", `${ref}:packages/agents/src/${file}`], { encoding: "utf8" });
  const target = path.join(dir, file);
  fs.writeFileSync(target, text.replace('import "server-only";', ""));
  return import(target);
}
const old = { ...(await liveModule("store.ts")), ...(await liveModule("sales.ts")) } as Record<string, (...args: unknown[]) => Promise<any>>;

const client = new Client(url);
await client.connect();
// One session, one outer transaction. A "transaction" inside it is a savepoint, so the outer one can still roll back.
const sql: Sql = {
  query: async (text, params = []) => (await client.query(text, params as unknown[])).rows as Row[],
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

const relkind = async (name: string) => (await sql.query("SELECT c.relkind FROM pg_class c WHERE c.oid = to_regclass($1)", [`public.${name}`]))[0]?.relkind ?? null;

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

const SELLER = "check-006.bmc49.invalid";
const rows = (listing: string, seller: string, hash: string) => ({
  featureId: "f-check",
  project: `p.${seller}`,
  listing,
  synthetic: true,
  contentHash: "0xcheck",
  nodes: [
    { id: "f-check", type: "feature", title: "[Synthetic] check-006 listing", body: "", data: {}, createdAt: new Date().toISOString() },
    { id: "d-check", type: "decision", title: "[Synthetic] check-006 decision", body: "zzcheckword", data: {}, createdAt: new Date().toISOString() },
  ],
  edges: [{ src: "d-check", dst: "f-check", type: "BUILT_IN" }],
  provenance: [{ nodeId: "d-check", messageId: "m1", quote: "q", ...hash.includes("old") ? { sessionHash: hash } : { chatHash: hash } }],
  ...(hash.includes("old") ? { owner: seller } : { seller }),
});

let rolledBack = false;
try {
  if ((await relkind("features")) !== "r" || (await relkind("listings")) !== null) {
    throw new Error("Refusing: expected the schema before 006 (features a table, no listings).");
  }
  await sql.query("BEGIN");
  const [{ count: realListings }] = (await sql.query("SELECT count(*)::int AS count FROM features")) as Array<{ count: number }>;
  const [real] = await sql.query("SELECT listing FROM features ORDER BY published_at DESC LIMIT 1");

  await check("migrate up to 006_rename.sql", async () => (await migrate(sql, "006_rename.sql")).join(", "));
  await check("rows kept", async () => {
    const [{ count }] = (await sql.query("SELECT count(*)::int AS count FROM listings")) as Array<{ count: number }>;
    expect(count === realListings, `${count} listings after, ${realListings} before`);
    return `${count} listings`;
  });

  const OLD = `old.${SELLER}`;
  const NEW = `new.${SELLER}`;
  const liveChecks = async (label: string) => {
    await check(`${label}: publish (replaceFeature) a synthetic listing`, () => old.replaceFeature!(sql, rows(OLD, SELLER, "hash-old")));
    await check(`${label}: listListings ?owner=`, async () => expect((await old.listListings!(sql, { owner: SELLER })).some((l: any) => l.listing === OLD), "missing"));
    await check(`${label}: listListings all`, async () => (await old.listListings!(sql)).length);
    await check(`${label}: preview`, async () => expect((await old.getPreview!(sql, OLD))?.nodes.length === 2, "wrong node count"));
    await check(`${label}: getNodes (paid ask and pack)`, async () => {
      const nodes = await old.getNodes!(sql, OLD);
      expect(nodes.find((n: any) => n.id === "d-check")?.quotes[0]?.sessionHash === "hash-old", "quote missing");
    });
    if (real) await check(`${label}: getNodes on ${real.listing}`, async () => (await old.getNodes!(sql, String(real.listing))).length);
    await check(`${label}: searchNodes and rankListings`, async () => {
      expect((await old.searchNodes!(sql, "zzcheckword", { listing: OLD })).length === 1, "search");
      expect((await old.rankListings!(sql, "check-006 decision", 500)).includes(OLD), "rank");
    });
    await check(`${label}: countOtherFeatures`, async () => JSON.stringify(await old.countOtherFeatures!(sql, SELLER, "other")));
    await check(`${label}: sales insert and read ?owner=`, async () => {
      await old.recordSale!(sql, { listing: OLD, kind: "ask", amount: "1", asset: "0.0.0", payerAccount: null, payTo: "0.0.1", txId: `check-006-${label}` });
      expect((await old.listSales!(sql, { owner: SELLER })).sales.some((s: any) => s.txId === `check-006-${label}`), "sale missing");
    });
  };
  const newChecks = async (label: string) => {
    await check(`${label}: publish (replaceListing) a synthetic listing`, () => store.replaceListing(sql, rows(NEW, SELLER, "hash-new") as never));
    await check(`${label}: listListings ?seller=`, async () => expect((await store.listListings(sql, { seller: SELLER })).some((l) => l.listing === NEW), "missing"));
    await check(`${label}: listListings all`, async () => (await store.listListings(sql)).length);
    await check(`${label}: preview`, async () => expect((await store.getPreview(sql, NEW))?.nodes.length === 2, "wrong node count"));
    await check(`${label}: getNodes (paid ask and pack)`, async () => {
      const nodes = await store.getNodes(sql, NEW);
      expect(nodes.find((n) => n.id === "d-check")?.quotes[0]?.chatHash === "hash-new", "quote missing");
    });
    if (real) await check(`${label}: getNodes on ${real.listing}`, async () => (await store.getNodes(sql, String(real.listing))).length);
    await check(`${label}: searchNodes and rankListings`, async () => {
      expect((await store.searchNodes(sql, "zzcheckword", { listing: NEW })).length === 1, "search");
      expect((await store.rankListings(sql, "check-006 decision", 500)).includes(NEW), "rank");
    });
    await check(`${label}: sales insert and read ?seller=`, async () => {
      await sales.recordSale(sql, { listing: NEW, kind: "chats", amount: "1", asset: "0.0.0", payerAccount: null, payTo: "0.0.1", txId: `check-006-${label}` });
      expect((await sales.listSales(sql, { seller: SELLER })).sales.some((s) => s.txId === `check-006-${label}`), "sale missing");
    });
  };

  await liveChecks("live code after 006");
  await newChecks("new code after 006");
  await check("migrate 006b_drop_old_names.sql", async () => (await migrate(sql, "006b_drop_old_names.sql")).join(", "));
  await newChecks("new code after 006b");
} finally {
  try {
    await client.query("ROLLBACK");
    rolledBack = (await relkind("features")) === "r" && (await relkind("listings")) === null;
  } finally {
    await client.end();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log(rolledBack ? "Rolled back: the database is as it was (features is a table, listings doesn't exist)." : "WARNING: could not confirm the rollback. Check the database now.");
}
console.log(failed ? `${failed} check(s) failed.` : "All checks passed.");
process.exitCode = failed || !rolledBack ? 1 : 0;
