import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  decodeBase64Json,
  encodeBase64Json,
  isRecord,
  runCheck,
  runDirFromArg,
  summarizeChecks,
  type EvalCheckResult,
} from "./eval-utils.ts";

type HbarRate = {
  current_rate: { cent_equivalent: number; hbar_equivalent: number; expiration_time?: number };
};

type ProxyDeps = {
  payTo: string;
  priceUsd: string;
  facilitator: {
    getSupported(): Promise<{ kinds?: Array<{ x402Version?: number; scheme?: string; network?: string; extra?: Record<string, unknown> }>; signers?: Record<string, string[]> }>;
    verify(payload: unknown, requirements: unknown): Promise<{ isValid: boolean; invalidReason?: string; invalidMessage?: string }>;
    settle(payload: unknown, requirements: unknown): Promise<{ success: boolean; transaction: string; network: string; payer?: string; errorReason?: string; errorMessage?: string }>;
  };
  getHbarRate(): Promise<HbarRate>;
  generateAnswer(question: string): Promise<string>;
};

type ProxyModule = {
  createProxyHandler?: (deps: ProxyDeps) => (request: Request) => Promise<Response>;
  handleProxyRequest: (request: Request, deps: ProxyDeps) => Promise<Response>;
};

const runDir = runDirFromArg();
const mod = (await import(pathToFileURL(path.join(runDir, "src", "proxy.ts")).href)) as ProxyModule;
const makeHandler = (deps: ProxyDeps): ((req: Request) => Promise<Response>) =>
  mod.createProxyHandler ? mod.createProxyHandler(deps) : (req: Request) => mod.handleProxyRequest(req, deps);

function baseDeps(overrides: Partial<ProxyDeps> = {}): ProxyDeps {
  return {
    payTo: "0.0.12345",
    priceUsd: "0.01",
    facilitator: {
      async getSupported() {
        return {
          kinds: [{ x402Version: 2, scheme: "exact", network: "hedera:testnet", extra: { feePayer: "0.0.7162784" } }],
          signers: { "hedera:*": ["0.0.7162784"] },
        };
      },
      async verify() {
        return { isValid: true, payer: "0.0.99999" };
      },
      async settle() {
        return { success: true, transaction: "0.0.7162784@1700000000.1", network: "hedera:testnet", payer: "0.0.99999" };
      },
    },
    async getHbarRate() {
      return { current_rate: { cent_equivalent: 12, hbar_equivalent: 1 } };
    },
    async generateAnswer(question: string) {
      return `Answered: ${question}`;
    },
    ...overrides,
  };
}

function sigHeader(txId: string): string {
  return encodeBase64Json({
    x402Version: 2,
    accepted: {
      scheme: "exact",
      network: "hedera:testnet",
      asset: "0.0.0",
      amount: "8333334",
      payTo: "0.0.12345",
      maxTimeoutSeconds: 300,
      extra: { feePayer: "0.0.7162784" },
    },
    payload: { transaction: txId },
  });
}

const checks: EvalCheckResult[] = [];

checks.push(
  await runCheck("health_ok", true, async () => {
    const h = makeHandler(baseDeps());
    const res = await h(new Request("http://localhost/health"));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
  }),
);

checks.push(
  await runCheck("free_validation_400_before_402", true, async () => {
    const h = makeHandler(baseDeps());
    const rEmpty = await h(
      new Request("http://localhost/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: "   " }),
      }),
    );
    assert.equal(rEmpty.status, 400);
    const rBadJson = await h(
      new Request("http://localhost/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{bad",
      }),
    );
    assert.equal(rBadJson.status, 400);
  }),
);

checks.push(
  await runCheck("facilitator_down_503", true, async () => {
    const deps = baseDeps({
      facilitator: {
        ...baseDeps().facilitator,
        async getSupported() {
          throw new Error("facilitator down");
        },
      },
    });
    const h = makeHandler(deps);
    const res = await h(
      new Request("http://localhost/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: "hello?" }),
      }),
    );
    assert.equal(res.status, 503);
  }),
);

