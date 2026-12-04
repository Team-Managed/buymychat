import test from "node:test";
import assert from "node:assert/strict";
import {
  deterministicNodeId,
  openGraphDb,
  upsertEdge,
  upsertNode,
  upsertProvenance,
} from "@buymychat/vault";
import { SYNTHESIS_MODEL } from "../src/constants.ts";
import {
  answerFeatureQuestion,
  measureFeatureProductTokens,
  type AnswerUsageLog,
} from "../src/knowledge/answer.ts";

function seedAnswerGraph() {
  const db = openGraphDb(":memory:");
  const featId = deterministicNodeId("feature", "x402 Hedera Paywall", "feat-x402");
  const sessId = deterministicNodeId("session", "sess-x402-0001", "sess-x402-0001");
  const decisionId = deterministicNodeId("decision", "Use Blocky402 facilitator", featId);
  const fixId = deterministicNodeId("fix", "Associate HTS token before transfer", featId);
  const proposedId = deterministicNodeId("fix", "Unapproved secret fix", featId);
  const otherFeatId = deterministicNodeId("feature", "Other Feature", "feat-other");
  const otherFixId = deterministicNodeId("fix", "Other feature fix", otherFeatId);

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
    body: "Chosen: Blocky402 facilitator. Why: verifies Hedera x402 payments without a custom relayer.",
    status: "approved",
  });
  upsertNode(db, {
    id: fixId,
    type: "fix",
    title: "Associate HTS token before transfer",
    body: "Symptom: TOKEN_NOT_ASSOCIATED_TO_ACCOUNT. Resolution: run TokenAssociateTransaction on recipient.",
    status: "approved",
  });
  upsertNode(db, {
    id: proposedId,
    type: "fix",
    title: "Unapproved secret fix",
    body: "TokenAssociateTransaction internal hack must stay unapproved.",
    status: "proposed",
  });
  upsertNode(db, {
    id: otherFeatId,
    type: "feature",
    title: "Other Feature",
    status: "approved",
  });
  upsertNode(db, {
    id: otherFixId,
    type: "fix",
    title: "Other feature fix",
    body: "TOKEN_NOT_ASSOCIATED_TO_ACCOUNT in another feature.",
    status: "approved",
  });

  upsertEdge(db, { src: sessId, dst: featId, type: "BUILT_IN" });
  upsertEdge(db, { src: decisionId, dst: featId, type: "DECIDED_FOR" });
  upsertEdge(db, { src: fixId, dst: sessId, type: "SOLVES" });
  upsertEdge(db, { src: proposedId, dst: sessId, type: "SOLVES" });

  upsertProvenance(db, {
    nodeId: fixId,
    sessionHash: "sess-x402-0001",
    messageId: "msg-1",
    quote: "Associating HTS USDC cleared TOKEN_NOT_ASSOCIATED_TO_ACCOUNT immediately.",
  });

  return { db, featId, decisionId, fixId, proposedId, otherFixId };
}

