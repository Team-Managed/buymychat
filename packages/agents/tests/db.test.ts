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
  // A sale is one of the four kinds, and one Hedera transaction is one row.
  const sale = "INSERT INTO sales (listing, kind, amount, asset, payer_account, pay_to, tx_id) VALUES ('x402.kunal.buymychat.eth', $1, 100, '0.0.0', '0.0.5005', '0.0.6006', $2)";
  await assert.rejects(sql.query(sale, ["refund", "0.0.1@1.1"]), /check constraint/);
  await sql.query(sale, ["ask", "0.0.1@1.2"]);
  await assert.rejects(sql.query(sale, ["ask", "0.0.1@1.2"]), /unique/);
});
