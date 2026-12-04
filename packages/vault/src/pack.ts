import type { DatabaseSync } from "node:sqlite";
import { callAnthropicMessages, type AnthropicClientOptions } from "./anthropic.ts";
import { SYNTHESIS_MODEL } from "./constants.ts";
import { getFeatureSubgraph, getNodeById, listEdges } from "./db.ts";
import { scanForLeaks } from "./redact.ts";
import type { GraphEdge, GraphNode, ProvenanceRow, Turn } from "./types.ts";

export type PackExcerpt = {
  nodeId: string;
  text: string;
};

export type ExportPackOptions = {
  listing?: string | null;
  parent?: string | null;
};

export type ExportPackSummaryOptions = ExportPackOptions & AnthropicClientOptions;

export type FeaturePackJson = {
  listing: string | null;
  feature: GraphNode;
  nodes: GraphNode[];
  edges: GraphEdge[];
  excerpts: PackExcerpt[];
  parent: string | null;
};

export type FeaturePack = FeaturePackJson & {
  markdown: string;
};

export type PackSummaryUsage = {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
};

export type FeaturePackWithSummaryResult = {
  pack: FeaturePack;
  usage: PackSummaryUsage;
};

export type PackTokenMetrics = {
  featureId: string;
  listing: string | null;
  synthetic: boolean;
  nodeCount: number;
  edgeCount: number;
  excerptCount: number;
  jsonChars: number;
  jsonEstimatedTokens: number;
  markdownChars: number;
  markdownEstimatedTokens: number;
  llmInputTokens: number;
  llmOutputTokens: number;
  llmTotalTokens: number;
};

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function resolveListing(feature: GraphNode, options: ExportPackOptions): string | null {
  if (options.listing !== undefined) {
    return nonEmptyString(options.listing);
  }
  return nonEmptyString(feature.data.listing);
}

function resolveParentListing(
  db: DatabaseSync,
  feature: GraphNode,
  nodes: GraphNode[],
  options: ExportPackOptions,
): string | null {
  if (options.parent !== undefined) {
    return nonEmptyString(options.parent);
  }

  const fromFeatureData = nonEmptyString(feature.data.parent);
  if (fromFeatureData) {
    return fromFeatureData;
  }

  const candidateIds = new Set<string>([feature.id]);
  for (const node of nodes) {
    if (node.type === "pack") {
      candidateIds.add(node.id);
    }
  }

  for (const srcId of candidateIds) {
    const derivedEdges = listEdges(db, { src: srcId, type: "DERIVED_FROM" });
    for (const edge of derivedEdges) {
      const parentNode = getNodeById(db, edge.dst);
      if (!parentNode) continue;
      const fromParentData = nonEmptyString(parentNode.data.listing);
      if (fromParentData) return fromParentData;
      const fromParentTitle = nonEmptyString(parentNode.title);
      if (fromParentTitle) return fromParentTitle;
    }
  }

  return null;
}

