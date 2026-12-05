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

const MIGRATIONS = [
  "001_init.sql",
  "002_devices.sql",
  "003_broker_ledger.sql",
  "004_broker_ledger_hcs.sql",
  "005_sales.sql",
  "006_rename.sql",
  "006b_drop_old_names.sql",
  "007_buyer_wallet.sql",
  "008_name_claims.sql",
  "009_optional_project.sql",
  "010_withdrawn_listings.sql",
  "011_listing_label.sql",
  "011b_drop_feature_id.sql",
];
// Applied only when named: they break the code deployed before them, so they wait for the new deploy, even when a
// later file is applied first.
const ONLY_WHEN_NAMED = new Set(["006b_drop_old_names.sql", "011b_drop_feature_id.sql"]);

/**
 * Applies each schema file once, in one transaction, and records it in schema_migrations. `until` names the last
 * file to apply, so 006 can go out before the deploy and 006b after it (only when named). 001 to 005, 007, 008 and 010
 * are idempotent, so a database migrated before the record existed replays them harmlessly.
 */
export async function migrate(sql: Sql, until?: string): Promise<string[]> {
  if (until && !MIGRATIONS.includes(until)) throw new Error(`Unknown migration ${until}`);
  await sql.query("CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())");
  const done = new Set((await sql.query("SELECT name FROM schema_migrations")).map((row) => String(row.name)));
  const applied: string[] = [];
  for (const name of MIGRATIONS) {
    // 011b drops the column 006b's new primary key is built on, so a named file needs the earlier ones applied.
    if (until && ONLY_WHEN_NAMED.has(until) && ONLY_WHEN_NAMED.has(name) && name !== until && !done.has(name)) {
      throw new Error(`Apply ${name} before ${until}`);
    }
    if (!done.has(name) && (!ONLY_WHEN_NAMED.has(name) || name === until)) {
      const text = fs.readFileSync(new URL(`../sql/${name}`, import.meta.url), "utf8");
      // Neon's HTTP driver takes one statement per query.
      const statements = text.split(/;\s*\n/).filter((statement) => statement.replace(/--.*$/gm, "").trim());
      await sql.transaction([...statements.map((statement): [string, unknown[]] => [statement, []]), ["INSERT INTO schema_migrations (name) VALUES ($1)", [name]]]);
      applied.push(name);
    }
    if (name === until) break;
  }
  return applied;
}
