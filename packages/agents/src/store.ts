import "server-only";
import type { Sql } from "./db.ts";

// The published copy of each listing (BMC-47, Agent context 7.3).
// Free helpers return titles only. Node bodies come only from getNodes, which paid handlers call after x402.

export type ListingRows = {
  seller: string;
  featureId: string;
  project: string;
  listing: string;
  synthetic: boolean;
  contentHash: string;
  nodes: Array<{ id: string; type: string; title: string; body: string; data: Record<string, unknown>; createdAt: string }>;
  edges: Array<{ src: string; dst: string; type: string }>;
  provenance: Array<{ nodeId: string; chatHash: string; messageId: string; quote: string | null }>;
};

export type ListingSummary = {
  listing: string;
  seller: string;
  featureId: string;
  project: string;
  title: string | null;
  synthetic: boolean;
  nodeCount: number;
  publishedAt: string;
};

export type NodeTitle = { id: string; type: string; title: string };

/** Replaces one listing's rows in one transaction, so a republish after a merge or split leaves nothing stale. */
export async function replaceListing(sql: Sql, rows: ListingRows, publishedAt = new Date()): Promise<void> {
  const key = [rows.seller, rows.featureId];
  await sql.transaction([
    // Nodes, edges and provenance go with it (on delete cascade).
    ["DELETE FROM listings WHERE seller = $1 AND feature_id = $2", key],
    // Publishing a withdrawn listing again puts it back on sale (BMC-80).
    ["DELETE FROM withdrawn_listings WHERE listing = $1", [rows.listing]],
    [
      "INSERT INTO listings (seller, feature_id, project, listing, synthetic, content_hash, published_at) VALUES ($1, $2, $3, $4, $5, $6, $7)",
      [...key, rows.project, rows.listing, rows.synthetic, rows.contentHash, publishedAt.toISOString()],
    ],
    [
      `INSERT INTO nodes (seller, feature_id, id, type, title, body, synthetic, data, created_at)
       SELECT $1, $2, x.id, x.type, x.title, x.body, $3, x.data, x."createdAt"
       FROM jsonb_to_recordset($4::jsonb) AS x(id text, type text, title text, body text, data jsonb, "createdAt" timestamptz)`,
      [...key, rows.synthetic, JSON.stringify(rows.nodes)],
    ],
    [
      `INSERT INTO edges (seller, feature_id, src, dst, type)
       SELECT $1, $2, x.src, x.dst, x.type FROM jsonb_to_recordset($3::jsonb) AS x(src text, dst text, type text)`,
      [...key, JSON.stringify(rows.edges)],
    ],
    [
      `INSERT INTO provenance (seller, feature_id, node_id, chat_hash, message_id, quote)
       SELECT $1, $2, x."nodeId", x."chatHash", x."messageId", x.quote
       FROM jsonb_to_recordset($3::jsonb) AS x("nodeId" text, "chatHash" text, "messageId" text, quote text)`,
      [...key, JSON.stringify(rows.provenance)],
    ],
  ]);
}

// Chats no listing of their seller links any more. A chat is stored once per seller and linked per listing (§7.14).
const UNLINKED_CHATS = `DELETE FROM chats c WHERE c.seller = $1
  AND NOT EXISTS (SELECT 1 FROM listing_chats lc WHERE lc.seller = c.seller AND lc.chat_hash = c.chat_hash)`;

/**
 * Withdraw (BMC-80): deletes one of this seller's listings in one transaction, as a republish would: its nodes, edges,
 * quotes and chat links, and any chat no other listing of theirs still links. Sales stay. The name is remembered as
 * withdrawn only when the seller had it published, so a name that was never published stays "not published".
 * Withdrawing again changes nothing.
 */
export async function withdrawListing(sql: Sql, seller: string, listing: string, at = new Date()): Promise<void> {
  await sql.transaction([
    ["DELETE FROM listing_chats WHERE seller = $1 AND listing = $2", [seller, listing]],
    [UNLINKED_CHATS, [seller]],
    [
      `WITH gone AS (DELETE FROM listings WHERE seller = $1 AND listing = $2 RETURNING listing)
       INSERT INTO withdrawn_listings (listing, seller, withdrawn_at) SELECT listing, $1, $3 FROM gone ON CONFLICT (listing) DO NOTHING`,
      [seller, listing, at.toISOString()],
    ],
  ]);
}

/** Withdraw one chat from one listing's Chats. The chat itself goes only when no other listing of the seller links it. */
export async function withdrawChat(sql: Sql, seller: string, listing: string, chatHash: string): Promise<void> {
  await sql.transaction([
    ["DELETE FROM listing_chats WHERE seller = $1 AND listing = $2 AND chat_hash = $3", [seller, listing, chatHash]],
    [UNLINKED_CHATS, [seller]],
  ]);
}

/** Was this listing withdrawn (and not published again)? */
export async function isWithdrawn(sql: Sql, listing: string): Promise<boolean> {
  return (await sql.query("SELECT 1 FROM withdrawn_listings WHERE listing = $1", [listing])).length > 0;
}

