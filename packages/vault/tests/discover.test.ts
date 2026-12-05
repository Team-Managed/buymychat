import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import {
  claudeCodeProjectDir,
  discoverClaudeCodeChats,
  discoverAntigravityChats,
  resolveTranscriptFile,
  writeAllowlist,
} from "../src/discover.ts";
import { chatHash } from "../src/parse.ts";

function makeTempDir(t: test.TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vault-discover-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeTranscript(
  appDataDir: string,
  conversationId: string,
  filename: "transcript_full.jsonl" | "transcript.jsonl",
  content: string,
): string {
  const logDir = path.join(appDataDir, "brain", conversationId, ".system_generated", "logs");
  fs.mkdirSync(logDir, { recursive: true });
  const filePath = path.join(logDir, filename);
  fs.writeFileSync(filePath, content, "utf8");
  return filePath;
}

test("resolveTranscriptFile prefers transcript_full.jsonl over transcript.jsonl", (t) => {
  const appDataDir = makeTempDir(t);
  const id = "conv-pref";
  const compact = writeTranscript(appDataDir, id, "transcript.jsonl", "{}\n");
  assert.equal(resolveTranscriptFile(id, appDataDir), compact);

  const full = writeTranscript(appDataDir, id, "transcript_full.jsonl", "{}\n");
  assert.equal(resolveTranscriptFile(id, appDataDir), full);
});

test("discoverAntigravityChats accepts explicit chats only when they are in the project allowlist", async (t) => {
  const tmp = makeTempDir(t);
  const appDataDir = path.join(tmp, "app");
  const repoRoot = path.join(tmp, "buymychat");
  const allowlistPath = path.join(repoRoot, "data", "sessions.json");
  // Both chats mention the repo path; only the allowlisted one belongs to this project.
  const mentionsRepo = `{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","content":"Open ${path.join(repoRoot, "README.md").replaceAll("\\", "\\\\")}"}\n`;
  const ours = writeTranscript(appDataDir, "conv-ours", "transcript_full.jsonl", mentionsRepo);
  const other = writeTranscript(appDataDir, "conv-other-project", "transcript_full.jsonl", mentionsRepo);
  writeAllowlist(allowlistPath, "proj-bmc", [
    { sessionId: "conv-ours", chatHash: chatHash("local-agent", "conv-ours"), projectId: "proj-bmc", transcriptPath: ours },
  ]);

  const result = await discoverAntigravityChats({
    repoRoot,
    appDataDir,
    allowlistPath,
    projectId: "proj-bmc",
    conversationIds: ["conv-other-project"],
    files: [ours, other],
  });

  assert.deepEqual(result.chats.map((s) => s.sessionId), ["conv-ours"]);
  assert.deepEqual(result.skipped.map((s) => s.id), ["conv-other-project", "conv-other-project"]);
  assert.match(result.skipped[0]!.reason, /allowlist/);
});

test("discoverAntigravityChats refuses ConversationService query when projectId is missing", async (t) => {
  const tmp = makeTempDir(t);
  await assert.rejects(
    () =>
      discoverAntigravityChats({
        repoRoot: tmp,
        appDataDir: tmp,
        allowlistPath: path.join(tmp, "data", "sessions.json"),
        lsAddress: "127.0.0.1:9999",
        csrfToken: "tok",
        projectId: "",
      }),
    /projectId/i,
  );
});

test("discoverAntigravityChats queries ConversationService filtered by projectId, persists allowlist, and falls back offline", async (t) => {
  const tmp = makeTempDir(t);
  const appDataDir = path.join(tmp, "app");
  const repoRoot = path.join(tmp, "buymychat");
  const allowlistPath = path.join(repoRoot, "data", "sessions.json");

  const conv1 = "conv-1";
  const conv2 = "conv-2";
  const path1 = writeTranscript(
    appDataDir,
    conv1,
    "transcript_full.jsonl",
    `{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","content":"<USER_REQUEST>Hi</USER_REQUEST>"}\n`,
  );
  writeTranscript(
    appDataDir,
    conv2,
    "transcript.jsonl",
    `{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","content":"<USER_REQUEST>Two</USER_REQUEST>"}\n`,
  );

  const requests: Array<{ url: string | undefined; body: unknown; csrf: string | string[] | undefined }> = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const parsedBody: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      requests.push({
        url: req.url,
        body: parsedBody,
        csrf: req.headers["x-antigravity-csrf-token"],
      });
      res.writeHead(200, { "Content-Type": "application/json" });
      const pageToken = (parsedBody as { pageToken?: string }).pageToken;
      if (!pageToken) {
        res.end(
          JSON.stringify({
            conversations: [
              {
                id: conv1,
                metadata: { projectId: "proj-bmc", createTime: "2026-12-03T19:48:00Z" },
                annotations: { title: "Session 1" },
                state: { summary: "First session", updateTime: "2026-12-03T19:50:00Z" },
              },
            ],
            nextPageToken: "page-2",
          }),
        );
      } else {
        res.end(
          JSON.stringify({
            conversations: [
              {
                id: conv2,
                metadata: { projectId: "proj-bmc", createTime: "2026-12-03T20:00:00Z" },
                annotations: { title: "Session 2" },
                state: { summary: "Second session", updateTime: "2026-12-03T20:05:00Z" },
              },
            ],
          }),
        );
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  t.after(() => server.close());
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");

  const online = await discoverAntigravityChats({
    repoRoot,
    appDataDir,
    allowlistPath,
    projectId: "proj-bmc",
    lsAddress: `127.0.0.1:${addr.port}`,
    csrfToken: "csrf-test",
  });

  assert.equal(online.source, "conversation-service");
  assert.equal(online.chats.length, 2);
  assert.equal(online.chats[0]?.transcriptPath, path1);
  assert.equal(online.chats[0]?.title, "Session 1");
  assert.equal(requests.length, 2);
  assert.equal(requests[0]?.url, "/product.v1.ConversationService/ListConversations");
  assert.equal((requests[0]?.body as { projectId?: string }).projectId, "proj-bmc");
  assert.equal(requests[0]?.csrf, "csrf-test");
  assert.equal(fs.existsSync(allowlistPath), true);

  const offline = await discoverAntigravityChats({
    repoRoot,
    appDataDir,
    allowlistPath,
    projectId: "proj-bmc",
    lsAddress: "",
    csrfToken: "",
  });

  assert.equal(offline.source, "allowlist");
  assert.equal(offline.chats.length, 2);
});

test("discoverAntigravityChats skips explicit files outside the repository without leaking content", async (t) => {
  const tmp = makeTempDir(t);
  const repoRoot = path.join(tmp, "buymychat");
  const unrelated = path.join(tmp, "other-secret.jsonl");
  fs.writeFileSync(unrelated, '{"content":"TOP_SECRET_OTHER_PROJECT"}\n', "utf8");

  const result = await discoverAntigravityChats({
    repoRoot,
    appDataDir: tmp,
    allowlistPath: path.join(repoRoot, "data", "sessions.json"),
    files: [unrelated],
  });

  assert.equal(result.source, "explicit");
  assert.equal(result.chats.length, 0);
  assert.equal(result.skipped.length, 1);
  assert.equal(JSON.stringify(result).includes("TOP_SECRET_OTHER_PROJECT"), false);
});

test("claudeCodeProjectDir maps the repo path to Claude Code's per-repo folder", (t) => {
  const previous = process.env.CLAUDE_CONFIG_DIR;
  t.after(() => {
    if (previous === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = previous;
  });
  process.env.CLAUDE_CONFIG_DIR = path.join(os.tmpdir(), "claude-config");

  const dir = claudeCodeProjectDir("/Users/demo/Agentic-Markets");
  assert.equal(path.dirname(dir), path.join(os.tmpdir(), "claude-config", "projects"));
  assert.match(path.basename(dir), /-Users-demo-Agentic-Markets$/);
});

/** A Claude Code chat file: a metadata line without `cwd`, then a message line that records where it started. */
function writeClaudeChat(projectsDir: string, startFolder: string, id: string, text = "hi"): string {
  const folder = path.join(projectsDir, startFolder.replace(/[^A-Za-z0-9]/g, "-"));
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, `${id}.jsonl`);
  const lines = [
    { type: "mode", sessionId: `inner-${id}` },
    { type: "user", sessionId: `inner-${id}`, cwd: startFolder, message: { role: "user", content: text } },
  ];
  fs.writeFileSync(file, lines.map((line) => JSON.stringify(line)).join("\n") + "\n", "utf8");
  return file;
}

function git(cwd: string, ...args: string[]): void {
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], {
    cwd,
    stdio: "ignore",
  });
}

