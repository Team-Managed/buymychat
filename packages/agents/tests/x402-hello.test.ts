import test from "node:test";
import assert from "node:assert/strict";
import { decodePaymentRequiredHeader } from "@x402/core/http";
import { HBAR_ASSET_ID, HEDERA_TESTNET_CAIP2, PrivateKey } from "@x402/hedera";
import {
  DEFAULT_FACILITATOR_URL,
  DEFAULT_HBAR_PRICE_TINYBARS,
  createX402HelloApp,
  startX402HelloServer,
} from "../spikes/x402-hello/server.ts";
import {
  buildHashscanTransactionUrl,
  createHederaFetchClient,
  parseHederaPrivateKey,
} from "../spikes/x402-hello/client.ts";

const TEST_PAY_TO = "0.0.11712677";

test("GET /health responds 200 without requiring payment and falls back when facilitatorUrl is blank", async () => {
  const app = createX402HelloApp({ payTo: TEST_PAY_TO, facilitatorUrl: "   " });
  const res = await app.request("http://localhost/health");
  assert.equal(res.status, 200);
  const body = (await res.json()) as { ok: boolean; network: string; facilitatorUrl: string };
  assert.equal(body.ok, true);
  assert.equal(body.network, HEDERA_TESTNET_CAIP2);
  assert.equal(body.facilitatorUrl, DEFAULT_FACILITATOR_URL);
});

test("GET /paid returns 402 with Hedera testnet PaymentRequired from Blocky402", async () => {
  const app = createX402HelloApp({ payTo: TEST_PAY_TO });
  const res = await app.request("http://localhost/paid");
  assert.equal(res.status, 402);

  const header = res.headers.get("payment-required");
  assert.ok(header, "Expected PAYMENT-REQUIRED header on 402 response");

  const paymentRequired = decodePaymentRequiredHeader(header);
  assert.equal(paymentRequired.x402Version, 2);
  assert.ok(paymentRequired.accepts.length >= 1, "Expected at least one accepted payment option");

  const option = paymentRequired.accepts[0];
  assert.ok(option);
  assert.equal(option.scheme, "exact");
  assert.equal(option.network, HEDERA_TESTNET_CAIP2);
  assert.equal(option.payTo, TEST_PAY_TO);
  assert.equal(option.asset, HBAR_ASSET_ID);
  assert.equal(option.amount, DEFAULT_HBAR_PRICE_TINYBARS);
  assert.equal(typeof option.extra.feePayer, "string");
  assert.ok(String(option.extra.feePayer).startsWith("0.0."));
});

test("startX402HelloServer listens on TCP and serves /paid 402", async () => {
  const running = await startX402HelloServer({ payTo: TEST_PAY_TO, port: 0 });
  try {
    const res = await fetch(`${running.url}/paid`);
    assert.equal(res.status, 402);
    const header = res.headers.get("payment-required");
    assert.ok(header);
    const paymentRequired = decodePaymentRequiredHeader(header);
    assert.equal(paymentRequired.accepts[0]?.payTo, TEST_PAY_TO);
  } finally {
    await running.close();
  }
});

test("parseHederaPrivateKey accepts raw ECDSA hex, 0x-prefixed hex, and DER strings", () => {
  const generated = PrivateKey.generateECDSA();
  const rawHex = generated.toStringRaw();
  const derHex = generated.toStringDer();

  assert.equal(parseHederaPrivateKey(rawHex).publicKey.toStringRaw(), generated.publicKey.toStringRaw());
  assert.equal(
    parseHederaPrivateKey(`0x${rawHex}`).publicKey.toStringRaw(),
    generated.publicKey.toStringRaw(),
  );
  assert.equal(parseHederaPrivateKey(derHex).publicKey.toStringRaw(), generated.publicKey.toStringRaw());
  assert.throws(() => parseHederaPrivateKey("   "), /empty/i);
});

test("createHederaFetchClient wires ExactHederaScheme signer and signs HBAR requirements under spendControls", async () => {
  const ephemeral = PrivateKey.generateECDSA();
  const { client, signer, fetchWithPayment } = createHederaFetchClient({
    accountId: "0.0.11712971",
    privateKey: ephemeral.toStringDer(),
  });
  assert.equal(signer.accountId, "0.0.11712971");
  assert.equal(typeof fetchWithPayment, "function");
  assert.equal(
    buildHashscanTransactionUrl("0.0.7162784@1764840000.123456789"),
    "https://hashscan.io/testnet/transaction/0.0.7162784@1764840000.123456789",
  );

  const payload = await client.createPaymentPayload({
    x402Version: 2,
    resource: { url: "http://localhost/paid" },
    accepts: [
      {
        scheme: "exact",
        network: HEDERA_TESTNET_CAIP2,
        asset: HBAR_ASSET_ID,
        amount: DEFAULT_HBAR_PRICE_TINYBARS,
        payTo: TEST_PAY_TO,
        maxTimeoutSeconds: 60,
        extra: { feePayer: "0.0.7162784" },
      },
    ],
  });
  assert.equal(payload.x402Version, 2);
  assert.equal(typeof payload.payload.transaction, "string");
});
