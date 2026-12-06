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
  else for (const file of ["010_withdrawn_listings.sql", "006b_drop_old_names.sql", "011b_drop_feature_id.sql"]) await migrate(sql, file);
  return sql;
}

/** One chats-v1 record, as an export writes it (Agent context 7.14). */
export const chatRecord = (id: string, content = "Why HBAR?") => ({
  id,
  format: "buymychat-chats-v1",
  source: "claude-code",
  synthetic: false,
  sidechain: false,
  licence: "buymychat-chats-v1",
  messages: [
    { role: "user", content },
    { role: "assistant", content: "Fees are fixed in USD." },
  ],
  stats: { turns: 2, toolCalls: 0, droppedThirdParty: 0, truncated: 0, chars: 40, inputTokens: 5, outputTokens: 3 },
  redaction: { spans: 1, unreviewedTurns: 0 },
});
