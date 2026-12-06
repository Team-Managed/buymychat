import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { runCli } from "../src/cli.ts";
import { writeAllowlist } from "../src/discover.ts";
import { chatHash } from "../src/parse.ts";
import {
  getNodeById,
  getProvenanceForNode,
  listEdges,
  listNodes,
  openGraphDb,
  searchNodes,
  setNodeStatus,
} from "../src/db.ts";
import { EXTRACTION_MODEL } from "../src/constants.ts";
import { createBrowserModelCaller } from "../src/model-browser.ts";
import { extractChatCore } from "../src/extract-core.ts";
import { privateKeyToAccount } from "viem/accounts";
import {
  EXTRACTION_SCHEMA_NAME,
  extractChat,
  parseExtractionPayload,
  splitTurnsIntoChunks,
} from "../src/extract.ts";
import { importChat, importChatToDb } from "../src/extract-node.ts";
import type { ParsedChat, Turn } from "../src/types.ts";

// An OpenAI Chat Completions reply carrying a JSON-schema answer.
function chatReply(answer: unknown, usage = { prompt_tokens: 40, completion_tokens: 5 }): string {
  return JSON.stringify({
    choices: [{ finish_reason: "stop", message: { content: JSON.stringify(answer), refusal: null } }],
    usage,
  });
}

function makeSession(): ParsedChat {
  const chatHash = "sess1234abcd5678";
  const turns: Turn[] = [
    {
      id: `${chatHash}:step-0`,
      parentId: null,
      chatHash,
      role: "user",
      text: "Set up graph storage in SQLite with FTS5",
      timestamp: "2026-12-04T01:00:00Z",
      gitBranch: "tyra/bmc-12",
      cwdRel: ".",
      synthetic: false,
    },
    {
      id: `${chatHash}:step-1`,
      parentId: `${chatHash}:step-0`,
      chatHash,
      role: "assistant",
      text: "Tried better-sqlite3 first but native compilation failed on Windows; switched to node:sqlite.",
      toolName: "write_file",
      toolInput: { Path: "packages/vault/src/db.ts" },
      timestamp: "2026-12-04T01:01:00Z",
      synthetic: false,
    },
    {
      id: `${chatHash}:step-2`,
      parentId: `${chatHash}:step-1`,
      chatHash,
      role: "tool_result",
      text: "FTS5 triggers compiled and tests passed",
      timestamp: "2026-12-04T01:02:00Z",
      synthetic: false,
    },
  ];
  return {
    meta: {
      sessionId: "11111111-2222-4333-8444-555555555555",
      chatHash,
      title: "SQLite Graph Extraction",
      transcriptPath: "transcript_full.jsonl",
      source: "local-agent",
      synthetic: false,
    },
    turns,
  };
}

test("splitTurnsIntoChunks respects maxTurnsPerChunk and maxCharsPerChunk without mutating turns", () => {
  const turns: Turn[] = Array.from({ length: 5 }, (_, idx) => ({
    id: `t-${idx}`,
    parentId: idx === 0 ? null : `t-${idx - 1}`,
    chatHash: "abc123",
    role: idx % 2 === 0 ? "user" : "tool_result",
    text: "x".repeat(3000),
    timestamp: "2026-12-04T01:00:00Z",
    synthetic: false,
  }));

  const chunksByCount = splitTurnsIntoChunks(turns, { maxTurnsPerChunk: 2, maxCharsPerChunk: 50_000 });
  assert.equal(chunksByCount.length, 3);
  assert.equal(chunksByCount[0]?.turns.length, 2);
  assert.equal(chunksByCount[2]?.turns.length, 1);

  const chunksByChars = splitTurnsIntoChunks(turns, { maxTurnsPerChunk: 40, maxCharsPerChunk: 3500 });
  assert.equal(chunksByChars.length, 5);
  assert.equal(turns[1]?.text.length, 3000);
});

