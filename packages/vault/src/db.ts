import fs from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLInputValue, type SQLOutputValue } from "node:sqlite";
import { deterministicNodeId, normalizeTitle } from "./graph.ts";
export { deterministicNodeId, normalizeTitle } from "./graph.ts";
import type {
  EdgeType,
  GraphEdge,
  GraphNode,
  GraphSearchHit,
  NodeStatus,
  NodeType,
  ProvenanceRow,
} from "./types.ts";

export const DEFAULT_GRAPH_DB_REL = path.join("data", "graph.sqlite");
export const GRAPH_SCHEMA_VERSION = 3;

export type UpsertNodeInput = {
  id: string;
  type: NodeType;
  title: string;
  body?: string;
  status?: NodeStatus;
  synthetic?: boolean;
  data?: Record<string, unknown>;
  createdAt?: string;
  /** The listing a new node goes to. An existing node keeps its listing: only moveNodes() moves it. */
  listing?: string | null;
};

export type ListNodesFilter = {
  type?: NodeType;
  status?: NodeStatus;
  synthetic?: boolean;
};

export type ListEdgesFilter = {
  src?: string;
  dst?: string;
  type?: EdgeType;
};

export type SearchNodesOptions = {
  status?: NodeStatus;
  type?: NodeType;
  /** Only nodes of this listing (by label), with its chats. */
  listing?: string;
  limit?: number;
};

const VALID_NODE_TYPES = new Set<NodeType>([
  "listing",
  "chat",
  "decision",
  "dead_end",
  "fix",
  "problem",
  "file",
  "library",
  "commit",
]);

const VALID_NODE_STATUSES = new Set<NodeStatus>(["proposed", "approved", "rejected"]);

const nodesTable = (name: string) => `CREATE TABLE IF NOT EXISTS ${name} (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('listing','chat','decision','dead_end','fix','problem','file','library','commit')),
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','approved','rejected')),
  synthetic INTEGER NOT NULL DEFAULT 0,
  data TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  -- The label of the one listing the node belongs to (a listing's top node holds its own). Null for chats: a chat
  -- belongs to every listing that holds its nodes.
  listing TEXT
);`;

const edgesTable = (name: string) => `CREATE TABLE IF NOT EXISTS ${name} (
  src TEXT NOT NULL REFERENCES nodes(id),
  dst TEXT NOT NULL REFERENCES nodes(id),
  type TEXT NOT NULL CHECK (type IN ('BUILT_IN','CONTINUES','DECIDED_FOR','FAILED_IN','SOLVES','TOUCHES','DEPENDS_ON','SHIPPED_AS')),
  PRIMARY KEY (src, dst, type)
);`;

// v1 to v2 (BMC-49): node type session becomes chat, provenance.session_hash becomes chat_hash, and the fork
// leftovers (node type pack, edge DERIVED_FROM) go. Its rebuilt nodes table is already v3's (below). SQLite changes a CHECK only by rebuilding the table, and the
// rebuild keeps each node's rowid, which the full-text index points at.
const MIGRATE_V1_TO_V2 = `
${nodesTable("nodes_v2")}
INSERT INTO nodes_v2 (rowid, id, type, title, body, status, synthetic, data, created_at)
  SELECT rowid, id, CASE type WHEN 'session' THEN 'chat' WHEN 'feature' THEN 'listing' ELSE type END, title, body, status, synthetic, data, created_at
  FROM nodes WHERE type <> 'pack';
DELETE FROM edges WHERE type = 'DERIVED_FROM' OR src NOT IN (SELECT id FROM nodes_v2) OR dst NOT IN (SELECT id FROM nodes_v2);
DELETE FROM provenance WHERE node_id NOT IN (SELECT id FROM nodes_v2);
DROP TABLE nodes;
ALTER TABLE nodes_v2 RENAME TO nodes;
${edgesTable("edges_v2")}
INSERT INTO edges_v2 (src, dst, type) SELECT src, dst, type FROM edges;
DROP TABLE edges;
ALTER TABLE edges_v2 RENAME TO edges;
DROP INDEX IF EXISTS idx_provenance_session_hash;
ALTER TABLE provenance RENAME COLUMN session_hash TO chat_hash;
`;

