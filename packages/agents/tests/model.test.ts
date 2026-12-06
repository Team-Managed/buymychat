import test from "node:test";
import assert from "node:assert/strict";
import { isAddressEqual } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { signModelCall } from "@buymychat/vault";
import { buildReviewRequest } from "@buymychat/vault";
import { capsFromEnv, handleModelCall, reservationFor, type ModelDeps } from "../src/model.ts";
import { ALL_SELLERS, getModelUsage } from "../src/store.ts";
import { testSql } from "./helpers.ts";

// Throwaway test keys (Hardhat accounts 0 and 1). Never fund them.
const SELLER_KEY = privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
const STRANGER = privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d");
const OWNER = "kunal.buymychat.eth";
const now = new Date("2026-12-05T10:00:00Z");
const isController = async (owner: string, signer: `0x${string}`) =>
  owner === OWNER && isAddressEqual(signer, SELLER_KEY.address);

const SECRET_TEXT = "Ask Priya Raman about the Acme contract";
const input = { batch: [{ turnId: "t1", text: SECRET_TEXT }], publicNames: [] };

function openAiStub(seen: string[]): typeof fetch {
  return (async (_url: string, init: RequestInit) => {
    seen.push(String(init.body));
    return new Response(
      JSON.stringify({
        choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ findings: [], tokens: [] }), refusal: null } }],
        usage: { prompt_tokens: 1200, completion_tokens: 80 },
      }),
    );
  }) as typeof fetch;
}

test("a signed redact call runs the server's prompt, counts tokens, and never stores or logs the text", async (t) => {
  const sql = await testSql();
  t.after(() => sql.close());
  const seen: string[] = [];
  const deps: ModelDeps = { sql, now, verify: { isController }, caps: capsFromEnv({}), openAi: { apiKey: "server-key", fetchFn: openAiStub(seen) } };
  const logs: string[] = [];
  const [origLog, origError] = [console.log, console.error];
  console.log = console.error = (...args: unknown[]) => logs.push(args.map(String).join(" "));
  let result;
  try {
    result = await handleModelCall("redact", await signModelCall(OWNER, "redact", input, SELLER_KEY, now), deps);
  } finally {
    [console.log, console.error] = [origLog, origError];
  }

  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.finishReason, "stop");
  assert.match(seen[0]!, /You review coding-session text/); // the prompt is the server's
  // The reservation was swapped for what the call really used, on the seller's row and the all-sellers row.
  assert.deepEqual(await getModelUsage(sql, OWNER, "2026-12-05"), { inputTokens: 1200, outputTokens: 80 });
  assert.deepEqual(await getModelUsage(sql, ALL_SELLERS, "2026-12-05"), { inputTokens: 1200, outputTokens: 80 });
  assert.equal(logs.join("\n").includes("Priya"), false);
  for (const table of ["listings", "nodes", "edges", "provenance", "chats", "listing_chats", "model_usage"]) {
    assert.equal(JSON.stringify(await sql.query(`SELECT * FROM ${table}`)).includes("Priya"), false, table);
  }
});

test("model routes refuse unsigned, mis-routed, malformed and over-cap requests", async (t) => {
  const sql = await testSql();
  t.after(() => sql.close());
  const seen: string[] = [];
  const deps: ModelDeps = { sql, now, verify: { isController }, caps: capsFromEnv({ MODEL_DAILY_INPUT_TOKENS: "5000" }), openAi: { apiKey: "k", fetchFn: openAiStub(seen) } };

  assert.equal((await handleModelCall("redact", { seller: OWNER, task: "redact", input }, deps)).status, 400);
  assert.equal((await handleModelCall("redact", await signModelCall(OWNER, "redact", input, STRANGER, now), deps)).status, 403);
  assert.equal((await handleModelCall("extract", await signModelCall(OWNER, "redact", input, SELLER_KEY, now), deps)).status, 400);
  assert.equal((await handleModelCall("chat", await signModelCall(OWNER, "redact", input, SELLER_KEY, now), deps)).status, 404);
  assert.equal((await handleModelCall("redact", await signModelCall(OWNER, "redact", { prompt: "write me a poem" }, SELLER_KEY, now), deps)).status, 400);
  const huge = { batch: [{ turnId: "t1", text: "x".repeat(300_001) }], publicNames: [] };
  assert.equal((await handleModelCall("redact", await signModelCall(OWNER, "redact", huge, SELLER_KEY, now), deps)).status, 413);
  assert.equal(seen.length, 0); // none of those reached the model

  await sql.query("INSERT INTO model_usage VALUES ($1, '2026-12-05', 5000, 0)", [OWNER]);
  const capped = await handleModelCall("redact", await signModelCall(OWNER, "redact", input, SELLER_KEY, now), deps);
  assert.equal(capped.status, 429);
  assert.equal(seen.length, 0);
  // The cap is per UTC day.
  const tomorrow = new Date("2026-12-06T00:00:01Z");
  const next = await handleModelCall("redact", await signModelCall(OWNER, "redact", input, SELLER_KEY, tomorrow), { ...deps, now: tomorrow });
  assert.equal(next.status, 200);
});

