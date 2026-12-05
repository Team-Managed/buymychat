import { PGlite } from "@electric-sql/pglite";
import { migrate, type Sql } from "../src/db.ts";

/** A real Postgres in memory, with the production schema applied. */
export async function testSql(): Promise<Sql & { close(): Promise<void> }> {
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
  await migrate(sql);
  return sql;
}
