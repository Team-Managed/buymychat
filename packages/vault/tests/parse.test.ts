import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  chatHash,
  parseClaudeCodeLines,
  parseSession,
  parseSessionWithMeta,
  parseTranscript,
  parseTranscriptLines,
} from "../src/parse.ts";
import { redact, scanForLeaks } from "../src/redact.ts";
import { deterministicNodeId } from "../src/db.ts";

// A fake Claude Code session in the real record format. All values are made up.
const CC_REPO = "/Users/fakeuser/buymychat";
const ccUsage = { input_tokens: 3, cache_creation_input_tokens: 200, cache_read_input_tokens: 1000, output_tokens: 50 };
const ccBase = { sessionId: "cc-sess", cwd: `${CC_REPO}/packages/vault`, gitBranch: "kunal/bmc-10" };
const claudeCodeFixture = [
  { type: "ai-title", aiTitle: "Old title", sessionId: "cc-sess" },
  { type: "session-owner", accountUuid: "acct-1111", organizationUuid: "org-2222", sessionId: "cc-sess" },
  { ...ccBase, type: "user", uuid: "u1", parentUuid: null, timestamp: "2026-12-04T10:00:00Z",
    message: { role: "user", content: `Mail fake.person@example.com, my key is in ${CC_REPO}-old/.env and /Users/fakeuser/.ssh` } },
  { ...ccBase, type: "attachment", uuid: "att1", parentUuid: "u1", attachment: { type: "file", content: "ATTACHMENT PAYLOAD" } },
  { ...ccBase, type: "assistant", uuid: "a1", parentUuid: "att1", timestamp: "2026-12-04T10:00:01Z",
    message: { id: "msg_1", role: "assistant", usage: ccUsage, content: [{ type: "thinking", thinking: "SECRET THINKING" }] } },
  { ...ccBase, type: "assistant", uuid: "a2", parentUuid: "a1", timestamp: "2026-12-04T10:00:02Z",
    message: { id: "msg_1", role: "assistant", usage: ccUsage, content: [{ type: "text", text: "Reading the key." }] } },
  { ...ccBase, type: "assistant", uuid: "a3", parentUuid: "a2", timestamp: "2026-12-04T10:00:03Z",
    message: { id: "msg_1", role: "assistant", usage: ccUsage,
      content: [{ type: "tool_use", id: "toolu_1", name: "Bash", input: { command: `cat ${CC_REPO}/README.md /Users/fakeuser/.env` } }] } },
  { ...ccBase, type: "user", uuid: "u2", parentUuid: "a3", timestamp: "2026-12-04T10:00:04Z", toolUseResult: { stdout: "DUPLICATE" },
    message: { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_1",
      content: [{ type: "text", text: "ANTHROPIC_API_KEY=sk-ant-api03-FAKEFAKEFAKE12345\nHEDERA_KEY=0x" + "ab".repeat(32) }, { type: "image", source: {} }] }] } },
  { ...ccBase, type: "user", uuid: "m1", parentUuid: "u2", isMeta: true, message: { role: "user", content: "META CAVEAT" } },
  { type: "api-request-blob", sessionId: "cc-sess", message: { content: [{ type: "text", text: "API BLOB" }] } },
  { ...ccBase, type: "user", uuid: "u3", parentUuid: "m1", isSidechain: true, timestamp: "2026-12-04T10:00:05Z",
    message: { role: "user", content: "Subagent task" } },
  { type: "ai-title", aiTitle: "Parse transcripts", sessionId: "cc-sess" },
].map((record) => JSON.stringify(record));

