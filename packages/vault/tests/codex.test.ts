import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import type { TestContext } from "node:test";
import { dropThirdPartyOutput, exportChatsCore } from "../src/chats-core.ts";
import { discoverCodexChats, NEEDS_ZSTD, readCodexFile } from "../src/codex.ts";
import { codexWorkingFolder, parseCodexLines } from "../src/codex-core.ts";
import { chatHash, detectSource } from "../src/parse-core.ts";
import { parseChatFileWithMeta } from "../src/parse.ts";
import { discoverChats } from "../src/sources.ts";
import { codexSource } from "../src/sources-core.ts";

// Codex (BMC-78). The fixture is synthetic: a made-up rollout in Codex's record format.
const FIXTURE = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures/codex-rollout.jsonl");
const SESSION = "0199aaaa-1111-7222-8333-444455556666";
const REPO = "/Users/fakeuser/buymychat";
const lines = fs.readFileSync(FIXTURE, "utf8").split("\n");

test("a Codex rollout becomes our turns: the person, the replies, tool calls and outputs, nothing else", () => {
  const { turns, sessionId } = parseCodexLines(lines, { repoRoot: REPO, synthetic: true });
  assert.equal(sessionId, SESSION);
  assert.deepEqual(
    turns.map((t) => [t.role, t.toolName ?? null, t.parentId, t.text.slice(0, 30)]),
    [
      ["user", null, null, "Why does the parser drop think"],
      ["assistant", "shell", "msg_u1", ""],
      ["tool_result", null, "fc_1", "parse-core.ts: thinking blocks"],
      ["assistant", "apply_patch", `${SESSION}:8`, ""],
      ["tool_result", null, "ctc_1", "Done!"],
      ["assistant", "mcp__linear__get_issue", `${SESSION}:10`, ""],
      ["tool_result", null, "fc_2", "THIRD PARTY ISSUE TEXT"],
      ["assistant", null, `${SESSION}:12`, "Thinking blocks are private, s"],
    ],
  );
  const all = JSON.stringify(turns);
  for (const dropped of ["DEVELOPER PROMPT", "environment_context", "SYNTHETIC RULES", "ENCRYPTED REASONING", "DUPLICATE OF THE REPLY", "BASE INSTRUCTIONS"]) {
    assert.equal(all.includes(dropped), false, dropped);
  }
  assert.deepEqual(turns[1]!.toolInput, { command: ["rg", "thinking"] });
  assert.deepEqual(turns.at(-1)!.usage, { input: 1200, output: 80 });
  assert.equal(turns[0]!.cwdRel, "packages/vault"); // from turn_context
  assert.ok(turns.every((t) => t.synthetic && t.chatHash === chatHash("codex", SESSION)));
  // The id is codex + the session id read inside the file: not the file name, and not Claude Code's id for it.
  assert.notEqual(chatHash("codex", SESSION), chatHash("claude-code", SESSION));
  assert.throws(() => parseCodexLines(lines.slice(1)), /no session id/);
  assert.deepEqual(codexSource.parse(lines, { repoRoot: REPO, synthetic: true }).turns, turns);
});

test("Codex's Chats allow list keeps the terminal and patches, and drops MCP output", () => {
  const { turns } = codexSource.parse(lines);
  const kept = dropThirdPartyOutput(turns, codexSource.localTools).turns.filter((t) => t.role === "tool_result").map((t) => t.text);
  assert.deepEqual(kept, ["parse-core.ts: thinking blocks are dropped", "Done!", "[DROPPED:third_party]"]);
});

/** A fake CODEX_HOME beside a fake repo, with our chats, other repos' chats, and files that can't be read. */
function fakeCodex(t: TestContext) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bmc-codex-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const repo = path.join(tmp, "buymychat");
  fs.mkdirSync(path.join(repo, "packages"), { recursive: true });
  const codexDir = path.join(tmp, "codex");
  const rollout = (cwd: string, id: string) => lines.join("\n").replaceAll(REPO, cwd).replaceAll(SESSION, id);
  const write = (rel: string, text: string, zst: boolean) => {
    const file = path.join(codexDir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, zst ? zlib.zstdCompressSync(Buffer.from(text)) : text);
    return file;
  };
  const ours = write("sessions/2026/12/06/rollout-2026-12-06T10-00-00-file-name-id.jsonl.zst", rollout(repo, "ours-1"), true);
  write("archived_sessions/rollout-2026-12-05T09-00-00-x.jsonl", rollout(path.join(repo, "packages"), "ours-2"), false);
  write("sessions/2026/12/06/rollout-2026-12-06T11-00-00-y.jsonl.zst", rollout(`${repo}-old`, "lookalike"), true); // starts the same way
  write("sessions/2026/12/06/rollout-2026-12-06T12-00-00-z.jsonl.zst", rollout("/Users/fakeuser/other-repo", "other"), true);
  write("sessions/2026/12/06/notes.txt", "not a rollout", false);
  // A rollout we can't read (no permission) or decompress is passed over; it never crashes the import.
  fs.chmodSync(write("sessions/2026/12/06/rollout-2026-12-06T13-00-00-locked.jsonl.zst", rollout(repo, "locked"), true), 0o000);
  write("sessions/2026/12/06/rollout-2026-12-06T14-00-00-broken.jsonl.zst", "not zstd at all", false);
  return { repo, codexDir, ours, other: path.join(codexDir, "sessions/2026/12/06/rollout-2026-12-06T12-00-00-z.jsonl.zst") };
}

