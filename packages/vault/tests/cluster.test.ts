import { execFileSync } from "node:child_process";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { runCli } from "../src/cli.ts";
import {
  clusterSessionSignals,
  clusterSessions,
  collectSessionSignals,
  matchCommitsToFeatures,
  mergeFeatures,
  splitFeature,
  type CommitRecord,
} from "../src/cluster.ts";
import { listEdges, listNodes, openGraphDb } from "../src/db.ts";
import type { ParsedSession, Turn } from "../src/types.ts";

function makeSession(hash: string, title: string, file: string, hour: number): ParsedSession {
  const turns: Turn[] = [
    {
      id: `${hash}:t1`,
      parentId: null,
      sessionHash: hash,
      role: "assistant",
      text: `Updated ${file}`,
      toolName: "Edit",
      toolInput: { TargetFile: file },
      timestamp: `2026-12-04T${String(hour).padStart(2, "0")}:00:00Z`,
      gitBranch: "main",
      synthetic: false,
    },
  ];
  return {
    meta: {
      sessionId: hash,
      sessionHash: hash,
      title,
      transcriptPath: "local.jsonl",
      source: "local-agent",
      synthetic: false,
    },
    turns,
  };
}

test("session signals capture branch, edited files across TargetFile/AbsolutePath, and time from redacted turns", () => {
  const session = makeSession("session-a", "Vault graph clustering", "packages/vault/src/cluster.ts", 10);
  session.turns.push({
    id: "session-a:t2",
    parentId: "session-a:t1",
    sessionHash: "session-a",
    role: "assistant",
    text: "Read db",
    toolName: "read_file",
    toolInput: { AbsolutePath: "packages/vault/src/db.ts", Ignored: "[REDACTED:path]" },
    timestamp: "2026-12-04T10:05:00Z",
    synthetic: false,
  });
  const [signals] = collectSessionSignals([session]);
  assert.equal(signals?.branch, "main");
  assert.deepEqual(signals?.files, ["packages/vault/src/cluster.ts", "packages/vault/src/db.ts"]);
  assert.equal(signals?.startedAt, "2026-12-04T10:00:00Z");
  assert.equal(signals?.endedAt, "2026-12-04T10:05:00Z");
});

test("same-project unrelated sessions on main stay separate while shared file/title sessions join", () => {
  const signals = collectSessionSignals([
    makeSession("session-a", "Vault graph clustering", "packages/vault/src/cluster.ts", 10),
    makeSession("session-b", "Vault graph clustering follow-up", "packages/vault/src/cluster.ts", 12),
    makeSession("session-c", "Hedera payout flow", "packages/agents/src/hedera.ts", 11),
  ]);
  const groups = clusterSessionSignals(signals);
  assert.equal(groups.length, 2);
  assert.equal(groups.find((group) => group.length === 2)?.length, 2);
});