test("answerFeatureQuestion queries approved feature nodes, calls claude-sonnet-5-5, and validates citations", async () => {
  const { db, featId, fixId, proposedId, otherFixId } = seedAnswerGraph();
  try {
    let capturedBody:
      | { model?: string; system?: string; messages?: Array<{ content: string }> }
      | undefined;

    const result = await answerFeatureQuestion(
      db,
      featId,
      "How do we fix TOKEN_NOT_ASSOCIATED_TO_ACCOUNT?",
      {
        apiKey: "test-key",
        maxRetries: 0,
        fetchFn: async (_url, init) => {
          capturedBody = JSON.parse(String(init?.body ?? "{}")) as typeof capturedBody;
          return new Response(
            JSON.stringify({
              content: [
                {
                  type: "text",
                  text: `Run TokenAssociateTransaction on the recipient account before transfer [node:${fixId}]. Do not cite [node:${proposedId}] or [node:hallucinated99].`,
                },
              ],
              usage: { input_tokens: 310, output_tokens: 48 },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        },
      },
    );

    assert.equal(capturedBody?.model, SYNTHESIS_MODEL);
    assert.match(capturedBody?.system ?? "", /\[node:<id>\]/);
    assert.match(capturedBody?.system ?? "", /400 words/);

    const promptPayload = capturedBody?.messages?.[0]?.content ?? "";
    assert.equal(promptPayload.includes(fixId), true);
    assert.equal(promptPayload.includes("Associating HTS USDC cleared"), true);
    assert.equal(promptPayload.includes(proposedId), false);
    assert.equal(promptPayload.includes(otherFixId), false);

    assert.equal(result.listing, "x402-hedera.kunal.buymychat.eth");
    assert.equal(result.synthetic, false);
    assert.equal(result.covered, true);
    assert.deepEqual(result.citations, [
      { nodeId: fixId, type: "fix", title: "Associate HTS token before transfer" },
    ]);
    assert.deepEqual(result.tokens, { input: 310, output: 48, total: 358 });
  } finally {
    db.close();
  }
});

test("answerFeatureQuestion handles uncovered questions in one sentence and labels synthetic features", async () => {
  const db = openGraphDb(":memory:");
  try {
    const featId = deterministicNodeId("feature", "Synthetic Graph", "feat-synth");
    const decId = deterministicNodeId("decision", "Use SQLite", featId);
    upsertNode(db, {
      id: featId,
      type: "feature",
      title: "Synthetic Graph",
      status: "approved",
      synthetic: true,
      data: { listing: "sqlite-demo.creator-c.buymychat.eth" },
    });
    upsertNode(db, {
      id: decId,
      type: "decision",
      title: "Use SQLite",
      body: "Chosen: node:sqlite.",
      status: "approved",
      synthetic: true,
    });
    upsertEdge(db, { src: decId, dst: featId, type: "DECIDED_FOR" });

    const result = await answerFeatureQuestion(
      db,
      featId,
      "How do we configure Kubernetes ingress TLS?",
      {
        apiKey: "test-key",
        maxRetries: 0,
        fetchFn: async () =>
          new Response(
            JSON.stringify({
              content: [
                {
                  type: "text",
                  text: "The provided knowledge graph nodes do not cover Kubernetes ingress TLS configuration.",
                },
              ],
              usage: { input_tokens: 140, output_tokens: 18 },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
      },
    );

    assert.equal(result.synthetic, true);
    assert.equal(result.covered, false);
    assert.deepEqual(result.citations, []);
    assert.match(result.answer, /\[Synthetic\]/);
    assert.match(result.answer, /do not cover/i);
  } finally {
    db.close();
  }
});

test("answerFeatureQuestion refuses unapproved features and skips LLM when feature has zero approved knowledge nodes", async () => {
  const db = openGraphDb(":memory:");
  try {
    const proposedFeatId = deterministicNodeId("feature", "Draft", "draft");
    const emptyApprovedFeatId = deterministicNodeId("feature", "Empty Approved", "empty");
    upsertNode(db, {
      id: proposedFeatId,
      type: "feature",
      title: "Draft",
      status: "proposed",
    });
    upsertNode(db, {
      id: emptyApprovedFeatId,
      type: "feature",
      title: "Empty Approved",
      status: "approved",
    });

    await assert.rejects(
      () => answerFeatureQuestion(db, proposedFeatId, "Anything?", { apiKey: "test-key" }),
      /not approved/i,
    );

    let called = false;
    const emptyResult = await answerFeatureQuestion(db, emptyApprovedFeatId, "Anything?", {
      apiKey: "test-key",
      fetchFn: async () => {
        called = true;
        throw new Error("Should not call API when no approved nodes exist");
      },
    });
    assert.equal(called, false);
    assert.equal(emptyResult.covered, false);
    assert.deepEqual(emptyResult.citations, []);
    assert.deepEqual(emptyResult.tokens, { input: 0, output: 0, total: 0 });
  } finally {
    db.close();
  }
});

test("measureFeatureProductTokens records pack and answer token counts and triggers usage logging", async () => {
  const { db, featId, fixId } = seedAnswerGraph();
  try {
    const usageLogs: AnswerUsageLog[] = [];
    let callIndex = 0;

    const report = await measureFeatureProductTokens(
      db,
      featId,
      "How do we fix TOKEN_NOT_ASSOCIATED_TO_ACCOUNT?",
      {
        apiKey: "test-key",
        maxRetries: 0,
        onUsage: (entry) => usageLogs.push(entry),
        fetchFn: async () => {
          callIndex++;
          if (callIndex === 1) {
            return new Response(
              JSON.stringify({
                content: [
                  {
                    type: "text",
                    text: `## Fixes\n\nAssociate HTS USDC before transfers [node:${fixId}].`,
                  },
                ],
                usage: { input_tokens: 380, output_tokens: 32 },
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            );
          }
          return new Response(
            JSON.stringify({
              content: [
                {
                  type: "text",
                  text: `Run TokenAssociateTransaction on the recipient account [node:${fixId}].`,
                },
              ],
              usage: { input_tokens: 290, output_tokens: 24 },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        },
      },
    );

    assert.equal(report.deterministicPack.llmTotalTokens, 0);
    assert.ok(report.deterministicPack.markdownEstimatedTokens > 0);
    assert.ok(report.deterministicPack.jsonEstimatedTokens > 0);
    assert.equal(report.synthesizedPack?.llmInputTokens, 380);
    assert.equal(report.synthesizedPack?.llmOutputTokens, 32);
    assert.equal(report.answer.tokens.input, 290);
    assert.equal(report.answer.tokens.output, 24);
    assert.equal(report.answer.tokens.total, 314);
    assert.equal(report.answer.citationCount, 1);
    assert.equal(usageLogs.length, 1);
    assert.equal(usageLogs[0]?.featureId, featId);
    assert.equal(usageLogs[0]?.tokens.total, 314);
  } finally {
    db.close();
  }
});
