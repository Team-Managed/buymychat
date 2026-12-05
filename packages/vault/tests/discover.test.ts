import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import {
  claudeCodeProjectDir,
  discoverClaudeCodeSessions,
  discoverProjectSessions,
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

test("discoverProjectSessions accepts explicit chats only when they are in the project allowlist", async (t) => {
  const tmp = makeTempDir(t);
  const appDataDir = path.join(tmp, "app");
  const repoRoot = path.join(tmp, "buymychat");
  const allowlistPath = path.join(repoRoot, "data", "sessions.json");
  // Both chats mention the repo path; only the allowlisted one belongs to this project.
  const mentionsRepo = `{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","content":"Open ${path.join(repoRoot, "README.md").replaceAll("\\", "\\\\")}"}\n`;
  const ours = writeTranscript(appDataDir, "conv-ours", "transcript_full.jsonl", mentionsRepo);
  const other = writeTranscript(appDataDir, "conv-other-project", "transcript_full.jsonl", mentionsRepo);
  writeAllowlist(allowlistPath, "proj-bmc", [
    { sessionId: "conv-ours", sessionHash: chatHash("local-agent", "conv-ours"), projectId: "proj-bmc", transcriptPath: ours },
  ]);

  const result = await discoverProjectSessions({
    repoRoot,
    appDataDir,
    allowlistPath,
    projectId: "proj-bmc",
    conversationIds: ["conv-other-project"],
    files: [ours, other],
  });

  assert.deepEqual(result.sessions.map((s) => s.sessionId), ["conv-ours"]);
  assert.deepEqual(result.skipped.map((s) => s.id), ["conv-other-project", "conv-other-project"]);
  assert.match(result.skipped[0]!.reason, /allowlist/);
});

test("discoverProjectSessions refuses ConversationService query when projectId is missing", async (t) => {
  const tmp = makeTempDir(t);
  await assert.rejects(
    () =>
      discoverProjectSessions({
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

test("discoverProjectSessions queries ConversationService filtered by projectId, persists allowlist, and falls back offline", async (t) => {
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

  const online = await discoverProjectSessions({
    repoRoot,
    appDataDir,
    allowlistPath,
    projectId: "proj-bmc",
    lsAddress: `127.0.0.1:${addr.port}`,
    csrfToken: "csrf-test",
  });

  assert.equal(online.source, "conversation-service");
  assert.equal(online.sessions.length, 2);
  assert.equal(online.sessions[0]?.transcriptPath, path1);
  assert.equal(online.sessions[0]?.title, "Session 1");
  assert.equal(requests.length, 2);
  assert.equal(requests[0]?.url, "/product.v1.ConversationService/ListConversations");
  assert.equal((requests[0]?.body as { projectId?: string }).projectId, "proj-bmc");
  assert.equal(requests[0]?.csrf, "csrf-test");
  assert.equal(fs.existsSync(allowlistPath), true);

  const offline = await discoverProjectSessions({
    repoRoot,
    appDataDir,
    allowlistPath,
    projectId: "proj-bmc",
    lsAddress: "",
    csrfToken: "",
  });

  assert.equal(offline.source, "allowlist");
  assert.equal(offline.sessions.length, 2);
});

test("discoverProjectSessions skips explicit files outside the repository without leaking content", async (t) => {
  const tmp = makeTempDir(t);
  const repoRoot = path.join(tmp, "buymychat");
  const unrelated = path.join(tmp, "other-secret.jsonl");
  fs.writeFileSync(unrelated, '{"content":"TOP_SECRET_OTHER_PROJECT"}\n', "utf8");

  const result = await discoverProjectSessions({
    repoRoot,
    appDataDir: tmp,
    allowlistPath: path.join(repoRoot, "data", "sessions.json"),
    files: [unrelated],
  });

  assert.equal(result.source, "explicit");
  assert.equal(result.sessions.length, 0);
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

test("discoverClaudeCodeSessions lists this repo's sessions and skips anything outside its folder", (t) => {
  const tmp = makeTempDir(t);
  const projectDir = path.join(tmp, "projects", "-Users-demo-buymychat");
  const otherProject = path.join(tmp, "projects", "-Users-demo-other-client");
  fs.mkdirSync(path.join(projectDir, "s2", "subagents"), { recursive: true });
  fs.mkdirSync(otherProject, { recursive: true });
  // The id comes from inside each file, never from its name; a file without one is skipped.
  for (const name of ["s2.jsonl", "s1.jsonl", "notes.txt", "s2/subagents/agent-1.jsonl"]) {
    fs.writeFileSync(path.join(projectDir, name), `{"type":"user","sessionId":"inner-${name.slice(0, 2)}"}\n`, "utf8");
  }
  fs.writeFileSync(path.join(projectDir, "s3.jsonl"), "{}\n", "utf8");
  const foreign = path.join(otherProject, "x.jsonl");
  fs.writeFileSync(foreign, "{}\n", "utf8");

  const all = discoverClaudeCodeSessions({ projectDir });
  assert.equal(all.source, "claude-code");
  assert.deepEqual(all.sessions.map((s) => s.sessionId), ["inner-s1", "inner-s2"]);
  assert.equal(all.sessions[0]?.sessionHash, chatHash("claude-code", "inner-s1"));
  assert.equal(all.sessions[0]?.transcriptPath, path.join(projectDir, "s1.jsonl"));
  assert.deepEqual(all.skipped.map((s) => [s.id, /no session id/.test(s.reason)]), [["s3", true]]);

  const picked = discoverClaudeCodeSessions({
    projectDir,
    conversationIds: ["s1", "../-Users-demo-other-client/x", "missing"],
    files: [foreign],
  });
  assert.equal(picked.source, "explicit");
  assert.deepEqual(picked.sessions.map((s) => s.sessionId), ["inner-s1"]);
  assert.deepEqual(
    picked.skipped.map((s) => [s.id, s.reason.startsWith("Not a session file")]),
    [["x", true], ["missing", false], ["x", true]],
  );

  assert.throws(() => discoverClaudeCodeSessions({ projectDir: path.join(tmp, "nope") }), /Start Claude Code from the repo root/);
});
