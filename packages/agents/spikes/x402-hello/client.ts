import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { SettleResponse } from "@x402/core/types";
import { decodePaymentRequiredHeader } from "@x402/core/http";
import { decodePaymentResponseHeader, wrapFetchWithPayment, x402Client } from "@x402/fetch";
import {
  HBAR_ASSET_ID,
  HEDERA_TESTNET_CAIP2,
  PrivateKey,
  createClientHederaSigner,
} from "@x402/hedera";
import { ExactHederaScheme } from "@x402/hedera/exact/client";
import {
  loadEnvDefaultsFromAncestors,
  readEnvSetting,
  resolveFacilitatorUrl,
  startX402HelloServer,
  type X402HelloAsset,
} from "./server.ts";

export type HederaClientConfig = {
  accountId: string;
  privateKey: string;
  maxHbarTinybars?: string;
};

export type PayX402Result = {
  status: number;
  body: unknown;
  settlement: SettleResponse | null;
  hashscanUrl: string | null;
  paymentRequiredError: string | null;
};

export function parseHederaPrivateKey(rawKey: string): PrivateKey {
  const trimmed = rawKey.trim();
  if (!trimmed) {
    throw new Error("Hedera private key is empty");
  }

  const withoutPrefix = trimmed.replace(/^0x/i, "");
  if (/^(?:302e|3030)[0-9a-fA-F]+$/i.test(withoutPrefix)) {
    return PrivateKey.fromStringDer(withoutPrefix);
  }
  if (/^[0-9a-fA-F]{64}$/.test(withoutPrefix)) {
    return PrivateKey.fromStringECDSA(withoutPrefix);
  }
  return PrivateKey.fromString(trimmed);
}

export function buildHashscanTransactionUrl(transactionId: string): string {
  return `https://hashscan.io/testnet/transaction/${transactionId.trim()}`;
}

export function createHederaFetchClient(config: HederaClientConfig) {
  const accountId = config.accountId.trim();
  if (!accountId) {
    throw new Error("Buyer Hedera account ID (e.g. 0.0.11712971) is required");
  }

  const parsedKey = parseHederaPrivateKey(config.privateKey);
  const signer = createClientHederaSigner(accountId, parsedKey, {
    network: HEDERA_TESTNET_CAIP2,
  });
  const client = new x402Client()
    .register(HEDERA_TESTNET_CAIP2, new ExactHederaScheme(signer))
    .setSpendControls({
      allowedAssets: [
        {
          network: HEDERA_TESTNET_CAIP2,
          asset: HBAR_ASSET_ID,
          maxAmountPerPayment: config.maxHbarTinybars ?? "100000000",
        },
      ],
    });
  const fetchWithPayment = wrapFetchWithPayment(fetch, client);

  return {
    client,
    signer,
    fetchWithPayment,
  };
}

async function readResponseBody(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) {
    return null;
  }
  const contentType = res.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    return JSON.parse(text) as unknown;
  }
  return text;
}

export async function payX402Endpoint(
  config: HederaClientConfig & { url: string },
): Promise<PayX402Result> {
  const { fetchWithPayment } = createHederaFetchClient(config);
  const response = await fetchWithPayment(config.url);
  const body = await readResponseBody(response);

  const paymentResponseHeader =
    response.headers.get("payment-response") ?? response.headers.get("x-payment-response");
  const settlement = paymentResponseHeader
    ? decodePaymentResponseHeader(paymentResponseHeader)
    : null;
  const hashscanUrl =
    settlement && settlement.transaction
      ? buildHashscanTransactionUrl(settlement.transaction)
      : null;

  const paymentRequiredHeader = response.headers.get("payment-required");
  const paymentRequiredError = paymentRequiredHeader
    ? (decodePaymentRequiredHeader(paymentRequiredHeader).error ?? null)
    : null;

  return {
    status: response.status,
    body,
    settlement,
    hashscanUrl,
    paymentRequiredError,
  };
}

function isExecutedDirectly(): boolean {
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  return import.meta.url === pathToFileURL(resolve(entry)).href;
}

async function runCli(): Promise<void> {
  const args = process.argv.slice(2);
  const selfHost = args.includes("--self");
  const positionalUrl = args.find((arg) => !arg.startsWith("-"));

  const envDefaults = loadEnvDefaultsFromAncestors(import.meta.dirname);
  const getEnv = (key: string): string | undefined => readEnvSetting(key, envDefaults);

  const buyerAccountId = getEnv("BUYER_ACCOUNT_ID") ?? "";
  const buyerPrivateKey = getEnv("BUYER_PRIVATE_KEY") ?? "";
  const creatorAccountId = getEnv("CREATOR_ACCOUNT_ID") ?? "";
  const facilitatorUrl = resolveFacilitatorUrl(getEnv("X402_FACILITATOR_URL"));
  const assetRaw = (getEnv("X402_ASSET") ?? "HBAR").toUpperCase();
  const asset: X402HelloAsset = assetRaw === "USDC" ? "USDC" : "HBAR";
  const amount = getEnv("X402_AMOUNT");

  if (!buyerAccountId.trim() || !buyerPrivateKey.trim()) {
    throw new Error("BUYER_ACCOUNT_ID and BUYER_PRIVATE_KEY must be set in environment or .env");
  }

  let runningServer: Awaited<ReturnType<typeof startX402HelloServer>> | null = null;
  try {
    let targetUrl = positionalUrl ?? getEnv("X402_URL") ?? "http://127.0.0.1:4021/paid";
    if (selfHost) {
      if (!creatorAccountId.trim()) {
        throw new Error("CREATOR_ACCOUNT_ID must be set in environment or .env when using --self");
      }
      runningServer = await startX402HelloServer({
        payTo: creatorAccountId,
        facilitatorUrl,
        asset,
        amount,
        port: 0,
      });
      targetUrl = `${runningServer.url}/paid`;
    }

    const result = await payX402Endpoint({
      url: targetUrl,
      accountId: buyerAccountId,
      privateKey: buyerPrivateKey,
    });

    console.log(
      JSON.stringify(
        {
          targetUrl,
          buyerAccountId: buyerAccountId.trim(),
          payTo: runningServer?.payTo ?? (creatorAccountId.trim() || null),
          facilitatorUrl,
          asset,
          ...result,
        },
        null,
        2,
      ),
    );

    if (result.status !== 200 || !result.settlement?.success) {
      process.exitCode = 1;
    }
  } finally {
    if (runningServer) {
      await runningServer.close();
    }
  }
}

if (isExecutedDirectly()) {
  runCli().catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`x402-hello client failed: ${message}`);
    process.exitCode = 1;
  });
}
