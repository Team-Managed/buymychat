import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  capToolOutput,
  dropThirdPartyOutput,
  DROPPED_THIRD_PARTY,
  approveChats,
  checkChatsApproval,
  exportChats,
  ChatsRefused,
  writeChatsExport,
} from "../src/chats.ts";
import { CHATS_LICENCE_TEXT, chatsJsonl, exportChatsCore, parseChatsJsonl, scanChatsRecords, sha256Text } from "../src/chats-core.ts";
import { runCli } from "../src/cli.ts";
import { claudeCodeProjectDir } from "../src/discover.ts";
import { chatHash } from "../src/parse-core.ts";
import type { ParsedChat, Turn } from "../src/types.ts";

function turn(id: string, fields: Partial<Turn>): Turn {
  return { id, parentId: null, chatHash: "h", role: "assistant", text: "", timestamp: "", ...fields };
}

test("dropThirdPartyOutput keeps only local tool output: web, connector, subagent, session-list and unknown output go", () => {
  const turns = [
    turn("c1", { toolName: "WebFetch", toolInput: { url: "https://example.com" } }),
    turn("r1", { role: "tool_result", parentId: "c1", text: "a whole web page" }),
    turn("c2", { toolName: "mcp__linear-buymychat__get_issue", toolInput: { id: "BMC-1" } }),
    turn("r2", { role: "tool_result", parentId: "c2", text: "an issue written by a teammate" }),
    turn("c3", { toolName: "Bash", toolInput: { command: "pnpm test" } }),
    turn("r3", { role: "tool_result", parentId: "c3", text: "tests passed" }),
    turn("r4", { role: "tool_result", parentId: "missing", text: "output of an unknown tool" }),
    turn("c5", { toolName: "ListAgents", toolInput: {} }),
    turn("r5", { role: "tool_result", parentId: "c5", text: "Private client call notes [abc123] · Remote Control" }),
    turn("c6", { toolName: "Agent", toolInput: { prompt: "read this page" } }),
    turn("r6", { role: "tool_result", parentId: "c6", text: "Summary of somebody's web page" }),
    turn("c7", { toolName: "ReadMcpResourceTool", toolInput: { uri: "linear://issue" } }),
    turn("r7", { role: "tool_result", parentId: "c7", text: "a connector resource" }),
    turn("c8", { toolName: "Edit", toolInput: { file_path: "src/x.ts" } }),
    turn("r8", { role: "tool_result", parentId: "c8", text: "file updated" }),
  ];

  const { turns: out, dropped, spans } = dropThirdPartyOutput(turns);

  assert.equal(dropped, 6);
  assert.deepEqual(out.filter((t) => t.role === "tool_result").map((t) => t.text), [
    DROPPED_THIRD_PARTY, DROPPED_THIRD_PARTY, "tests passed", DROPPED_THIRD_PARTY,
    DROPPED_THIRD_PARTY, DROPPED_THIRD_PARTY, DROPPED_THIRD_PARTY, "file updated",
  ]);
  assert.deepEqual(out[0]?.toolInput, { url: "https://example.com" }); // the call stays
  assert.deepEqual(spans.map((s) => s.turnId), ["r1", "r2", "r4", "r5", "r6", "r7"]);
  assert.ok(spans.every((s) => s.kind === "dropped_tool_result"));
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

// A stub of the model review: it reviews everything and finds nothing (or fails, to test refusals).
function stubModel(fail = false): typeof fetch {
  return async () =>
    fail
      ? new Response(JSON.stringify({ error: { message: "over the daily cap" } }), { status: 429 })
      : new Response(
          JSON.stringify({
            choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ findings: [], tokens: [] }), refusal: null } }],
          }),
        );
}

function chat(): ParsedChat {
  const base = { chatHash: "abcd1234abcd1234", timestamp: "2026-12-05T10:00:00Z" };
  const turns: Turn[] = [
    { ...base, id: "u1", parentId: null, role: "user", text: "Fix the failing test in /Users/demo/repo-other/x.ts" },
    { ...base, id: "a1", parentId: "u1", role: "assistant", text: "Running the tests.", usage: { input: 100, output: 10 } },
    { ...base, id: "c1", parentId: "a1", role: "assistant", text: "", toolName: "Bash", toolInput: { command: "pnpm test" } },
    { ...base, id: "c2", parentId: "c1", role: "assistant", text: "", toolName: "WebFetch", toolInput: { url: "https://example.com/docs" } },
    { ...base, id: "r1", parentId: "c1", role: "tool_result", text: "FAIL ".repeat(1_000) + "1 failed" },
    { ...base, id: "r2", parentId: "c2", role: "tool_result", text: "Somebody else's web page" },
    { ...base, id: "a2", parentId: "r2", role: "assistant", text: "Fixed it." },
    { ...base, id: "s1", parentId: null, role: "user", text: "Explore the repo", isSidechain: true },
    { ...base, id: "s2", parentId: "s1", role: "assistant", text: "It has three packages.", isSidechain: true },
  ];
  return {
    meta: { sessionId: "raw-id", chatHash: base.chatHash, title: "Fix tests", transcriptPath: "/x.jsonl", source: "claude-code", synthetic: false },
    turns,
  };
}

