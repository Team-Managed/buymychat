import "server-only";
import fs from "node:fs";
import { neon, neonConfig } from "@neondatabase/serverless";

// The cloud store's connection (BMC-47). DATABASE_URL lives only in Vercel env, never on a laptop.

export type Row = Record<string, unknown>;

/** The two calls the store needs. Neon in production, PGlite in tests. */
export type Sql = {
  query(text: string, params?: unknown[]): Promise<Row[]>;
  /** Runs every statement in one transaction: all of them apply, or none. */
  transaction(statements: Array<[text: string, params: unknown[]]>): Promise<void>;
};

export function neonSql(url = process.env.DATABASE_URL): Sql {
  if (!url) {
    throw new Error("DATABASE_URL is not set");
  }
  // A request that never answers fails after 20 s instead of holding the function until its time limit.
  neonConfig.fetchFunction = (input: RequestInfo | URL, init?: RequestInit) =>
    fetch(input, { ...init, signal: AbortSignal.timeout(20_000) });
  const sql = neon(url);
  return {
    query: (text, params = []) => sql.query(text, params) as Promise<Row[]>,
    transaction: async (statements) => {
      await sql.transaction(statements.map(([text, params]) => sql.query(text, params)));
    },
  };
}

let shared: Sql | undefined;
/** One client per server process. */
export function getSql(): Sql {
  shared ??= neonSql();
  return shared;
}

const MIGRATIONS = ["001_init.sql", "002_devices.sql", "003_broker_ledger.sql", "004_broker_ledger_hcs.sql", "005_sales.sql", "008_name_claims.sql"];

/** Applies the schema. Every statement is idempotent, so running it again changes nothing. */
export async function migrate(sql: Sql): Promise<number> {
  let count = 0;
  for (const name of MIGRATIONS) {
    const text = fs.readFileSync(new URL(`../sql/${name}`, import.meta.url), "utf8");
    // Neon's HTTP driver takes one statement per query.
    for (const statement of text.split(/;\s*\n/)) {
      if (statement.replace(/--.*$/gm, "").trim()) {
        await sql.query(statement);
        count++;
      }
    }
  }
  return count;
}
