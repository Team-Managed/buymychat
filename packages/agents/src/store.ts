import "server-only";
import type { Sql } from "./db.ts";

// The published copy of each listing (BMC-47, Agent context 7.3).
// Free helpers return titles only. Node bodies come only from getNodes, which paid handlers call after x402.

export type FeatureRows = {
  owner: string;
  featureId: string;
  project: string;
  listing: string;
  synthetic: boolean;
  contentHash: string;
  nodes: Array<{ id: string; type: string; title: string; body: string; data: Record<string, unknown>; createdAt: string }>;
  edges: Array<{ src: string; dst: string; type: string }>;
  provenance: Array<{ nodeId: string; sessionHash: string; messageId: string; quote: string | null }>;
};

export type ListingSummary = {
  listing: string;
  owner: string;
  featureId: string;
  project: string;
  title: string | null;
  synthetic: boolean;
  nodeCount: number;
  publishedAt: string;
};

export type NodeTitle = { id: string; type: string; title: string };

/** Replaces one feature's rows in one transaction, so a republish after a merge or split leaves nothing stale. */
export async function replaceFeature(sql: Sql, rows: FeatureRows, publishedAt = new Date()): Promise<void> {
  const key = [rows.owner, rows.featureId];
  await sql.transaction([
    // Nodes, edges and provenance go with it (on delete cascade).
    ["DELETE FROM features WHERE owner = $1 AND feature_id = $2", key],
    [
      "INSERT INTO features (owner, feature_id, project, listing, synthetic, content_hash, published_at) VALUES ($1, $2, $3, $4, $5, $6, $7)",
      [...key, rows.project, rows.listing, rows.synthetic, rows.contentHash, publishedAt.toISOString()],
    ],
    [
      `INSERT INTO nodes (owner, feature_id, id, type, title, body, synthetic, data, created_at)
       SELECT $1, $2, x.id, x.type, x.title, x.body, $3, x.data, x."createdAt"
       FROM jsonb_to_recordset($4::jsonb) AS x(id text, type text, title text, body text, data jsonb, "createdAt" timestamptz)`,
      [...key, rows.synthetic, JSON.stringify(rows.nodes)],
    ],
    [
      `INSERT INTO edges (owner, feature_id, src, dst, type)
       SELECT $1, $2, x.src, x.dst, x.type FROM jsonb_to_recordset($3::jsonb) AS x(src text, dst text, type text)`,
      [...key, JSON.stringify(rows.edges)],
    ],
    [
      `INSERT INTO provenance (owner, feature_id, node_id, session_hash, message_id, quote)
       SELECT $1, $2, x."nodeId", x."sessionHash", x."messageId", x.quote
       FROM jsonb_to_recordset($3::jsonb) AS x("nodeId" text, "sessionHash" text, "messageId" text, quote text)`,
      [...key, JSON.stringify(rows.provenance)],
    ],
  ]);
}

/** Features held by this owner and by everyone, not counting the one being republished. */
export async function countOtherFeatures(sql: Sql, owner: string, featureId: string): Promise<{ owner: number; total: number }> {
  const [row] = await sql.query(
    `SELECT count(*) FILTER (WHERE owner = $1 AND feature_id <> $2)::int AS owner_count,
            count(*) FILTER (WHERE NOT (owner = $1 AND feature_id = $2))::int AS total_count
     FROM features`,
    [owner, featureId],
  );
  return { owner: Number(row?.owner_count ?? 0), total: Number(row?.total_count ?? 0) };
}

const SUMMARY_COLUMNS = `f.listing, f.owner, f.feature_id, f.project, f.synthetic, f.published_at,
  (SELECT n.title FROM nodes n WHERE n.owner = f.owner AND n.feature_id = f.feature_id AND n.id = f.feature_id) AS title,
  (SELECT count(*) FROM nodes n WHERE n.owner = f.owner AND n.feature_id = f.feature_id)::int AS node_count`;

function toSummary(row: Record<string, unknown>): ListingSummary {
  return {
    listing: String(row.listing),
    owner: String(row.owner),
    featureId: String(row.feature_id),
    project: String(row.project),
    title: row.title == null ? null : String(row.title),
    synthetic: Boolean(row.synthetic),
    nodeCount: Number(row.node_count),
    publishedAt: new Date(row.published_at as string).toISOString(),
  };
}

/** Free: every published listing, or those of one project, one creator, or a given set of names. */
export async function listListings(sql: Sql, options: { project?: string; owner?: string; listings?: string[] } = {}): Promise<ListingSummary[]> {
  const rows = await sql.query(
    `SELECT ${SUMMARY_COLUMNS} FROM features f
     WHERE ($1::text IS NULL OR f.project = $1) AND ($2::text IS NULL OR f.owner = $2) AND ($3::text[] IS NULL OR f.listing = ANY($3))
     ORDER BY f.published_at DESC, f.listing`,
    [options.project ?? null, options.owner ?? null, options.listings ?? null],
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
    `SELECT f.listing, sum(ts_rank(to_tsvector('english', n.title), q)) AS rank
     FROM nodes n
     JOIN features f ON f.owner = n.owner AND f.feature_id = n.feature_id,
          to_tsquery('simple', replace(plainto_tsquery('english', $1)::text, '&', '|')) q
     WHERE to_tsvector('english', n.title) @@ q
     GROUP BY f.listing
     ORDER BY rank DESC, f.listing
     LIMIT $2`,
    [question, limit],
  );
  return rows.map((r) => String(r.listing));
}

/** Free: one published listing's summary, or null. */
export async function findListing(sql: Sql, listing: string): Promise<ListingSummary | null> {
  const [row] = await sql.query(`SELECT ${SUMMARY_COLUMNS} FROM features f WHERE f.listing = $1`, [listing]);
  return row ? toSummary(row) : null;
}

