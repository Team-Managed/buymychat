import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { dropThirdPartyOutput } from "../src/chats-core.ts";
import { discoverCodexChats, readCodexFile } from "../src/codex.ts";
import { codexWorkingFolder, parseCodexLines } from "../src/codex-core.ts";
import { chatHash } from "../src/parse-core.ts";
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

test("discovery keeps only Codex chats run in this repo, reading compressed and plain rollouts", async (t) => {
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
