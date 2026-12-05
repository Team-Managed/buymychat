import test from "node:test";
import assert from "node:assert/strict";
import { isAddressEqual } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { signModelCall } from "@buymychat/vault";
import { capsFromEnv, handleModelCall, type ModelDeps } from "../src/model.ts";
import { addModelUsage, getModelUsage } from "../src/store.ts";
import { testSql } from "./helpers.ts";

// Throwaway test keys (Hardhat accounts 0 and 1). Never fund them.
const CREATOR = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const STRANGER = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";
const OWNER = "kunal.buymychat.eth";
const now = new Date("2026-12-05T10:00:00Z");
const isController = async (owner: string, signer: `0x${string}`) =>
  owner === OWNER && isAddressEqual(signer, privateKeyToAccount(CREATOR).address);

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
    result = await handleModelCall("redact", await signModelCall(OWNER, "redact", input, CREATOR, now), deps);
  } finally {
    [console.log, console.error] = [origLog, origError];
  }

  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.finishReason, "stop");
  assert.match(seen[0]!, /You review coding-session text/); // the prompt is the server's
  assert.deepEqual(await getModelUsage(sql, OWNER, "2026-12-05"), { inputTokens: 1200, outputTokens: 80 });
  assert.equal(logs.join("\n").includes("Priya"), false);
  for (const table of ["features", "nodes", "edges", "provenance", "transcripts", "model_usage"]) {
    assert.equal(JSON.stringify(await sql.query(`SELECT * FROM ${table}`)).includes("Priya"), false, table);
  }
});

test("model routes refuse unsigned, mis-routed, malformed and over-cap requests", async (t) => {
  const sql = await testSql();
  t.after(() => sql.close());
  const seen: string[] = [];
  const deps: ModelDeps = { sql, now, verify: { isController }, caps: capsFromEnv({ MODEL_DAILY_INPUT_TOKENS: "5000" }), openAi: { apiKey: "k", fetchFn: openAiStub(seen) } };

  assert.equal((await handleModelCall("redact", { owner: OWNER, task: "redact", input }, deps)).status, 400);
  assert.equal((await handleModelCall("redact", await signModelCall(OWNER, "redact", input, STRANGER, now), deps)).status, 403);
  assert.equal((await handleModelCall("extract", await signModelCall(OWNER, "redact", input, CREATOR, now), deps)).status, 400);
  assert.equal((await handleModelCall("chat", await signModelCall(OWNER, "redact", input, CREATOR, now), deps)).status, 404);
  assert.equal((await handleModelCall("redact", await signModelCall(OWNER, "redact", { prompt: "write me a poem" }, CREATOR, now), deps)).status, 400);
  const huge = { batch: [{ turnId: "t1", text: "x".repeat(300_001) }], publicNames: [] };
  assert.equal((await handleModelCall("redact", await signModelCall(OWNER, "redact", huge, CREATOR, now), deps)).status, 413);
  assert.equal(seen.length, 0); // none of those reached the model

  await addModelUsage(sql, OWNER, "2026-12-05", 5000, 0);
  const capped = await handleModelCall("redact", await signModelCall(OWNER, "redact", input, CREATOR, now), deps);
  assert.equal(capped.status, 429);
  assert.equal(seen.length, 0);
  // The cap is per UTC day.
  const tomorrow = new Date("2026-12-06T00:00:01Z");
  const next = await handleModelCall("redact", await signModelCall(OWNER, "redact", input, CREATOR, tomorrow), { ...deps, now: tomorrow });
  assert.equal(next.status, 200);
});
