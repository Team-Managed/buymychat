import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import {
  redact,
  redactSession,
  redactWithPii,
  scanForLeaks,
} from "../src/redact.ts";
import { loadKeepList, loadManualRedactions } from "../src/redact-node.ts";
import { chatHash } from "../src/parse.ts";
import type { Turn } from "../src/types.ts";

// An OpenAI Chat Completions reply carrying a JSON-schema answer.
function chatReply(answer: unknown, finishReason = "stop"): string {
  return JSON.stringify({
    choices: [{ finish_reason: finishReason, message: { content: JSON.stringify(answer), refusal: null } }],
  });
}

function makeTurn(overrides: Partial<Turn>): Turn {
  return {
    id: "abcd1234abcd1234:step-0",
    parentId: null,
    sessionHash: "abcd1234abcd1234",
    role: "user",
    text: "",
    timestamp: "2026-12-03T20:00:00Z",
    synthetic: false,
    ...overrides,
  };
}

test("redact rewrites repo paths and removes non-repo Windows and POSIX home paths", () => {
  const repoRoot = "c:\\Users\\Demo\\buymychat";
  const input = makeTurn({
    id: "t-paths",
    text: [
      "Repo file c:\\Users\\Demo\\buymychat\\packages\\vault\\src\\parse.ts",
      "and file:///c:/Users/Demo/buymychat/README.md",
      "plus C:\\Users\\Demo\\.agent\\sessions\\secret.txt",
      "and /Users/alice/.claude/projects/chat.jsonl",
      "and /home/dev/.env",
    ].join(" "),
    cwdRel: "C:\\Users\\Demo\\buymychat\\packages\\vault",
    toolInput: {
      Path: "c:\\Users\\Demo\\buymychat\\.mcp.json",
      Outside: "C:\\Users\\Demo\\.agent\\config\\config.json",
    },
  });

  const { turns, spans } = redact([input], { repoRoot });
  const out = turns[0]!;

  assert.equal(out.cwdRel, "packages/vault");
  assert.match(out.text, /packages\/vault\/src\/parse\.ts/);
  assert.match(out.text, /README\.md/);
  assert.equal(out.text.includes("C:\\Users\\"), false);
  assert.equal(out.text.includes("c:\\Users\\"), false);
  assert.equal(out.text.includes("/Users/"), false);
  assert.equal(out.text.includes("/home/"), false);

  assert.deepEqual(out.toolInput, {
    Path: ".mcp.json",
    Outside: "[REDACTED:path]",
  });

  const textSpans = spans.filter((s) => s.turnId === "t-paths" && s.end > s.start);
  assert.equal(textSpans.length, 5);
  for (const span of textSpans) {
    const slice = out.text.slice(span.start, span.end);
    assert.ok(slice.length > 0);
    assert.equal(span.kind, "path");
  }
  assert.ok(spans.some((s) => s.start === 0 && s.end === 0 && s.reason.includes("toolInput.Outside")));
});

test("redact rewrites POSIX repo paths and removes other home paths", () => {
  const repoRoot = "/Users/demo/buymychat";
  const input = makeTurn({
    id: "t-posix",
    text: "Edit /Users/demo/buymychat/packages/vault/src/parse.ts, not /Users/demo/buymychat-old/x.ts or /home/demo/.env",
    cwdRel: "/Users/demo/buymychat/packages/vault",
    toolInput: { file_path: "/Users/demo/buymychat/README.md" },
  });

  const { turns } = redact([input], { repoRoot });
  const out = turns[0]!;

  assert.equal(
    out.text,
    "Edit packages/vault/src/parse.ts, not [REDACTED:path] or [REDACTED:path]",
  );
  assert.equal(out.cwdRel, "packages/vault");
  assert.deepEqual(out.toolInput, { file_path: "README.md" });
  assert.deepEqual(scanForLeaks(turns), []);
});