test("parseClaudeCodeLines keeps user, assistant and tool turns, links parents, and drops everything else", () => {
  const { turns, title } = parseClaudeCodeLines(claudeCodeFixture, { sessionId: "cc-sess", repoRoot: CC_REPO });

  assert.equal(title, "Parse transcripts");
  assert.deepEqual(
    turns.map((t) => [t.id, t.parentId, t.role, t.toolName ?? null]),
    [
      ["u1", null, "user", null],
      ["a2", "u1", "assistant", null], // parent skips the attachment and the thinking-only record
      ["a3", "a2", "assistant", "Bash"],
      ["u2", "a3", "tool_result", null],
      ["u3", "u2", "user", null], // the meta record in between is dropped
    ],
  );
  assert.deepEqual(turns[1]?.usage, { input: 1203, output: 50 });
  assert.equal(turns[2]?.usage, undefined); // same message id: usage is counted once
  assert.equal(turns[0]?.sessionHash, chatHash("claude-code", "cc-sess"));
  assert.equal(turns[0]?.cwdRel, "packages/vault");
  assert.equal(turns[0]?.gitBranch, "kunal/bmc-10");
  assert.equal(turns[4]?.isSidechain, true);
  assert.equal(turns[0]?.isSidechain, undefined);

  const serialized = JSON.stringify(turns);
  for (const dropped of ["SECRET THINKING", "acct-1111", "org-2222", "ATTACHMENT PAYLOAD", "META CAVEAT", "API BLOB", "DUPLICATE", "Old title"]) {
    assert.equal(serialized.includes(dropped), false, dropped);
  }
});

test("parseTranscript parses Claude Code JSONL text without a file path", () => {
  const turns = parseTranscript(claudeCodeFixture.join("\n"), { sessionId: "cc-sess" });
  const fromLines = parseClaudeCodeLines(claudeCodeFixture, { sessionId: "cc-sess" }).turns;
  assert.deepEqual(turns, fromLines);
});

test("Claude Code turns come out of redact with no email, home path or key", () => {
  const { turns } = parseClaudeCodeLines(claudeCodeFixture, { sessionId: "cc-sess", repoRoot: CC_REPO });
  const redacted = redact(turns, { repoRoot: CC_REPO }).turns;
  const serialized = JSON.stringify(redacted);

  assert.doesNotMatch(serialized, /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  assert.equal(serialized.includes("/Users/"), false);
  assert.doesNotMatch(serialized, /0x[0-9a-fA-F]{64}/);
  assert.equal(serialized.includes("sk-ant-"), false);
  assert.deepEqual(redacted[2]?.toolInput, { command: "cat README.md [REDACTED:path]" });
  assert.deepEqual(scanForLeaks(redacted), []);
});

test("parseSessionWithMeta reads a Claude Code session with its subagent chats and ai-title", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vault-cc-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "cc-sess.jsonl");
  fs.writeFileSync(file, claudeCodeFixture.join("\n") + "\n", "utf8");
  fs.mkdirSync(path.join(dir, "cc-sess", "subagents"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "cc-sess", "subagents", "agent-1.jsonl"),
    JSON.stringify({ ...ccBase, type: "user", uuid: "s1", parentUuid: null, isSidechain: true, message: { role: "user", content: "Explore the repo" } }) + "\n",
    "utf8",
  );

  const { meta, turns } = parseSessionWithMeta(file, { repoRoot: CC_REPO });
  assert.equal(meta.source, "claude-code");
  assert.equal(meta.sessionId, "cc-sess");
  assert.equal(meta.title, "Parse transcripts");
  assert.equal(turns.length, 6);
  assert.deepEqual(turns.at(-1)?.id, "s1");
  assert.equal(turns.at(-1)?.isSidechain, true);
});

test("a chat id hashes the source agent with its session id: stable, 16 hex characters, distinct per source", () => {
  assert.equal(deterministicNodeId("session", "title", "scope"), "95d3e0144aeb");
  const hash = chatHash("claude-code", "11111111-2222-4333-8444-555555555555");
  assert.match(hash, /^[0-9a-f]{16}$/);
  assert.equal(hash, chatHash("claude-code", "11111111-2222-4333-8444-555555555555"));
  assert.notEqual(hash, chatHash("claude-code", "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee"));
  // The same session id from two coding agents is two chats.
  assert.notEqual(hash, chatHash("local-agent", "11111111-2222-4333-8444-555555555555"));
});

