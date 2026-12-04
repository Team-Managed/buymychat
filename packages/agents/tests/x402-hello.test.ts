import test from "node:test";
import assert from "node:assert/strict";
import { HBAR_ASSET_ID, HEDERA_TESTNET_CAIP2, PrivateKey } from "@x402/hedera";
import {
  buildHashscanTransactionUrl,
  createHederaFetchClient,
  parseHederaPrivateKey,
} from "../spikes/x402-hello/client.ts";

const TEST_PAY_TO = "0.0.11712677";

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
        amount: "100000",
        payTo: TEST_PAY_TO,
        maxTimeoutSeconds: 60,
        extra: { feePayer: "0.0.7162784" },
      },
    ],
  });
  assert.equal(payload.x402Version, 2);
  assert.equal(typeof payload.payload.transaction, "string");
});
