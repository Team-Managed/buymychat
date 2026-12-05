// Does Blocky402 accept an EVM address as payTo? (BMC-60, first step of paying the seller name's address.)
// Run: node packages/agents/scripts/check-blocky402-payto.ts. Free: it sends /verify an undecodable transaction, so
// nothing is signed, paid or settled.
//
// Result on Dec 6, 2026: yes. @x402/hedera's facilitator checks payTo before it decodes the transaction, and with
// its default aliasPolicy "reject" an EVM payTo fails there with invalid_exact_hedera_payload_pay_to. Blocky402
// gets past that check for an EVM payTo exactly as for a 0.0.x one, so it runs with aliasPolicy "allow".
// The buyer side works too: @hiero-ledger/sdk's AccountId.fromString(0x...) is the account's EVM alias, a transfer to
// it decodes to the same id, and the facilitator's amount check matches it. A wallet with no Hedera account yet gets
// a hollow account on its first payment (Hedera's lazy create, fee paid by Blocky402's fee payer). So the paid routes
// pay the seller name's ETH address directly, with no mirror-node lookup.

const URL = process.env.X402_FACILITATOR_URL || "https://api.testnet.blocky402.com";

const supported = (await (await fetch(`${URL}/supported`)).json()) as { kinds: Array<{ network: string; extra?: { feePayer?: string } }> };
const feePayer = supported.kinds.find((k) => k.network === "hedera:testnet")?.extra?.feePayer;
if (!feePayer) throw new Error("Blocky402 lists no hedera:testnet fee payer");

async function verify(payTo: string): Promise<string> {
  const requirements = { scheme: "exact", network: "hedera:testnet", asset: "0.0.0", amount: "1000", payTo, maxTimeoutSeconds: 120, extra: { feePayer } };
  const response = await fetch(`${URL}/verify`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ x402Version: 2, paymentPayload: { x402Version: 2, accepted: requirements, payload: { transaction: "AAAA" } }, paymentRequirements: requirements }),
  });
  return ((await response.json()) as { invalidReason?: string }).invalidReason ?? `HTTP ${response.status}`;
}

const evm = await verify("0x000000000000000000000000000000000000dEaD");
const account = await verify(feePayer);
console.log(`EVM payTo:   ${evm}\n0.0.x payTo: ${account}`);
console.log(evm === account ? "Blocky402 accepts an EVM address as payTo." : "Blocky402 refuses an EVM payTo: resolve it to 0.0.x through the mirror node.");