test("discovery keeps only Codex chats run in this repo, reading compressed and plain rollouts", async (t) => {
  const { repo, codexDir, ours } = fakeCodex(t);
  const found = await discoverCodexChats({ repoRoot: repo, codexDir });
  assert.equal(found.source, "codex");
  assert.deepEqual(found.chats.map((c) => c.sessionId).sort(), ["ours-1", "ours-2"]);
  assert.deepEqual(found.skipped, [], "other repos' chats aren't even listed");
  const first = found.chats.find((c) => c.sessionId === "ours-1")!;
  assert.equal(first.chatHash, chatHash("codex", "ours-1"));
  assert.equal(first.transcriptPath, ours);
  const text = readCodexFile(ours);
  assert.equal(codexWorkingFolder(text.split("\n")), repo);
  assert.equal(codexSource.parse(text.split("\n")).turns.length, 8);
});

test("a Codex chat imports by path like any other: detected, read from .zst, and its Chats keep the terminal", async (t) => {
  const { repo, codexDir, ours, other } = fakeCodex(t);
  const text = readCodexFile(ours);
  assert.equal(detectSource(text), "codex");
  assert.equal(detectSource('{"sessionId":"x","type":"user"}\n'), "claude-code");
  const parsed = parseChatFileWithMeta(ours, { source: "codex", repoRoot: repo, synthetic: true });
  assert.deepEqual([parsed.meta.source, parsed.meta.sessionId, parsed.meta.chatHash], ["codex", "ours-1", chatHash("codex", "ours-1")]);
  assert.equal(parsed.turns.length, 8);

  // The Chats export uses Codex's own allow list: the terminal's output stays, an MCP tool's is dropped.
  const exported = await exportChatsCore(parsed, {
    modelCall: async () => ({ finishReason: "stop", content: JSON.stringify({ findings: [], tokens: [] }), refusal: undefined, inputTokens: 0, outputTokens: 0 }),
  });
  assert.equal(exported.jsonl.includes("thinking blocks are dropped"), true);
  assert.equal(exported.jsonl.includes("THIRD PARTY ISSUE TEXT"), false);

  // Named files are checked the same way, and the ones from another repo are reported.
  const named = await discoverCodexChats({ repoRoot: repo, codexDir, files: [ours, other] });
  assert.deepEqual([named.source, named.chats.map((c) => c.sessionId)], ["explicit", ["ours-1"]]);
  assert.deepEqual(named.skipped.map((s) => s.reason), ["Not started in this repo or one of its worktrees"]);
});

test("on Node without zstd (before 22.15), .zst chats are skipped with one clear message, never a crash", async (t) => {
  const { repo, codexDir, ours } = fakeCodex(t);
  const real = zlib.zstdDecompressSync;
  (zlib as { zstdDecompressSync?: unknown }).zstdDecompressSync = undefined;
  t.after(() => {
    zlib.zstdDecompressSync = real;
  });
  const found = await discoverCodexChats({ repoRoot: repo, codexDir });
  assert.deepEqual(found.chats.map((c) => c.sessionId), ["ours-2"], "the plain .jsonl chat still imports");
  assert.deepEqual(found.skipped, [{ id: "5 .jsonl.zst file(s)", reason: NEEDS_ZSTD }]);
  assert.throws(() => readCodexFile(ours), new RegExp(NEEDS_ZSTD));
});

test("without a source, import finds Codex chats even in a repo with no Claude Code chats, and names each one's agent", async (t) => {
  const { repo, codexDir, ours } = fakeCodex(t);
  const saved = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = path.join(codexDir, "no-claude-here");
  t.after(() => {
    if (saved === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = saved;
  });
  const found = await discoverChats({ repoRoot: repo, codexDir });
  assert.equal(found.source, "detect");
  assert.deepEqual(found.chats.map((c) => [c.sessionId, c.source]).sort(), [["ours-1", "codex"], ["ours-2", "codex"]]);
  const named = await discoverChats({ repoRoot: repo, codexDir, files: [ours] });
  assert.deepEqual([named.source, named.chats.map((c) => c.sessionId)], ["explicit", ["ours-1"]]);
  await assert.rejects(discoverChats({ repoRoot: repo, codexDir, source: "claude-code" }), /No Claude Code chats/);
  // A named Claude Code file is never dropped quietly, even when a named Codex file is found.
  await assert.rejects(discoverChats({ repoRoot: repo, codexDir, files: [ours, path.join(repo, "s1.jsonl")] }), /No Claude Code chats/);
});
