import test from "node:test";
import assert from "node:assert/strict";
import { migrate } from "../src/db.ts";
import { testSql } from "./helpers.ts";

test("the schema applies twice without error and enforces the node and edge types", async (t) => {
  const sql = await testSql();
  t.after(() => sql.close());
  await migrate(sql); // idempotent

  await sql.query(
    "INSERT INTO features VALUES ('kunal.buymychat.eth', 'f1', 'buymychat.kunal.buymychat.eth', 'x402.kunal.buymychat.eth', false, 'h', now())",
  );
  await assert.rejects(
    sql.query("INSERT INTO nodes (owner, feature_id, id, type, title, synthetic, created_at) VALUES ('kunal.buymychat.eth', 'f1', 'n1', 'secret', 't', false, now())"),
    /check constraint/,
  );
  // An edge must point at nodes of the same creator and feature.
  await assert.rejects(
    sql.query("INSERT INTO edges VALUES ('kunal.buymychat.eth', 'f1', 'a', 'b', 'SOLVES')"),
    /foreign key/,
  );
});