function buildExcerpts(provenance: ProvenanceRow[]): PackExcerpt[] {
  const seen = new Set<string>();
  const excerpts: PackExcerpt[] = [];

  for (const row of provenance) {
    const text = row.quote?.trim() ?? "";
    if (!text) continue;
    const dedupeKey = `${row.nodeId}\0${text}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    excerpts.push({ nodeId: row.nodeId, text });
  }

  return excerpts;
}

export function assertNoPackLeaks(
  featureId: string,
  nodes: GraphNode[],
  excerpts: PackExcerpt[],
  extraText?: string,
): void {
  const probeTurns: Turn[] = [];

  for (const node of nodes) {
    probeTurns.push({
      id: `node:${node.id}`,
      parentId: null,
      sessionHash: featureId,
      role: "assistant",
      text: `${node.title}\n${node.body}`,
      toolInput: node.data,
      timestamp: node.createdAt,
      synthetic: node.synthetic,
    });
  }

  for (const excerpt of excerpts) {
    probeTurns.push({
      id: `excerpt:${excerpt.nodeId}`,
      parentId: null,
      sessionHash: featureId,
      role: "assistant",
      text: excerpt.text,
      timestamp: "",
    });
  }

  if (extraText) {
    probeTurns.push({
      id: `markdown:${featureId}`,
      parentId: null,
      sessionHash: featureId,
      role: "assistant",
      text: extraText,
      timestamp: "",
    });
  }

  const findings = scanForLeaks(probeTurns);
  if (findings.length > 0) {
    throw new Error(
      `Refusing pack export for feature ${featureId}: ${findings.length} potential leak(s) detected (${findings[0]}).`,
    );
  }
}

export function exportFeaturePackJson(
  db: DatabaseSync,
  featureId: string,
  options: ExportPackOptions = {},
): FeaturePackJson {
  const feature = getNodeById(db, featureId);
  if (!feature || feature.type !== "feature") {
    throw new Error(`Feature not found: ${featureId}`);
  }
  if (feature.status !== "approved") {
    throw new Error(
      `Feature ${featureId} is not approved for export (status: "${feature.status}").`,
    );
  }

  const subgraph = getFeatureSubgraph(db, featureId, { status: "approved" });
  const synthetic = feature.synthetic || subgraph.nodes.some((node) => node.synthetic);
  const exportedFeature: GraphNode = { ...feature, synthetic };
  const excerpts = buildExcerpts(subgraph.provenance);

  assertNoPackLeaks(featureId, subgraph.nodes, excerpts);

  return {
    listing: resolveListing(exportedFeature, options),
    feature: exportedFeature,
    nodes: subgraph.nodes,
    edges: subgraph.edges,
    excerpts,
    parent: resolveParentListing(db, exportedFeature, subgraph.nodes, options),
  };
}

export function slugifyPackName(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return slug || "feature-pack";
}

function summarizeDescription(pack: FeaturePackJson): string {
  const raw = pack.feature.body.replace(/\s+/g, " ").trim();
  if (raw.length > 0) {
    return raw.length <= 200 ? raw : `${raw.slice(0, 197)}...`;
  }
  return `Feature pack for ${pack.feature.title}`;
}

export function renderPackFrontmatter(pack: FeaturePackJson): string {
  const name = slugifyPackName(pack.feature.title);
  const description = summarizeDescription(pack);
  const source = pack.listing ?? `feature:${pack.feature.id}`;
  const lines = [
    "---",
    `name: ${name}`,
    `description: ${JSON.stringify(description)}`,
    `source: ${JSON.stringify(source)}`,
    `synthetic: ${pack.feature.synthetic ? "true" : "false"}`,
  ];
  if (pack.parent) {
    lines.push(`parent: ${JSON.stringify(pack.parent)}`);
  }
  lines.push("---");
  return lines.join("\n");
}

function formatNodeSection(heading: string, nodes: GraphNode[], emptyLabel: string): string {
  const lines = [`## ${heading}`, ""];
  if (nodes.length === 0) {
    lines.push(`_None recorded (${emptyLabel})._`, "");
    return lines.join("\n");
  }
  for (const node of nodes) {
    lines.push(`### ${node.title} [node:${node.id}]`);
    if (node.body.trim()) {
      lines.push("", node.body.trim());
    }
    lines.push("");
  }
  return lines.join("\n");
}

export function renderPackMarkdown(pack: FeaturePackJson): string {
  const source = pack.listing ?? `feature:${pack.feature.id}`;
  const decisions = pack.nodes.filter((n) => n.type === "decision");
  const deadEnds = pack.nodes.filter((n) => n.type === "dead_end");
  const fixes = pack.nodes.filter((n) => n.type === "fix" || n.type === "problem");
  const files = pack.nodes.filter((n) => n.type === "file");
  const libraries = pack.nodes.filter((n) => n.type === "library");
  const commits = pack.nodes.filter((n) => n.type === "commit");

  const sections: string[] = [
    renderPackFrontmatter(pack),
    "",
    `# ${pack.feature.title}`,
    "",
  ];

  if (pack.feature.synthetic) {
    sections.push("> **[SYNTHETIC]** Built from synthetic demo transcripts.", "");
  }

  sections.push(`- **Feature ID:** \`${pack.feature.id}\``);
  sections.push(`- **Source:** \`${source}\``);
  if (pack.parent) {
    sections.push(`- **Parent:** \`${pack.parent}\``);
  }
  sections.push("");

  if (pack.feature.body.trim()) {
    sections.push(pack.feature.body.trim(), "");
  }

  sections.push(formatNodeSection("Decisions", decisions, "no approved decisions"));
  sections.push(formatNodeSection("Dead Ends", deadEnds, "no approved dead ends"));
  sections.push(formatNodeSection("Fixes", fixes, "no approved fixes"));

  if (files.length > 0 || libraries.length > 0) {
    sections.push("## Files & Libraries", "");
    for (const file of files) {
      const role = file.body.trim() ? ` — ${file.body.trim().replace(/\s+/g, " ")}` : "";
      sections.push(`- File: \`${file.title}\` [node:${file.id}]${role}`);
    }
    for (const lib of libraries) {
      const purpose = lib.body.trim() ? ` — ${lib.body.trim().replace(/\s+/g, " ")}` : "";
      sections.push(`- Library: \`${lib.title}\` [node:${lib.id}]${purpose}`);
    }
    sections.push("");
  }

  if (commits.length > 0) {
    sections.push("## Commits", "");
    for (const commit of commits) {
      const hash = typeof commit.data.hash === "string" ? `${commit.data.hash.slice(0, 8)} ` : "";
      sections.push(`- \`${hash.trim() || commit.id}\` ${commit.title} [node:${commit.id}]`);
    }
    sections.push("");
  }

  if (pack.excerpts.length > 0) {
    sections.push("## Redacted Excerpts", "");
    for (const excerpt of pack.excerpts) {
      sections.push(`- [node:${excerpt.nodeId}] ${JSON.stringify(excerpt.text)}`);
    }
    sections.push("");
  }

  return `${sections.join("\n").trimEnd()}\n`;
}

export function exportFeaturePack(
  db: DatabaseSync,
  featureId: string,
  options: ExportPackOptions = {},
): FeaturePack {
  const basePack = exportFeaturePackJson(db, featureId, options);
  const markdown = renderPackMarkdown(basePack);
  assertNoPackLeaks(featureId, basePack.nodes, basePack.excerpts, markdown);
  return { ...basePack, markdown };
}

function stripLeadingYamlFrontmatter(text: string): string {
  const trimmed = text.trim();
  const match = /^---\r?\n[\s\S]*?\r?\n---\r?\n*/.exec(trimmed);
  return match ? trimmed.slice(match[0].length).trim() : trimmed;
}

const PACK_SYNTHESIS_SYSTEM_PROMPT = `You turn an approved engineering feature subgraph and its redacted excerpts into a concise, actionable Markdown skill document for another coding agent.

Rules:
- Use ONLY the nodes and excerpts provided. Do not invent APIs, errors, files, or metrics.
- Cite supporting nodes inline as [node:<id>].
- Organize clearly with sections covering Decisions, Dead Ends, Fixes, and Files & Libraries when present.
- Do NOT output YAML frontmatter (it is prepended automatically).`;

export async function exportFeaturePackWithSummary(
  db: DatabaseSync,
  featureId: string,
  options: ExportPackSummaryOptions = {},
): Promise<FeaturePackWithSummaryResult> {
  const basePack = exportFeaturePackJson(db, featureId, options);
  const promptNodes = basePack.nodes
    .filter((n) => n.id !== basePack.feature.id)
    .map((n) => ({
      id: n.id,
      type: n.type,
      title: n.title,
      body: n.body,
      synthetic: n.synthetic,
    }));

  const response = await callAnthropicMessages(
    {
      maxTokens: 2048,
      system: PACK_SYNTHESIS_SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: JSON.stringify({
            feature: {
              id: basePack.feature.id,
              title: basePack.feature.title,
              body: basePack.feature.body,
              listing: basePack.listing,
              parent: basePack.parent,
              synthetic: basePack.feature.synthetic,
            },
            nodes: promptNodes,
            excerpts: basePack.excerpts,
          }),
        },
      ],
    },
    {
      ...options,
      model: options.model ?? SYNTHESIS_MODEL,
    },
  );

  const rawText = response.text?.trim() ?? "";
  if (!rawText) {
    throw new Error(`Anthropic synthesis returned empty Markdown for feature ${featureId}.`);
  }

  const body = stripLeadingYamlFrontmatter(rawText);
  const syntheticNotice = basePack.feature.synthetic
    ? "> **[SYNTHETIC]** Built from synthetic demo transcripts.\n\n"
    : "";
  const markdown = `${renderPackFrontmatter(basePack)}\n\n${syntheticNotice}${body}\n`;

  assertNoPackLeaks(featureId, basePack.nodes, basePack.excerpts, markdown);

  return {
    pack: { ...basePack, markdown },
    usage: {
      inputTokens: response.inputTokens,
      outputTokens: response.outputTokens,
      totalTokens: response.inputTokens + response.outputTokens,
    },
  };
}

export function estimateTokenCount(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return Math.ceil(trimmed.length / 4);
}

export function measurePackTokens(
  pack: FeaturePack,
  usage?: PackSummaryUsage,
): PackTokenMetrics {
  const serializedJson = JSON.stringify(pack);
  const llmInputTokens = usage?.inputTokens ?? 0;
  const llmOutputTokens = usage?.outputTokens ?? 0;
  return {
    featureId: pack.feature.id,
    listing: pack.listing,
    synthetic: pack.feature.synthetic,
    nodeCount: pack.nodes.length,
    edgeCount: pack.edges.length,
    excerptCount: pack.excerpts.length,
    jsonChars: serializedJson.length,
    jsonEstimatedTokens: estimateTokenCount(serializedJson),
    markdownChars: pack.markdown.length,
    markdownEstimatedTokens: estimateTokenCount(pack.markdown),
    llmInputTokens,
    llmOutputTokens,
    llmTotalTokens: llmInputTokens + llmOutputTokens,
  };
}
