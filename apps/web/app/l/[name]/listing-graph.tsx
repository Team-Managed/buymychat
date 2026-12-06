"use client";

import { useEffect, useMemo, useState } from "react";
import { Background, Controls, Position, ReactFlow, type Edge, type Node } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { NodeTypeChip } from "@/components/ui/domain";
import { groupByType, type GraphInput } from "./graph-data";
import styles from "./listing-purchase.module.css";

// The read-only graph on wide screens (BMC-39). Small screens get the grouped list the page renders instead.
// Its only input is GraphInput: titles, types and edges, never a body.

const ROWS = 24;
const COLUMN_WIDTH = 260;
const ROW_HEIGHT = 80;
const GROUP_GAP = 70;
const WIDE = "(min-width: 760px)";

/** One column group per node type, wrapped every ROWS nodes, each column centred on the tallest. */
function layout(graph: GraphInput): Node[] {
  const nodes: Node[] = [];
  let x = 0;
  for (const [, group] of groupByType(graph.nodes)) {
    group.forEach((node, index) => {
      const column = Math.floor(index / ROWS);
      const inColumn = Math.min(ROWS, group.length - column * ROWS);
      nodes.push({
        id: node.id,
        position: { x: x + column * COLUMN_WIDTH, y: ((ROWS - inColumn) / 2 + (index % ROWS)) * ROW_HEIGHT },
        data: { label: <><NodeTypeChip type={node.type} /><span>{node.title}</span></> },
        sourcePosition: Position.Right,
        targetPosition: Position.Left,
        className: styles.flowNode,
      });
    });
    x += Math.ceil(group.length / ROWS) * COLUMN_WIDTH + GROUP_GAP;
  }
  return nodes;
}

export default function ListingGraph({ graph }: { graph: GraphInput }) {
  const [wide, setWide] = useState(false);
  const [focus, setFocus] = useState<string | null>(null);

  useEffect(() => {
    const query = window.matchMedia(WIDE);
    const update = () => setWide(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  const nodes = useMemo(() => layout(graph), [graph]);
  // Open on the listing's own top node (type listing since BMC-79, feature on older data) at a zoom where titles are
  // readable; the ⛶ control still fits the whole graph (BMC-42).
  const top = graph.nodes.find((node) => node.type === "listing") ?? graph.nodes.find((node) => node.type === "feature");
  const edges = useMemo<Edge[]>(
    () => graph.edges.map((edge, index) => ({
      id: `${index}`,
      source: edge.src,
      target: edge.dst,
      ariaLabel: edge.type.replaceAll("_", " ").toLowerCase(),
      className: focus && (edge.src === focus || edge.dst === focus) ? styles.flowEdgeActive : styles.flowEdge,
    })),
    [graph, focus],
  );

  if (!wide) return null;
  return (
    <div className={styles.graph}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        colorMode="dark"
        fitView
        fitViewOptions={top ? { nodes: [{ id: top.id }], maxZoom: 0.85 } : undefined}
        minZoom={0.05}
        // The wheel scrolls the page past the graph; zoom with the controls or a pinch, pan by dragging (BMC-42).
        zoomOnScroll={false}
        preventScrolling={false}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        onNodeMouseEnter={(_, node) => setFocus(node.id)}
        onNodeMouseLeave={() => setFocus(null)}
        aria-label="Graph of the listing's node titles and the links between them"
      >
        <Background gap={24} size={1} />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}
