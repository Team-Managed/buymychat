import test from "node:test";
import assert from "node:assert/strict";
import { migrate } from "../src/db.ts";
import { testSql } from "./helpers.ts";

const SELLER = "kunal.buymychat.eth";

test("the schema applies once and enforces the node and edge types", async (t) => {
  const sql = await testSql();
  t.after(() => sql.close());
  assert.deepEqual(await migrate(sql), []); // each file runs once

  await sql.query(`INSERT INTO listings VALUES ('${SELLER}', 'f1', 'buymychat.${SELLER}', 'x402.${SELLER}', false, 'h', now())`);
  for (const type of ["secret", "session", "pack"]) {
    await assert.rejects(
      sql.query(`INSERT INTO nodes (seller, feature_id, id, type, title, synthetic, created_at) VALUES ('${SELLER}', 'f1', 'n1', $1, 't', false, now())`, [type]),
      /check constraint/,
    );
  }
  // An edge must point at nodes of the same seller and listing.
  await assert.rejects(sql.query(`INSERT INTO edges VALUES ('${SELLER}', 'f1', 'a', 'b', 'SOLVES')`), /foreign key/);
  // A sale is one of the four kinds, and one Hedera transaction is one row.
  const sale = `INSERT INTO sales (listing, kind, amount, asset, payer_account, pay_to, tx_id) VALUES ('x402.${SELLER}', $1, 100, '0.0.0', '0.0.5005', '0.0.6006', $2)`;
  await assert.rejects(sql.query(sale, ["dataset", "0.0.1@1.1"]), /check constraint/);
  await sql.query(sale, ["chats", "0.0.1@1.2"]);
  await assert.rejects(sql.query(sale, ["ask", "0.0.1@1.2"]), /unique/);
  // A chat is stored once per seller and linked to every listing that uses it.
  await sql.query(`INSERT INTO chats VALUES ('${SELLER}', 'c1', false, '{}', 's', '{}', now())`);
  await sql.query(`INSERT INTO listing_chats VALUES ('x402.${SELLER}', '${SELLER}', 'c1'), ('other.${SELLER}', '${SELLER}', 'c1')`);
  await assert.rejects(sql.query(`INSERT INTO listing_chats VALUES ('x402.${SELLER}', '${SELLER}', 'missing')`), /foreign key/);
});

test("006 keeps the code deployed before it working until 006b drops the old names", async (t) => {
  const sql = await testSql("005_sales.sql");
  t.after(() => sql.close());
  // Old rows, written the old way.
  await sql.query(`INSERT INTO features VALUES ('${SELLER}', 'f1', 'buymychat.${SELLER}', 'x402.${SELLER}', false, 'h', now())`);
  await sql.query(`INSERT INTO nodes (owner, feature_id, id, type, title, synthetic, created_at) VALUES ('${SELLER}', 'f1', 's1', 'session', 'a chat', false, now())`);
  await sql.query(`INSERT INTO provenance VALUES ('${SELLER}', 'f1', 's1', 'hash1', 'm1', 'q')`);
  await sql.query(`INSERT INTO sales (listing, kind, amount, asset, pay_to, tx_id) VALUES ('x402.${SELLER}', 'dataset', 1, '0.0.0', '0.0.6006', 'tx1')`);

  assert.deepEqual(await migrate(sql, "006_rename.sql"), ["006_rename.sql"]);
  assert.deepEqual(await sql.query("SELECT seller, type FROM nodes"), [{ seller: SELLER, type: "chat" }]);
  assert.deepEqual(await sql.query("SELECT chat_hash FROM provenance"), [{ chat_hash: "hash1" }]);
  assert.deepEqual(await sql.query("SELECT kind FROM sales"), [{ kind: "chats" }]);

  // The old publish: delete through the view (cascading), then insert with the old names and node type.
  await sql.transaction([
    [`DELETE FROM features WHERE owner = $1 AND feature_id = 'f1'`, [SELLER]],
    [`INSERT INTO features (owner, feature_id, project, listing, synthetic, content_hash, published_at) VALUES ($1, 'f1', 'p', 'x402.${SELLER}', false, 'h2', now())`, [SELLER]],
    [`INSERT INTO nodes (owner, feature_id, id, type, title, synthetic, created_at) VALUES ($1, 'f1', 's2', 'session', 'b', false, now())`, [SELLER]],
    [`INSERT INTO edges (owner, feature_id, src, dst, type) VALUES ($1, 'f1', 's2', 's2', 'CONTINUES')`, [SELLER]],
    [`INSERT INTO provenance (owner, feature_id, node_id, session_hash, message_id, quote) VALUES ($1, 'f1', 's2', 'hash2', 'm2', null)`, [SELLER]],
  ]);
  // The old reads join on the old names; the new reads see the same rows.
  const old = await sql.query(
    `SELECT f.listing, n.type, p.session_hash FROM nodes n JOIN features f ON f.owner = n.owner AND f.feature_id = n.feature_id
     JOIN provenance p ON p.owner = n.owner AND p.node_id = n.id WHERE f.owner = $1`,
    [SELLER],
  );
  assert.deepEqual(old, [{ listing: `x402.${SELLER}`, type: "chat", session_hash: "hash2" }]);
  assert.deepEqual(await sql.query(`SELECT listing FROM transcripts WHERE owner = $1`, [SELLER]), []);
  const fresh = await sql.query(
    `SELECT l.listing, p.chat_hash FROM nodes n JOIN listings l ON l.seller = n.seller AND l.feature_id = n.feature_id
     JOIN provenance p ON p.seller = n.seller AND p.node_id = n.id`,
  );
  assert.deepEqual(fresh, [{ listing: `x402.${SELLER}`, chat_hash: "hash2" }]);
  // New writers fill the old columns too, for the old reads.
  await sql.query(`INSERT INTO nodes (seller, feature_id, id, type, title, synthetic, created_at) VALUES ($1, 'f1', 'n3', 'fix', 'c', false, now())`, [SELLER]);
  assert.deepEqual(await sql.query("SELECT owner FROM nodes WHERE id = 'n3'"), [{ owner: SELLER }]);

  // 006b waits until it's named, even when everything else is applied.
  assert.equal((await migrate(sql)).includes("006b_drop_old_names.sql"), false);
  assert.equal((await sql.query("SELECT count(*)::int AS n FROM features"))[0]!.n, 1);
  assert.deepEqual(await migrate(sql, "006b_drop_old_names.sql"), ["006b_drop_old_names.sql"]);
  await assert.rejects(sql.query("SELECT owner FROM nodes"), /column "owner" does not exist/);
  await assert.rejects(sql.query("SELECT * FROM features"), /does not exist/);
  assert.equal((await sql.query("SELECT count(*)::int AS n FROM nodes"))[0]!.n, 2);
});