test("exportChats builds one record per chain, in OpenAI chat format, with third-party output dropped and long output capped", async () => {
  const { records, jsonl } = await exportChats(chat(), { apiKey: "test-key", fetchFn: stubModel() });

  assert.equal(records.length, 2);
  const [main, side] = records;
  assert.equal(main!.id, "abcd1234abcd1234");
  assert.equal(side!.id, "abcd1234abcd1234-sidechain-1");
  assert.equal(side!.sidechain, true);
  assert.deepEqual(main!.messages.map((m) => m.role), ["user", "assistant", "tool", "tool", "assistant"]);
  const calls = main!.messages[1];
  assert.ok(calls?.role === "assistant" && calls.tool_calls?.length === 2);
  assert.deepEqual(calls.tool_calls?.map((c) => c.function.name), ["Bash", "WebFetch"]);
  assert.deepEqual(JSON.parse(calls.tool_calls![0]!.function.arguments), { command: "pnpm test" });
  const [bashResult, webResult] = [main!.messages[2], main!.messages[3]];
  assert.ok(bashResult?.role === "tool" && bashResult.tool_call_id === "c1" && /\[TRUNCATED \d+ chars\]/.test(bashResult.content));
  assert.ok(webResult?.role === "tool" && webResult.content === DROPPED_THIRD_PARTY);
  assert.equal(main!.messages[0]?.content, "Fix the failing test in [REDACTED:path]");
  assert.deepEqual(
    { ...main!.stats, chars: 0 },
    { turns: 7, toolCalls: 2, droppedThirdParty: 1, truncated: 1, chars: 0, inputTokens: 100, outputTokens: 10 },
  );
  assert.equal(main!.licence, "buymychat-chats-v1");
  assert.equal(main!.title, "Fix tests");
  assert.equal(jsonl.trim().split("\n").length, 2);
  assert.equal(jsonl.includes("Somebody else's web page"), false);
  assert.equal(jsonl.includes("raw-id"), false);
});