// v2 to v3 (BMC-79): the top node's type feature becomes listing, and each node belongs to one listing, kept in
// nodes.listing (filled in by assignListings). Rebuilt like v1 to v2, keeping each rowid for the full-text index.
const MIGRATE_V2_TO_V3 = `
${nodesTable("nodes_v3")}
INSERT INTO nodes_v3 (rowid, id, type, title, body, status, synthetic, data, created_at)
  SELECT rowid, id, CASE type WHEN 'feature' THEN 'listing' ELSE type END, title, body, status, synthetic, data, created_at
  FROM nodes;
DROP TABLE nodes;
ALTER TABLE nodes_v3 RENAME TO nodes;
`;

const SCHEMA_SQL = `
${nodesTable("nodes")}
CREATE INDEX IF NOT EXISTS idx_nodes_type_status ON nodes(type, status);
CREATE INDEX IF NOT EXISTS idx_nodes_listing ON nodes(listing);

${edgesTable("edges")}
CREATE INDEX IF NOT EXISTS idx_edges_dst_type ON edges(dst, type);

CREATE TABLE IF NOT EXISTS provenance (
  node_id TEXT NOT NULL REFERENCES nodes(id),
  chat_hash TEXT NOT NULL,
  message_id TEXT NOT NULL,
  quote TEXT,
  PRIMARY KEY (node_id, message_id)
);
CREATE INDEX IF NOT EXISTS idx_provenance_chat_hash ON provenance(chat_hash);

-- Messages already imported, by message uuid, so an import resumes after a stop and a re-import reads only new
-- messages. Keyed by the uuid alone: a resumed chat repeats earlier messages under a new chat id (BMC-79).
CREATE TABLE IF NOT EXISTS imported_messages (
  message_id TEXT PRIMARY KEY,
  chat_hash TEXT NOT NULL
);

CREATE VIRTUAL TABLE IF NOT EXISTS nodes_fts USING fts5(title, body, content='nodes');

CREATE TRIGGER IF NOT EXISTS nodes_fts_insert AFTER INSERT ON nodes BEGIN
  INSERT INTO nodes_fts(rowid, title, body) VALUES (new.rowid, new.title, new.body);
END;

CREATE TRIGGER IF NOT EXISTS nodes_fts_delete AFTER DELETE ON nodes BEGIN
  INSERT INTO nodes_fts(nodes_fts, rowid, title, body) VALUES ('delete', old.rowid, old.title, old.body);
END;

CREATE TRIGGER IF NOT EXISTS nodes_fts_update AFTER UPDATE OF title, body ON nodes BEGIN
  INSERT INTO nodes_fts(nodes_fts, rowid, title, body) VALUES ('delete', old.rowid, old.title, old.body);
  INSERT INTO nodes_fts(rowid, title, body) VALUES (new.rowid, new.title, new.body);
END;
`;

function asString(value: SQLOutputValue | undefined, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asNullableString(value: SQLOutputValue | undefined): string | null {
  return typeof value === "string" ? value : null;
}

function asNumber(value: SQLOutputValue | undefined, fallback = 0): number {
  if (typeof value === "number") return value;
  if (typeof value === "bigint") return Number(value);
  return fallback;
}

function parseJsonObject(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Keep empty metadata if stored JSON was malformed
  }
  return {};
}

function parseNodeRow(row: Record<string, SQLOutputValue>): GraphNode {
  const rawType = asString(row.type) as NodeType;
  const rawStatus = asString(row.status, "proposed") as NodeStatus;
  return {
    id: asString(row.id),
    type: VALID_NODE_TYPES.has(rawType) ? rawType : "decision",
    title: asString(row.title),
    body: asString(row.body),
    status: VALID_NODE_STATUSES.has(rawStatus) ? rawStatus : "proposed",
    synthetic: asNumber(row.synthetic) === 1,
    data: parseJsonObject(asString(row.data, "{}")),
    createdAt: asString(row.created_at),
  };
}