test("cluster persistence names features, links sessions and continuations, and matches commits by files and time", async () => {
  const db = openGraphDb(":memory:");
  try {
    const sessions = [
      makeSession("session-a", "Vault graph clustering", "packages/vault/src/cluster.ts", 10),
      makeSession("session-b", "Vault graph clustering follow-up", "packages/vault/src/cluster.ts", 11),
    ];
    const clusters = await clusterSessions(db, sessions, {
      apiKey: "test-key",
      maxRetries: 0,
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            content: [{ type: "text", text: "Vault feature clustering" }],
            usage: { input_tokens: 4, output_tokens: 3 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    });
    assert.equal(clusters.length, 1);
    assert.equal(clusters[0]?.title, "Vault feature clustering");
    assert.equal(listNodes(db, { type: "feature" }).length, 1);
    assert.equal(listEdges(db, { type: "BUILT_IN" }).length, 2);
    assert.equal(listEdges(db, { type: "CONTINUES" }).length, 1);

    const commits: CommitRecord[] = [
      {
        hash: "a".repeat(40),
        committedAt: "2026-12-04T12:00:00Z",
        subject: "BMC-13: add session clustering",
        files: ["packages/vault/src/cluster.ts"],
      },
    ];
    assert.equal(matchCommitsToFeatures(db, commits), 1);
    assert.equal(listEdges(db, { type: "SHIPPED_AS" }).length, 1);
  } finally {
    db.close();
  }
});

test("feature merge and split keep session membership, CONTINUES, and commits consistent", async () => {
  const db = openGraphDb(":memory:");
  try {
    const sessions = [
      makeSession("session-a", "Vault UI theme", "packages/vault/src/alpha.ts", 10),
      makeSession("session-b", "Hedera payout settlement", "packages/vault/src/beta.ts", 17),
    ];
    const clusters = await clusterSessions(db, sessions, {
      apiKey: "test-key",
      maxRetries: 0,
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            content: [{ type: "text", text: "Independent feature" }],
            usage: { input_tokens: 1, output_tokens: 1 },
          }),
          { status: 200 },
        ),
    });
    assert.equal(clusters.length, 2);

    matchCommitsToFeatures(db, [
      {
        hash: "b".repeat(40),
        committedAt: "2026-12-04T10:30:00Z",
        subject: "Alpha work",
        files: ["packages/vault/src/alpha.ts"],
      },
    ]);

    const merged = mergeFeatures(db, [clusters[0]!.id, clusters[1]!.id]);
    assert.equal(listNodes(db, { type: "feature" }).length, 1);
    assert.equal(listEdges(db, { dst: merged.id, type: "BUILT_IN" }).length, 2);
    assert.equal(listEdges(db, { type: "CONTINUES" }).length, 1);
    assert.equal(listEdges(db, { src: merged.id, type: "SHIPPED_AS" }).length, 1);

    const split = splitFeature(db, merged.id, ["session-a"]);
    assert.equal(listNodes(db, { type: "feature" }).length, 2);
    assert.equal(listEdges(db, { dst: split.id, type: "BUILT_IN" }).length, 1);
    assert.equal(listEdges(db, { dst: merged.id, type: "BUILT_IN" }).length, 1);
    assert.equal(listEdges(db, { type: "CONTINUES" }).length, 0);
    assert.equal(listEdges(db, { src: split.id, type: "SHIPPED_AS" }).length, 1);
    assert.equal(listEdges(db, { src: merged.id, type: "SHIPPED_AS" }).length, 0);
  } finally {
    db.close();
  }
});