test("redact removes home paths in Claude Code folder-name form and long 0x hex runs", () => {
  const turn = makeTurn({
    id: "t-dashed",
    role: "tool_result",
    text: [
      "Wrote /private/tmp/claude-501/-Users-demo-buymychat/abc/scratchpad/x.html",
      "  30 -Users-demo",
      "C:\\Users\\x\\.claude\\projects\\C--Users-demo-buymychat",
      "big 0x" + "1".repeat(68) + "n",
      "keep my-home-page and --home-dir flags",
    ].join("\n"),
  });
  assert.equal(scanForLeaks([turn]).length > 0, true);

  const { turns } = redact([turn]);
  const text = turns[0]!.text;
  assert.equal(text.includes("demo"), false);
  assert.equal(text.includes("1".repeat(64)), false);
  assert.match(text, /keep my-home-page and --home-dir flags/);
  assert.deepEqual(scanForLeaks(turns), []);
});

test("redact removes emails, API keys, 0x keys, Hedera DER keys and .env secrets, keeps public Hedera IDs, and stores no secret values in spans", () => {
  const secretHex = "0x" + "a".repeat(64);
  const derEd25519 = "302e020100300506032b6570" + "b".repeat(68);
  const derEcdsa = "3030020100300706052b8104000a" + "c".repeat(68);
  const apiKey = "sk-ant-api03-fakekey1234567890";

  const turn = makeTurn({
    id: "t-secrets",
    role: "tool_result",
    text: [
      "Email alice@example.com",
      `Key ${apiKey}`,
      `Hex ${secretHex}`,
      `Ed ${derEd25519}`,
      `Ec ${derEcdsa}`,
      "ANTHROPIC_API_KEY=sk-ant-env-secret-value",
      "USDC token 0.0.429274",
      "BROKER_ACCOUNT_ID=0.0.7654321",
      "Version 0.0.0 stays intact",
    ].join(" | "),
  });

  const { turns, spans } = redact([turn], { repoRoot: "c:\\Users\\Demo\\buymychat" });
  const out = turns[0]!;

  assert.equal(out.text.includes("alice@example.com"), false);
  assert.equal(out.text.includes(apiKey), false);
  assert.equal(out.text.includes(secretHex), false);
  assert.equal(out.text.includes(derEd25519), false);
  assert.equal(out.text.includes(derEcdsa), false);
  assert.equal(out.text.includes("sk-ant-env-secret-value"), false);
  assert.equal(out.text.includes("USDC token 0.0.429274"), true);
  assert.equal(out.text.includes("BROKER_ACCOUNT_ID=0.0.7654321"), true);
  assert.equal(out.text.includes("Version 0.0.0 stays intact"), true);

  assert.equal(JSON.stringify(spans).includes("alice@example.com"), false);
  assert.equal(JSON.stringify(spans).includes("fakekey1234567890"), false);

  for (const span of spans) {
    assert.equal(out.text.slice(span.start, span.end), `[REDACTED:${span.kind}]`);
  }

  assert.deepEqual(scanForLeaks(turns), []);
});

test("loadKeepList reads data/keep.json and rejects anything but an array of strings", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vault-keep-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "keep.json");

  assert.deepEqual(loadKeepList(file), []);
  fs.writeFileSync(file, JSON.stringify(["Kunal", "Tyra"]), "utf8");
  assert.deepEqual(loadKeepList(file), ["Kunal", "Tyra"]);
  fs.writeFileSync(file, JSON.stringify({ keep: ["Kunal"] }), "utf8");
  assert.throws(() => loadKeepList(file), /array of strings/);
});

