import test from "node:test";
import assert from "node:assert/strict";
import { capToolOutput, dropThirdPartyOutput, DROPPED_THIRD_PARTY } from "../src/trajectory.ts";
import type { Turn } from "../src/types.ts";

function turn(id: string, fields: Partial<Turn>): Turn {
  return { id, parentId: null, sessionHash: "h", role: "assistant", text: "", timestamp: "", ...fields };
}

test("dropThirdPartyOutput drops web, connector and unknown-tool output but keeps the calls and local output", () => {
  const turns = [
    turn("c1", { toolName: "WebFetch", toolInput: { url: "https://example.com" } }),
    turn("r1", { role: "tool_result", parentId: "c1", text: "a whole web page" }),
    turn("c2", { toolName: "mcp__linear-buymychat__get_issue", toolInput: { id: "BMC-1" } }),
    turn("r2", { role: "tool_result", parentId: "c2", text: "an issue written by a teammate" }),
    turn("c3", { toolName: "Bash", toolInput: { command: "pnpm test" } }),
    turn("r3", { role: "tool_result", parentId: "c3", text: "tests passed" }),
    turn("r4", { role: "tool_result", parentId: "missing", text: "output of an unknown tool" }),
  ];

  const { turns: out, dropped, spans } = dropThirdPartyOutput(turns);

  assert.equal(dropped, 3);
  assert.deepEqual(out.map((t) => t.text), ["", DROPPED_THIRD_PARTY, "", DROPPED_THIRD_PARTY, "", "tests passed", DROPPED_THIRD_PARTY]);
  assert.deepEqual(out[0]?.toolInput, { url: "https://example.com" }); // the call stays
  assert.deepEqual(spans.map((s) => [s.turnId, s.kind]), [
    ["r1", "dropped_tool_result"],
    ["r2", "dropped_tool_result"],
    ["r4", "dropped_tool_result"],
  ]);
  assert.match(spans[1]!.reason, /mcp__linear-buymychat__get_issue/);
});

test("capToolOutput keeps the start and end of long output and never splits a token", () => {
  const words = Array.from({ length: 800 }, (_, i) => `word${i}`);
  const long = `START ${words.join(" ")} sk-ant-[REDACTED:secret] END`;
  const { turns, truncated } = capToolOutput([
    turn("r1", { role: "tool_result", text: long }),
    turn("r2", { role: "tool_result", text: "short output" }),
    turn("a1", { role: "assistant", text: long }), // only tool output is capped
  ]);

  assert.equal(truncated, 1);
  const capped = turns[0]!.text;
  assert.ok(capped.length <= 2_100);
  assert.ok(capped.startsWith("START word0"));
  assert.ok(capped.endsWith("sk-ant-[REDACTED:secret] END"));
  assert.match(capped, /\n\[TRUNCATED \d+ chars\]\n/);
  for (const piece of capped.split(/\s+/)) {
    assert.ok(piece === "" || /^(START|END|word\d+|sk-ant-\[REDACTED:secret\]|\[TRUNCATED|\d+|chars\])$/.test(piece), piece);
  }
  assert.equal(turns[1]!.text, "short output");
  assert.equal(turns[2]!.text, long);
});
