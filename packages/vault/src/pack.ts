import type { DatabaseSync } from "node:sqlite";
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

export type FeaturePackJson = {
  listing: string | null;
  feature: GraphNode;
  nodes: GraphNode[];
  edges: GraphEdge[];
  excerpts: PackExcerpt[];
  parent: string | null;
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