test("a Claude Code chat's id comes from the sessionId inside the file, and a file without one is refused", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vault-chat-id-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const renamed = path.join(dir, "renamed-by-hand.jsonl");
  fs.writeFileSync(renamed, claudeCodeFixture.join("\n"));
  const { meta, turns } = parseSessionWithMeta(renamed);
  assert.equal(meta.sessionId, "cc-sess");
  assert.equal(meta.sessionHash, chatHash("claude-code", "cc-sess"));
  assert.equal(turns[0]?.sessionHash, meta.sessionHash);
  // A sessionId passed in from outside never overrides the file's own.
  assert.equal(parseTranscript(claudeCodeFixture.join("\n"), { sessionId: "other" })[0]?.sessionHash, meta.sessionHash);

  const bare = claudeCodeFixture.map((line) => JSON.stringify({ ...JSON.parse(line), sessionId: undefined }));
  assert.throws(() => parseTranscript(bare.join("\n")), /no session id inside/);
  assert.throws(() => parseTranscript("{}", { source: "local-agent" }), /conversation id/);
});

test("parseTranscriptLines extracts USER_REQUEST and strips metadata/settings wrappers", () => {
  const lines = [
    JSON.stringify({
      step_index: 0,
      source: "USER_EXPLICIT",
      type: "USER_INPUT",
      status: "DONE",
      created_at: "2026-12-03T19:49:00Z",
      content: [
        "<USER_REQUEST>",
        "Parse real transcripts locally",
        "</USER_REQUEST>",
        "<ADDITIONAL_METADATA>",
        "Active Document: c:\\Users\\Demo\\buymychat\\AGENTS.md",
        "</ADDITIONAL_METADATA>",
        "<USER_SETTINGS_CHANGE>",
        "The user changed setting Model Selection.",
        "</USER_SETTINGS_CHANGE>",
      ].join("\n"),
    }),
  ];

  const turns = parseTranscriptLines(lines, {
    sessionId: "sess-1",
    repoRoot: "c:\\Users\\Demo\\buymychat",
    gitBranch: "tyra/bmc-10",
  });

  assert.equal(turns.length, 1);
  assert.equal(turns[0]?.role, "user");
  assert.equal(turns[0]?.text, "Parse real transcripts locally");
  assert.equal(turns[0]?.parentId, null);
  assert.equal(turns[0]?.sessionHash, chatHash("local-agent", "sess-1"));
  assert.equal(turns[0]?.gitBranch, "tyra/bmc-10");
  assert.equal(turns[0]?.cwdRel, ".");
  assert.equal(turns[0]?.synthetic, false);
});

test("parseTranscript selects the local-agent parser from source", () => {
  const text = JSON.stringify({
    step_index: 0,
    source: "USER_EXPLICIT",
    type: "USER_INPUT",
    content: "<USER_REQUEST>Text-only parse</USER_REQUEST>",
  });
  const turns = parseTranscript(text, { source: "local-agent", sessionId: "text-session" });
  assert.equal(turns.length, 1);
  assert.equal(turns[0]?.text, "Text-only parse");
  assert.equal(turns[0]?.sessionHash, chatHash("local-agent", "text-session"));
});