function parseProvenanceRow(row: Record<string, SQLOutputValue>): ProvenanceRow {
  return {
    nodeId: asString(row.node_id),
    chatHash: asString(row.chat_hash),
    messageId: asString(row.message_id),
    quote: asNullableString(row.quote),
  };
}

export function resolveGraphDbPath(dbPath?: string, repoRoot: string = process.cwd()): string {
  if (dbPath === ":memory:") {
    return ":memory:";
  }
  if (dbPath && dbPath.trim().length > 0) {
    return path.resolve(repoRoot, dbPath);
  }
  return path.resolve(repoRoot, DEFAULT_GRAPH_DB_REL);
}

export function migrateGraphDb(db: DatabaseSync): void {
  const row = db.prepare("PRAGMA user_version").get();
  const currentVersion = asNumber(row?.user_version, 0);
  if (currentVersion >= GRAPH_SCHEMA_VERSION) {
    return;
  }

  // Dropping a table that others reference trips foreign keys, and SQLite switches them only outside a transaction.
  db.exec("PRAGMA foreign_keys = OFF;");
  try {
    withTransaction(db, () => {
      if (currentVersion === 1) {
        db.exec(MIGRATE_V1_TO_V2); // its rebuilt nodes table is already v3's
      } else if (currentVersion === 2) {
        db.exec(MIGRATE_V2_TO_V3);
      }
      db.exec(SCHEMA_SQL); // creates a new file, and puts back the indexes and triggers a rebuild dropped
      if (currentVersion === 1 || currentVersion === 2) {
        assignListings(db);
        rebuildFtsIndex(db);
      }
      db.exec(`PRAGMA user_version = ${GRAPH_SCHEMA_VERSION};`);
    });
  } finally {
    db.exec("PRAGMA foreign_keys = ON;");
  }
}

export function openGraphDb(dbPath?: string, repoRoot: string = process.cwd()): DatabaseSync {
  const resolved = resolveGraphDbPath(dbPath, repoRoot);
  if (resolved !== ":memory:") {
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
  }

  const db = new DatabaseSync(resolved, {
    enableForeignKeyConstraints: true,
    timeout: 5000,
  });
  if (resolved !== ":memory:") {
    db.exec("PRAGMA journal_mode = WAL;");
  }
  migrateGraphDb(db);
  return db;
}

export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE;");
  try {
    const result = fn();
    db.exec("COMMIT;");
    return result;
  } catch (err) {
    try {
      db.exec("ROLLBACK;");
    } catch {
      // Ignore rollback error if transaction already closed
    }
    throw err;
  }
}

function mergeBodies(existing: string, incoming: string): string {
  const cleanExisting = existing.trim();
  const cleanIncoming = incoming.trim();
  if (!cleanIncoming) return cleanExisting;
  if (!cleanExisting) return cleanIncoming;
  if (cleanExisting.includes(cleanIncoming)) return cleanExisting;
  if (cleanIncoming.includes(cleanExisting)) return cleanIncoming;

  const lines = new Set<string>();
  for (const part of cleanExisting.split(/\n{2,}/)) {
    const trimmed = part.trim();
    if (trimmed) lines.add(trimmed);
  }
  for (const part of cleanIncoming.split(/\n{2,}/)) {
    const trimmed = part.trim();
    if (trimmed) lines.add(trimmed);
  }
  return Array.from(lines).join("\n\n");
}