test("runCli cluster, feature merge, and feature split work end-to-end against git history and SQLite", async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vault-cli-cluster-"));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const repoRoot = path.join(tmpDir, "repo");
  fs.mkdirSync(path.join(repoRoot, "packages", "vault", "src"), { recursive: true });

  const runGit = (args: string[], extraEnv: Record<string, string> = {}): void => {
    execFileSync("git", args, {
      cwd: repoRoot,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "Demo",
        GIT_AUTHOR_EMAIL: "demo@example.com",
        GIT_COMMITTER_NAME: "Demo",
        GIT_COMMITTER_EMAIL: "demo@example.com",
        ...extraEnv,
      },
      stdio: "pipe",
    });
  };

  runGit(["init", "-b", "main"]);
  fs.writeFileSync(path.join(repoRoot, "packages", "vault", "src", "alpha.ts"), "export const a = 1;\n", "utf8");
  runGit(["add", "."]);
  runGit(["commit", "-m", "BMC-13: alpha module"], {
    GIT_AUTHOR_DATE: "2026-12-04T10:30:00Z",
    GIT_COMMITTER_DATE: "2026-12-04T10:30:00Z",
  });

  const file1 = path.join(repoRoot, "11111111-2222-4333-8444-555555555551.jsonl");
  const file2 = path.join(repoRoot, "11111111-2222-4333-8444-555555555552.jsonl");
  fs.writeFileSync(
    file1,
    [
      JSON.stringify({
        step_index: 0,
        source: "USER_EXPLICIT",
        type: "USER_INPUT",
        status: "DONE",
        created_at: "2026-12-04T10:00:00Z",
        content: `<USER_REQUEST>\nBuild ${path.join(repoRoot, "packages", "vault", "src", "alpha.ts")}\n</USER_REQUEST>`,
      }),
      JSON.stringify({
        step_index: 1,
        source: "MODEL",
        type: "PLANNER_RESPONSE",
        status: "DONE",
        created_at: "2026-12-04T10:05:00Z",
        tool_calls: [
          {
            name: "write_to_file",
            args: { TargetFile: path.join(repoRoot, "packages", "vault", "src", "alpha.ts") },
          },
        ],
      }),
    ].join("\n") + "\n",
    "utf8",
  );
  fs.writeFileSync(
    file2,
    [
      JSON.stringify({
        step_index: 0,
        source: "USER_EXPLICIT",
        type: "USER_INPUT",
        status: "DONE",
        created_at: "2026-12-04T16:00:00Z",
        content: `<USER_REQUEST>\nSeparate pricing work in ${path.join(repoRoot, "packages", "agents", "src", "pricing.ts")}\n</USER_REQUEST>`,
      }),
      JSON.stringify({
        step_index: 1,
        source: "MODEL",
        type: "PLANNER_RESPONSE",
        status: "DONE",
        created_at: "2026-12-04T16:05:00Z",
        tool_calls: [
          {
            name: "write_to_file",
            args: { TargetFile: path.join(repoRoot, "packages", "agents", "src", "pricing.ts") },
          },
        ],
      }),
    ].join("\n") + "\n",
    "utf8",
  );

  let nameCall = 0;
  const server = http.createServer((_req, res) => {
    const chunks: Buffer[] = [];
    _req.on("data", (c: Buffer) => chunks.push(c));
    _req.on("end", () => {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { system?: string };
      res.writeHead(200, { "Content-Type": "application/json" });
      if (body.system?.includes("Name one software feature")) {
        nameCall++;
        res.end(
          JSON.stringify({
            content: [{ type: "text", text: nameCall === 1 ? "Alpha Feature" : "Pricing Feature" }],
            usage: { input_tokens: 20, output_tokens: 5 },
          }),
        );
      } else {
        res.end(
          JSON.stringify({
            content: [{ type: "text", text: "[]" }],
            usage: { input_tokens: 15, output_tokens: 3 },
          }),
        );
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  t.after(() => server.close());
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");

  const prevKey = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = "test-cluster-cli-key";
  t.after(() => {
    if (prevKey === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = prevKey;
  });

  const capturedLogs: string[] = [];
  const origLog = console.log;
  console.log = (...args: unknown[]) => capturedLogs.push(args.map(String).join(" "));
  const takeJson = (): unknown => {
    const text = capturedLogs.join("\n");
    capturedLogs.length = 0;
    return JSON.parse(text);
  };

  try {
    const code1 = await runCli([
      "cluster",
      "--repo",
      repoRoot,
      "--file",
      file1,
      "--file",
      file2,
      "--api-url",
      `http://127.0.0.1:${addr.port}/v1/messages`,
    ]);
    assert.equal(code1, 0);

    const clusterOut = takeJson() as {
      command: string;
      clusters: Array<{ id: string; sessionHashes: string[] }>;
      commitCount: number;
    };
    assert.equal(clusterOut.command, "cluster");
    assert.equal(clusterOut.clusters.length, 2);
    assert.equal(clusterOut.commitCount, 1);

    const f1 = clusterOut.clusters[0]!;
    const f2 = clusterOut.clusters[1]!;

    const code2 = await runCli(["feature", "merge", f1.id, "--repo", repoRoot, f2.id]);
    assert.equal(code2, 0);
    const mergedOut = takeJson() as { id: string; type: string };
    assert.equal(mergedOut.type, "feature");

    const code3 = await runCli([
      "feature",
      "split",
      mergedOut.id,
      f1.sessionHashes[0]!,
      "--repo",
      repoRoot,
    ]);
    assert.equal(code3, 0);
    const splitOut = takeJson() as { id: string; type: string };
    assert.equal(splitOut.type, "feature");
    assert.notEqual(splitOut.id, mergedOut.id);

    const db = openGraphDb(undefined, repoRoot);
    try {
      assert.equal(listNodes(db, { type: "feature" }).length, 2);
      assert.equal(listEdges(db, { type: "BUILT_IN" }).length, 2);
      assert.equal(listEdges(db, { src: splitOut.id, type: "SHIPPED_AS" }).length, 1);
    } finally {
      db.close();
    }
  } finally {
    console.log = origLog;
  }
});