test("browser chats core exports in memory with an injected model reviewer", async () => {
  const exported = await exportChatsCore(chat(), {
    modelCall: async () => ({
      finishReason: "stop",
      content: JSON.stringify({ findings: [], tokens: [] }),
      refusal: undefined,
      inputTokens: 0,
      outputTokens: 0,
    }),
  });

  assert.equal(exported.records.length, 2);
  assert.equal(exported.jsonl.includes("Somebody else's web page"), false);
  assert.equal(sha256Text("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("exportChats refuses instead of falling back when the model can't review every turn", async () => {
  await assert.rejects(
    () => exportChats(chat(), { apiKey: "test-key", fetchFn: stubModel(true), maxRetries: 0 }),
    (error: unknown) => error instanceof ChatsRefused && /not reviewed by the model/.test(error.message),
  );
  await assert.rejects(() => exportChats(chat(), { apiKey: "" }), ChatsRefused);
});

test("the seller's sign-off is bound to the exact file: editing it voids the approval", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vault-chats-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const approvalsPath = path.join(dir, "approvals.json");
  const options = { dir, approvalsPath };

  const exported = await exportChats(chat(), { apiKey: "test-key", fetchFn: stubModel() });
  const written = writeChatsExport(exported, dir);
  assert.equal(written.chatHash, "abcd1234abcd1234");
  const review = fs.readFileSync(written.markdownPath, "utf8");
  assert.match(review, /# Training data review: Fix tests/);
  assert.match(review, /\[DROPPED:third_party\]/);
  assert.match(review, /vault chats approve abcd1234abcd1234/);

  assert.deepEqual(checkChatsApproval("abcd1234abcd1234", options), { approved: false, reason: "not approved" });
  assert.throws(() => approveChats("abcd1234abcd1234", [" "], options), /Name everyone/);

  const approval = approveChats("abcd1234abcd1234", ["Kunal", "Tyra"], options);
  assert.equal(approval.sha256, written.sha256);
  assert.equal(checkChatsApproval("abcd1234abcd1234", options).approved, true);

  fs.appendFileSync(written.jsonlPath, "{\"sneaky\":\"edit\"}\n");
  assert.deepEqual(checkChatsApproval("abcd1234abcd1234", options), {
    approved: false,
    reason: "the file changed after it was approved",
  });
});

test("vault chats export writes the JSONL and review copy, and approve signs it off with consent", async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vault-chats-cli-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const repoRoot = path.join(tmp, "repo");
  fs.mkdirSync(repoRoot, { recursive: true });

  const saved = { config: process.env.CLAUDE_CONFIG_DIR, codex: process.env.CODEX_HOME, key: process.env.OPENAI_API_KEY };
  t.after(() => {
    for (const [name, value] of [["CLAUDE_CONFIG_DIR", saved.config], ["CODEX_HOME", saved.codex], ["OPENAI_API_KEY", saved.key]] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  process.env.CLAUDE_CONFIG_DIR = path.join(tmp, "claude");
  process.env.CODEX_HOME = path.join(tmp, "codex");
  process.env.OPENAI_API_KEY = "test-key";
  // Without --source, the CLI finds this repo's Claude Code and Codex chats together (BMC-78).
  const rollout = fs.readFileSync(new URL("fixtures/codex-rollout.jsonl", import.meta.url), "utf8").replaceAll("/Users/fakeuser/buymychat", repoRoot);
  fs.mkdirSync(path.join(tmp, "codex", "sessions"), { recursive: true });
  fs.writeFileSync(path.join(tmp, "codex", "sessions", "rollout-2026-12-06T10-00-00-x.jsonl"), rollout);

  const projectDir = claudeCodeProjectDir(repoRoot);
  fs.mkdirSync(projectDir, { recursive: true });
  const base = { sessionId: "cli-sess", cwd: repoRoot, gitBranch: "main" };
  fs.writeFileSync(
    path.join(projectDir, "cli-sess.jsonl"),
    [
      { ...base, type: "user", uuid: "u1", parentUuid: null, timestamp: "2026-12-05T10:00:00Z", message: { role: "user", content: "Add a test" } },
      { ...base, type: "assistant", uuid: "a1", parentUuid: "u1", timestamp: "2026-12-05T10:00:01Z",
        message: { id: "m1", role: "assistant", content: [{ type: "text", text: "Added it." }] } },
      { type: "ai-title", aiTitle: "Add a test", sessionId: "cli-sess" },
    ].map((record) => JSON.stringify(record)).join("\n") + "\n",
  );

  const logs: string[] = [];
  const origLog = console.log;
  console.log = (...args: unknown[]) => logs.push(args.map(String).join(" "));
  let exportCode: number;
  let approveCode: number;
  let hash: string;
  try {
    exportCode = await runCli(["chats", "export", "--repo", repoRoot], { fetchFn: stubModel() });
    const exported = JSON.parse(logs.join("\n")) as { exported: Array<{ chatHash: string; review: string; jsonl: string }>; refused: number };
    assert.equal(exported.refused, 0);
    assert.deepEqual(exported.exported.map((e) => e.chatHash), [chatHash("claude-code", "cli-sess"), chatHash("codex", "0199aaaa-1111-7222-8333-444455556666")]);
    hash = exported.exported[0]!.chatHash;
    assert.ok(fs.existsSync(path.join(repoRoot, exported.exported[0]!.review)));
    assert.ok(fs.existsSync(path.join(repoRoot, exported.exported[0]!.jsonl)));
    logs.length = 0;
    approveCode = await runCli(["chats", "approve", hash, "--consent", "Kunal,Tyra", "--repo", repoRoot]);
  } finally {
    console.log = origLog;
  }
  assert.equal(exportCode, 0);
  assert.equal(approveCode, 0);
  assert.match(logs.join("\n"), /sells the whole chat/, "approving warns that the whole chat is sold");
  const approvals = JSON.parse(fs.readFileSync(path.join(repoRoot, "data", "chat-approvals.json"), "utf8"));
  assert.deepEqual(approvals.find((a: { chatHash: string }) => a.chatHash === hash)?.consent, ["Kunal", "Tyra"]);
  assert.equal(
    checkChatsApproval(hash, { dir: path.join(repoRoot, "data", "chats"), approvalsPath: path.join(repoRoot, "data", "chat-approvals.json") }).approved,
    true,
  );
});

test("an upload reads back only this chat's chats-v1 records, and the leak scanner runs on them again", async () => {
  const { jsonl } = await exportChats(chat(), { apiKey: "test-key", fetchFn: stubModel() });
  const records = parseChatsJsonl(jsonl, "abcd1234abcd1234");
  assert.equal(records.length, 2);
  // An export and a buyer's saved download are the same file, byte for byte.
  assert.equal(chatsJsonl(records), jsonl);
  assert.deepEqual(scanChatsRecords(records), []);

  assert.throws(() => parseChatsJsonl(jsonl, "ffff0000ffff0000"), /record of the chat ffff0000ffff0000/);
  assert.throws(() => parseChatsJsonl(`${jsonl}not json\n`, "abcd1234abcd1234"), /Line 3 is not JSON/);
  const sideOnly = jsonl.trim().split("\n")[1]!;
  assert.throws(() => parseChatsJsonl(sideOnly, "abcd1234abcd1234"), /exactly one main record/);

  const leaky = records.map((r, i) => (i === 0 ? { ...r, messages: [{ role: "user" as const, content: "key 0x" + "ab".repeat(32) }] } : r));
  assert.ok(scanChatsRecords(leaky).length > 0, "a key that got past redaction is caught on upload");
});

test("the licence that ships with Chats is the one in docs/licence", () => {
  const doc = fs.readFileSync(new URL("../../../docs/licence/buymychat-chats-v1.md", import.meta.url), "utf8");
  assert.equal(CHATS_LICENCE_TEXT, doc);
});
