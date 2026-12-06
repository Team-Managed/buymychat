import test from "node:test";
import assert from "node:assert/strict";
import { graphInput, groupByType } from "../app/l/[name]/graph-data.ts";

test("the listing graph gets titles, types and edges only, never a node body", () => {
  const preview = {
    nodes: [
      { id: "f1", type: "listing", title: "x402 on Hedera", body: "PAID BODY", data: { secret: "PAID DATA" } },
      { id: "d1", type: "decision", title: "Settle in HBAR", body: "PAID BODY" },
    ],
    edges: [
      { src: "d1", dst: "f1", type: "DECIDED_FOR", quote: "PAID QUOTE" },
      { src: "d1", dst: "gone", type: "TOUCHES" },
    ],
  };
  const graph = graphInput(preview);
  assert.deepEqual(graph, {
    nodes: [
      { id: "f1", type: "listing", title: "x402 on Hedera" },
      { id: "d1", type: "decision", title: "Settle in HBAR" },
    ],
    edges: [{ src: "d1", dst: "f1", type: "DECIDED_FOR" }],
  });
  assert.doesNotMatch(JSON.stringify(graph), /body|PAID/);
});

test("groupByType keeps reading order and puts unknown types last", () => {
  const nodes = [
    { id: "a", type: "file", title: "A" },
    { id: "b", type: "mystery", title: "B" },
    { id: "c", type: "decision", title: "C" },
    { id: "d", type: "decision", title: "D" },
  ];
  assert.deepEqual(groupByType(nodes).map(([type, group]) => [type, group.map((node) => node.id)]), [
    ["decision", ["c", "d"]],
    ["file", ["a"]],
    ["mystery", ["b"]],
  ]);
});
