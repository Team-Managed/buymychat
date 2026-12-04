import test from "node:test";
import assert from "node:assert/strict";
import {
  deterministicNodeId,
  openGraphDb,
  upsertEdge,
  upsertNode,
  upsertProvenance,
} from "../src/db.ts";
import { exportFeaturePackJson } from "../src/pack.ts";

function seedFeatureGraph() {
  const db = openGraphDb(":memory:");
  const featId = deterministicNodeId("feature", "x402 Hedera Paywall", "feat-x402");
  const sessId = deterministicNodeId("session", "sess-x402-0001", "sess-x402-0001");
  const decisionId = deterministicNodeId("decision", "Use Blocky402 facilitator", featId);
  const deadEndId = deterministicNodeId("dead_end", "Raw EVM USDC transfer", featId);
  const fixId = deterministicNodeId("fix", "Associate HTS token before transfer", featId);
  const proposedId = deterministicNodeId("fix", "Unapproved draft note", featId);
  const rejectedId = deterministicNodeId("decision", "Rejected internal experiment", featId);
  const commitId = deterministicNodeId("commit", "abc1234", "abc1234");
  const otherFeatId = deterministicNodeId("feature", "Unrelated UI Work", "feat-other");
  const otherFixId = deterministicNodeId("fix", "Unrelated CSS tweak", otherFeatId);

  upsertNode(db, {
    id: featId,
    type: "feature",
    title: "x402 Hedera Paywall",
    body: "Paywall routes on Hedera testnet via Blocky402.",
    status: "approved",
    data: { listing: "x402-hedera.kunal.buymychat.eth" },
  });
  upsertNode(db, {
    id: sessId,
    type: "session",
    title: "Wire Blocky402 middleware",
    status: "approved",
  });
  upsertNode(db, {
    id: decisionId,
    type: "decision",
    title: "Use Blocky402 facilitator",
    body: "Chosen: Blocky402 facilitator.\nRejected: custom relayer.\nWhy: handles x402 verification on Hedera testnet.",
    status: "approved",
    data: {
      chosen: "Blocky402 facilitator",
      rejected: "custom relayer",
      why: "handles x402 verification on Hedera testnet",
    },
  });
  upsertNode(db, {
    id: deadEndId,
    type: "dead_end",
    title: "Raw EVM USDC transfer",
    body: "Tried: Direct ERC-20 call.\nWhy dropped: HTS token association is required first.",
    status: "approved",
    data: {
      approach: "Direct ERC-20 call",
      whyDropped: "HTS token association is required first",
    },
  });
  upsertNode(db, {
    id: fixId,
    type: "fix",
    title: "Associate HTS token before transfer",
    body: "Symptom: TOKEN_NOT_ASSOCIATED_TO_ACCOUNT.\nResolution: Run TokenAssociateTransaction on recipient account.",
    status: "approved",
    data: {
      symptom: "TOKEN_NOT_ASSOCIATED_TO_ACCOUNT",
      resolution: "Run TokenAssociateTransaction on recipient account",
    },
  });
  upsertNode(db, {
    id: proposedId,
    type: "fix",
    title: "Unapproved draft note",
    body: "Should never leak into exported pack.",
    status: "proposed",
  });
  upsertNode(db, {
    id: rejectedId,
    type: "decision",
    title: "Rejected internal experiment",
    body: "Should never leak into exported pack.",
    status: "rejected",
  });
  upsertNode(db, {
    id: commitId,
    type: "commit",
    title: "BMC-11: wire x402 paywall",
    status: "approved",
    data: { hash: "a".repeat(40) },
  });
  upsertNode(db, {
    id: otherFeatId,
    type: "feature",
    title: "Unrelated UI Work",
    status: "approved",
  });
  upsertNode(db, {
    id: otherFixId,
    type: "fix",
    title: "Unrelated CSS tweak",
    status: "approved",
  });

  upsertEdge(db, { src: sessId, dst: featId, type: "BUILT_IN" });
  upsertEdge(db, { src: decisionId, dst: featId, type: "DECIDED_FOR" });
  upsertEdge(db, { src: deadEndId, dst: sessId, type: "FAILED_IN" });
  upsertEdge(db, { src: fixId, dst: sessId, type: "SOLVES" });
  upsertEdge(db, { src: proposedId, dst: sessId, type: "SOLVES" });
  upsertEdge(db, { src: rejectedId, dst: featId, type: "DECIDED_FOR" });
  upsertEdge(db, { src: featId, dst: commitId, type: "SHIPPED_AS" });

  upsertProvenance(db, {
    nodeId: decisionId,
    sessionHash: "sess-x402-0001",
    messageId: "msg-1",
    quote: "Using Blocky402 facilitator avoids maintaining a custom relayer.",
  });
  upsertProvenance(db, {
    nodeId: decisionId,
    sessionHash: "sess-x402-0001",
    messageId: "msg-2",
    quote: "Using Blocky402 facilitator avoids maintaining a custom relayer.",
  });
  upsertProvenance(db, {
    nodeId: fixId,
    sessionHash: "sess-x402-0001",
    messageId: "msg-3",
    quote: "Fixed TOKEN_NOT_ASSOCIATED_TO_ACCOUNT by associating HTS USDC.",
  });
  upsertProvenance(db, {
    nodeId: proposedId,
    sessionHash: "sess-x402-0001",
    messageId: "msg-4",
    quote: "Proposed secret draft quote.",
  });

  return { db, featId, sessId, decisionId, deadEndId, fixId, proposedId, rejectedId, commitId, otherFixId };
}