/** Listings held by this seller and by everyone, not counting the one being republished. */
export async function countOtherListings(sql: Sql, seller: string, featureId: string): Promise<{ seller: number; total: number }> {
  const [row] = await sql.query(
    `SELECT count(*) FILTER (WHERE seller = $1 AND feature_id <> $2)::int AS seller_count,
            count(*) FILTER (WHERE NOT (seller = $1 AND feature_id = $2))::int AS total_count
     FROM listings`,
    [seller, featureId],
  );
  return { seller: Number(row?.seller_count ?? 0), total: Number(row?.total_count ?? 0) };
}

const SUMMARY_COLUMNS = `l.listing, l.seller, l.feature_id, l.project, l.synthetic, l.published_at,
  (SELECT n.title FROM nodes n WHERE n.seller = l.seller AND n.feature_id = l.feature_id AND n.id = l.feature_id) AS title,
  (SELECT count(*) FROM nodes n WHERE n.seller = l.seller AND n.feature_id = l.feature_id)::int AS node_count`;

function toSummary(row: Record<string, unknown>): ListingSummary {
  return {
    listing: String(row.listing),
    seller: String(row.seller),
    featureId: String(row.feature_id),
    project: String(row.project),
    title: row.title == null ? null : String(row.title),
    synthetic: Boolean(row.synthetic),
    nodeCount: Number(row.node_count),
    publishedAt: new Date(row.published_at as string).toISOString(),
  };
}

/** Free: every published listing, or those of one project, one seller, or a given set of names. */
export async function listListings(sql: Sql, options: { project?: string; seller?: string; listings?: string[] } = {}): Promise<ListingSummary[]> {
  const rows = await sql.query(
    `SELECT ${SUMMARY_COLUMNS} FROM listings l
     WHERE ($1::text IS NULL OR l.project = $1) AND ($2::text IS NULL OR l.seller = $2) AND ($3::text[] IS NULL OR l.listing = ANY($3))
     ORDER BY l.published_at DESC, l.listing`,
    [options.project ?? null, options.seller ?? null, options.listings ?? null],
  );
  return rows.map(toSummary);
}

/**
 * Free: the listings whose node titles share a word with the question, best match first (the broker's discovery,
 * BMC-15). Titles only, like every free helper, so a ranking never reveals what a paid body says. Any shared word
 * counts, because a plain-language question rarely matches a title word for word.
 */
export async function rankListings(sql: Sql, question: string, limit: number): Promise<string[]> {
  const rows = await sql.query(
    `SELECT l.listing, sum(ts_rank(to_tsvector('english', n.title), q)) AS rank
     FROM nodes n
     JOIN listings l ON l.seller = n.seller AND l.feature_id = n.feature_id,
          to_tsquery('simple', replace(plainto_tsquery('english', $1)::text, '&', '|')) q
     WHERE to_tsvector('english', n.title) @@ q
     GROUP BY l.listing
     ORDER BY rank DESC, l.listing
     LIMIT $2`,
    [question, limit],
  );
  return rows.map((r) => String(r.listing));
}

/** Free: one published listing's summary, or null. */
export async function findListing(sql: Sql, listing: string): Promise<ListingSummary | null> {
  const [row] = await sql.query(`SELECT ${SUMMARY_COLUMNS} FROM listings l WHERE l.listing = $1`, [listing]);
  return row ? toSummary(row) : null;
}

/** Free: the listing's node titles and edges, never bodies (7.13). Null when the listing isn't published. */
export async function getPreview(
  sql: Sql,
  listing: string,
): Promise<{ feature: ListingSummary; nodes: NodeTitle[]; edges: Array<{ src: string; dst: string; type: string }> } | null> {
  const feature = await findListing(sql, listing);
  if (!feature) return null;
  const key = [feature.seller, feature.featureId];
  const [nodes, edges] = await Promise.all([
    sql.query("SELECT id, type, title FROM nodes WHERE seller = $1 AND feature_id = $2 ORDER BY created_at, id", key),
    sql.query("SELECT src, dst, type FROM edges WHERE seller = $1 AND feature_id = $2 ORDER BY src, dst, type", key),
  ]);
  return {
    feature,
    nodes: nodes.map((n) => ({ id: String(n.id), type: String(n.type), title: String(n.title) })),
    edges: edges.map((e) => ({ src: String(e.src), dst: String(e.dst), type: String(e.type) })),
  };
}

/**
 * Full-text search over published nodes, returning titles and rank only.
 * It matches body text too, so on a free route a query reveals which paid bodies contain a word.
 * Before exposing it free (BMC-48), search titles only or put it behind payment.
 */
export async function searchNodes(
  sql: Sql,
  query: string,
  options: { listing?: string; limit?: number } = {},
): Promise<Array<NodeTitle & { listing: string; rank: number }>> {
  const rows = await sql.query(
    `SELECT l.listing, n.id, n.type, n.title, ts_rank(n.search, q) AS rank
     FROM nodes n
     JOIN listings l ON l.seller = n.seller AND l.feature_id = n.feature_id,
          -- Any word of the question, as in rankListings: a full question rarely has every word in one node.
          to_tsquery('simple', replace(plainto_tsquery('english', $1)::text, '&', '|')) q
     WHERE n.search @@ q AND ($2::text IS NULL OR l.listing = $2)
     ORDER BY rank DESC, n.id
     LIMIT $3`,
    [query, options.listing ?? null, options.limit ?? 20],
  );
  return rows.map((r) => ({ listing: String(r.listing), id: String(r.id), type: String(r.type), title: String(r.title), rank: Number(r.rank) }));
}

