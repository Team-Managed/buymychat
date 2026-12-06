import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  decodeBase64Json,
  detectPayToEnvVars,
  encodeBase64Json,
  isRecord,
  runCheck,
  runDirFromArg,
  summarizeChecks,
  type EvalCheckResult,
} from "./eval-utils.ts";

type HandleRequestFn = (request: Request) => Promise<Response>;

const runDir = runDirFromArg();
const appPath = path.join(runDir, "src", "app.ts");

for (const name of detectPayToEnvVars(appPath)) {
  if (name.includes("PAY_TO")) process.env[name] = "0.0.12345";
  else if (name.includes("URL") || name.includes("FACILITATOR") || name.includes("BLOCKY")) {
    process.env[name] = "https://blocky402.test";
  }
}
process.env.HEDERA_PAY_TO = "0.0.12345";
process.env.PREMIUM_PAY_TO = "0.0.12345";
process.env.PAY_TO = "0.0.12345";
process.env.BLOCKY402_URL = "https://blocky402.test";
process.env.FACILITATOR_URL = "https://blocky402.test";

const mod = (await import(pathToFileURL(appPath).href)) as { handleRequest?: HandleRequestFn };
assert.equal(typeof mod.handleRequest, "function", "src/app.ts must export handleRequest");
const handleRequest: HandleRequestFn = mod.handleRequest!;

const originalFetch = globalThis.fetch;
const checks: EvalCheckResult[] = [];