test("discoverClaudeCodeChats lists this repo's chats and skips anything outside its folders", (t) => {
  const tmp = makeTempDir(t);
  const projectsDir = path.join(tmp, "projects");
  const repoRoot = path.join(tmp, "büymychat");
  writeClaudeChat(projectsDir, repoRoot, "s2");
  const s1 = writeClaudeChat(projectsDir, repoRoot, "s1");
  const projectDir = path.dirname(s1);
  fs.mkdirSync(path.join(projectDir, "s2", "subagents"), { recursive: true });
  fs.writeFileSync(path.join(projectDir, "notes.txt"), "{}\n", "utf8");
  fs.writeFileSync(path.join(projectDir, "s2", "subagents", "agent-1.jsonl"), "{}\n", "utf8");
  // The id comes from inside each file, never from its name; a file without one is skipped.
  fs.writeFileSync(path.join(projectDir, "s3.jsonl"), `${JSON.stringify({ type: "user", cwd: repoRoot })}\n`, "utf8");
  // No start folder inside: skipped before its id is read.
  fs.writeFileSync(path.join(projectDir, "s4.jsonl"), '{"type":"mode","sessionId":"inner-s4"}\n', "utf8");
  // A start folder that crosses the reader's 64 KB chunk edge, with the repo's "ü" split between the chunks.
  const head = '{"type":"user","sessionId":"inner-edge","pad":"';
  const tail = `","cwd":${JSON.stringify(repoRoot)}}`;
  const pad = "a".repeat(64 * 1024 - 1 - head.length - Buffer.byteLength(tail.slice(0, tail.indexOf("ü"))));
  fs.writeFileSync(path.join(projectDir, "edge.jsonl"), `${head}${pad}${tail}\n`, "utf8");
  // A file that can't be opened is skipped; it doesn't stop the import.
  fs.writeFileSync(path.join(projectDir, "s5.jsonl"), "{}\n", "utf8");
  fs.chmodSync(path.join(projectDir, "s5.jsonl"), 0);
  const foreign = writeClaudeChat(projectsDir, path.join(tmp, "other-client"), "x");

  const all = discoverClaudeCodeChats({ repoRoot, projectsDir });
  assert.equal(all.source, "claude-code");
  assert.deepEqual(all.chats.map((s) => s.sessionId), ["inner-edge", "inner-s1", "inner-s2"]);
  assert.equal(all.chats[1]?.chatHash, chatHash("claude-code", "inner-s1"));
  assert.equal(all.chats[1]?.transcriptPath, s1);
  assert.deepEqual(all.skipped.map((s) => s.id), ["s3", "s4", "s5"]);
  assert.match(all.skipped[0]!.reason, /no session id/);
  assert.match(all.skipped[1]!.reason, /Not started in this repo/);

  const picked = discoverClaudeCodeChats({
    repoRoot,
    projectsDir,
    conversationIds: ["s1", `../${path.basename(path.dirname(foreign))}/x`, "missing"],
    files: [foreign],
  });
  assert.equal(picked.source, "explicit");
  assert.deepEqual(picked.chats.map((s) => s.sessionId), ["inner-s1"]);
  assert.deepEqual(
    picked.skipped.map((s) => [s.id, s.reason.startsWith("Not a chat file")]),
    [["x", true], ["missing", false], ["x", true]],
  );

  assert.throws(
    () => discoverClaudeCodeChats({ repoRoot: path.join(tmp, "nope"), projectsDir }),
    /Start Claude Code from the repo root/,
  );
});

