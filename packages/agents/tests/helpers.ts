import { PGlite } from "@electric-sql/pglite";
import { migrate, type Sql } from "../src/db.ts";

/** A real Postgres in memory, with the production schema applied (up to `until`, when given). */
export async function testSql(until?: string): Promise<Sql & { close(): Promise<void> }> {
  const pg = new PGlite();
  const sql = {
    query: async (text: string, params: unknown[] = []) => (await pg.query<Record<string, unknown>>(text, params)).rows,
    transaction: async (statements: Array<[string, unknown[]]>) => {
      await pg.transaction(async (tx) => {
        for (const [text, params] of statements) await tx.query(text, params);
      });
    },
    close: () => pg.close(),
  };
  if (until) await migrate(sql, until);
  // The final schema. 011b applies 011 first; 011 itself is tested before 006b in db.test.ts.
  else for (const file of ["008_name_claims.sql", "006b_drop_old_names.sql", "011b_drop_feature_id.sql"]) await migrate(sql, file);
  return sql;
}