function mergeDataRecords(
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>,
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...existing };
  for (const [key, value] of Object.entries(incoming)) {
    if (value === undefined) continue;
    const prev = merged[key];
    if (Array.isArray(prev) && Array.isArray(value)) {
      const seen = new Set<string>();
      const combined: unknown[] = [];
      for (const item of [...prev, ...value]) {
        const keyStr = typeof item === "string" ? `s:${item}` : JSON.stringify(item);
        if (!seen.has(keyStr)) {
          seen.add(keyStr);
          combined.push(item);
        }
      }
      merged[key] = combined;
    } else if (typeof value === "string" && value.length === 0 && typeof prev === "string") {
      continue;
    } else {
      merged[key] = value;
    }
  }
  return merged;
}

export function getNodeById(db: DatabaseSync, id: string): GraphNode | undefined {
  const row = db
    .prepare(
      "SELECT id, type, title, body, status, synthetic, data, created_at FROM nodes WHERE id = ?",
    )
    .get(id);
  return row ? parseNodeRow(row) : undefined;
}

export function upsertNode(db: DatabaseSync, input: UpsertNodeInput): GraphNode {
  const existing = getNodeById(db, input.id);

  if (!existing) {
    const status = input.status ?? "proposed";
    const body = (input.body ?? "").trim();
    const synthetic = Boolean(input.synthetic);
    const data = input.data ?? {};
    const createdAt = input.createdAt ?? new Date().toISOString();

    db.prepare(
      `INSERT INTO nodes (id, type, title, body, status, synthetic, data, created_at, listing)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      input.id,
      input.type,
      input.title.trim(),
      body,
      status,
      synthetic ? 1 : 0,
      JSON.stringify(data),
      createdAt,
      input.listing ?? null,
    );

    return {
      id: input.id,
      type: input.type,
      title: input.title.trim(),
      body,
      status,
      synthetic,
      data,
      createdAt,
    };
  }

  // Once the seller approves or rejects a node, import never changes it: the machine proposes, the
  // seller decides. Status changes only through setNodeStatus().
  if (existing.status !== "proposed") {
    return existing;
  }

  const nextBody = mergeBodies(existing.body, input.body ?? "");
  const nextSynthetic = existing.synthetic || Boolean(input.synthetic);
  const nextData = mergeDataRecords(existing.data, input.data ?? {});
  const nextTitle = existing.title.length > 0 ? existing.title : input.title.trim();

  db.prepare(
    `UPDATE nodes
     SET title = ?, body = ?, synthetic = ?, data = ?
     WHERE id = ?`,
  ).run(
    nextTitle,
    nextBody,
    nextSynthetic ? 1 : 0,
    JSON.stringify(nextData),
    existing.id,
  );

  return {
    ...existing,
    title: nextTitle,
    body: nextBody,
    synthetic: nextSynthetic,
    data: nextData,
  };
}

export function updateNodeTitleAndBody(
  db: DatabaseSync,
  nodeId: string,
  title: string,
  body: string,
): boolean {
  const result = db
    .prepare("UPDATE nodes SET title = ?, body = ? WHERE id = ?")
    .run(title.trim(), body.trim(), nodeId);
  return Number(result.changes) > 0;
}

export function deleteNode(db: DatabaseSync, nodeId: string): boolean {
  return withTransaction(db, () => {
    db.prepare("DELETE FROM provenance WHERE node_id = ?").run(nodeId);
    db.prepare("DELETE FROM edges WHERE src = ? OR dst = ?").run(nodeId, nodeId);
    const result = db.prepare("DELETE FROM nodes WHERE id = ?").run(nodeId);
    return Number(result.changes) > 0;
  });
}

export function setNodeStatus(db: DatabaseSync, nodeId: string, status: NodeStatus): boolean {
  const result = db.prepare("UPDATE nodes SET status = ? WHERE id = ?").run(status, nodeId);
  return Number(result.changes) > 0;
}

export function upsertEdge(db: DatabaseSync, edge: GraphEdge): void {
  db.prepare("INSERT OR IGNORE INTO edges (src, dst, type) VALUES (?, ?, ?)").run(
    edge.src,
    edge.dst,
    edge.type,
  );
}

export function upsertProvenance(db: DatabaseSync, row: ProvenanceRow): void {
  // toWellFormed: a cut that splits an emoji in two leaves half a character, which Postgres JSON rejects.
  const quote = row.quote ? row.quote.trim().slice(0, 240).toWellFormed() : null;
  db.prepare(
    `INSERT INTO provenance (node_id, chat_hash, message_id, quote)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(node_id, message_id) DO UPDATE SET
       quote = COALESCE(NULLIF(excluded.quote, ''), provenance.quote)`,
  ).run(row.nodeId, row.chatHash, row.messageId, quote);
}

/** Which of these message ids an earlier import already read. */
export function importedMessageIds(db: DatabaseSync, messageIds: string[]): Set<string> {
  const done = new Set<string>();
  const query = db.prepare("SELECT 1 FROM imported_messages WHERE message_id = ?");
  for (const id of messageIds) if (query.get(id)) done.add(id);
  return done;
}

export function markMessagesImported(db: DatabaseSync, chatHash: string, messageIds: string[]): void {
  const insert = db.prepare("INSERT OR IGNORE INTO imported_messages (message_id, chat_hash) VALUES (?, ?)");
  for (const id of messageIds) insert.run(id, chatHash);
}

export function listNodes(db: DatabaseSync, filter: ListNodesFilter = {}): GraphNode[] {
  const conditions: string[] = [];
  const params: SQLInputValue[] = [];
  if (filter.type) {
    conditions.push("type = ?");
    params.push(filter.type);
  }
  if (filter.status) {
    conditions.push("status = ?");
    params.push(filter.status);
  }
  if (filter.synthetic !== undefined) {
    conditions.push("synthetic = ?");
    params.push(filter.synthetic ? 1 : 0);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const rows = db
    .prepare(
      `SELECT id, type, title, body, status, synthetic, data, created_at
       FROM nodes ${where}
       ORDER BY created_at DESC, id ASC`,
    )
    .all(...params);
  return rows.map(parseNodeRow);
}

export function listEdges(db: DatabaseSync, filter: ListEdgesFilter = {}): GraphEdge[] {
  const conditions: string[] = [];
  const params: SQLInputValue[] = [];
  if (filter.src) {
    conditions.push("src = ?");
    params.push(filter.src);
  }
  if (filter.dst) {
    conditions.push("dst = ?");
    params.push(filter.dst);
  }
  if (filter.type) {
    conditions.push("type = ?");
    params.push(filter.type);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const rows = db
    .prepare(`SELECT src, dst, type FROM edges ${where} ORDER BY src ASC, dst ASC, type ASC`)
    .all(...params);
  return rows.map((r) => ({
    src: asString(r.src),
    dst: asString(r.dst),
    type: asString(r.type) as EdgeType,
  }));
}

export function getProvenanceForNode(db: DatabaseSync, nodeId: string): ProvenanceRow[] {
  const rows = db
    .prepare(
      `SELECT node_id, chat_hash, message_id, quote
       FROM provenance
       WHERE node_id = ?
       ORDER BY chat_hash ASC, message_id ASC`,
    )
    .all(nodeId);
  return rows.map(parseProvenanceRow);
}

export function getProvenanceByNodeIds(
  db: DatabaseSync,
  nodeIds: string[],
): Map<string, ProvenanceRow[]> {
  const map = new Map<string, ProvenanceRow[]>();
  if (nodeIds.length === 0) return map;

  const placeholders = nodeIds.map(() => "?").join(", ");
  const rows = db
    .prepare(
      `SELECT node_id, chat_hash, message_id, quote
       FROM provenance
       WHERE node_id IN (${placeholders})
       ORDER BY chat_hash ASC, message_id ASC`,
    )
    .all(...nodeIds);

  for (const row of rows) {
    const parsed = parseProvenanceRow(row);
    const list = map.get(parsed.nodeId) ?? [];
    list.push(parsed);
    map.set(parsed.nodeId, list);
  }
  return map;
}

export function sanitizeFtsQuery(rawQuery: string): string {
  const tokens = rawQuery.match(/[A-Za-z0-9_.-]{2,}/g) ?? [];
  const unique = new Set<string>();
  for (const token of tokens) {
    const cleaned = token.replace(/^[-.]+|[-.]+$/g, "");
    if (cleaned.length >= 2) {
      unique.add(`"${cleaned.replace(/"/g, '""')}"`);
    }
  }
  return Array.from(unique).join(" OR ");
}