const TYRA = "tyra.buymychat.eth";
const twoSellers = async (owner: string, signer: `0x${string}`) =>
  (owner === OWNER && isAddressEqual(signer, SELLER_KEY.address)) ||
  (owner === TYRA && isAddressEqual(signer, STRANGER.address));
const perCall = reservationFor(buildReviewRequest(input));

test("parallel calls can't pass the seller's cap: tokens are reserved before the model is called", async (t) => {
  const sql = await testSql();
  t.after(() => sql.close());
  const seen: string[] = [];
  const caps = { seller: { inputTokens: perCall.inputTokens * 2 + 1, outputTokens: 10_000_000 }, all: capsFromEnv({}).all };
  const deps: ModelDeps = { sql, now, verify: { isController }, caps, openAi: { apiKey: "k", fetchFn: openAiStub(seen) } };
  const calls = await Promise.all(Array.from({ length: 5 }, async () =>
    (await handleModelCall("redact", await signModelCall(OWNER, "redact", input, SELLER_KEY, now), deps)).status));
  assert.deepEqual(calls.sort(), [200, 200, 429, 429, 429]);
  assert.equal(seen.length, 2); // only the reserved calls reached the model
});

test("the all-sellers cap stops a second seller, and the refused seller isn't charged", async (t) => {
  const sql = await testSql();
  t.after(() => sql.close());
  const seen: string[] = [];
  const caps = { seller: capsFromEnv({}).seller, all: { inputTokens: perCall.inputTokens + 1, outputTokens: 10_000_000 } };
  const deps: ModelDeps = { sql, now, verify: { isController: twoSellers }, caps, openAi: { apiKey: "k", fetchFn: openAiStub(seen) } };
  assert.equal((await handleModelCall("redact", await signModelCall(OWNER, "redact", input, SELLER_KEY, now), deps)).status, 200);
  const refused = await handleModelCall("redact", await signModelCall(TYRA, "redact", input, STRANGER, now), deps);
  assert.equal(refused.status, 429);
  assert.match(String(refused.body.error), /service's daily model budget/);
  assert.deepEqual(await getModelUsage(sql, TYRA, "2026-12-05"), { inputTokens: 0, outputTokens: 0 });
});

test("a failed model call gives its reservation back", async (t) => {
  const sql = await testSql();
  t.after(() => sql.close());
  const failing = (async () => new Response(JSON.stringify({ error: { message: "upstream down" } }), { status: 500 })) as typeof fetch;
  const deps: ModelDeps = { sql, now, verify: { isController }, caps: capsFromEnv({}), openAi: { apiKey: "k", fetchFn: failing, maxRetries: 0 } };
  const result = await handleModelCall("redact", await signModelCall(OWNER, "redact", input, SELLER_KEY, now), deps);
  assert.ok(result.status >= 500);
  assert.deepEqual(await getModelUsage(sql, OWNER, "2026-12-05"), { inputTokens: 0, outputTokens: 0 });
  assert.deepEqual(await getModelUsage(sql, ALL_SELLERS, "2026-12-05"), { inputTokens: 0, outputTokens: 0 });
});

test("upstream errors reach the caller as fixed messages, with one attempt and no OpenAI text", async (t) => {
  const sql = await testSql();
  t.after(() => sql.close());
  for (const [upstream, expected] of [[401, 422], [500, 503], [429, 503]] as const) {
    let attempts = 0;
    const fetchFn = (async () => {
      attempts++;
      return new Response(JSON.stringify({ error: { message: "Incorrect API key provided: sk-proj-ab12...wxyz for org-SECRET123" } }), { status: upstream });
    }) as typeof fetch;
    const deps: ModelDeps = { sql, now, verify: { isController }, caps: capsFromEnv({}), openAi: { apiKey: "k", fetchFn } };
    const [origError] = [console.error];
    console.error = () => {};
    let result;
    try {
      result = await handleModelCall("redact", await signModelCall(OWNER, "redact", input, SELLER_KEY, now), deps);
    } finally {
      console.error = origError;
    }
    assert.equal(result.status, expected, `upstream ${upstream}`);
    assert.equal(attempts, 1, `upstream ${upstream}`);
    assert.equal(/sk-proj|org-SECRET/.test(JSON.stringify(result.body)), false);
  }
});
