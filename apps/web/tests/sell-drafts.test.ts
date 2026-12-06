import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS, isListingLabel, publishBody, type ListingDraft, type ReviewNode } from "../lib/sell-drafts.ts";

const node = (id: string, status: ReviewNode["status"], type: ReviewNode["type"] = "decision"): ReviewNode =>
  ({ id, type, title: id, body: "", status, synthetic: false, data: {}, createdAt: "2026-12-06T00:00:00.000Z" });

const draft: ListingDraft = {
  label: "fix",
  title: "Fix",
  createdAt: "",
  updatedAt: "",
  rootId: "fix",
  nodes: [node("fix", "approved", "listing"), node("ok", "approved"), node("no", "rejected"), node("maybe", "proposed")],
  edges: [{ src: "fix", dst: "ok", type: "BUILT_IN" }, { src: "ok", dst: "no", type: "BUILT_IN" }],
  provenance: [
    { nodeId: "ok", chatHash: "c1", messageId: "m1", quote: "kept" },
    { nodeId: "no", chatHash: "c1", messageId: "m2", quote: "private" },
  ],
  settings: DEFAULT_SETTINGS,
};

test("publishBody sends only approved nodes, their links and their quotes", () => {
  const body = publishBody(draft, "kunal.buymychat.eth", "fix.kunal.buymychat.eth", "kunal.buymychat.eth");
  assert.deepEqual(body.nodes.map((n) => n.id), ["fix", "ok"]);
  assert.deepEqual(body.edges, [{ src: "fix", dst: "ok", type: "BUILT_IN" }]);
  assert.deepEqual(body.provenance, [{ nodeId: "ok", chatHash: "c1", messageId: "m1", quote: "kept" }]);
  assert.equal(JSON.stringify(body).includes("private"), false);
  assert.equal("status" in body.nodes[0]!, false);
  assert.deepEqual([body.seller, body.label], ["kunal.buymychat.eth", "fix"]);
});

test("isListingLabel takes ENS labels only", () => {
  assert.equal(isListingLabel("x402-payments"), true);
  for (const bad of ["", "-x", "x-", "Upper", "a.b", "a b"]) assert.equal(isListingLabel(bad), false, bad);
});