test("parseExtractionPayload keeps only items with a real source turn and quotes found in it", () => {
  const sources = new Map([
    ["m1", "Set up graph storage"],
    ["m2", "We switched to   node:sqlite today"],
  ]);
  const parsed = parseExtractionPayload(
    {
      decisions: [
        {
          title: "Use node:sqlite",
          chosen: "node:sqlite",
          why: "Built into Node 24",
          messageIds: ["m2", "hallucinated-id"],
          quote: "switched to node:sqlite",
        },
        {
          title: "Pick Postgres",
          chosen: "Postgres",
          why: "scale",
          messageIds: ["hallucinated-id"],
          quote: "we never said this",
        },
      ],
      files: [
        { path: "[REDACTED:path]", messageIds: ["m1"] },
        { path: ".\\packages\\vault\\src\\db.ts", messageIds: ["m1"], quote: "made-up quote" },
        { path: "packages/vault/src/extract.ts", messageIds: [] },
      ],
      libraries: [{ name: "node:sqlite", messageIds: ["m1"] }],
    },
    sources,
  );

  // The invented decision is dropped instead of being credited to some other turn.
  assert.deepEqual(parsed.decisions.map((d) => [d.title, d.messageIds, d.quote]), [
    ["Use node:sqlite", ["m2"], "switched to node:sqlite"],
  ]);
  assert.deepEqual(parsed.files.map((f) => [f.path, f.messageIds, f.quote]), [
    ["packages/vault/src/db.ts", ["m1"], undefined], // the quote isn't in m1, so it's cleared
  ]);
  assert.equal(parsed.libraries.length, 1);
});

test("extractChat rejects unredacted turns before calling LLM", async () => {
  const chat = makeSession();
  chat.turns[0]!.text = "Contact me at leaked@example.com with sk-ant-secretkey1234";

  await assert.rejects(
    () => extractChat(chat, { apiKey: "test-key" }),
    /unredacted leak/i,
  );
});

test("browser extraction calls the signed model route and returns proposed graph objects without SQLite", async () => {
  const chat = makeSession();
  let route = "";
  const modelCall = createBrowserModelCaller({
    apiUrl: "https://api.test",
    seller: "kunal.buymychat.eth",
    account: privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"),
    fetchFn: (async (url: string | URL | Request) => {
      route = String(url);
      return new Response(JSON.stringify({
        finishReason: "stop",
        content: JSON.stringify({ decisions: [{
          title: "Use SQLite FTS5",
          chosen: "node:sqlite FTS5",
          why: "Built into the runtime",
          messageIds: [chat.turns[1]!.id],
          quote: "switched to node:sqlite",
        }], deadEnds: [], fixes: [], files: [], libraries: [] }),
        inputTokens: 40,
        outputTokens: 5,
      }));
    }) as typeof fetch,
  });
  const extraction = await extractChatCore({
    meta: {
      chatHash: chat.meta.chatHash,
      source: chat.meta.source,
      synthetic: chat.meta.synthetic,
      title: chat.meta.title,
    },
    turns: chat.turns,
  }, { modelCall });

  assert.equal(route, "https://api.test/api/model/extract");
  assert.ok(extraction.chatNode.id);
  assert.equal(extraction.nodes.length, 1);
  assert.equal(extraction.nodes[0]?.status, "proposed");
  assert.deepEqual(extraction.edges.map((edge) => edge.type), ["DECIDED_FOR"]);
  assert.ok(extraction.provenance.some((row) => row.quote === "switched to node:sqlite"));
});