test("redact applies manual rules from data/redactions.json and scanForLeaks catches missed leaks", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vault-redact-"));
  const redactionsFile = path.join(tmpDir, "redactions.json");
  fs.writeFileSync(
    redactionsFile,
    JSON.stringify([{ turnId: "t-man", pattern: "ClientAcmeInternal", reason: "manual client removal" }]),
    "utf8",
  );
  try {
    const manualRedactions = loadManualRedactions(redactionsFile);
    const turn = makeTurn({
      id: "t-man",
      text: "Built feature for ClientAcmeInternal today",
    });

    const { turns, spans } = redact([turn], { manualRedactions });
    assert.equal(turns[0]?.text, "Built feature for [REDACTED:manual] today");
    assert.equal(spans.length, 1);
    assert.equal(spans[0]?.kind, "manual");
    assert.equal(turns[0]?.text.slice(spans[0]!.start, spans[0]!.end), "[REDACTED:manual]");

    const leaky = makeTurn({ id: "t-leak", text: "Leaked user@example.com in output" });
    assert.ok(scanForLeaks([leaky]).length > 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("exact rules catch known formats even when no cheap pre-check would match, so the model never judges them", async () => {
  // No "gh" anywhere and a mixed-case header: both used to skip their exact rule.
  const pat = "github_pat_11ABCDEFX0123456789_abcdefXhijklmnopqrstuvwxyzABCDEFXHIJ";
  const turn = makeTurn({
    id: "t-format",
    role: "tool_result",
    text: `Use this token: ${pat}\nX-Antigravity-Csrf-Token: 11111111-2222-3333-4444-555555555555`,
  });

  const { turns, spans } = redact([turn]);
  assert.equal(turns[0]?.text, "Use this token: [REDACTED:secret]\nX-Antigravity-Csrf-Token: [REDACTED:secret]");
  assert.deepEqual(spans.map((s) => s.reason), ["Redacted API token", "Redacted local agent CSRF token"]);

  // Even a model that clears every held token can't bring it back: it was never held.
  let modelSaw = "";
  const clearEverything: typeof fetch = async (_url, init) => {
    modelSaw = String(init?.body);
    return new Response(chatReply({ findings: [], tokens: [{ id: "T0", verdict: "not_secret", reason: "x" }] }));
  };
  const reviewed = await redactWithPii([turn], { apiKey: "test-openai-key", fetchFn: clearEverything });
  assert.equal(reviewed.turns[0]?.text, turns[0]?.text);
  assert.doesNotMatch(modelSaw, /⟦T\d/); // the prompt itself mentions ⟦T<n>, so match a real id
});

test("redact removes local agent CSRF tokens in table output and HTTP headers", () => {
  const turn = makeTurn({
    id: "t-csrf",
    role: "tool_result",
    text: [
      "ANTIGRAVITY_CSRF_TOKEN                 11111111-2222-3333-4444-555555555555",
      "x-antigravity-csrf-token: abcdef12-3456-7890-abcd-ef1234567890",
    ].join("\n"),
  });

  const { turns, spans } = redact([turn]);
  const out = turns[0]!;
  assert.equal(out.text.includes("11111111-2222-3333-4444-555555555555"), false);
  assert.equal(out.text.includes("abcdef12-3456-7890-abcd-ef1234567890"), false);
  assert.equal(spans.length, 2);
  for (const span of spans) {
    assert.equal(span.kind, "secret");
    assert.equal(out.text.slice(span.start, span.end), "[REDACTED:secret]");
  }
});

test("redact handles double-escaped 4-backslash Windows paths and escaped \\n prefixes before secrets", () => {
  const turn = makeTurn({
    id: "t-escaped",
    role: "tool_result",
    text: [
      '"Path":"c:\\\\\\\\Users\\\\\\\\Demo\\\\\\\\buymychat\\\\\\\\.mcp.json"',
      '"Outside":"C:\\\\\\\\Users\\\\\\\\Demo\\\\\\\\.agent\\\\\\\\config.json"',
      '\\nANTIGRAVITY_CSRF_TOKEN                 99999999-aaaa-bbbb-cccc-dddddddddddd\\r\\n',
      '\\nANTHROPIC_API_KEY=sk-ant-escaped-secret-value\\n',
    ].join(" "),
  });

  const { turns } = redact([turn], { repoRoot: "c:\\Users\\Demo\\buymychat" });
  const out = turns[0]!;
  assert.equal(out.text.includes("Demo"), false);
  assert.equal(out.text.includes(".mcp.json"), true);
  assert.equal(out.text.includes("99999999-aaaa-bbbb-cccc-dddddddddddd"), false);
  assert.equal(out.text.includes("sk-ant-escaped-secret-value"), false);
  assert.deepEqual(scanForLeaks(turns), []);
});

test("scanForLeaks ignores doc template placeholders like /Users/<name>/... while catching real paths", () => {
  const docsTurn = makeTurn({
    id: "t-docs",
    text: "Example docs: `/Users/<name>/...`, `C:\\Users\\<you>\\.agent`, and literal `C:\\Users\\`.",
    toolInput: {
      Content: 'assert.equal(out.text.includes("/Users/"), false); // `C:\\Users\\`',
    },
  });
  assert.deepEqual(scanForLeaks([docsTurn]), []);

  const realLeak = makeTurn({
    id: "t-real-path",
    text: "Leaked C:\\Users\\alice\\secrets.txt",
  });
  assert.ok(scanForLeaks([realLeak]).length > 0);
});

test("redact structurally redacts sensitive object keys in toolInput without regex overhead", () => {
  const turn = makeTurn({
    id: "t-struct",
    role: "assistant",
    toolName: "call_mcp_tool",
    toolInput: {
      accountUuid: "u-98765432-abcd",
      organizationUuid: "org-12345",
      apiKey: "opaque-value-without-prefix",
      safeTitle: "Parse transcripts",
    },
  });

  const { turns, spans } = redact([turn]);
  assert.deepEqual(turns[0]?.toolInput, {
    accountUuid: "[REDACTED:account_id]",
    organizationUuid: "[REDACTED:account_id]",
    apiKey: "[REDACTED:secret]",
    safeTitle: "Parse transcripts",
  });
  assert.equal(spans.length, 3);
  assert.equal(spans[0]?.kind, "account_id");
  assert.equal(spans[2]?.kind, "secret");
});

test("redact catches high-entropy unknown tokens while preserving UUIDs, identifiers, and git SHAs", () => {
  const unknownToken = "K9mP2xQ8vR4zL7wN1cB6yT3jH5fD0g";
  const gitSha = "143844ab1141016294fa03d9b83ce70006865000";
  const uuid = "11111111-2222-4333-8444-555555555555";
  const turn = makeTurn({
    id: "t-entropy",
    text: `Secret ${unknownToken} commit ${gitSha} id ${uuid} fn verifyTranscriptBelongsToRepo`,
  });

  const { turns, spans } = redact([turn]);
  const out = turns[0]!;

  assert.equal(out.text.includes(unknownToken), false);
  assert.equal(out.text.includes(gitSha), true);
  assert.equal(out.text.includes(uuid), true);
  assert.equal(out.text.includes("verifyTranscriptBelongsToRepo"), true);
  assert.equal(spans.length, 1);
  assert.equal(spans[0]?.kind, "secret");
  assert.equal(out.text.slice(spans[0]!.start, spans[0]!.end), "[REDACTED:secret]");
});

test("redactWithPii sends only rule-redacted text to the model, applies its findings, and falls back without a key", async (t) => {
  let receivedPayload = "";
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      receivedPayload = Buffer.concat(chunks).toString("utf8");
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        chatReply({
          findings: [
            { turnId: "t-pii", exactSubstring: "Alice Johnson", category: "person_name", reason: "individual name" },
            { turnId: "t-pii", exactSubstring: "BuyMyChat", category: "client_detail", reason: "project name" },
            { turnId: "t-pii", exactSubstring: "Kunal", category: "person_name", reason: "team member" },
          ],
        }),
      );
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  t.after(() => server.close());
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");

  const rawTurn = makeTurn({
    id: "t-pii",
    text: "Alice Johnson shared the BuyMyChat key with Kunal: sk-ant-api03-neverSendRawKey1234",
  });
  const finalResult = await redactWithPii([rawTurn], {
    apiKey: "test-openai-key",
    apiUrl: `http://127.0.0.1:${addr.port}/v1/chat/completions`,
    projectName: "buymychat",
    keepTerms: ["kunal"],
  });

  assert.equal(receivedPayload.includes("neverSendRawKey1234"), false);
  assert.match(receivedPayload, /project \\"buymychat\\"/);
  assert.match(receivedPayload, /never list them: buymychat, kunal/);
  // The project's name and kept names stay even though the model listed them.
  assert.equal(finalResult.turns[0]?.text, "[REDACTED:manual] shared the BuyMyChat key with Kunal: [REDACTED:secret]");
  assert.ok(finalResult.spans.some((s) => s.kind === "manual" && s.reason.includes("person_name")));
  for (const span of finalResult.spans) {
    assert.equal(finalResult.turns[0]?.text.slice(span.start, span.end), `[REDACTED:${span.kind}]`);
  }

  assert.deepEqual(finalResult.unreviewedTurnIds, []);

  // Without a key the rules still run; the turn is reported as not reviewed by the model.
  const fallback = await redactWithPii([rawTurn], { apiKey: "" });
  assert.equal(fallback.turns[0]?.text, "Alice Johnson shared the BuyMyChat key with Kunal: [REDACTED:secret]");
  assert.deepEqual(fallback.unreviewedTurnIds, ["t-pii"]);
  assert.match(fallback.reviewError ?? "", /OPENAI_API_KEY/);
});

test("redact removes Slack, Stripe and JWT tokens and private share links", () => {
  const secrets = [
    "xoxb-1234567890-abcdefghijkl",
    "sk_live_51HxAbCdEfGhIjKlMnOp",
    "rk_test_51HxAbCdEfGhIjKlMnOp",
    "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N",
    "https://claude.ai/artifact/5pfYAhcpuxkP61cHBuuhks",
    "https://claude.ai/code/session_01XNLVYKF9Bb4nkC5xXT49Yo",
    "https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz",
  ];
  const turn = makeTurn({ id: "t-more", role: "tool_result", text: secrets.map((s) => `see ${s} now`).join("\n") });
  assert.equal(scanForLeaks([turn]).length > 0, true);

  const { turns, spans } = redact([turn]);
  for (const secret of secrets) {
    assert.equal(turns[0]!.text.includes(secret), false, secret);
  }
  assert.equal(turns[0]!.text, secrets.map(() => "see [REDACTED:secret] now").join("\n"));
  assert.equal(spans.filter((s) => s.reason === "Redacted private share link").length, 3);
  assert.deepEqual(scanForLeaks(turns), []);
});

test("redact removes AIza and AQ. provider API keys", () => {
  const vertexKey = "AQ.Ab8RN6ExampleProviderKey000000000000000000000000000000";
  const aistudioKey = "AIzaSyExampleProviderKey1234567890abcdef";
  const turn = makeTurn({
    id: "t-provider-keys",
    text: `Keys ${vertexKey} and ${aistudioKey}`,
  });

  const { turns, spans } = redact([turn]);
  assert.equal(turns[0]?.text, "Keys [REDACTED:secret] and [REDACTED:secret]");
  assert.equal(spans.length, 2);
});

test("redactWithPii retries transient HTTP 503 responses and succeeds", async (t) => {
  let attempts = 0;
  const server = http.createServer((_req, res) => {
    attempts++;
    if (attempts < 3) {
      res.writeHead(503, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { message: "high demand" } }));
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      chatReply({ findings: [] }),
    );
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  t.after(() => server.close());
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");

  const res = await redactWithPii([makeTurn({ id: "t-retry", text: "Safe technical text" })], {
    apiKey: "test-openai-key",
    apiUrl: `http://127.0.0.1:${addr.port}/v1/chat/completions`,
    retryBaseDelayMs: 5,
  });

  assert.equal(attempts, 3);
  assert.equal(res.turns[0]?.text, "Safe technical text");
});

test("redact removes SEPOLIA_RPC_URL, PEM private keys, AWS AKIA keys, credentialed URLs, and requestId", () => {
  const pemBlock = "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC\n-----END PRIVATE KEY-----";
  const turn = makeTurn({
    id: "t-gitleaks",
    role: "tool_result",
    text: [
      "SEPOLIA_RPC_URL=https://eth-sepolia.g.alchemy.com/v2/secretAlchemyKey123",
      pemBlock,
      "AWS=AKIAIOSFODNN7EXAMPLE",
      "DB=postgres://admin:supersecret@db.internal:5432/prod",
      "requestId: req_abc123xyz",
    ].join("\n"),
    toolInput: {
      requestId: "req_tool_999",
    },
  });

  const { turns, spans } = redact([turn]);
  const out = turns[0]!;

  assert.equal(out.text.includes("secretAlchemyKey123"), false);
  assert.equal(out.text.includes("MIIEvQIBADANBgkqhkiG9w0"), false);
  assert.equal(out.text.includes("AKIAIOSFODNN7EXAMPLE"), false);
  assert.equal(out.text.includes("admin:supersecret"), false);
  assert.equal(out.text.includes("req_abc123xyz"), false);
  assert.deepEqual(out.toolInput, { requestId: "[REDACTED:account_id]" });
  assert.equal(spans.length, 6);
  assert.deepEqual(scanForLeaks(turns), []);
});

test("redactWithPii sizes batches, splits a batch when the reply is cut off, covers tool inputs, and falls back on a refusal", async (t) => {
  const bodies: Array<{ max_completion_tokens: number; response_format?: unknown; items: Array<{ turnId: string; text: string }> }> = [];
  let replyWith = "split-first";
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const items = JSON.parse(body.messages.at(-1).content) as Array<{ turnId: string; text: string }>;
      bodies.push({ max_completion_tokens: body.max_completion_tokens, response_format: body.response_format, items });
      res.writeHead(200, { "Content-Type": "application/json" });
      if (replyWith === "refusal") {
        res.end(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: null, refusal: "No." } }] }));
        return;
      }
      if (replyWith === "split-first" && items.length > 1) {
        replyWith = "ok";
        res.end(JSON.stringify({ choices: [{ finish_reason: "length", message: { content: '{"findings":[{"tu' } }] }));
        return;
      }
      const findings = items
        .filter((item) => item.text.includes("Alice Johnson"))
        .map((item) => ({ turnId: item.turnId, exactSubstring: "Alice Johnson", category: "person_name", reason: "name" }));
      res.end(chatReply({ findings }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  t.after(() => server.close());
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");
  const apiOptions = { apiKey: "test-openai-key", apiUrl: `http://127.0.0.1:${addr.port}/v1/chat/completions` };

  const turns = [
    makeTurn({ id: "t-text", text: "Pairing with Alice Johnson today" }),
    makeTurn({
      id: "t-tool",
      role: "assistant",
      toolName: "Bash",
      toolInput: { command: "git commit -m 'fix for Alice Johnson'", note: "[REDACTED:path]" },
    }),
    makeTurn({ id: "t-big", role: "tool_result", text: "x ".repeat(45_000) + "Alice Johnson" }),
  ];
  const result = await redactWithPii(turns, apiOptions);

  assert.equal(result.turns[0]?.text, "Pairing with [REDACTED:manual] today");
  assert.deepEqual(result.turns[1]?.toolInput, {
    command: "git commit -m 'fix for [REDACTED:manual]'",
    note: "[REDACTED:path]",
  });
  assert.ok(result.turns[2]?.text.endsWith("[REDACTED:manual]"));
  assert.ok(result.spans.some((s) => s.turnId === "t-tool" && s.reason.startsWith("toolInput.command:")));

  // The 90k-char turn is chunked, no request is over the batch size, and the first batch was split after a cut-off reply.
  assert.ok(bodies.every((b) => b.items.every((item) => item.text.length <= 20_000)));
  assert.ok(bodies.every((b) => b.items.reduce((n, item) => n + item.text.length, 0) <= 60_000));
  assert.equal(bodies[0]!.items.length, bodies[1]!.items.length + bodies[2]!.items.length);
  assert.ok(bodies.every((b) => b.max_completion_tokens === 16_000 && b.response_format !== undefined));

  replyWith = "refusal";
  const refused = await redactWithPii([turns[0]!], apiOptions);
  assert.equal(refused.turns[0]?.text, "Pairing with Alice Johnson today"); // rules-only: names unchecked
  assert.deepEqual(refused.unreviewedTurnIds, ["t-text"]);
  assert.match(refused.reviewError ?? "", /incomplete reply \(refusal\)/);
});