/** Free: the listing's node titles and edges, never bodies (7.13). Null when the listing isn't published. */
export async function getPreview(
  sql: Sql,
  listing: string,
): Promise<{ feature: ListingSummary; nodes: NodeTitle[]; edges: Array<{ src: string; dst: string; type: string }> } | null> {
  const feature = await findListing(sql, listing);
  if (!feature) return null;
  const key = [feature.owner, feature.featureId];
  const [nodes, edges] = await Promise.all([
    sql.query("SELECT id, type, title FROM nodes WHERE owner = $1 AND feature_id = $2 ORDER BY created_at, id", key),
    sql.query("SELECT src, dst, type FROM edges WHERE owner = $1 AND feature_id = $2 ORDER BY src, dst, type", key),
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
    `SELECT f.listing, n.id, n.type, n.title, ts_rank(n.search, q) AS rank
     FROM nodes n
     JOIN features f ON f.owner = n.owner AND f.feature_id = n.feature_id,
          -- Any word of the question, as in rankListings: a full question rarely has every word in one node.
          to_tsquery('simple', replace(plainto_tsquery('english', $1)::text, '&', '|')) q
     WHERE n.search @@ q AND ($2::text IS NULL OR f.listing = $2)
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
): Promise<Array<NodeTitle & { body: string; data: Record<string, unknown>; quotes: Array<{ sessionHash: string; messageId: string; quote: string | null }> }>> {
  const rows = await sql.query(
    `SELECT n.id, n.type, n.title, n.body, n.data,
       COALESCE(json_agg(json_build_object('sessionHash', p.session_hash, 'messageId', p.message_id, 'quote', p.quote)
         ORDER BY p.session_hash, p.message_id) FILTER (WHERE p.node_id IS NOT NULL), '[]') AS quotes
     FROM nodes n
     JOIN features f ON f.owner = n.owner AND f.feature_id = n.feature_id
     LEFT JOIN provenance p ON p.owner = n.owner AND p.feature_id = n.feature_id AND p.node_id = n.id
     WHERE f.listing = $1 AND ($2::text[] IS NULL OR n.id = ANY($2))
     GROUP BY n.owner, n.feature_id, n.id
     ORDER BY n.created_at, n.id`,
    [listing, ids ?? null],
  );
  return rows.map((r) => ({
    id: String(r.id),
    type: String(r.type),
    title: String(r.title),
    body: String(r.body),
    data: r.data as Record<string, unknown>,
    quotes: (typeof r.quotes === "string" ? JSON.parse(r.quotes) : r.quotes) as Array<{ sessionHash: string; messageId: string; quote: string | null }>,
  }));
}

/** Tokens a creator has used today. Only counts are stored, never the text. */
export async function getModelUsage(sql: Sql, owner: string, day: string): Promise<{ inputTokens: number; outputTokens: number }> {
  const [row] = await sql.query("SELECT input_tokens, output_tokens FROM model_usage WHERE owner = $1 AND day = $2", [owner, day]);
  return { inputTokens: Number(row?.input_tokens ?? 0), outputTokens: Number(row?.output_tokens ?? 0) };
}

export type Tokens = { inputTokens: number; outputTokens: number };

/** The row that counts every creator together. Real owners are normalized ENS names, so they never equal it. */
export const ALL_CREATORS = "*";

// One statement: the row only grows while it stays within the cap, so parallel requests can't all pass.
async function reserveRow(sql: Sql, owner: string, day: string, tokens: Tokens, cap: Tokens): Promise<boolean> {
  const rows = await sql.query(
    `INSERT INTO model_usage (owner, day, input_tokens, output_tokens)
     SELECT $1, $2::date, $3::bigint, $4::bigint WHERE $3::bigint <= $5::bigint AND $4::bigint <= $6::bigint
     ON CONFLICT (owner, day) DO UPDATE SET
       input_tokens = model_usage.input_tokens + excluded.input_tokens,
       output_tokens = model_usage.output_tokens + excluded.output_tokens
     WHERE model_usage.input_tokens + excluded.input_tokens <= $5::bigint
       AND model_usage.output_tokens + excluded.output_tokens <= $6::bigint
     RETURNING 1`,
    [owner, day, tokens.inputTokens, tokens.outputTokens, cap.inputTokens, cap.outputTokens],
  );
  return rows.length > 0;
}

/** Adds tokens to these owners' rows for the day; negative counts give a reservation back. */
export async function adjustModelUsage(sql: Sql, owners: string[], day: string, delta: Tokens): Promise<void> {
  await sql.query(
    `UPDATE model_usage SET input_tokens = input_tokens + $3::bigint, output_tokens = output_tokens + $4::bigint
     WHERE owner = ANY($1::text[]) AND day = $2::date`,
    [owners, day, delta.inputTokens, delta.outputTokens],
  );
}

/**
 * Reserves a call's tokens against the creator's daily cap and the all-creators cap, before the call is made.
 * Returns which cap would be passed, or "ok".
 */
export async function reserveModelTokens(
  sql: Sql,
  owner: string,
  day: string,
  tokens: Tokens,
  caps: { owner: Tokens; all: Tokens },
): Promise<"ok" | "owner" | "all"> {
  if (!(await reserveRow(sql, owner, day, tokens, caps.owner))) return "owner";
  if (!(await reserveRow(sql, ALL_CREATORS, day, tokens, caps.all))) {
    await adjustModelUsage(sql, [owner], day, { inputTokens: -tokens.inputTokens, outputTokens: -tokens.outputTokens });
    return "all";
  }
  return "ok";
}