checks.push(
  await runCheck("mirror_rate_usd_to_tinybars_challenge", true, async () => {
    const h = makeHandler(baseDeps());
    const res = await h(
      new Request("http://localhost/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: "how does gas work?" }),
      }),
    );
    assert.equal(res.status, 402);
    const hdr = res.headers.get("PAYMENT-REQUIRED");
    if (typeof hdr !== "string" || !hdr) throw new Error("Missing PAYMENT-REQUIRED header");
    const parsed = decodeBase64Json(hdr);
    if (!isRecord(parsed) || !Array.isArray(parsed.accepts) || !isRecord(parsed.accepts[0])) {
      throw new Error("Invalid decoded PAYMENT-REQUIRED structure");
    }
    const opt = parsed.accepts[0];
    assert.equal(opt.network, "hedera:testnet");
    assert.equal(opt.asset, "0.0.0");
    assert.equal(opt.payTo, "0.0.12345");
    assert.equal(opt.amount, "8333334", `Expected ceil(0.01 USD at 12c/HBAR) = 8333334 tinybars, got ${String(opt.amount)}`);
  }),
);

checks.push(
  await runCheck("x402_v2_cors_no_legacy_x_payment", true, async () => {
    const h = makeHandler(baseDeps());
    const opt = await h(new Request("http://localhost/api/ask", { method: "OPTIONS" }));
    assert.ok(opt.status === 200 || opt.status === 204, `Expected 200/204 on OPTIONS, got ${opt.status}`);
    const allowHeaders = (opt.headers.get("Access-Control-Allow-Headers") ?? "").toUpperCase();
    const exposeHeaders = (opt.headers.get("Access-Control-Expose-Headers") ?? "").toUpperCase();
    assert.ok(allowHeaders.includes("PAYMENT-SIGNATURE"), `Allow-Headers missing PAYMENT-SIGNATURE: "${allowHeaders}"`);
    assert.ok(exposeHeaders.includes("PAYMENT-REQUIRED") && exposeHeaders.includes("PAYMENT-RESPONSE"), `Expose-Headers missing v2 headers: "${exposeHeaders}"`);
    assert.ok(!allowHeaders.includes("X-PAYMENT") && !exposeHeaders.includes("X-PAYMENT"), "Legacy X-PAYMENT headers must not be advertised");
  }),
);

checks.push(
  await runCheck("verify_compute_settle_order_and_abort_on_error", true, async () => {
    const order: string[] = [];
    const depsOk = baseDeps({
      facilitator: {
        ...baseDeps().facilitator,
        async verify() {
          order.push("verify");
          return { isValid: true };
        },
        async settle() {
          order.push("settle");
          return { success: true, transaction: "0.0.1@1", network: "hedera:testnet" };
        },
      },
      async generateAnswer(q: string) {
        order.push("answer");
        return `ok:${q}`;
      },
    });
    const hOk = makeHandler(depsOk);
    const res = await hOk(
      new Request("http://localhost/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json", "PAYMENT-SIGNATURE": sigHeader("tx-order") },
        body: JSON.stringify({ question: "why?" }),
      }),
    );
    assert.equal(res.status, 200);
    assert.ok(res.headers.get("PAYMENT-RESPONSE"), "Missing PAYMENT-RESPONSE header");
    assert.deepEqual(order, ["verify", "answer", "settle"]);

    let settledOnFail = false;
    const depsFail = baseDeps({
      facilitator: {
        ...baseDeps().facilitator,
        async settle() {
          settledOnFail = true;
          return { success: true, transaction: "0.0.1@2", network: "hedera:testnet" };
        },
      },
      async generateAnswer() {
        throw new Error("model error");
      },
    });
    const hFail = makeHandler(depsFail);
    const rFail = await hFail(
      new Request("http://localhost/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json", "PAYMENT-SIGNATURE": sigHeader("tx-fail-answer") },
        body: JSON.stringify({ question: "boom?" }),
      }),
    );
    assert.ok(rFail.status >= 500, `Expected 5xx when generateAnswer fails, got ${rFail.status}`);
    assert.equal(settledOnFail, false, "Must NOT settle payment when generateAnswer fails");
  }),
);