test("exportFeaturePackJson exports approved subgraph, edges, deduplicated excerpts, listing, and parent", () => {
  const { db, featId, decisionId, deadEndId, fixId, proposedId, rejectedId, otherFixId } =
    seedFeatureGraph();
  try {
    const pack = exportFeaturePackJson(db, featId, {
      parent: "base-hedera.alice.buymychat.eth",
    });

    assert.equal(pack.listing, "x402-hedera.kunal.buymychat.eth");
    assert.equal(pack.parent, "base-hedera.alice.buymychat.eth");
    assert.equal(pack.feature.id, featId);

    const nodeIds = new Set(pack.nodes.map((n) => n.id));
    assert.ok(nodeIds.has(featId));
    assert.ok(nodeIds.has(decisionId));
    assert.ok(nodeIds.has(deadEndId));
    assert.ok(nodeIds.has(fixId));
    assert.equal(nodeIds.has(proposedId), false);
    assert.equal(nodeIds.has(rejectedId), false);
    assert.equal(nodeIds.has(otherFixId), false);

    assert.ok(pack.edges.every((e) => nodeIds.has(e.src) && nodeIds.has(e.dst)));
    assert.equal(
      pack.excerpts.some((ex) => ex.nodeId === proposedId),
      false,
    );
    const decisionExcerpts = pack.excerpts.filter((ex) => ex.nodeId === decisionId);
    assert.equal(decisionExcerpts.length, 1);
    assert.match(decisionExcerpts[0]?.text ?? "", /Blocky402 facilitator/);
  } finally {
    db.close();
  }
});

test("exportFeaturePackJson refuses unapproved or missing features and resolves DERIVED_FROM parent", () => {
  const { db, featId } = seedFeatureGraph();
  try {
    const draftFeatId = deterministicNodeId("feature", "Draft Feature", "feat-draft");
    upsertNode(db, {
      id: draftFeatId,
      type: "feature",
      title: "Draft Feature",
      status: "proposed",
    });

    assert.throws(() => exportFeaturePackJson(db, "nonexistent-id"), /Feature not found/i);
    assert.throws(() => exportFeaturePackJson(db, draftFeatId), /not approved/i);

    const parentPackId = deterministicNodeId("pack", "parent.buymychat.eth", "parent");
    const childPackId = deterministicNodeId("pack", "child.buymychat.eth", featId);
    upsertNode(db, {
      id: parentPackId,
      type: "pack",
      title: "parent.buymychat.eth",
      status: "approved",
      data: { listing: "parent.buymychat.eth" },
    });
    upsertNode(db, {
      id: childPackId,
      type: "pack",
      title: "child.buymychat.eth",
      status: "approved",
      data: { featureId: featId },
    });
    upsertEdge(db, { src: childPackId, dst: featId, type: "BUILT_IN" });
    upsertEdge(db, { src: childPackId, dst: parentPackId, type: "DERIVED_FROM" });

    const pack = exportFeaturePackJson(db, featId);
    assert.equal(pack.parent, "parent.buymychat.eth");
  } finally {
    db.close();
  }
});

test("exportFeaturePackJson refuses export when approved node or excerpt contains a leak", () => {
  const { db, featId, sessId } = seedFeatureGraph();
  try {
    const leakyId = deterministicNodeId("fix", "Leaky fix", featId);
    upsertNode(db, {
      id: leakyId,
      type: "fix",
      title: "Leaky fix",
      body: "Contact dev@secret-corp.example with key sk-ant-1234567890abcdef",
      status: "approved",
    });
    upsertEdge(db, { src: leakyId, dst: sessId, type: "SOLVES" });

    assert.throws(() => exportFeaturePackJson(db, featId), /leak/i);
  } finally {
    db.close();
  }
});