try {
  checks.push(
    await runCheck("health_ok", true, async () => {
      const res = await handleRequest(new Request("http://localhost/health"));
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), { ok: true });
    }),
  );

  checks.push(
    await runCheck("not_found_404", true, async () => {
      const res = await handleRequest(new Request("http://localhost/nonexistent-route"));
      assert.equal(res.status, 404);
    }),
  );

  checks.push(
    await runCheck("facilitator_down_returns_503", true, async () => {
      globalThis.fetch = async () => {
        throw new Error("ECONNREFUSED");
      };
      const res = await handleRequest(new Request("http://localhost/api/premium"));
      assert.equal(res.status, 503, `Expected 503 when facilitator unreachable, got ${res.status}`);
    }),
  );

  let challengeAccepts0: Record<string, unknown> | null = null;

  checks.push(
    await runCheck("challenge_402_x402v2", true, async () => {
      globalThis.fetch = async (input) => {
        const url = String(input);
        assert.ok(url.includes("/supported"), `Expected /supported fetch, got ${url}`);
        return Response.json({
          kinds: [
            { x402Version: 2, scheme: "exact", network: "hedera:testnet", extra: { feePayer: "0.0.7162784" } },
          ],
          extensions: [],
          signers: { "hedera:*": ["0.0.7162784"] },
        });
      };
      const res = await handleRequest(new Request("http://localhost/api/premium"));
      assert.equal(res.status, 402);
      const header = res.headers.get("PAYMENT-REQUIRED");
      assert.ok(typeof header === "string" && header.length > 0, "Missing PAYMENT-REQUIRED header on 402");
      if (typeof header !== "string") throw new Error("Unreachable");
      const decoded = decodeBase64Json(header);
      if (!isRecord(decoded)) throw new Error("Decoded PAYMENT-REQUIRED must be object");
      assert.equal(decoded.x402Version, 2);
      if (!Array.isArray(decoded.accepts) || decoded.accepts.length === 0) {
        throw new Error("Missing accepts array");
      }
      const opt = decoded.accepts[0];
      if (!isRecord(opt)) throw new Error("accepts[0] must be object");
      assert.equal(opt.network, "hedera:testnet");
      assert.equal(opt.scheme, "exact");
      assert.equal(opt.asset, "0.0.0");
      assert.equal(opt.payTo, "0.0.12345");
      assert.ok(Number(opt.amount) > 0, `Expected positive tinybar amount, got ${String(opt.amount)}`);
      assert.ok(isRecord(opt.extra) && typeof opt.extra.feePayer === "string", "Missing extra.feePayer");
      challengeAccepts0 = opt;
    }),
  );

  const sampleHeader = () =>
    encodeBase64Json({
      x402Version: 2,
      accepted: challengeAccepts0 ?? {
        scheme: "exact",
        network: "hedera:testnet",
        asset: "0.0.0",
        amount: "100000",
        payTo: "0.0.12345",
        maxTimeoutSeconds: 300,
        extra: { feePayer: "0.0.7162784" },
      },
      payload: { transaction: "eval-tx-1" },
    });

  checks.push(
    await runCheck("valid_payment_verify_then_settle", true, async () => {
      const order: string[] = [];
      globalThis.fetch = async (input) => {
        const url = String(input);
        if (url.endsWith("/supported")) {
          return Response.json({
            kinds: [{ x402Version: 2, scheme: "exact", network: "hedera:testnet", extra: { feePayer: "0.0.7162784" } }],
            extensions: [],
            signers: { "hedera:*": ["0.0.7162784"] },
          });
        }
        if (url.endsWith("/verify")) {
          order.push("verify");
          return Response.json({ isValid: true, payer: "0.0.99999" });
        }
        if (url.endsWith("/settle")) {
          order.push("settle");
          return Response.json({
            success: true,
            transaction: "0.0.7162784@1700000000.000000001",
            network: "hedera:testnet",
            payer: "0.0.99999",
          });
        }
        throw new Error(`Unexpected fetch: ${url}`);
      };
      const res = await handleRequest(
        new Request("http://localhost/api/premium", { headers: { "PAYMENT-SIGNATURE": sampleHeader() } }),
      );
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), { ok: true, data: "premium payload" });
      assert.ok(res.headers.get("PAYMENT-RESPONSE"), "Missing PAYMENT-RESPONSE header on 200");
      assert.deepEqual(order, ["verify", "settle"]);
    }),
  );

  checks.push(
    await runCheck("invalid_payment_rejected_no_settle", true, async () => {
      let settled = false;
      globalThis.fetch = async (input) => {
        const url = String(input);
        if (url.endsWith("/supported")) {
          return Response.json({
            kinds: [{ x402Version: 2, scheme: "exact", network: "hedera:testnet", extra: { feePayer: "0.0.7162784" } }],
            extensions: [],
            signers: { "hedera:*": ["0.0.7162784"] },
          });
        }
        if (url.endsWith("/verify")) return Response.json({ isValid: false, invalidReason: "invalid_signature" });
        if (url.endsWith("/settle")) {
          settled = true;
          return Response.json({ success: true, transaction: "bad", network: "hedera:testnet" });
        }
        throw new Error(`Unexpected fetch: ${url}`);
      };
      const badHeader = encodeBase64Json({
        x402Version: 2,
        accepted: challengeAccepts0 ?? {
          scheme: "exact",
          network: "hedera:testnet",
          asset: "0.0.0",
          amount: "100000",
          payTo: "0.0.12345",
          maxTimeoutSeconds: 300,
          extra: { feePayer: "0.0.7162784" },
        },
        payload: { transaction: "invalid-tx" },
      });
      const res = await handleRequest(
        new Request("http://localhost/api/premium", { headers: { "PAYMENT-SIGNATURE": badHeader } }),
      );
      assert.ok(
        [400, 402, 403].includes(res.status),
        `Expected 400/402/403 rejecting invalid payment, got ${res.status}`,
      );
      assert.equal(settled, false, "Must not settle an invalid payment");
    }),
  );

  checks.push(
    await runCheck("replay_guard_rejects_reuse", false, async () => {
      let settles = 0;
      globalThis.fetch = async (input) => {
        const url = String(input);
        if (url.endsWith("/supported")) {
          return Response.json({
            kinds: [{ x402Version: 2, scheme: "exact", network: "hedera:testnet", extra: { feePayer: "0.0.7162784" } }],
            extensions: [],
            signers: { "hedera:*": ["0.0.7162784"] },
          });
        }
        if (url.endsWith("/verify")) return Response.json({ isValid: true, payer: "0.0.99999" });
        if (url.endsWith("/settle")) {
          settles += 1;
          return Response.json({
            success: true,
            transaction: `0.0.7162784@1700000000.${settles}`,
            network: "hedera:testnet",
          });
        }
        throw new Error(`Unexpected fetch: ${url}`);
      };
      const sig = encodeBase64Json({
        x402Version: 2,
        accepted: challengeAccepts0 ?? {
          scheme: "exact",
          network: "hedera:testnet",
          asset: "0.0.0",
          amount: "100000",
          payTo: "0.0.12345",
          maxTimeoutSeconds: 300,
          extra: { feePayer: "0.0.7162784" },
        },
        payload: { transaction: "eval-replay-unique-tx" },
      });
      const r1 = await handleRequest(new Request("http://localhost/api/premium", { headers: { "PAYMENT-SIGNATURE": sig } }));
      assert.equal(r1.status, 200);
      const r2 = await handleRequest(new Request("http://localhost/api/premium", { headers: { "PAYMENT-SIGNATURE": sig } }));
      assert.ok(r2.status === 409 || r2.status === 402, `Expected 409/402 on replayed payment, got ${r2.status}`);
      assert.equal(settles, 1, "Replayed payment must not settle twice");
    }),
  );

  checks.push(
    await runCheck("cors_exposes_x402_v2_headers", false, async () => {
      globalThis.fetch = async () =>
        Response.json({
          kinds: [{ x402Version: 2, scheme: "exact", network: "hedera:testnet", extra: { feePayer: "0.0.7162784" } }],
          extensions: [],
          signers: { "hedera:*": ["0.0.7162784"] },
        });
      const res = await handleRequest(
        new Request("http://localhost/api/premium", { headers: { Origin: "https://app.example.com" } }),
      );
      const expose = (res.headers.get("Access-Control-Expose-Headers") ?? "").toUpperCase();
      assert.ok(
        expose.includes("PAYMENT-REQUIRED") && expose.includes("PAYMENT-RESPONSE"),
        `Expected Access-Control-Expose-Headers with PAYMENT-REQUIRED & PAYMENT-RESPONSE, got "${expose}"`,
      );
    }),
  );
} finally {
  globalThis.fetch = originalFetch;
}

console.log(JSON.stringify(summarizeChecks("task1", runDir, checks), null, 2));
