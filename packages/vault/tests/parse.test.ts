import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { hashSessionId, parseSession, parseSessionWithMeta, parseTranscriptLines } from "../src/parse.ts";

test("hashSessionId produces a stable 16-char sha256 prefix", () => {
  const hash = hashSessionId("11111111-2222-4333-8444-555555555555");
  assert.equal(hash.length, 16);
  assert.match(hash, /^[0-9a-f]{16}$/);
  assert.equal(hash, hashSessionId("11111111-2222-4333-8444-555555555555"));
  assert.notEqual(hash, hashSessionId("aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee"));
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
  assert.equal(turns[0]?.sessionHash, hashSessionId("sess-1"));
  assert.equal(turns[0]?.gitBranch, "tyra/bmc-10");
  assert.equal(turns[0]?.cwdRel, ".");
  assert.equal(turns[0]?.synthetic, false);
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

test("parseSession derives conversation ID from session transcript path", (t) => {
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

  const turns = parseSession(filePath, { source: "local-agent" });
  assert.equal(turns.length, 1);
  assert.equal(turns[0]?.sessionHash, hashSessionId(convId));

  const parsed = parseSessionWithMeta(filePath, { source: "local-agent" });
  assert.equal(parsed.meta.sessionId, convId);
  assert.equal(parsed.meta.source, "local-agent");
  assert.equal(parsed.meta.synthetic, false);
});
