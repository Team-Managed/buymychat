import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Transaction, TransferTransaction } from "@hiero-ledger/sdk";
import type { PaymentRequirements } from "@x402/core/types";
import { loadOrCreateDevice } from "../src/device.ts";
import { createPayment, HBAR_ASSET, X402_NETWORK } from "../src/x402.ts";
import { stubMirror } from "./helpers.ts";

const requirements: PaymentRequirements = { scheme: "exact", network: X402_NETWORK, asset: HBAR_ASSET, amount: "1000000", payTo: "0.0.300", maxTimeoutSeconds: 120, extra: { feePayer: "0.0.7162784" } };
const resource = { url: "https://buymychat.vercel.app/api/l/x/ask", description: "test", mimeType: "application/json" };

function pocketDevice(tinybars: number) {
  const device = { ...loadOrCreateDevice({ dir: fs.mkdtempSync(path.join(os.tmpdir(), "bmc-x402-")) }), pocket: "0.0.200" };
  return { device, fetchFn: stubMirror({ "0.0.200": { id: "0.0.200", tinybars } }) };
}

test("the payment is a transfer from the pocket to payTo, signed offline by the device key, fee paid by Blocky402", async () => {
  const { device, fetchFn } = pocketDevice(2e8);
  const payment = await createPayment(device, requirements, resource, { fetchFn, maxHbar: 0.05 });
  assert.deepEqual(payment.accepted, requirements);
  const tx = Transaction.fromBytes(Buffer.from(String(payment.payload.transaction), "base64"));
  assert.ok(tx instanceof TransferTransaction);
  const moves = Object.fromEntries([...tx.hbarTransfers].map(([account, hbar]) => [account.toString(), hbar.toTinybars().toNumber()]));
  assert.deepEqual(moves, { "0.0.200": -1_000_000, "0.0.300": 1_000_000 });
  assert.equal(tx.transactionId?.accountId?.toString(), "0.0.7162784");
});

test("the pocket refuses other assets, prices above the cap, and prices it can't cover", async () => {
  const { device, fetchFn } = pocketDevice(500_000);
  await assert.rejects(createPayment(device, { ...requirements, asset: "0.0.429274" }, resource, { fetchFn }), /pays HBAR on hedera:testnet only/);
  await assert.rejects(createPayment(device, requirements, resource, { fetchFn, maxHbar: 0.001 }), /above the 0.001 HBAR cap/);
  await assert.rejects(createPayment(device, requirements, resource, { fetchFn }), /holds 0.005 HBAR, less than the 0.01 HBAR/);
  await assert.rejects(createPayment({ ...device, pocket: undefined }, requirements, resource, { fetchFn }), /no pocket yet/);
});
