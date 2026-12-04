import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runCli } from "../src/cli.ts";
import { SYNTHESIS_MODEL } from "../src/constants.ts";
import {
  deterministicNodeId,
  openGraphDb,
  upsertEdge,
  upsertNode,
  upsertProvenance,
} from "../src/db.ts";
import {
  estimateTokenCount,
  exportFeaturePack,
  exportFeaturePackJson,
  exportFeaturePackWithSummary,
  measurePackTokens,
} from "../src/pack.ts";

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

test("exportFeaturePack renders deterministic Markdown skill with YAML frontmatter and node sections", () => {
  const { db, featId, decisionId, deadEndId, fixId, proposedId } = seedFeatureGraph();
  try {
    const pack = exportFeaturePack(db, featId, {
      parent: "base-hedera.alice.buymychat.eth",
    });

    assert.match(pack.markdown, /^---\n/);
    assert.match(pack.markdown, /\nname:\s+/);
    assert.match(pack.markdown, /\ndescription:\s+/);
    assert.match(pack.markdown, /\nsource:\s+"?x402-hedera\.kunal\.buymychat\.eth"?/);
    assert.match(pack.markdown, /\nsynthetic:\s+false/);
    assert.match(pack.markdown, /## Decisions/);
    assert.match(pack.markdown, new RegExp(`\\[node:${decisionId}\\]`));
    assert.match(pack.markdown, /## Dead Ends/);
    assert.match(pack.markdown, new RegExp(`\\[node:${deadEndId}\\]`));
    assert.match(pack.markdown, /## Fixes/);
    assert.match(pack.markdown, new RegExp(`\\[node:${fixId}\\]`));
    assert.match(pack.markdown, /## Redacted Excerpts/);
    assert.equal(pack.markdown.includes(proposedId), false);
    assert.equal(pack.markdown.includes("Unapproved draft note"), false);
  } finally {
    db.close();
  }
});

test("exportFeaturePack marks synthetic: true in YAML frontmatter and body banner", () => {
  const db = openGraphDb(":memory:");
  try {
    const featId = deterministicNodeId("feature", "Synthetic ENS Guide", "feat-synth");
    upsertNode(db, {
      id: featId,
      type: "feature",
      title: "Synthetic ENS Guide",
      body: "Demo guide for ENS subname resolution.",
      status: "approved",
      synthetic: true,
      data: { listing: "ens-demo.creator-c.buymychat.eth" },
    });

    const pack = exportFeaturePack(db, featId);
    assert.match(pack.markdown, /\nsynthetic:\s+true/);
    assert.match(pack.markdown, /SYNTHETIC/i);
  } finally {
    db.close();
  }
});

test("exportFeaturePackWithSummary calls claude-sonnet-5-5 with approved nodes only and returns usage", async () => {
  const { db, featId, decisionId, fixId, proposedId } = seedFeatureGraph();
  try {
    let capturedBody: { model?: string; system?: string; messages?: Array<{ content: string }> } | undefined;
    const { pack, usage } = await exportFeaturePackWithSummary(db, featId, {
      apiKey: "test-key",
      maxRetries: 0,
      fetchFn: async (_url, init) => {
        capturedBody = JSON.parse(String(init?.body ?? "{}")) as typeof capturedBody;
        return new Response(
          JSON.stringify({
            content: [
              {
                type: "text",
                text: [
                  "---",
                  "name: ignored-llm-frontmatter",
                  "---",
                  "# x402 Hedera Paywall",
                  "",
                  `Use Blocky402 [node:${decisionId}] and associate HTS USDC before transfers [node:${fixId}].`,
                ].join("\n"),
              },
            ],
            usage: { input_tokens: 420, output_tokens: 95 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      },
    });

    assert.equal(capturedBody?.model, SYNTHESIS_MODEL);
    const userPrompt = capturedBody?.messages?.[0]?.content ?? "";
    assert.equal(userPrompt.includes(proposedId), false);
    assert.equal(userPrompt.includes("Unapproved draft note"), false);

    assert.match(pack.markdown, /\nsource:\s+"?x402-hedera\.kunal\.buymychat\.eth"?/);
    assert.match(pack.markdown, /\nsynthetic:\s+false/);
    assert.equal(pack.markdown.includes("ignored-llm-frontmatter"), false);
    assert.match(pack.markdown, new RegExp(`\\[node:${decisionId}\\]`));
    assert.deepEqual(usage, {
      inputTokens: 420,
      outputTokens: 95,
      totalTokens: 515,
    });
  } finally {
    db.close();
  }
});

test("runCli pack exports JSON and Markdown skill files to --out-dir", async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vault-cli-pack-"));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const repoRoot = path.join(tmpDir, "repo");
  const outDir = path.join(tmpDir, "out");
  const dbPath = path.join(repoRoot, "data", "graph.sqlite");
  const { db, featId } = seedFeatureGraph();
  let dbDisk: ReturnType<typeof openGraphDb> | undefined;
  try {
    const seeded = exportFeaturePackJson(db, featId);
    dbDisk = openGraphDb(dbPath, repoRoot);
    for (const node of seeded.nodes) {
      upsertNode(dbDisk, node);
    }
    for (const edge of seeded.edges) {
      upsertEdge(dbDisk, edge);
    }
  } finally {
    db.close();
    dbDisk?.close();
  }

  const capturedLogs: string[] = [];
  const origLog = console.log;
  console.log = (...args: unknown[]) => capturedLogs.push(args.map(String).join(" "));
  try {
    const code = await runCli([
      "pack",
      featId,
      "--repo",
      repoRoot,
      "--out-dir",
      outDir,
      "--parent",
      "parent.buymychat.eth",
    ]);
    assert.equal(code, 0);
  } finally {
    console.log = origLog;
  }

  const report = JSON.parse(capturedLogs.join("\n")) as {
    command: string;
    featureId: string;
    jsonPath: string;
    markdownPath: string;
    tokens: {
      jsonEstimatedTokens: number;
      markdownEstimatedTokens: number;
      llmInputTokens: number;
      llmOutputTokens: number;
    };
  };
  assert.equal(report.command, "pack");
  assert.equal(report.featureId, featId);
  assert.equal(fs.existsSync(report.jsonPath), true);
  assert.equal(fs.existsSync(report.markdownPath), true);
  assert.ok(report.tokens.jsonEstimatedTokens > 0);
  assert.ok(report.tokens.markdownEstimatedTokens > 0);
  assert.equal(report.tokens.llmInputTokens, 0);
  assert.equal(report.tokens.llmOutputTokens, 0);

  const writtenJson = JSON.parse(fs.readFileSync(report.jsonPath, "utf8")) as {
    parent: string;
    markdown: string;
  };
  assert.equal(writtenJson.parent, "parent.buymychat.eth");
  assert.match(writtenJson.markdown, /^---\n/);
  assert.match(fs.readFileSync(report.markdownPath, "utf8"), /## Decisions/);
});

test("measurePackTokens reports deterministic and LLM-synthesized pack token counts", async () => {
  const { db, featId } = seedFeatureGraph();
  try {
    assert.equal(estimateTokenCount(""), 0);
    assert.equal(estimateTokenCount("abcd"), 1);
    assert.equal(estimateTokenCount("abcde"), 2);

    const deterministicPack = exportFeaturePack(db, featId);
    const detMetrics = measurePackTokens(deterministicPack);
    assert.equal(detMetrics.featureId, featId);
    assert.equal(detMetrics.llmInputTokens, 0);
    assert.equal(detMetrics.llmOutputTokens, 0);
    assert.equal(detMetrics.llmTotalTokens, 0);
    assert.ok(detMetrics.jsonEstimatedTokens > detMetrics.markdownEstimatedTokens);
    assert.equal(detMetrics.excerptCount, deterministicPack.excerpts.length);

    const { pack: synthPack, usage } = await exportFeaturePackWithSummary(db, featId, {
      apiKey: "test-key",
      maxRetries: 0,
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            content: [{ type: "text", text: "## Decisions\n\nUse Blocky402." }],
            usage: { input_tokens: 350, output_tokens: 40 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    });
    const synthMetrics = measurePackTokens(synthPack, usage);
    assert.equal(synthMetrics.llmInputTokens, 350);
    assert.equal(synthMetrics.llmOutputTokens, 40);
    assert.equal(synthMetrics.llmTotalTokens, 390);
    assert.ok(synthMetrics.markdownEstimatedTokens > 0);
  } finally {
    db.close();
  }
});