test("importChatToDb chunks, asks for the extraction schema, dedupes, persists provenance/FTS, and preserves approval on re-ingest", async (t) => {
  const chat = makeSession();
  const requests: Array<{ model?: string; schemaName?: string }> = [];
  let callIndex = 0;
  let round = 1; // the second ingest words the decision differently and cites another message

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
        model?: string;
        response_format?: { json_schema?: { name?: string } };
      };
      requests.push({ model: body.model, schemaName: body.response_format?.json_schema?.name });
      callIndex++;

      const toolInput =
        callIndex % 2 === 1
          ? {
              decisions: [
                {
                  title: "Use node:sqlite",
                  chosen: "node:sqlite DatabaseSync",
                  rejected: "better-sqlite3",
                  why:
                    round === 1
                      ? "No C++ build toolchain needed on Windows"
                      : "Unreviewed wording: the client said Acme pays for it",
                  messageIds: [round === 1 ? "sess1234abcd5678:step-1" : "sess1234abcd5678:step-3"],
                  quote: "switched to node:sqlite",
                },
              ],
              deadEnds: [
                {
                  title: "better-sqlite3 native addon",
                  approach: "Install better-sqlite3",
                  whyDropped: "Native compilation failed on Windows",
                  messageIds: ["sess1234abcd5678:step-1"],
                  quote: "native compilation failed",
                },
              ],
              fixes: [],
              files: [
                {
                  path: "packages/vault/src/db.ts",
                  role: "SQLite schema and FTS5 helpers",
                  messageIds: ["sess1234abcd5678:step-1"],
                },
              ],
              libraries: [
                {
                  name: "node:sqlite",
                  purpose: "Built-in SQLite + FTS5",
                  messageIds: ["sess1234abcd5678:step-1"],
                },
              ],
            }
          : {
              decisions: [
                {
                  title: "  use `node:sqlite` ",
                  chosen: "node:sqlite DatabaseSync",
                  why: "Also supports WAL mode and FTS5 triggers",
                  messageIds: ["sess1234abcd5678:step-2"],
                  quote: "FTS5 triggers compiled",
                },
              ],
              deadEnds: [],
              fixes: [
                {
                  title: "FTS5 query sanitization",
                  symptom: "Punctuation crashes FTS5 MATCH",
                  resolution: "Quote sanitized search tokens",
                  messageIds: ["sess1234abcd5678:step-2"],
                  quote: "FTS5 triggers compiled and tests passed",
                },
              ],
              files: [],
              libraries: [],
            };

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(chatReply(toolInput, { prompt_tokens: 150, completion_tokens: 60 }));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  t.after(() => server.close());
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");

  const db = openGraphDb(":memory:");
  t.after(() => db.close());

  const first = await importChatToDb(db, chat, {
    apiKey: "test-openai-key",
    apiUrl: `http://127.0.0.1:${addr.port}/v1/chat/completions`,
    maxTurnsPerChunk: 2,
  });

  assert.equal(requests.length, 2);
  assert.equal(requests[0]?.model, process.env.OPENAI_MODEL ?? EXTRACTION_MODEL);
  assert.equal(requests[0]?.schemaName, EXTRACTION_SCHEMA_NAME);

  assert.equal(first.usage.chunks, 2);
  assert.equal(first.usage.inputTokens, 300);
  assert.equal(first.usage.outputTokens, 120);

  // 1 chat + 1 deduped decision + 1 dead_end + 1 fix + 1 file + 1 library = 6 nodes
  const allNodes = listNodes(db);
  assert.equal(allNodes.length, 6);
  for (const node of allNodes) {
    assert.equal(node.status, "proposed");
    assert.equal(node.synthetic, false);
  }

  const decisions = listNodes(db, { type: "decision" });
  assert.equal(decisions.length, 1);
  const decision = decisions[0]!;
  assert.match(decision.body, /No C\+\+ build toolchain/);
  assert.match(decision.body, /WAL mode and FTS5 triggers/);

  const prov = getProvenanceForNode(db, decision.id);
  assert.equal(prov.length, 2);

  const edges = listEdges(db);
  assert.equal(edges.length, 5);

  // The same chat again: every message was read already, so nothing goes to the model.
  const again = await importChatToDb(db, chat, {
    apiKey: "test-openai-key",
    apiUrl: `http://127.0.0.1:${addr.port}/v1/chat/completions`,
    maxTurnsPerChunk: 2,
  });
  assert.equal(requests.length, 2);
  assert.deepEqual([again.skippedTurns, again.usage.chunks, again.chatNode], [3, 0, null]);

  // Approve decision, then the chat grows by one message: only that message is read, the count stays 6,
  // and the approved node keeps its exact text and sources
  assert.equal(setNodeStatus(db, decision.id, "approved"), true);
  round = 2;
  callIndex = 0;
  const grown = makeSession();
  grown.turns.push({ ...grown.turns[2]!, id: "sess1234abcd5678:step-3", parentId: "sess1234abcd5678:step-2", text: "The client said Acme pays for node:sqlite" });

  const third = await importChatToDb(db, grown, {
    apiKey: "test-openai-key",
    apiUrl: `http://127.0.0.1:${addr.port}/v1/chat/completions`,
    maxTurnsPerChunk: 2,
  });

  assert.equal(requests.length, 3);
  assert.equal(third.skippedTurns, 3);
  assert.equal(listNodes(db).length, 6);
  const approvedSearch = searchNodes(db, "Windows toolchain WAL", { status: "approved" });
  assert.equal(approvedSearch.length, 1);
  assert.equal(approvedSearch[0]?.id, decision.id);
  const reloaded = listNodes(db, { type: "decision" })[0]!;
  assert.equal(reloaded.body, decision.body);
  assert.equal(reloaded.body.includes("Acme"), false);
  assert.equal(getProvenanceForNode(db, decision.id).length, 2);
});

