import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  deleteNode,
  deterministicNodeId,
  getFeatureSubgraph,
  getNodeById,
  getProvenanceForNode,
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
    assert.equal(versionRow?.user_version, 1);

    assert.throws(() => {
      upsertEdge(db, { src: "missing-src", dst: "missing-dst", type: "TOUCHES" });
    }, /FOREIGN KEY/i);

    db.close();

    const reopened = openGraphDb(dbPath);
    const versionRow2 = reopened.prepare("PRAGMA user_version").get();
    assert.equal(versionRow2?.user_version, 1);
    reopened.close();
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

    // Once approved, ingest can't change it: the creator approved exactly this text.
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
    const featId = deterministicNodeId("feature", "Vault Redaction", "feat-redaction");
    const sessId = deterministicNodeId("session", "sesshash00000001", "sesshash00000001");
    const fixId = deterministicNodeId("fix", "Escape 4-backslash Windows paths", featId);
    const otherId = deterministicNodeId("fix", "Hedera Blocky402 settlement timeout", "feat-other");

    upsertNode(db, {
      id: featId,
      type: "feature",
      title: "Vault Redaction",
      status: "approved",
    });
    upsertNode(db, {
      id: sessId,
      type: "session",
      title: "Redact transcripts",
      status: "approved",
    });
    upsertNode(db, {
      id: fixId,
      type: "fix",
      title: "Escape 4-backslash Windows paths",
      body: "Handled JSON-escaped backslash paths cleanly",
      status: "approved",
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
      sessionHash: "sesshash00000001",
      messageId: "msg-42",
      quote: "Windows JSON backslash normalization",
    });

    assert.equal(getProvenanceForNode(db, fixId).length, 1);

    const hits = searchNodes(db, "Windows JSON-escaped paths?!", {
      status: "approved",
      featureId: featId,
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

    const subgraph = getFeatureSubgraph(db, featId, { status: "approved" });
    assert.equal(subgraph.nodes.length, 3);
    assert.equal(subgraph.edges.length, 2);
    assert.equal(subgraph.provenance.length, 1);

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
