import test from "node:test";
import assert from "node:assert/strict";
import { redactWithPii } from "../src/redact.ts";
import { createBrowserModelCaller } from "../src/model-browser.ts";
import { redactWithPiiCore } from "../src/redact-core.ts";
import { privateKeyToAccount } from "viem/accounts";
import type { SignedModelCall } from "../src/sign.ts";
import type { Turn } from "../src/types.ts";
import { withTestDevice } from "./device-env.ts";

const KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"; // Hardhat account 0, test only
const turn: Turn = { id: "t1", parentId: null, sessionHash: "h", role: "user", text: "Ask Priya about the deploy", timestamp: "" };

const withCreatorEnv = (t: test.TestContext) => withTestDevice(t, KEY, { BUYMYCHAT_API_URL: "https://api.test" });

test("with no local OpenAI key, the review goes to our API as signed data, without the prompt", async (t) => {
  withCreatorEnv(t);
  const sent: Array<{ url: string; body: SignedModelCall }> = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    sent.push({ url, body: JSON.parse(String(init.body)) });
    const finding = { turnId: "t1", exactSubstring: "Priya", category: "person_name", reason: "a name" };
    return new Response(JSON.stringify({ finishReason: "stop", content: JSON.stringify({ findings: [finding], tokens: [] }), inputTokens: 10, outputTokens: 5 }));
  }) as typeof fetch;

  const result = await redactWithPii([turn], { fetchFn, projectName: "buymychat" });

  assert.equal(result.turns[0]?.text.includes("Priya"), false);
  assert.deepEqual(result.unreviewedTurnIds, []);
  assert.equal(sent[0]?.url, "https://api.test/api/model/redact");
  assert.equal(sent[0]?.body.owner, "kunal.buymychat.eth");
  assert.deepEqual(sent[0]?.body.input, { batch: [{ turnId: "t1", text: "Ask Priya about the deploy" }], projectName: "buymychat", publicNames: ["buymychat"] });
  assert.equal(JSON.stringify(sent).includes("You review coding-session text"), false); // the prompt stays on the server
});

test("over the daily cap, the API's 429 is not retried and the turns stay unreviewed", async (t) => {
  withCreatorEnv(t);
  let calls = 0;
  const fetchFn = (async () => {
    calls++;
    return new Response(JSON.stringify({ error: "Daily model limit reached" }), { status: 429 });
  }) as typeof fetch;

  const result = await redactWithPii([turn], { fetchFn });
  assert.equal(calls, 1);
  assert.deepEqual(result.unreviewedTurnIds, ["t1"]);
  assert.match(result.reviewError ?? "", /429: Daily model limit reached/);
});

test("browser redaction uses the same signed hosted model route and sends no device key", async () => {
  let requestUrl = "";
  let requestBody: Record<string, unknown> = {};
  const modelCall = createBrowserModelCaller({
    apiUrl: "https://api.test",
    owner: "kunal.buymychat.eth",
    account: privateKeyToAccount(KEY),
    fetchFn: (async (url: string | URL | Request, init?: RequestInit) => {
      requestUrl = String(url);
      requestBody = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({
        finishReason: "stop",
        content: JSON.stringify({ findings: [{ turnId: "t1", exactSubstring: "Priya", category: "person_name", reason: "a name" }], tokens: [] }),
        inputTokens: 10,
        outputTokens: 5,
      }));
    }) as typeof fetch,
  });

  const result = await redactWithPiiCore([turn], { modelCall, projectName: "buymychat" });
  assert.equal(result.turns[0]?.text, "Ask [REDACTED:manual] about the deploy");
  assert.equal(requestUrl, "https://api.test/api/model/redact");
  assert.equal(requestBody.owner, "kunal.buymychat.eth");
  assert.equal("privateKey" in requestBody, false);
  assert.deepEqual(result.unreviewedTurnIds, []);
});