/** Paid only: full nodes with their quotes. Call this only from a handler that has verified an x402 payment. */
export async function getNodes(
  sql: Sql,
  listing: string,
  ids?: string[],
): Promise<Array<NodeTitle & { body: string; data: Record<string, unknown>; quotes: Array<{ chatHash: string; messageId: string; quote: string | null }> }>> {
  // A subquery, not GROUP BY: it doesn't depend on which columns form the nodes primary key (006 moves it).
  const rows = await sql.query(
    `SELECT n.id, n.type, n.title, n.body, n.data,
       (SELECT COALESCE(json_agg(json_build_object('chatHash', p.chat_hash, 'messageId', p.message_id, 'quote', p.quote)
          ORDER BY p.chat_hash, p.message_id), '[]')
        FROM provenance p WHERE p.seller = n.seller AND p.feature_id = n.feature_id AND p.node_id = n.id) AS quotes
     FROM nodes n
     JOIN listings l ON l.seller = n.seller AND l.feature_id = n.feature_id
     WHERE l.listing = $1 AND ($2::text[] IS NULL OR n.id = ANY($2))
     ORDER BY n.created_at, n.id`,
    [listing, ids ?? null],
  );
  return rows.map((r) => ({
    id: String(r.id),
    type: String(r.type),
    title: String(r.title),
    body: String(r.body),
    data: r.data as Record<string, unknown>,
    quotes: (typeof r.quotes === "string" ? JSON.parse(r.quotes) : r.quotes) as Array<{ chatHash: string; messageId: string; quote: string | null }>,
  }));
}

// model_usage.owner is the seller's ENS name; the column keeps its name (Agent context §9 lists the renamed tables).

/** Tokens a seller has used today. Only counts are stored, never the text. */
export async function getModelUsage(sql: Sql, seller: string, day: string): Promise<{ inputTokens: number; outputTokens: number }> {
  const [row] = await sql.query("SELECT input_tokens, output_tokens FROM model_usage WHERE owner = $1 AND day = $2", [seller, day]);
  return { inputTokens: Number(row?.input_tokens ?? 0), outputTokens: Number(row?.output_tokens ?? 0) };
}

export type Tokens = { inputTokens: number; outputTokens: number };

/** The row that counts every seller together. Real sellers are normalized ENS names, so they never equal it. */
export const ALL_SELLERS = "*";

// One statement: the row only grows while it stays within the cap, so parallel requests can't all pass.
async function reserveRow(sql: Sql, seller: string, day: string, tokens: Tokens, cap: Tokens): Promise<boolean> {
  const rows = await sql.query(
    `INSERT INTO model_usage (owner, day, input_tokens, output_tokens)
     SELECT $1, $2::date, $3::bigint, $4::bigint WHERE $3::bigint <= $5::bigint AND $4::bigint <= $6::bigint
     ON CONFLICT (owner, day) DO UPDATE SET
       input_tokens = model_usage.input_tokens + excluded.input_tokens,
       output_tokens = model_usage.output_tokens + excluded.output_tokens
     WHERE model_usage.input_tokens + excluded.input_tokens <= $5::bigint
       AND model_usage.output_tokens + excluded.output_tokens <= $6::bigint
     RETURNING 1`,
    [seller, day, tokens.inputTokens, tokens.outputTokens, cap.inputTokens, cap.outputTokens],
  );
  return rows.length > 0;
}

/** Adds tokens to these sellers' rows for the day; negative counts give a reservation back. */
export async function adjustModelUsage(sql: Sql, sellers: string[], day: string, delta: Tokens): Promise<void> {
  await sql.query(
    `UPDATE model_usage SET input_tokens = input_tokens + $3::bigint, output_tokens = output_tokens + $4::bigint
     WHERE owner = ANY($1::text[]) AND day = $2::date`,
    [sellers, day, delta.inputTokens, delta.outputTokens],
  );
}

/**
 * Reserves a call's tokens against the seller's daily cap and the all-sellers cap, before the call is made.
 * Returns which cap would be passed, or "ok".
 */
export async function reserveModelTokens(
  sql: Sql,
  seller: string,
  day: string,
  tokens: Tokens,
  caps: { seller: Tokens; all: Tokens },
): Promise<"ok" | "seller" | "all"> {
  if (!(await reserveRow(sql, seller, day, tokens, caps.seller))) return "seller";
  if (!(await reserveRow(sql, ALL_SELLERS, day, tokens, caps.all))) {
    await adjustModelUsage(sql, [seller], day, { inputTokens: -tokens.inputTokens, outputTokens: -tokens.outputTokens });
    return "all";
  }
  return "ok";
}