export function rebuildFtsIndex(db: DatabaseSync): void {
  db.exec("INSERT INTO nodes_fts(nodes_fts) VALUES('rebuild');");
}

function legacyScopeIds(db: DatabaseSync, label: string): Set<string> {
  const scoped = new Set<string>([label]);
  const chatNodeIds = new Set<string>();

  const chatEdges = db
    .prepare(
      `SELECT src, dst, type FROM edges
       WHERE src = ? OR dst = ?`,
    )
    .all(label, label);

  for (const edge of chatEdges) {
    const src = asString(edge.src);
    const dst = asString(edge.dst);
    scoped.add(src);
    scoped.add(dst);
    if (asString(edge.type) === "BUILT_IN") {
      chatNodeIds.add(src);
      chatNodeIds.add(dst);
    }
  }

  for (const chatNodeId of chatNodeIds) {
    const connected = db
      .prepare("SELECT src, dst FROM edges WHERE src = ? OR dst = ?")
      .all(chatNodeId, chatNodeId);
    for (const edge of connected) {
      scoped.add(asString(edge.src));
      scoped.add(asString(edge.dst));
    }
  }

  return scoped;
}

export function searchNodes(
  db: DatabaseSync,
  query: string,
  options: SearchNodesOptions = {},
): GraphSearchHit[] {
  const ftsQuery = sanitizeFtsQuery(query);
  if (!ftsQuery) {
    return [];
  }

  const limit = Math.max(1, Math.min(options.limit ?? 20, 100));
  const conditions = ["nodes_fts MATCH ?"];
  const params: SQLInputValue[] = [ftsQuery];

  if (options.status) {
    conditions.push("n.status = ?");
    params.push(options.status);
  }
  if (options.type) {
    conditions.push("n.type = ?");
    params.push(options.type);
  }

  const scope = options.listing ? new Set(listingScopeIds(db, options.listing)) : null;

  const sqlLimit = scope ? Math.max(limit * 5, 50) : limit;
  params.push(sqlLimit);

  const rows = db
    .prepare(
      `SELECT n.id, n.type, n.title, n.body, n.status, n.synthetic, n.data, n.created_at,
              bm25(nodes_fts) AS rank
       FROM nodes_fts
       JOIN nodes n ON n.rowid = nodes_fts.rowid
       WHERE ${conditions.join(" AND ")}
       ORDER BY rank ASC, n.created_at DESC
       LIMIT ?`,
    )
    .all(...params);

  const matched = rows
    .filter((row) => !scope || scope.has(asString(row.id)))
    .slice(0, limit);

  const provMap = getProvenanceByNodeIds(
    db,
    matched.map((r) => asString(r.id)),
  );

  return matched.map((row) => {
    const node = parseNodeRow(row);
    return {
      ...node,
      rank: asNumber(row.rank, 0),
      provenance: provMap.get(node.id) ?? [],
    };
  });
}

