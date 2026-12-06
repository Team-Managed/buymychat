import { AccountId, Client, Hbar, PrivateKey, TransferTransaction } from "@hiero-ledger/sdk";
import type { PaymentPayload, PaymentRequirements } from "@x402/core/types";
import { createClientHederaSigner } from "@x402/hedera";
import { ExactHederaScheme } from "@x402/hedera/exact/client";
import type { DeviceFile } from "./device.ts";
import { accountOf, type MirrorOptions } from "./mirror.ts";

// The device pays x402 from its pocket (BMC-53): a Hedera cryptoTransfer signed by the device key alone. Blocky402,
// the facilitator, submits it and pays the network fee, so a payment costs the device only its price.
// The buyer MCP (BMC-23) calls createPayment when a paid route answers 402.

export const X402_NETWORK = "hedera:testnet";
/** HBAR, in tinybars. The pocket holds HBAR only, so it pays only HBAR prices. */
export const HBAR_ASSET = "0.0.0";

export type PaymentOptions = MirrorOptions & {
  /** Refuse anything above this price, in HBAR, before signing (the MCP's spend cap). */
  maxHbar?: number;
};

/** Signs the payment for one paid request, after checking the price and that the pocket can cover it. */
export async function createPayment(
  device: DeviceFile,
  requirements: PaymentRequirements,
  resource: NonNullable<PaymentPayload["resource"]>,
  options: PaymentOptions = {},
): Promise<PaymentPayload> {
  if (requirements.network !== X402_NETWORK || requirements.asset !== HBAR_ASSET) {
    throw new Error(`The pocket pays HBAR on ${X402_NETWORK} only; this request asks for ${requirements.asset} on ${requirements.network}.`);
  }
  const hbar = Number(requirements.amount) / 1e8;
  if (!(hbar > 0)) throw new Error(`Invalid price: ${requirements.amount} tinybars.`);
  if (options.maxHbar !== undefined && hbar > options.maxHbar) {
    throw new Error(`This request costs ${hbar} HBAR, above the ${options.maxHbar} HBAR cap.`);
  }
  if (!device.pocket) throw new Error("This device has no pocket yet. Fund it on the connect page first.");
  const pocket = await accountOf(device.pocket, options);
  if (!pocket || pocket.balanceHbar < hbar) {
    throw new Error(`The pocket holds ${pocket?.balanceHbar ?? 0} HBAR, less than the ${hbar} HBAR this costs. Run vault refill, or fund it again.`);
  }
  const signer = createClientHederaSigner(device.pocket, PrivateKey.fromStringECDSA(device.privateKey.slice(2)), { network: X402_NETWORK });
  const created = await new ExactHederaScheme(signer).createPaymentPayload(2, requirements);
  return { x402Version: 2, resource, accepted: requirements, payload: created.payload };
}

/** A Hedera client that pays and signs as the pocket, with the device key alone. Close it when done. */
// Lives here, not in pocket.ts, so the browser entry (browser.ts re-exports this file) pulls in no Node module.
export function deviceClient(device: DeviceFile): Client {
  if (!device.pocket) throw new Error("This device has no pocket yet. Fund it on the connect page first.");
  return Client.forTestnet().setOperator(AccountId.fromString(device.pocket), PrivateKey.fromStringECDSA(device.privateKey.slice(2)));
}

/** Pays `tinybars` back from the device's account to `to`, for a sale that took payment but delivered nothing. */
export async function refundPayment(device: DeviceFile, to: string, tinybars: bigint): Promise<string> {
  const client = deviceClient(device);
  try {
    const response = await new TransferTransaction()
      .addHbarTransfer(device.pocket!, Hbar.fromTinybars((-tinybars).toString()))
      .addHbarTransfer(to, Hbar.fromTinybars(tinybars.toString()))
      .execute(client);
    await response.getReceipt(client);
    return response.transactionId.toString();
  } finally {
    client.close();
  }
}
