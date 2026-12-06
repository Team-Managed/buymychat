import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  deleteNode,
  deterministicNodeId,
  getListingSubgraph,
  getNodeById,
  getProvenanceForNode,
  GRAPH_SCHEMA_VERSION,
  listEdges,
  listNodes,
  normalizeTitle,
  openGraphDb,
  sanitizeFtsQuery,
  searchNodes,
  setNodeStatus,
  updateNodeTitleAndBody,
  upsertEdge,
  upsertNode,
  upsertProvenance,
} from "../src/db.ts";

test("openGraphDb runs schema migration once and enforces foreign keys", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vault-db-"));
  const dbPath = path.join(tmpDir, "nested", "graph.sqlite");
  try {
    const db = openGraphDb(dbPath);
    const tables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type IN ('table','trigger') ORDER BY name ASC",
      )
      .all()
      .map((r) => String(r.name));

    assert.ok(tables.includes("nodes"));
    assert.ok(tables.includes("edges"));
    assert.ok(tables.includes("provenance"));
    assert.ok(tables.includes("nodes_fts"));
    assert.ok(tables.includes("nodes_fts_insert"));
    assert.ok(tables.includes("nodes_fts_update"));
    assert.ok(tables.includes("nodes_fts_delete"));

    const versionRow = db.prepare("PRAGMA user_version").get();
    assert.equal(versionRow?.user_version, GRAPH_SCHEMA_VERSION);

    assert.throws(() => {
      upsertEdge(db, { src: "missing-src", dst: "missing-dst", type: "TOUCHES" });
    }, /FOREIGN KEY/i);

    db.close();

    const reopened = openGraphDb(dbPath);
    const versionRow2 = reopened.prepare("PRAGMA user_version").get();
    assert.equal(versionRow2?.user_version, GRAPH_SCHEMA_VERSION);
    reopened.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// The schema main shipped before BMC-49 (user_version 1), so an existing draft can be opened again.
const V1_SCHEMA = `
CREATE TABLE nodes (id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('feature','session','decision','dead_end','fix','problem','file','library','commit','pack')),
  title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','approved','rejected')),
  synthetic INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL);
CREATE INDEX idx_nodes_type_status ON nodes(type, status);
CREATE TABLE edges (src TEXT NOT NULL REFERENCES nodes(id), dst TEXT NOT NULL REFERENCES nodes(id),
  type TEXT NOT NULL CHECK (type IN ('BUILT_IN','CONTINUES','DECIDED_FOR','FAILED_IN','SOLVES','TOUCHES','DEPENDS_ON','SHIPPED_AS','DERIVED_FROM')),
  PRIMARY KEY (src, dst, type));
CREATE INDEX idx_edges_dst_type ON edges(dst, type);
CREATE TABLE provenance (node_id TEXT NOT NULL REFERENCES nodes(id), session_hash TEXT NOT NULL, message_id TEXT NOT NULL,
  quote TEXT, PRIMARY KEY (node_id, message_id));
CREATE INDEX idx_provenance_session_hash ON provenance(session_hash);
CREATE VIRTUAL TABLE nodes_fts USING fts5(title, body, content='nodes');
CREATE TRIGGER nodes_fts_insert AFTER INSERT ON nodes BEGIN
  INSERT INTO nodes_fts(rowid, title, body) VALUES (new.rowid, new.title, new.body);
END;
INSERT INTO nodes (id, type, title, body, status, created_at) VALUES
  ('feat', 'feature', 'Payments', '', 'approved', '2026-12-05'),
  ('old-sess', 'session', 'Old chat', '', 'approved', '2026-12-05'),
  ('dec', 'decision', 'Use Blocky402 facilitator', 'Pays on Hedera', 'approved', '2026-12-05'),
  ('fork', 'pack', 'A fork', '', 'proposed', '2026-12-05');
INSERT INTO edges VALUES ('old-sess', 'feat', 'BUILT_IN'), ('dec', 'old-sess', 'DECIDED_FOR'), ('fork', 'feat', 'DERIVED_FROM');
INSERT INTO provenance VALUES ('dec', 'hash0000000000ab', 'm1', 'we picked blocky402'), ('fork', 'hash0000000000ab', 'm2', null),
  ('old-sess', 'hash0000000000ab', 'm0', 'Old chat');
PRAGMA user_version = 1;
`;

test("an old graph.sqlite migrates when opened: chat nodes and chat_hash, fork leftovers gone, every other row kept", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vault-db-v1-"));
  const dbPath = path.join(tmpDir, "graph.sqlite");
  try {
    const old = new DatabaseSync(dbPath);
    old.exec(V1_SCHEMA);
    old.close();

    const db = openGraphDb(dbPath);
    assert.equal(db.prepare("PRAGMA user_version").get()?.user_version, GRAPH_SCHEMA_VERSION);
    assert.deepEqual(listNodes(db).map((n) => `${n.id}:${n.type}`).sort(), ["dec:decision", "feat:listing", "old-sess:chat"]);
    assert.deepEqual(listEdges(db).map((e) => `${e.src}>${e.dst}:${e.type}`).sort(), ["dec>old-sess:DECIDED_FOR", "old-sess>feat:BUILT_IN"]);
    assert.deepEqual(getProvenanceForNode(db, "dec"), [{ nodeId: "dec", chatHash: "hash0000000000ab", messageId: "m1", quote: "we picked blocky402" }]);
    // Each node now belongs to one listing: the feature it was reached from before, through its chats.
    assert.deepEqual(getListingSubgraph(db, "feat").nodes.map((n) => n.id).sort(), ["dec", "feat", "old-sess"]);
    // The full-text index still finds old nodes, and new writes keep it and the foreign keys working.
    assert.deepEqual(searchNodes(db, "Blocky402").map((n) => n.id), ["dec"]);
    upsertNode(db, { id: "fix1", type: "fix", title: "Retry the facilitator", createdAt: "2026-12-06" });
    assert.deepEqual(searchNodes(db, "facilitator").map((n) => n.id).sort(), ["dec", "fix1"]);
    assert.throws(() => upsertEdge(db, { src: "fix1", dst: "missing", type: "SOLVES" }), /FOREIGN KEY/i);
    db.close();
    openGraphDb(dbPath).close(); // opening again changes nothing
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// The schema main shipped after BMC-49 (user_version 2): no listing column, and the top node's type is feature.
const V2_SCHEMA = V1_SCHEMA.replace("'feature','session'", "'feature','chat'").replace(",'pack'", "")
  .replace(",'DERIVED_FROM'", "").replace(/session_hash/g, "chat_hash")
  .replace("('old-sess', 'session'", "('old-sess', 'chat'").replace(",\n  ('fork', 'pack', 'A fork', '', 'proposed', '2026-12-05')", "")
  .replace(", ('fork', 'feat', 'DERIVED_FROM')", "").replace(", ('fork', 'hash0000000000ab', 'm2', null)", "")
  .replace("PRAGMA user_version = 1;", "PRAGMA user_version = 2;");

test("a v2 graph.sqlite migrates when opened: the top node's type becomes listing, and each node gets its listing", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vault-db-v2-"));
  const dbPath = path.join(tmpDir, "graph.sqlite");
  try {
    const old = new DatabaseSync(dbPath);
    old.exec(V2_SCHEMA);
    assert.equal(old.prepare("SELECT count(*) AS n FROM nodes").get()?.n, 3);
    old.close();

    const db = openGraphDb(dbPath);
    assert.deepEqual(listNodes(db).map((n) => `${n.id}:${n.type}`).sort(), ["dec:decision", "feat:listing", "old-sess:chat"]);
    assert.deepEqual(getListingSubgraph(db, "feat").nodes.map((n) => n.id).sort(), ["dec", "feat", "old-sess"]);
    assert.deepEqual(searchNodes(db, "Blocky402").map((n) => n.id), ["dec"]);
    assert.throws(() => upsertNode(db, { id: "x", type: "feature" as never, title: "old type", createdAt: "2026-12-06" }), /CHECK/i);
    db.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("upsertNode uses deterministic IDs, merges evidence while proposed, and never changes approved nodes", () => {
  const db = openGraphDb(":memory:");
  try {
    const id1 = deterministicNodeId("decision", "  Use `node:sqlite` + FTS5  ", "feat-1");
    const id2 = deterministicNodeId("decision", "use node:sqlite + fts5", "feat-1");
    assert.equal(id1, id2);
    assert.equal(id1.length, 12);
    assert.equal(normalizeTitle(" `Hello   World` "), "hello world");

    const created = upsertNode(db, {
      id: id1,
      type: "decision",
      title: "Use node:sqlite + FTS5",
      body: "Chosen: node:sqlite built-in. Rejected: better-sqlite3 native build.",
      data: { messageIds: ["m1"] },
    });
    assert.equal(created.status, "proposed");

    // While proposed, new evidence merges in.
    const merged = upsertNode(db, {
      id: id1,
      type: "decision",
      title: "Use node:sqlite + FTS5",
      body: "Why: ships zero extra native bindings.",
      data: { messageIds: ["m1", "m2"] },
    });
    assert.match(merged.body, /Chosen: node:sqlite built-in/);
    assert.match(merged.body, /Why: ships zero extra native bindings/);
    assert.deepEqual(merged.data.messageIds, ["m1", "m2"]);

    // Once approved, import can't change it: the seller approved exactly this text.
    assert.equal(setNodeStatus(db, id1, "approved"), true);
    const afterApproval = upsertNode(db, {
      id: id1,
      type: "decision",
      title: "Use node:sqlite + FTS5",
      body: "Unreviewed: the client said Acme pays for it.",
      data: { messageIds: ["m3"] },
    });
    assert.equal(afterApproval.status, "approved");
    assert.equal(afterApproval.body, merged.body);
    assert.deepEqual(afterApproval.data.messageIds, ["m1", "m2"]);
    assert.deepEqual(getNodeById(db, id1), afterApproval);
  } finally {
    db.close();
  }
});

test("FTS5 index stays synced across insert, update, delete, status filter, and feature scoping", () => {
  const db = openGraphDb(":memory:");
  try {
    const featId = deterministicNodeId("listing", "Vault Redaction", "feat-redaction");
    const sessId = deterministicNodeId("chat", "sesshash00000001", "sesshash00000001");
    const fixId = deterministicNodeId("fix", "Escape 4-backslash Windows paths", featId);
    const otherId = deterministicNodeId("fix", "Hedera Blocky402 settlement timeout", "feat-other");

    upsertNode(db, {
      id: featId,
      type: "listing",
      title: "Vault Redaction",
      status: "approved",
      listing: featId,
    });
    upsertNode(db, {
      id: sessId,
      type: "chat",
      title: "Redact transcripts",
      status: "approved",
    });
    upsertNode(db, {
      id: fixId,
      type: "fix",
      title: "Escape 4-backslash Windows paths",
      body: "Handled JSON-escaped backslash paths cleanly",
      status: "approved",
      listing: featId,
    });
    upsertNode(db, {
      id: otherId,
      type: "fix",
      title: "Hedera Blocky402 settlement timeout",
      body: "Retry x402 settlement callback on testnet",
      status: "proposed",
    });

    upsertEdge(db, { src: sessId, dst: featId, type: "BUILT_IN" });
    upsertEdge(db, { src: fixId, dst: sessId, type: "SOLVES" });
    upsertProvenance(db, {
      nodeId: fixId,
      chatHash: "sesshash00000001",
      messageId: "msg-42",
      quote: "Windows JSON backslash normalization",
    });

    assert.equal(getProvenanceForNode(db, fixId).length, 1);
    // Import quotes a chat's first message on its chat node, which is how a listing finds the chats it holds.
    upsertProvenance(db, { nodeId: sessId, chatHash: "sesshash00000001", messageId: "msg-1", quote: "Redact transcripts" });

    const hits = searchNodes(db, "Windows JSON-escaped paths?!", {
      status: "approved",
      listing: featId,
    });
    assert.equal(hits.length, 1);
    assert.equal(hits[0]?.id, fixId);
    assert.equal(hits[0]?.provenance[0]?.messageId, "msg-42");

    // Proposed node in another feature must not show up when filtering approved
    assert.equal(searchNodes(db, "Hedera Blocky402", { status: "approved" }).length, 0);
    assert.equal(searchNodes(db, "Hedera Blocky402", { status: "proposed" }).length, 1);

    // Update should de-index removed word and index new word
    updateNodeTitleAndBody(
      db,
      fixId,
      "Normalize Windows POSIX paths",
      "Unified path rewriter in redact pipeline",
    );
    assert.equal(searchNodes(db, "backslash", { status: "approved" }).length, 0);
    assert.equal(searchNodes(db, "rewriter", { status: "approved" }).length, 1);

    const subgraph = getListingSubgraph(db, featId, { status: "approved" });
    assert.equal(subgraph.nodes.length, 3);
    assert.equal(subgraph.edges.length, 2);
    assert.equal(subgraph.provenance.length, 2);

    // Delete cleans nodes, edges, provenance, and FTS5 index
    assert.equal(deleteNode(db, fixId), true);
    assert.equal(searchNodes(db, "rewriter").length, 0);
    assert.equal(listEdges(db, { src: fixId }).length, 0);
    assert.equal(listNodes(db, { type: "fix" }).length, 1);
    assert.equal(sanitizeFtsQuery("??? ::: !!!"), "");
    assert.deepEqual(searchNodes(db, "??? ::: !!!"), []);

    upsertNode(db, {
      id: "n-operators",
      type: "library",
      title: "node:sqlite AND OR FTS5",
      body: "Literal SQL/FTS5 operator tokens like AND, OR, NOT, node:sqlite, claude-haiku-5-5",
      status: "approved",
    });
    const operatorHits = searchNodes(db, "AND OR node:sqlite claude-haiku-5-5", {
      status: "approved",
    });
    assert.equal(operatorHits.length, 1);
    assert.equal(operatorHits[0]?.id, "n-operators");
  } finally {
    db.close();
  }
});