/**
 * The ids in a listing's graph: its nodes (nodes.listing, the top node included) and the chats they quote, which a
 * listing shares with every other listing that holds nodes from the same chat.
 */
function listingScopeIds(db: DatabaseSync, label: string, status: NodeStatus | null = null): string[] {
  return db
    .prepare(
      `WITH members AS (SELECT id FROM nodes WHERE listing = $label AND ($status IS NULL OR status = $status))
       SELECT id FROM members
       UNION
       SELECT n.id FROM provenance p JOIN nodes n ON n.id = p.node_id
       WHERE n.type = 'chat' AND ($status IS NULL OR n.status = $status)
         AND p.chat_hash IN (SELECT chat_hash FROM provenance WHERE node_id IN (SELECT id FROM members))`,
    )
    .all({ label, status })
    .map((row) => asString(row.id));
}

export function getListingSubgraph(
  db: DatabaseSync,
  label: string,
  options: { status?: NodeStatus } = {},
): { nodes: GraphNode[]; edges: GraphEdge[]; provenance: ProvenanceRow[] } {
  const ids = listingScopeIds(db, label, options.status ?? null);
  if (ids.length === 0) {
    return { nodes: [], edges: [], provenance: [] };
  }
  const placeholders = ids.map(() => "?").join(", ");
  const nodes = db
    .prepare(
      `SELECT id, type, title, body, status, synthetic, data, created_at
       FROM nodes
       WHERE id IN (${placeholders})
       ORDER BY created_at ASC, id ASC`,
    )
    .all(...ids)
    .map(parseNodeRow);
  const edges = db
    .prepare(
      `SELECT src, dst, type FROM edges
       WHERE src IN (${placeholders}) AND dst IN (${placeholders})
       ORDER BY src ASC, dst ASC, type ASC`,
    )
    .all(...ids, ...ids)
    .map((r) => ({
      src: asString(r.src),
      dst: asString(r.dst),
      type: asString(r.type) as EdgeType,
    }));
  const provenance = db
    .prepare(
      `SELECT node_id, chat_hash, message_id, quote
       FROM provenance
       WHERE node_id IN (${placeholders})
       ORDER BY chat_hash ASC, message_id ASC`,
    )
    .all(...ids)
    .map(parseProvenanceRow);
  return { nodes, edges, provenance };
}

