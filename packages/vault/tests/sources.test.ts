import test from "node:test";
import assert from "node:assert/strict";
import { chatHash, parseAntigravityLines, parseChatTextWithMeta } from "../src/parse-core.ts";
import { dropThirdPartyOutput } from "../src/chats-core.ts";
import { antigravitySource, CHAT_SOURCES, claudeCodeSource } from "../src/sources-core.ts";
import type { Turn } from "../src/types.ts";

// Source adapters (BMC-78). All values below are made up.

const REPO = "/Users/fakeuser/buymychat";
const claudeCodeLines = [
  { type: "ai-title", aiTitle: "Fix the parser", sessionId: "cc-1" },
  { type: "user", uuid: "u1", parentUuid: null, sessionId: "cc-1", cwd: REPO, timestamp: "2026-12-06T10:00:00Z", message: { role: "user", content: "Why HBAR?" } },
  { type: "assistant", uuid: "a1", parentUuid: "u1", sessionId: "cc-1", cwd: `${REPO}/packages`, timestamp: "2026-12-06T10:00:01Z",
    message: { id: "m1", role: "assistant", content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "ls" } }] } },
  { type: "user", uuid: "u2", parentUuid: "a1", sessionId: "cc-1", timestamp: "2026-12-06T10:00:02Z",
    message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "README.md" }] } },
].map((record) => JSON.stringify(record));

test("Claude Code behind ChatSource gives the same turns, title and chat id as before", () => {
  const before = parseChatTextWithMeta(claudeCodeLines.join("\n"), { repoRoot: REPO });
  const after = claudeCodeSource.parse(claudeCodeLines, { repoRoot: REPO });
  assert.deepEqual(after, before);
  assert.equal(claudeCodeSource.sessionId(claudeCodeLines), "cc-1");
  assert.equal(after.turns[0]!.chatHash, chatHash("claude-code", "cc-1"));
  assert.equal(CHAT_SOURCES["claude-code"], claudeCodeSource);
});

test("Antigravity is the antigravity source, and its chat ids don't change", () => {
  const lines = [
    { step_index: 0, source: "USER_EXPLICIT", type: "USER_INPUT", status: "DONE", created_at: "2026-12-06T10:00:00Z", content: "<USER_REQUEST>Why HBAR?</USER_REQUEST>" },
    { step_index: 1, source: "MODEL", type: "PLANNER_RESPONSE", status: "DONE", created_at: "2026-12-06T10:00:01Z", content: "Fees are fixed in USD." },
  ].map((record) => JSON.stringify(record));
  const parsed = antigravitySource.parse(lines, { sessionId: "ag-1" });
  assert.deepEqual(parsed.turns, parseAntigravityLines(lines, { sessionId: "ag-1" }));
  assert.equal(parsed.sessionId, "ag-1");
  assert.equal(antigravitySource.id, "antigravity");
  // Same hash as before the adapter: "local-agent" has always hashed as antigravity.
  assert.equal(parsed.turns[0]!.chatHash, chatHash("local-agent", "ag-1"));
  assert.ok(parsed.turns.length >= 2);
  assert.throws(() => antigravitySource.parse(lines), /conversation id/);
  assert.equal(CHAT_SOURCES.antigravity, antigravitySource);
});

test("the Chats allow list still keeps local tool output and drops everything else", () => {
  const call = (id: string, toolName: string): Turn => ({ id, parentId: null, chatHash: "h", role: "assistant", text: "", toolName, timestamp: "" });
  const result = (id: string, parentId: string): Turn => ({ id, parentId, chatHash: "h", role: "tool_result", text: "OUTPUT", timestamp: "" });
  const turns = [call("c1", "Bash"), result("r1", "c1"), call("c2", "run_command"), result("r2", "c2"), call("c3", "WebFetch"), result("r3", "c3")];
  assert.deepEqual(dropThirdPartyOutput(turns).turns.filter((t) => t.role === "tool_result").map((t) => t.text), ["OUTPUT", "OUTPUT", "[DROPPED:third_party]"]);
});
