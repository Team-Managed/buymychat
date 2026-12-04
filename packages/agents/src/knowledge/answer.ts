import type { DatabaseSync } from "node:sqlite";
import {
  assertNoPackLeaks,
  callAnthropicMessages,
  getFeatureSubgraph,
  getNodeById,
  getProvenanceByNodeIds,
  searchNodes,
  type AnthropicClientOptions,
  type GraphNode,
  type GraphSearchHit,
  type NodeType,
  type PackExcerpt,
  type ProvenanceRow,
} from "@buymychat/vault";
import { DEFAULT_ANSWER_MAX_NODES, DEFAULT_ANSWER_MAX_WORDS, SYNTHESIS_MODEL } from "../constants.ts";

export type AnswerCitation = {
  nodeId: string;
  type: NodeType;
  title: string;
};

export type AnswerTokenUsage = {
  input: number;
  output: number;
  total: number;
};

export type AnswerQuestionOptions = AnthropicClientOptions & {
  listing?: string | null;
  maxNodes?: number;
  maxTokens?: number;
};

export type CitedAnswerResult = {
  listing: string | null;
  answer: string;
  citations: AnswerCitation[];
  tokens: AnswerTokenUsage;
  synthetic: boolean;
  covered: boolean;
};

const NODE_PRIORITY: Record<NodeType, number> = {
  decision: 0,
  dead_end: 1,
  fix: 2,
  problem: 3,
  commit: 4,
  file: 5,
  library: 6,
  pack: 7,
  session: 8,
  feature: 9,
};

export const ANSWER_SYSTEM_PROMPT = `You answer technical questions strictly from the approved knowledge graph nodes and redacted provenance quotes provided.

Rules:
- Use ONLY facts present in the provided nodes and quotes. Do not use outside knowledge or invent APIs, file paths, or results.
- Cite supporting node IDs inline using the exact format [node:<id>] (for example [node:abc123def456]).
- If the provided nodes do not cover the question, respond in exactly one clear sentence stating that the graph does not cover the question, without citing irrelevant nodes.
- Stay under about ${DEFAULT_ANSWER_MAX_WORDS} words.`;

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function retrieveApprovedNodes(
  db: DatabaseSync,
  feature: GraphNode,
  question: string,
  maxNodes: number,
): GraphSearchHit[] {
  const ftsHits = searchNodes(db, question, {
    status: "approved",
    featureId: feature.id,
    limit: maxNodes,
  }).filter((hit) => hit.id !== feature.id || hit.body.trim().length > 0);

  if (ftsHits.length > 0) {
    return ftsHits.slice(0, maxNodes);
  }

  const subgraph = getFeatureSubgraph(db, feature.id, { status: "approved" });
  const knowledgeNodes = subgraph.nodes
    .filter((node) => node.id !== feature.id && node.type !== "session")
    .sort(
      (a, b) =>
        NODE_PRIORITY[a.type] - NODE_PRIORITY[b.type] ||
        a.createdAt.localeCompare(b.createdAt) ||
        a.id.localeCompare(b.id),
    )
    .slice(0, maxNodes);

  if (knowledgeNodes.length === 0) {
    return [];
  }

  const provMap = getProvenanceByNodeIds(
    db,
    knowledgeNodes.map((n) => n.id),
  );
  return knowledgeNodes.map((node) => ({
    ...node,
    rank: 0,
    provenance: provMap.get(node.id) ?? [],
  }));
}

export function extractValidCitations(
  answerText: string,
  retrievedNodes: GraphNode[],
): AnswerCitation[] {
  const byId = new Map(retrievedNodes.map((node) => [node.id, node]));
  const seen = new Set<string>();
  const citations: AnswerCitation[] = [];

  for (const match of answerText.matchAll(/\[node:([A-Za-z0-9_-]+)\]/g)) {
    const nodeId = match[1];
    if (!nodeId || seen.has(nodeId)) continue;
    const node = byId.get(nodeId);
    if (!node) continue;
    seen.add(nodeId);
    citations.push({
      nodeId: node.id,
      type: node.type,
      title: node.title,
    });
  }

  return citations;
}

function formatQuotes(provenance: ProvenanceRow[]): string[] {
  const seen = new Set<string>();
  const quotes: string[] = [];
  for (const row of provenance) {
    const q = row.quote?.trim();
    if (!q || seen.has(q)) continue;
    seen.add(q);
    quotes.push(q);
  }
  return quotes;
}

export async function answerFeatureQuestion(
  db: DatabaseSync,
  featureId: string,
  question: string,
  options: AnswerQuestionOptions = {},
): Promise<CitedAnswerResult> {
  const cleanQuestion = question.trim();
  if (!cleanQuestion) {
    throw new Error("Question must not be empty.");
  }

  const feature = getNodeById(db, featureId);
  if (!feature || feature.type !== "feature") {
    throw new Error(`Feature not found: ${featureId}`);
  }
  if (feature.status !== "approved") {
    throw new Error(
      `Feature ${featureId} is not approved for answering (status: "${feature.status}").`,
    );
  }

  const listing =
    options.listing !== undefined
      ? nonEmptyString(options.listing)
      : nonEmptyString(feature.data.listing);

  const maxNodes = Math.max(1, Math.min(options.maxNodes ?? DEFAULT_ANSWER_MAX_NODES, 30));
  const retrieved = retrieveApprovedNodes(db, feature, cleanQuestion, maxNodes);

  if (retrieved.length === 0) {
    const emptyAnswer = feature.synthetic
      ? "[Synthetic] The approved knowledge graph for this feature does not cover this question."
      : "The approved knowledge graph for this feature does not cover this question.";
    return {
      listing,
      answer: emptyAnswer,
      citations: [],
      tokens: { input: 0, output: 0, total: 0 },
      synthetic: feature.synthetic,
      covered: false,
    };
  }

  const excerpts: PackExcerpt[] = retrieved.flatMap((node) =>
    formatQuotes(node.provenance).map((text) => ({ nodeId: node.id, text })),
  );
  assertNoPackLeaks(featureId, retrieved, excerpts);

  const promptNodes = retrieved.map((node) => ({
    id: node.id,
    type: node.type,
    title: node.title,
    body: node.body,
    synthetic: node.synthetic,
    quotes: formatQuotes(node.provenance),
  }));

  const response = await callAnthropicMessages(
    {
      maxTokens: options.maxTokens ?? 1024,
      system: ANSWER_SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: JSON.stringify({
            listing,
            feature: {
              id: feature.id,
              title: feature.title,
              synthetic: feature.synthetic,
            },
            question: cleanQuestion,
            nodes: promptNodes,
          }),
        },
      ],
    },
    {
      ...options,
      model: options.model ?? SYNTHESIS_MODEL,
    },
  );

  const rawAnswer = response.text?.trim() ?? "";
  if (!rawAnswer) {
    throw new Error(`Anthropic answer synthesis returned an empty response for feature ${featureId}.`);
  }

  const synthetic = feature.synthetic || retrieved.some((node) => node.synthetic);
  const answer =
    synthetic && !/\bsynthetic\b/i.test(rawAnswer) ? `[Synthetic] ${rawAnswer}` : rawAnswer;

  const citations = extractValidCitations(answer, retrieved);
  assertNoPackLeaks(featureId, [], [], answer);

  return {
    listing,
    answer,
    citations,
    tokens: {
      input: response.inputTokens,
      output: response.outputTokens,
      total: response.inputTokens + response.outputTokens,
    },
    synthetic,
    covered: citations.length > 0,
  };
}