test("discoverClaudeCodeChats finds worktree and subfolder chats but not a look-alike repo's", (t) => {
  // realpath: git prints real paths, and macOS's tmpdir is a symlink.
  const tmp = fs.realpathSync(makeTempDir(t));
  const projectsDir = path.join(tmp, "claude", "projects");
  const repoRoot = path.join(tmp, "Agentic-Markets");
  const worktree = path.join(tmp, "worktrees", "bmc-1-feature");
  fs.mkdirSync(repoRoot);
  git(repoRoot, "init", "-q");
  git(repoRoot, "commit", "-q", "--allow-empty", "-m", "init");
  git(repoRoot, "worktree", "add", "-q", "-b", "bmc-1", worktree);

  writeClaudeChat(projectsDir, repoRoot, "root");
  writeClaudeChat(projectsDir, path.join(repoRoot, "packages", "vault"), "subfolder");
  writeClaudeChat(projectsDir, worktree, "worktree");
  writeClaudeChat(projectsDir, path.join(worktree, "apps", "web"), "worktree-subfolder");
  // Same folder-name prefix as the repo, but another repo: its chat must never be listed.
  const lookAlike = writeClaudeChat(projectsDir, `${repoRoot}-old`, "old", "TOP_SECRET_OTHER_REPO");
  writeClaudeChat(projectsDir, path.join(tmp, "unrelated"), "unrelated");

  // Run from the worktree: git lists the main folder and every worktree either way.
  const all = discoverClaudeCodeChats({ repoRoot: worktree, projectsDir });
  assert.deepEqual(
    all.chats.map((s) => s.sessionId).sort(),
    ["inner-root", "inner-subfolder", "inner-worktree", "inner-worktree-subfolder"],
  );
  assert.deepEqual(all.skipped, [{ id: "old", reason: "Not started in this repo or one of its worktrees" }]);
  assert.equal(JSON.stringify(all).includes("TOP_SECRET_OTHER_REPO"), false);

  const picked = discoverClaudeCodeChats({
    repoRoot,
    projectsDir,
    conversationIds: ["worktree"],
    files: [lookAlike],
  });
  assert.deepEqual(picked.chats.map((s) => s.sessionId), ["inner-worktree"]);
  assert.deepEqual(picked.skipped.map((s) => s.id), ["old"]);
});
