import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseEnv } from "node:util";
import { serve, type ServerType } from "@hono/node-server";
import { HTTPFacilitatorClient } from "@x402/core/server";
import type { AssetAmount } from "@x402/core/types";
import { HBAR_ASSET_ID, HEDERA_TESTNET_CAIP2, HEDERA_TESTNET_USDC } from "@x402/hedera";
import { ExactHederaScheme } from "@x402/hedera/exact/server";
import { paymentMiddleware, x402ResourceServer } from "@x402/hono";
import { Hono } from "hono";

export const DEFAULT_FACILITATOR_URL = "https://api.testnet.blocky402.com";
export const DEFAULT_HBAR_PRICE_TINYBARS = "100000";
export const DEFAULT_USDC_PRICE_UNITS = "1000";

export type X402HelloAsset = "HBAR" | "USDC";

export type X402HelloServerConfig = {
  facilitatorUrl?: string;
  payTo: string;
  asset?: X402HelloAsset;
  amount?: string;
  syncFacilitatorOnStart?: boolean;
};

export type RunningX402HelloServer = {
  app: Hono;
  server: ServerType;
  url: string;
  facilitatorUrl: string;
  payTo: string;
  close: () => Promise<void>;
};

export function resolveHelloPrice(asset: X402HelloAsset = "HBAR", amount?: string): AssetAmount {
  const trimmedAmount = amount?.trim() || undefined;
  if (asset === "USDC") {
    return {
      asset: HEDERA_TESTNET_USDC,
      amount: trimmedAmount ?? DEFAULT_USDC_PRICE_UNITS,
    };
  }
  return {
    asset: HBAR_ASSET_ID,
    amount: trimmedAmount ?? DEFAULT_HBAR_PRICE_TINYBARS,
  };
}

export function resolveFacilitatorUrl(configured?: string): string {
  return configured?.trim() || DEFAULT_FACILITATOR_URL;
}

export function readEnvSetting(
  key: string,
  defaults: Record<string, string | undefined>,
): string | undefined {
  const value = process.env[key] ?? defaults[key];
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export function loadEnvDefaultsFromAncestors(startDir: string): Record<string, string | undefined> {
  const merged: Record<string, string | undefined> = {};
  let currentDir = resolve(startDir);

  while (true) {
    const candidate = resolve(currentDir, ".env");
    if (existsSync(candidate)) {
      const parsed = parseEnv(readFileSync(candidate, "utf8"));
      for (const [key, value] of Object.entries(parsed)) {
        if (value !== undefined && process.env[key] === undefined && merged[key] === undefined) {
          merged[key] = value;
        }
      }
      break;
    }
    const parent = dirname(currentDir);
    if (parent === currentDir) {
      break;
    }
    currentDir = parent;
  }

  return merged;
}

export function createX402HelloApp(config: X402HelloServerConfig): Hono {
  const payTo = config.payTo.trim();
  if (!payTo) {
    throw new Error("payTo Hedera account ID (e.g. 0.0.11712677) is required");
  }

  const facilitatorUrl = resolveFacilitatorUrl(config.facilitatorUrl);
  const assetKind = config.asset ?? "HBAR";
  const price = resolveHelloPrice(assetKind, config.amount);

  const facilitatorClient = new HTTPFacilitatorClient({ url: facilitatorUrl });
  const resourceServer = new x402ResourceServer(facilitatorClient).register(
    HEDERA_TESTNET_CAIP2,
    new ExactHederaScheme(),
  );

  const app = new Hono();

  app.get("/health", (c) =>
    c.json({
      ok: true,
      network: HEDERA_TESTNET_CAIP2,
      facilitatorUrl,
      payTo,
      price,
    }),
  );

  app.use(
    "*",
    paymentMiddleware(
      {
        "GET /paid": {
          accepts: [
            {
              scheme: "exact",
              network: HEDERA_TESTNET_CAIP2,
              payTo,
              price,
            },
          ],
          description: "BuyMyChat x402 Hedera testnet spike endpoint",
          mimeType: "application/json",
        },
      },
      resourceServer,
      undefined,
      undefined,
      config.syncFacilitatorOnStart ?? true,
    ),
  );

  app.get("/paid", (c) =>
    c.json({
      ok: true,
      paid: true,
      message: "Hello from BuyMyChat x402 Hedera spike",
      network: HEDERA_TESTNET_CAIP2,
      payTo,
      price,
    }),
  );

  return app;
}

export async function startX402HelloServer(
  config: X402HelloServerConfig & { port?: number; hostname?: string },
): Promise<RunningX402HelloServer> {
  const facilitatorUrl = resolveFacilitatorUrl(config.facilitatorUrl);
  const hostname = config.hostname ?? "127.0.0.1";
  const port = config.port ?? 4021;
  const app = createX402HelloApp({ ...config, facilitatorUrl });

  return new Promise<RunningX402HelloServer>((resolveServer, rejectServer) => {
    const server = serve(
      {
        fetch: app.fetch,
        port,
        hostname,
      },
      (info) => {
        const boundHost = info.address.includes(":") ? `[${info.address}]` : info.address;
        const url = `http://${boundHost}:${info.port}`;
        resolveServer({
          app,
          server,
          url,
          facilitatorUrl,
          payTo: config.payTo.trim(),
          close: () =>
            new Promise<void>((resolveClose, rejectClose) => {
              server.close((err) => {
                if (err) {
                  rejectClose(err);
                  return;
                }
                resolveClose();
              });
            }),
        });
      },
    );

    server.once("error", (err) => {
      rejectServer(err);
    });
  });
}

function isExecutedDirectly(): boolean {
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  return import.meta.url === pathToFileURL(resolve(entry)).href;
}

async function runCli(): Promise<void> {
  const envDefaults = loadEnvDefaultsFromAncestors(import.meta.dirname);
  const payTo = readEnvSetting("CREATOR_ACCOUNT_ID", envDefaults) ?? "";
  const facilitatorUrl = resolveFacilitatorUrl(
    readEnvSetting("X402_FACILITATOR_URL", envDefaults),
  );
  const assetRaw = (readEnvSetting("X402_ASSET", envDefaults) ?? "HBAR").toUpperCase();
  const asset: X402HelloAsset = assetRaw === "USDC" ? "USDC" : "HBAR";
  const amount = readEnvSetting("X402_AMOUNT", envDefaults);
  const portRaw = readEnvSetting("PORT", envDefaults) ?? "4021";
  const port = Number.parseInt(portRaw, 10);

  if (!payTo.trim()) {
    throw new Error("CREATOR_ACCOUNT_ID must be set in environment or .env");
  }
  if (!Number.isInteger(port) || port < 0) {
    throw new Error(`Invalid PORT: ${portRaw}`);
  }

  const running = await startX402HelloServer({
    payTo,
    facilitatorUrl,
    asset,
    amount,
    port,
  });

  console.log(
    JSON.stringify({
      status: "listening",
      url: running.url,
      paidEndpoint: `${running.url}/paid`,
      facilitatorUrl: running.facilitatorUrl,
      network: HEDERA_TESTNET_CAIP2,
      payTo: running.payTo,
      asset,
    }),
  );
}

if (isExecutedDirectly()) {
  runCli().catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`x402-hello server failed: ${message}`);
    process.exitCode = 1;
  });
}
