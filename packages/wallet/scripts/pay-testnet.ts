// Pays one x402 request from this computer's pocket, straight through Blocky402's /verify and /settle (BMC-53),
// because our API has no paid routes yet (BMC-48). Hedera testnet only. It checks the payment path between team
// test accounts, so it is never revenue: keep payTo in TEAM_ACCOUNT_IDS.
//   node packages/wallet/scripts/pay-testnet.ts <payTo 0.0.x> [hbar, default 0.01]
import { HTTPFacilitatorClient } from "@x402/core/server";
import { readDevice } from "../src/device.ts";
import { tinybars } from "../src/owner-calls.ts";
import { HASHSCAN_URL } from "../src/pocket.ts";
import { createPayment, HBAR_ASSET, X402_NETWORK } from "../src/x402.ts";

const [payTo, amount = "0.01"] = process.argv.slice(2);
if (!payTo || !/^0\.0\.\d+$/.test(payTo)) throw new Error("Usage: node packages/wallet/scripts/pay-testnet.ts <payTo 0.0.x> [hbar]");
const device = readDevice();
if (!device) throw new Error("No device yet. Run vault login first.");

const facilitator = new HTTPFacilitatorClient({ url: process.env.X402_FACILITATOR_URL || "https://api.testnet.blocky402.com" });
const kind = (await facilitator.getSupported()).kinds.find((k) => k.network === X402_NETWORK && k.scheme === "exact");
if (!kind?.extra?.feePayer) throw new Error(`The facilitator doesn't list a fee payer for ${X402_NETWORK}.`);
const requirements = {
  scheme: "exact",
  network: X402_NETWORK,
  asset: HBAR_ASSET,
  amount: String(tinybars(Number(amount))),
  payTo,
  maxTimeoutSeconds: 120,
  extra: { feePayer: kind.extra.feePayer },
} as const;
const payment = await createPayment(device, requirements, { url: "https://buymychat.vercel.app/api/pocket-check", description: "Pocket payment check (BMC-53)", mimeType: "application/json" });
const verified = await facilitator.verify(payment, requirements);
if (!verified.isValid) throw new Error(`Blocky402 refused the payment: ${verified.invalidReason ?? "no reason given"}`);
const settled = await facilitator.settle(payment, requirements);
console.log(JSON.stringify({ pocket: device.pocket, payTo, hbar: Number(amount), ...settled, hashscan: settled.transaction ? `${HASHSCAN_URL}/transaction/${settled.transaction}` : null }, null, 2));