/** @deprecated Use getListingSubgraph; kept until the BMC-63, BMC-64 and BMC-65 branches merge main. */
export const getFeatureSubgraph = getListingSubgraph;

/** The listing a node is in (a top node's is its own label), or null for chats and unassigned nodes. */
export function getNodeListing(db: DatabaseSync, nodeId: string): string | null {
  return asNullableString(db.prepare("SELECT listing FROM nodes WHERE id = ?").get(nodeId)?.listing);
}

/**
 * Moves nodes to another listing: the decisions made for the old listing are made for the new one, and the chats
 * the nodes quote become chats of the new listing too. Status and quotes stay.
 */
export function moveNodesToListing(db: DatabaseSync, nodeIds: string[], label: string): void {
  withTransaction(db, () => {
    for (const id of nodeIds) {
      const from = getNodeListing(db, id);
      db.prepare("UPDATE nodes SET listing = ? WHERE id = ?").run(label, id);
      const decided = from ? db.prepare("DELETE FROM edges WHERE src = ? AND dst = ? AND type = 'DECIDED_FOR'").run(id, from) : null;
      if (decided && Number(decided.changes) > 0) upsertEdge(db, { src: id, dst: label, type: "DECIDED_FOR" });
      const chats = db
        .prepare(
          `SELECT DISTINCT n.id FROM provenance p JOIN nodes n ON n.id = p.node_id
           WHERE n.type = 'chat' AND p.chat_hash IN (SELECT chat_hash FROM provenance WHERE node_id = ?)`,
        )
        .all(id);
      for (const chat of chats) upsertEdge(db, { src: asString(chat.id), dst: label, type: "BUILT_IN" });
    }
  });
}

// Up to v2 a node's listing wasn't stored: a listing's nodes were those linked to its top node or to the chats built
// in it. The first listing to reach a node keeps it, since each node now belongs to exactly one listing.
function assignListings(db: DatabaseSync): void {
  const assign = db.prepare(
    "UPDATE nodes SET listing = $label WHERE id = $id AND listing IS NULL AND type <> 'chat' AND (type <> 'listing' OR id = $label)",
  );
  for (const row of db.prepare("SELECT id FROM nodes WHERE type = 'listing' ORDER BY created_at, id").all()) {
    const label = asString(row.id);
    for (const id of legacyScopeIds(db, label)) assign.run({ label, id });
  }
}