test("an import that stops partway saves the chunks done and resumes at the next one", async (t) => {
  const db = openGraphDb(":memory:");
  t.after(() => db.close());
  const asked: string[][] = [];
  let stopAt = 2;
  const fetchFn = (async (_url: string | URL | Request, init?: RequestInit) => {
    const prompt = JSON.parse(String(init?.body)).messages.at(-1).content as string;
    const ids = [...prompt.matchAll(/"id":"([^"]+)"/g)].map((m) => m[1]!);
    asked.push(ids);
    if (asked.length === stopAt) return new Response("daily cap", { status: 400 });
    return new Response(chatReply({
      decisions: [{ title: `Decision from ${ids[0]}`, chosen: "x", rejected: null, why: "y", messageIds: [ids[0]], quote: "" }],
      deadEnds: [], fixes: [], files: [], libraries: [],
    }));
  }) as typeof fetch;
  const options = { apiKey: "test-openai-key", fetchFn, maxTurnsPerChunk: 1 };

  await assert.rejects(importChatToDb(db, makeSession(), options), /HTTP 400/);
  assert.equal(listNodes(db, { type: "decision" }).length, 1); // chunk 1 was saved before chunk 2 failed

  stopAt = 0;
  const resumed = await importChatToDb(db, makeSession(), options);
  assert.deepEqual(asked.map((ids) => ids[0]), [
    "sess1234abcd5678:step-0",
    "sess1234abcd5678:step-1",
    "sess1234abcd5678:step-1", // the failed chunk again, then the rest; chunk 1 is never asked twice
    "sess1234abcd5678:step-2",
  ]);
  assert.equal(resumed.skippedTurns, 1);
  assert.equal(listNodes(db, { type: "decision" }).length, 3);
});