test("redactSession redacts the title and summary and drops raw session ids and paths", async (t) => {
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const items = JSON.parse(JSON.parse(Buffer.concat(chunks).toString("utf8")).messages.at(-1).content) as Array<{ turnId: string; text: string }>;
      const findings = items
        .filter((item) => item.text.includes("Alice Johnson"))
        .map((item) => ({ turnId: item.turnId, exactSubstring: "Alice Johnson", category: "person_name", reason: "name" }));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(chatReply({ findings }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  t.after(() => server.close());
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");

  const sessionHash = chatHash("claude-code", "raw-session-id");
  const result = await redactSession(
    {
      meta: {
        sessionId: "raw-session-id",
        sessionHash,
        projectId: "-Users-demo-buymychat",
        title: "Fix /Users/demo/notes.md for Alice Johnson",
        summary: "Asked alice@example.com",
        parentConversationId: "raw-parent-id",
        transcriptPath: "/Users/demo/.claude/projects/-Users-demo-buymychat/raw-session-id.jsonl",
        source: "claude-code",
        synthetic: false,
      },
      turns: [makeTurn({ id: "u1", sessionHash, text: "Hello" })],
    },
    { apiKey: "test-openai-key", apiUrl: `http://127.0.0.1:${addr.port}/v1/chat/completions` },
  );

  assert.deepEqual(result.meta, {
    sessionHash,
    source: "claude-code",
    synthetic: false,
    title: "Fix [REDACTED:path] for [REDACTED:manual]",
    summary: "Asked [REDACTED:email]",
    parentSessionHash: chatHash("claude-code", "raw-parent-id"),
  });
  assert.deepEqual(result.turns.map((turn) => turn.id), ["u1"]);
  assert.ok(result.spans.every((span) => span.turnId === "u1"));
  assert.equal(JSON.stringify(result).includes("raw-"), false);
});

test("redactWithPii lets the model judge random-looking tokens it sees only as outlines, and redacts the rest", async (t) => {
  const branch = "kunal/bmc-10-parse-claude-code-transcripts-into-clean";
  const apiSecret = "K9mP2xQ8vR4zL7wN1cB6yT3jH5fD0g";
  const unjudged = "Zq8Rt5Wm2Kp9Lx4Nv7Bc1Hd6Fg3Js0";
  const sent: string[] = [];
  let fail = false;
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8");
      sent.push(body);
      if (fail) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { message: "bad request" } }));
        return;
      }
      const items = JSON.parse(JSON.parse(body).messages.at(-1).content) as Array<{ turnId: string; text: string }>;
      const ids = items.flatMap((item) => [...item.text.matchAll(/⟦(T\d+) ([^⟧]*)⟧/g)].map((m) => [m[1]!, m[2]!] as const));
      // Like the real model: slug-shaped outlines are not secrets, mixed-case noise is; the third token gets no verdict.
      const tokens = ids
        .filter(([, outline]) => !outline.startsWith("Aa0AA"))
        .map(([id, outline]) => ({ id, verdict: outline.includes("/") ? "not_secret" : "secret", reason: "outline" }));
      tokens.push({ id: "T999", verdict: "not_secret", reason: "not shown, must be ignored" });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(chatReply({ findings: [], tokens }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  t.after(() => server.close());
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");
  const apiOptions = { apiKey: "test-openai-key", apiUrl: `http://127.0.0.1:${addr.port}/v1/chat/completions` };

  const turns = [
    makeTurn({ id: "t-tokens", role: "tool_result", text: `"gitBranchName":"${branch}" token: ${apiSecret} id ${unjudged}` }),
    makeTurn({ id: "t-tool", role: "assistant", toolName: "Bash", toolInput: { command: `git push origin ${branch}` } }),
  ];
  const result = await redactWithPii(turns, apiOptions);

  for (const raw of [branch, apiSecret, unjudged]) {
    assert.equal(sent.some((body) => body.includes(raw)), false, `${raw} was sent to the model`);
  }
  assert.equal(
    result.turns[0]?.text,
    `"gitBranchName":"${branch}" token: [REDACTED:secret] id [REDACTED:secret]`,
  );
  assert.deepEqual(result.turns[1]?.toolInput, { command: `git push origin ${branch}` });
  for (const span of result.spans.filter((s) => s.end > s.start)) {
    assert.equal(result.turns[0]?.text.slice(span.start, span.end), `[REDACTED:${span.kind}]`);
  }
  assert.deepEqual(result.unreviewedTurnIds, []);

  // If the model can't answer, every held token falls back to the rules and is redacted.
  fail = true;
  const fallback = await redactWithPii(turns, apiOptions);
  assert.equal(fallback.turns[0]?.text, `"gitBranchName":"[REDACTED:secret]" token: [REDACTED:secret] id [REDACTED:secret]`);
  assert.deepEqual(fallback.turns[1]?.toolInput, { command: "git push origin [REDACTED:secret]" });
  assert.deepEqual(fallback.unreviewedTurnIds.sort(), ["t-tokens", "t-tool"]);
});
