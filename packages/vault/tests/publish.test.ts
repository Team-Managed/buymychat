import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openGraphDb, upsertEdge, upsertNode, upsertProvenance } from "../src/db.ts";
import { buildPublishBody, datasetListingName, defaultProjectName } from "../src/publish.ts";
import type { NodeStatus, NodeType } from "../src/types.ts";

test("the publish body holds approved nodes, edges between them and their quotes, and no other field", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vault-publish-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const db = openGraphDb(path.join(dir, "graph.sqlite"), dir);
  t.after(() => db.close());

  const node = (id: string, type: NodeType, status: NodeStatus, body = `${id} body`) =>
    upsertNode(db, { id, type, title: `${id} title`, body, status, synthetic: false, data: { k: id }, createdAt: "2026-12-05T10:00:00Z" });
  node("feat", "feature", "approved");
  node("sess", "session", "approved");
  node("dec", "decision", "approved");
  node("prop", "decision", "proposed", "PROPOSED BODY");
  node("rej", "dead_end", "rejected", "REJECTED BODY");
  upsertEdge(db, { src: "sess", dst: "feat", type: "BUILT_IN" });
  upsertEdge(db, { src: "dec", dst: "feat", type: "DECIDED_FOR" });
  upsertEdge(db, { src: "prop", dst: "feat", type: "DECIDED_FOR" });
  upsertEdge(db, { src: "rej", dst: "sess", type: "FAILED_IN" });
  upsertProvenance(db, { nodeId: "dec", sessionHash: "843d6add9a1164e1", messageId: "m1", quote: "q".repeat(500) });
  upsertProvenance(db, { nodeId: "prop", sessionHash: "843d6add9a1164e1", messageId: "m2", quote: "PROPOSED QUOTE" });

  const body = buildPublishBody(db, "feat", { owner: "kunal.buymychat.eth", listing: "x402.kunal.buymychat.eth", project: "buymychat.kunal.buymychat.eth" });

  assert.deepEqual(body.nodes.map((n) => n.id).sort(), ["dec", "feat", "sess"]);
  assert.deepEqual(body.edges.map((e) => `${e.src}>${e.dst}`).sort(), ["dec>feat", "sess>feat"]);
  assert.deepEqual(body.provenance.map((p) => p.nodeId), ["dec"]);
  assert.ok(body.provenance[0]!.quote!.length <= 240);
  const json = JSON.stringify(body);
  for (const leaked of ["PROPOSED", "REJECTED", "status", "approved"]) {
    assert.equal(json.includes(leaked), false, leaked);
  }
  assert.deepEqual(Object.keys(body.nodes[0]!).sort(), ["body", "createdAt", "data", "id", "title", "type"]);
  assert.deepEqual(Object.keys(body).sort(), ["edges", "featureId", "listing", "nodes", "owner", "project", "provenance", "synthetic"]);

  assert.throws(() => buildPublishBody(db, "feat", { owner: "kunal.buymychat.eth", listing: "x402.tyra.buymychat.eth", project: "buymychat.kunal.buymychat.eth" }), /subname/);
  assert.throws(() => buildPublishBody(db, "feat", { owner: "kunal.buymychat.eth", listing: "x402.kunal.buymychat.eth", project: "My App" }), /normalized ENS name/);
  assert.throws(() => buildPublishBody(db, "nothing-approved", { owner: "kunal.buymychat.eth", listing: "a.kunal.buymychat.eth", project: "buymychat.kunal.buymychat.eth" }), /no approved nodes/);
});

test("project and dataset names are ENS names under the creator, whatever the package is called", () => {
  assert.equal(defaultProjectName("buymychat", "kunal.buymychat.eth"), "buymychat.kunal.buymychat.eth");
  assert.equal(defaultProjectName("@Acme/Web App", "alice.eth"), "acme-web-app.alice.eth");
  assert.equal(datasetListingName("buymychat.kunal.buymychat.eth", "kunal.buymychat.eth"), "buymychat-data.kunal.buymychat.eth");
  // A team member's dataset for someone else's project still sits under their own name.
  assert.equal(datasetListingName("buymychat.kunal.buymychat.eth", "tyra.buymychat.eth"), "buymychat-data.tyra.buymychat.eth");
});