test("importChat reads only new messages, even when a resumed chat repeats earlier ones under a new chat id", async (t) => {
  const db = openGraphDb(":memory:");
  t.after(() => db.close());
  const sent: string[] = [];
  const fetchFn = (async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    const prompt = body.messages.at(-1).content as string;
    if (body.response_format?.json_schema?.name !== EXTRACTION_SCHEMA_NAME) {
      sent.push(...[...prompt.matchAll(/"turnId":"([^"]+)"/g)].map((m) => `redact ${m[1]}`));
      return new Response(chatReply({ findings: [], tokens: [] }));
    }
    sent.push(...[...prompt.matchAll(/"id":"([^"]+)"/g)].map((m) => `extract ${m[1]}`));
    return new Response(chatReply({ decisions: [], deadEnds: [], fixes: [], files: [], libraries: [] }));
  }) as typeof fetch;
  const options = { apiKey: "test-openai-key", fetchFn };

  const first = makeSession();
  first.meta.title = undefined;
  await importChat(db, first, options);
  assert.equal(sent.filter((line) => line.startsWith("extract")).length, 3);

  // Resuming a chat starts a new one that repeats the earlier messages with their uuids, then adds its own.
  const resumed = makeSession();
  resumed.meta = { ...resumed.meta, title: undefined, sessionId: "99999999-2222-4333-8444-555555555555", chatHash: "resumed000000000" };
  resumed.turns.push({ ...resumed.turns[2]!, id: "new-message", chatHash: "resumed000000000", text: "Added FTS5 ranking" });
  sent.length = 0;
  const result = await importChat(db, resumed, options);
  assert.deepEqual(sent, ["redact new-message", "extract new-message"]);
  assert.deepEqual([result.skippedTurns, result.newTurns], [3, 1]);

  // Into a new listing with nothing new to read: no model call, and the listing is made so nodes can move to it.
  sent.length = 0;
  await importChat(db, resumed, { ...options, listing: "second", listingTitle: "Second listing" });
  assert.deepEqual(sent, []);
  assert.equal(getNodeById(db, "second")?.type, "listing");
});

test("ingest with a feature title creates the feature node and links the chat; without one, a missing feature fails before any model call", async (t) => {
  const db = openGraphDb(":memory:");
  t.after(() => db.close());
  let calls = 0;
  const fetchFn = (async () => {
    calls++;
    return new Response(chatReply({ decisions: [], deadEnds: [], fixes: [], files: [], libraries: [] }));
  }) as typeof fetch;
  const options = { apiKey: "test-openai-key", fetchFn, listing: "x402" };

  await assert.rejects(importChatToDb(db, makeSession(), options), /No listing x402 yet\. Add a title/);
  await assert.rejects(importChatToDb(db, makeSession(), { ...options, listingTitle: "  " }), /Add a title/);
  assert.equal(calls, 0);

  const imported = await importChatToDb(db, makeSession(), { ...options, listingTitle: "x402 on Hedera" });
  const feature = getNodeById(db, "x402");
  assert.deepEqual([feature?.type, feature?.title, feature?.status, feature?.synthetic], ["listing", "x402 on Hedera", "proposed", false]);
  assert.deepEqual(listEdges(db, { dst: "x402" }), [{ src: imported.chatNode!.id, dst: "x402", type: "BUILT_IN" }]);

  await importChatToDb(db, makeSession(), { ...options, listingTitle: "Renamed" });
  assert.equal(getNodeById(db, "x402")?.title, "x402 on Hedera");
  await assert.rejects(runCli(["import", "--title", "x402"]), /needs its label too/);
});

test("runCli ingest parses, redacts, extracts into data/graph.sqlite, and logs token usage", async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vault-cli-ingest-"));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const repoRoot = path.join(tmpDir, "repo");
  fs.mkdirSync(repoRoot, { recursive: true });
  const convId = "22222222-3333-4444-8555-666666666666";
  const transcriptPath = path.join(repoRoot, `${convId}.jsonl`);
  fs.writeFileSync(
    transcriptPath,
    [
      JSON.stringify({
        step_index: 0,
        source: "USER_EXPLICIT",
        type: "USER_INPUT",
        status: "DONE",
        created_at: "2026-12-04T02:00:00Z",
        content: `<USER_REQUEST>\nStore graph in ${path.join(repoRoot, "packages", "vault", "src", "db.ts")}\n</USER_REQUEST>`,
      }),
      JSON.stringify({
        step_index: 1,
        source: "MODEL",
        type: "PLANNER_RESPONSE",
        status: "DONE",
        created_at: "2026-12-04T02:01:00Z",
        thinking: "HIDDEN CLI THINKING",
        content: "Used node:sqlite with FTS5 triggers.",
      }),
    ].join("\n") + "\n",
    "utf8",
  );

  // The PLANNER_RESPONSE record (step 1) becomes this turn; extracted items must cite a real turn.
  const modelTurnId = `${chatHash("local-agent", convId)}:step-1`;

  // Antigravity chats named with --file must be in the project's allowlist.
  writeAllowlist(path.join(repoRoot, "data", "sessions.json"), "proj-test", [
    {
      sessionId: convId,
      chatHash: chatHash("local-agent", convId),
      projectId: "proj-test",
      transcriptPath,
      // Agent-written metadata: must reach the graph redacted, with the parent ID hashed.
      title: "Store graph for /Users/demo/notes.md",
      parentConversationId: "raw-parent-conversation",
    },
  ]);

  let modelRequests = 0;
  const server = http.createServer((req, res) => {
    modelRequests++;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
        response_format?: { json_schema?: { name?: string } };
      };
      res.writeHead(200, { "Content-Type": "application/json" });
      if (body.response_format?.json_schema?.name === EXTRACTION_SCHEMA_NAME) {
        res.end(
          chatReply(
            {
                  decisions: [
                    {
                      title: "Use SQLite FTS5",
                      chosen: "node:sqlite FTS5",
                      why: "Built into Node runtime",
                      messageIds: [modelTurnId],
                      quote: "Used node:sqlite with FTS5 triggers",
                    },
                  ],
                  deadEnds: [],
                  fixes: [],
                  files: [{ path: "packages/vault/src/db.ts", messageIds: [modelTurnId] }],
                  libraries: [{ name: "node:sqlite", messageIds: [modelTurnId] }],
            },
            { prompt_tokens: 210, completion_tokens: 55 },
          ),
        );
      } else {
        // The redaction review: nothing to flag.
        res.end(chatReply({ findings: [], tokens: [] }));
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  t.after(() => server.close());
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");

  const prevKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "test-cli-openai-key";
  t.after(() => {
    if (prevKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = prevKey;
  });

  const logs: string[] = [];
  const origLog = console.log;
  console.log = (...args: unknown[]) => {
    logs.push(args.map(String).join(" "));
  };
  try {
    const code = await runCli([
      "ingest",
      "--source",
      "local-agent",
      "--repo",
      repoRoot,
      "--file",
      transcriptPath,
      "--api-url",
      `http://127.0.0.1:${addr.port}/v1/chat/completions`,
    ]);
    assert.equal(code, 0);
  } finally {
    console.log = origLog;
  }

  const output = JSON.parse(logs.join("\n")) as {
    command: string;
    totals: { nodes: number; inputTokens: number; outputTokens: number };
  };
  assert.equal(output.command, "import");
  assert.equal(output.totals.nodes, 4);
  assert.equal(output.totals.inputTokens, 210);
  assert.equal(output.totals.outputTokens, 55);

  const dbPath = path.join(repoRoot, "data", "graph.sqlite");
  assert.equal(fs.existsSync(dbPath), true);
  const db = openGraphDb(dbPath);
  try {
    const decisionHits = searchNodes(db, "SQLite FTS5", {
      status: "proposed",
      type: "decision",
    });
    assert.equal(decisionHits.length, 1);
    assert.equal(decisionHits[0]?.title, "Use SQLite FTS5");

    const allHits = searchNodes(db, "SQLite FTS5", { status: "proposed" });
    assert.ok(allHits.length >= 1);
    assert.equal(allHits[0]?.title, "Use SQLite FTS5");
    assert.equal(JSON.stringify(listNodes(db)).includes("HIDDEN CLI THINKING"), false);

    const [chatNode] = listNodes(db, { type: "chat" });
    assert.equal(chatNode?.title, "Store graph for [REDACTED:path]");
    assert.equal(chatNode?.data.parentChatHash, chatHash("local-agent", "raw-parent-conversation"));
    assert.equal(JSON.stringify(chatNode).includes("raw-parent-conversation"), false);
  } finally {
    db.close();
  }

  // The same chat again: every message was imported, so neither redaction nor extraction calls the model.
  const before = modelRequests;
  console.log = (...args: unknown[]) => {
    logs.push(args.map(String).join(" "));
  };
  logs.length = 0;
  try {
    assert.equal(await runCli(["ingest", "--source", "local-agent", "--repo", repoRoot, "--file", transcriptPath, "--api-url", `http://127.0.0.1:${addr.port}/v1/chat/completions`]), 0);
  } finally {
    console.log = origLog;
  }
  assert.equal(modelRequests, before);
  const again = JSON.parse(logs.join("\n")) as { totals: { nodes: number }; chats: Array<{ newTurns: number; skippedTurns: number }> };
  assert.deepEqual([again.totals.nodes, again.chats[0]?.newTurns, again.chats[0]!.skippedTurns > 0], [0, 0, true]);

  // A mistyped feature ID fails before redaction or extraction, so it costs no model call.
  await assert.rejects(
    runCli(["ingest", "--source", "local-agent", "--repo", repoRoot, "--file", transcriptPath, "--feature-id", "typo", "--api-url", `http://127.0.0.1:${addr.port}/v1/chat/completions`]),
    /No listing typo yet\. Add --title/,
  );
  assert.equal(modelRequests, before);
});