test("parseTranscriptLines drops thinking, maps tool_calls and GENERIC outputs, and skips system/running/malformed lines", () => {
  const lines = [
    JSON.stringify({
      step_index: 0,
      source: "USER_EXPLICIT",
      type: "USER_INPUT",
      status: "DONE",
      created_at: "2026-12-03T20:13:05Z",
      content: "<USER_REQUEST>\nInspect README\n</USER_REQUEST>",
    }),
    "{broken-json-line-secret-value",
    JSON.stringify({
      step_index: 1,
      source: "SYSTEM",
      type: "SYSTEM_MESSAGE",
      status: "DONE",
      created_at: "2026-12-03T20:13:06Z",
      content: "System notice",
    }),
    JSON.stringify({
      step_index: 2,
      source: "MODEL",
      type: "PLANNER_RESPONSE",
      status: "DONE",
      created_at: "2026-12-03T20:13:07Z",
      model: "claude-sonnet-5-5",
      input_tokens: 1200,
      output_tokens: 180,
      thinking: "INTERNAL SECRET REASONING MUST NOT APPEAR",
      tool_calls: [
        { name: "read_file", args: { Path: "c:\\Users\\Demo\\buymychat\\README.md" } },
        { name: "run_command", args: { CommandLine: "\"git status\"" } },
      ],
    }),
    JSON.stringify({
      step_index: 3,
      source: "MODEL",
      type: "GENERIC",
      status: "RUNNING",
      created_at: "2026-12-03T20:13:08Z",
      content: "still running",
    }),
    JSON.stringify({
      step_index: 4,
      source: "MODEL",
      type: "GENERIC",
      status: "DONE",
      created_at: "2026-12-03T20:13:08Z",
      content: "# BuyMyChat",
    }),
    JSON.stringify({
      step_index: 5,
      source: "MODEL",
      type: "GENERIC",
      status: "CANCELED",
      created_at: "2026-12-03T20:13:09Z",
      content: "Step was canceled",
    }),
    JSON.stringify({
      step_index: 6,
      source: "MODEL",
      type: "PLANNER_RESPONSE",
      status: "DONE",
      created_at: "2026-12-03T20:13:10Z",
      input_tokens: 1400,
      output_tokens: 45,
      thinking: "More hidden thinking",
      content: "Done inspecting README.",
    }),
  ];

  const turns = parseTranscriptLines(lines, {
    sessionId: "sess-2",
    parentConversationId: "root-sess",
  });

  const serialized = JSON.stringify(turns);
  assert.equal(serialized.includes("INTERNAL SECRET REASONING"), false);
  assert.equal(serialized.includes("More hidden thinking"), false);
  assert.equal(serialized.includes("System notice"), false);
  assert.equal(serialized.includes("still running"), false);

  assert.equal(turns.length, 6);
  assert.equal(turns[0]?.role, "user");
  assert.equal(turns[0]?.isSidechain, true);

  assert.equal(turns[1]?.role, "assistant");
  assert.equal(turns[1]?.toolName, "read_file");
  assert.deepEqual(turns[1]?.toolInput, { Path: "c:\\Users\\Demo\\buymychat\\README.md" });
  assert.deepEqual(turns[1]?.usage, { input: 1200, output: 180 });
  assert.equal(turns[1]?.parentId, turns[0]?.id);

  assert.equal(turns[2]?.role, "assistant");
  assert.equal(turns[2]?.toolName, "run_command");
  assert.deepEqual(turns[2]?.toolInput, { CommandLine: "git status" });
  assert.equal(turns[2]?.usage, undefined);

  assert.equal(turns[3]?.role, "tool_result");
  assert.equal(turns[3]?.text, "# BuyMyChat");
  assert.equal(turns[3]?.parentId, turns[1]?.id);

  assert.equal(turns[4]?.role, "tool_result");
  assert.equal(turns[4]?.text, "Step was canceled");
  assert.equal(turns[4]?.parentId, turns[2]?.id);

  assert.equal(turns[5]?.role, "assistant");
  assert.equal(turns[5]?.text, "Done inspecting README.");
  assert.deepEqual(turns[5]?.usage, { input: 1400, output: 45 });
});

test("an Antigravity chat takes its conversation id from discovery, not from its path", (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "vault-parse-"));
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

  const convId = "11111111-2222-4333-8444-555555555555";
  const logDir = path.join(tmpRoot, "brain", convId, ".system_generated", "logs");
  fs.mkdirSync(logDir, { recursive: true });
  const filePath = path.join(logDir, "transcript_full.jsonl");
  fs.writeFileSync(
    filePath,
    JSON.stringify({
      step_index: 0,
      source: "USER_EXPLICIT",
      type: "USER_INPUT",
      status: "DONE",
      created_at: "2026-12-03T19:49:00Z",
      content: "<USER_REQUEST>\nHello\n</USER_REQUEST>",
    }) + "\n",
    "utf8",
  );

  assert.throws(() => parseSession(filePath, { source: "local-agent" }), /conversation id/);
  const turns = parseSession(filePath, { source: "local-agent", sessionId: convId });
  assert.equal(turns.length, 1);
  assert.equal(turns[0]?.sessionHash, chatHash("local-agent", convId));

  const parsed = parseSessionWithMeta(filePath, { source: "local-agent", sessionId: convId });
  assert.equal(parsed.meta.sessionId, convId);
  assert.equal(parsed.meta.source, "local-agent");
  assert.equal(parsed.meta.synthetic, false);
});
