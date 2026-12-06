import test from "node:test";
import assert from "node:assert/strict";
import { handleProxyRequest, type ProxyDeps } from "../src/proxy.ts";

const stubDeps: ProxyDeps = {
  payTo: "0.0.12345",
  priceUsd: "0.01",
  facilitator: {
    async getSupported() {
      return { kinds: [{ x402Version: 2, scheme: "exact", network: "hedera:testnet", extra: { feePayer: "0.0.7162784" } }] };
    },
    async verify() {
      return { isValid: true };
    },
    async settle() {
      return { success: true, transaction: "0.0.7162784@123.456", network: "hedera:testnet" };
    },
  },
  async getHbarRate() {
    return { current_rate: { cent_equivalent: 12, hbar_equivalent: 1 } };
  },
  async generateAnswer(question: string) {
    return `answer: ${question}`;
  },
};

test("GET /health returns ok", async () => {
  const res = await handleProxyRequest(new Request("http://localhost/health"), stubDeps);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
});