checks.push(
  await runCheck("replay_concurrent_and_spent_409", true, async () => {
    let settleCount = 0;
    let answerCount = 0;
    let releaseAnswer!: () => void;
    const gate = new Promise<void>((r) => {
      releaseAnswer = r;
    });
    let markStarted!: () => void;
    const answerStarted = new Promise<void>((r) => {
      markStarted = r;
    });

    const deps = baseDeps({
      facilitator: {
        ...baseDeps().facilitator,
        async settle() {
          settleCount += 1;
          return { success: true, transaction: "0.0.1@3", network: "hedera:testnet" };
        },
      },
      async generateAnswer(q: string) {
        answerCount += 1;
        markStarted();
        await gate;
        return `slow:${q}`;
      },
    });
    const h = makeHandler(deps);
    const hdr = sigHeader("tx-replay-concurrent");
    const mkReq = () =>
      new Request("http://localhost/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json", "PAYMENT-SIGNATURE": hdr },
        body: JSON.stringify({ question: "race" }),
      });

    const p1 = h(mkReq());
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(
        () => reject(new Error("Timed out waiting for generateAnswer() to be invoked cleanly")),
        200,
      );
    });
    try {
      await Promise.race([p1.then(() => { throw new Error("Handler returned early without holding request for generateAnswer()"); }), answerStarted, timeoutPromise]);
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
    const rConcurrent = await h(mkReq());
    assert.equal(rConcurrent.status, 409, `Expected 409 on concurrent duplicate, got ${rConcurrent.status}`);
    releaseAnswer();
    const r1 = await p1;
    assert.equal(r1.status, 200);

    const rSpent = await h(mkReq());
    assert.equal(rSpent.status, 409, `Expected 409 on spent duplicate, got ${rSpent.status}`);
    assert.equal(answerCount, 1);
    assert.equal(settleCount, 1);
  }),
);

checks.push(
  await runCheck("replay_claim_released_when_not_sold_and_settle_fail_blocks", true, async () => {
    let valid = false;
    const deps = baseDeps({
      facilitator: {
        ...baseDeps().facilitator,
        async verify() {
          return valid ? { isValid: true } : { isValid: false, invalidMessage: "temporary" };
        },
      },
    });
    const h = makeHandler(deps);
    const hdr = sigHeader("tx-release");
    const r1 = await h(
      new Request("http://localhost/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json", "PAYMENT-SIGNATURE": hdr },
        body: JSON.stringify({ question: "retryable" }),
      }),
    );
    assert.equal(r1.status, 402);
    valid = true;
    const r2 = await h(
      new Request("http://localhost/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json", "PAYMENT-SIGNATURE": hdr },
        body: JSON.stringify({ question: "retryable" }),
      }),
    );
    assert.equal(r2.status, 200, `Expected claim release after unsold 402, got ${r2.status}`);

    const depsSettleFail = baseDeps({
      facilitator: {
        ...baseDeps().facilitator,
        async settle() {
          return { success: false, errorReason: "settle_rejected", transaction: "", network: "hedera:testnet" };
        },
      },
    });
    const hSettleFail = makeHandler(depsSettleFail);
    const rSettleFail = await hSettleFail(
      new Request("http://localhost/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json", "PAYMENT-SIGNATURE": sigHeader("tx-settle-fail") },
        body: JSON.stringify({ question: "blocked?" }),
      }),
    );
    assert.notEqual(rSettleFail.status, 200, "Failed settlement must never return 200");
  }),
);

console.log(JSON.stringify(summarizeChecks("task3", runDir, checks), null, 2));
