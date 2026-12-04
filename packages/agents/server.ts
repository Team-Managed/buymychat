import type { DatabaseSync } from "node:sqlite";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { serve, type ServerType } from "@hono/node-server";
import { HTTPFacilitatorClient } from "@x402/core/server";
import type { AssetAmount } from "@x402/core/types";
import { HBAR_ASSET_ID, HEDERA_TESTNET_CAIP2 } from "@x402/hedera";
import { ExactHederaScheme } from "@x402/hedera/exact/server";
import type { x402ResourceServer as X402ResourceServer } from "@x402/core/server";
import { paymentMiddleware, x402ResourceServer } from "@x402/hono";
import { Hono } from "hono";
import { loadEnvDefaultsFromAncestors, readEnvSetting, resolveFacilitatorUrl } from "./src/env.ts";
import {
  exportFeaturePack,
  getFeatureSubgraph,
  getNodeById,
  measurePackTokens,
  openGraphDb,
  renderPackMarkdown,
} from "@buymychat/vault";
import { answerFeatureQuestion, type AnswerQuestionOptions } from "./src/knowledge/answer.ts";
import {
  DEFAULT_ENS_PARENT_NAME,
  listListings as readEnsListings,
  type EnsListingRecord,
} from "./src/ens.ts";

const REPO_ROOT = resolve(import.meta.dirname, "../..");

const DEFAULT_FACILITATOR_URL = "https://api.testnet.blocky402.com";
const HBAR_PRICE_CACHE_TTL_MS = 60_000;
const HBAR_PRICE_URL = "https://api.coingecko.com/api/v3/simple/price?ids=hedera-hashgraph&vs_currencies=usd";

type PublicListingRecord = Pick<
  EnsListingRecord,
  "ens" | "featureId" | "summary" | "priceUsd" | "packPriceUsd" | "tags" | "synthetic"
>;

export type KnowledgeAgentConfig = {
  db?: DatabaseSync;
  dbPath?: string;
  ens?: string;
  ensParentName?: string;
  rpcUrl?: string;
  payTo?: string;
  facilitatorUrl?: string;
  resourceServer?: X402ResourceServer;
  syncFacilitatorOnStart?: boolean;
  getHbarUsdRate?: () => Promise<string>;
  answerOptions?: AnswerQuestionOptions;
  loadListings?: () => Promise<PublicListingRecord[]>;
};

export type RunningKnowledgeAgent = {
  app: Hono<KnowledgeEnv>;
  server: ServerType;
  url: string;
  ens: string;
  close: () => Promise<void>;
};

function resolveAgentName(config: KnowledgeAgentConfig): string {
  return (config.ens ?? process.env.KNOWLEDGE_AGENT_ENS ?? process.env.AGENT_ENS_NAME ?? "").trim();
}

function resolveListingsLoader(config: KnowledgeAgentConfig): () => Promise<PublicListingRecord[]> {
  if (config.loadListings) return config.loadListings;
  return () => readEnsListings({
    parentName: config.ensParentName ?? DEFAULT_ENS_PARENT_NAME,
    rpcUrl: config.rpcUrl,
    useCache: true,
  });
}

function decimalFraction(raw: string, label: string): { digits: bigint; scale: number } {
  const value = raw.trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) throw new Error(`${label} must be a positive decimal number.`);
  const fraction = match[2] ?? "";
  const digits = BigInt(`${match[1]}${fraction}`);
  if (digits <= 0n) throw new Error(`${label} must be greater than zero.`);
  return { digits, scale: fraction.length };
}

export function usdPriceToHbarTinybars(priceUsd: string, hbarUsd: string): string {
  const price = decimalFraction(priceUsd, "ENS USD price");
  const rate = decimalFraction(hbarUsd, "HBAR/USD rate");
  const numerator = price.digits * 10n ** BigInt(rate.scale) * 100_000_000n;
  const denominator = rate.digits * 10n ** BigInt(price.scale);
  const amount = (numerator + denominator - 1n) / denominator;
  return (amount < 1n ? 1n : amount).toString();
}

function createHbarUsdRateLoader(): () => Promise<string> {
  let cached: { rate: string; expiresAt: number } | undefined;
  return async () => {
    if (cached && cached.expiresAt > Date.now()) return cached.rate;
    const response = await fetch(HBAR_PRICE_URL, { headers: { accept: "application/json" } });
    if (!response.ok) throw new Error(`CoinGecko HBAR price request failed (${response.status}).`);
    const body = (await response.json()) as { "hedera-hashgraph"?: { usd?: unknown } };
    const rawRate = body["hedera-hashgraph"]?.usd;
    if ((typeof rawRate !== "number" && typeof rawRate !== "string") || !Number.isFinite(Number(rawRate))) {
      throw new Error("CoinGecko returned an invalid HBAR/USD rate.");
    }
    const rate = String(rawRate);
    decimalFraction(rate, "HBAR/USD rate");
    cached = { rate, expiresAt: Date.now() + HBAR_PRICE_CACHE_TTL_MS };
    return rate;
  };
}

type AskRequest = { listing: string; question: string };
type KnowledgeEnv = {
  Variables: {
    paidListing: PublicListingRecord;
    askRequest: AskRequest;
  };
};

function validAskRequest(value: unknown): AskRequest | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.listing !== "string" || !candidate.listing.trim()) return null;
  if (typeof candidate.question !== "string" || !candidate.question.trim()) return null;
  return { listing: candidate.listing.trim(), question: candidate.question.trim() };
}

function resolveListingRecord(records: PublicListingRecord[], nameOrId: string): PublicListingRecord | undefined {
  const normalized = nameOrId.trim().toLowerCase();
  return records.find((record) =>
    record.ens.toLowerCase() === normalized || record.featureId === nameOrId.trim(),
  );
}

export function createKnowledgeAgentApp(config: KnowledgeAgentConfig = {}): Hono<KnowledgeEnv> {
  const ens = resolveAgentName(config);
  if (!ens) throw new Error("KNOWLEDGE_AGENT_ENS must be set to the knowledge agent's ENS name.");

  const db = config.db ?? openGraphDb(config.dbPath, REPO_ROOT);
  const loadListings = resolveListingsLoader(config);
  const app = new Hono<KnowledgeEnv>();
  const rateLoader = config.getHbarUsdRate ?? createHbarUsdRateLoader();
  const facilitatorUrl = config.facilitatorUrl?.trim() || DEFAULT_FACILITATOR_URL;
  const payTo = config.payTo?.trim() || process.env.CREATOR_ACCOUNT_ID?.trim() || "";
  const resourceServer = config.resourceServer ?? new x402ResourceServer(
    new HTTPFacilitatorClient({ url: facilitatorUrl }),
  ).register(HEDERA_TESTNET_CAIP2, new ExactHederaScheme());
  let facilitatorInitialization: Promise<void> | undefined;
  const initializeFacilitator = async () => {
    if (!facilitatorInitialization) facilitatorInitialization = resourceServer.initialize();
    try {
      await facilitatorInitialization;
    } catch (error) {
      facilitatorInitialization = undefined;
      throw error;
    }
  };

  app.use("*", async (c, next) => {
    const path = c.req.path;
    const method = c.req.method.toUpperCase();
    const isAsk = path === "/ask" && method === "POST";
    const isPack = path.startsWith("/pack/") && method === "GET";
    if (!isAsk && !isPack) return next();
    if (!payTo) return c.json({ error: "CREATOR_ACCOUNT_ID is required for paid routes." }, 503);

    let record: PublicListingRecord | undefined;
    let askRequest: AskRequest | null = null;
    if (isAsk) {
      askRequest = validAskRequest(await c.req.json().catch(() => null));
      if (!askRequest) return c.json({ error: "Expected listing and question strings." }, 400);
      record = resolveListingRecord(await loadListings(), askRequest.listing);
    } else {
      const selector = decodeURIComponent(path.slice("/pack/".length));
      record = resolveListingRecord(await loadListings(), selector);
    }

    if (!record?.featureId) return c.json({ error: "Listing not found." }, 404);
    const priceUsd = isAsk ? record.priceUsd : record.packPriceUsd;
    if (!priceUsd) return c.json({ error: "Listing has no price for this product." }, 503);

    let price: AssetAmount;
    try {
      price = { asset: HBAR_ASSET_ID, amount: usdPriceToHbarTinybars(priceUsd, await rateLoader()) };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return c.json({ error: `Unable to price this listing: ${message}` }, 503);
    }

    if (config.syncFacilitatorOnStart !== false) {
      try {
        await initializeFacilitator();
      } catch {
        return c.json({ error: "Unable to initialize the x402 facilitator." }, 503);
      }
    }

    c.set("paidListing", record);
    if (askRequest) c.set("askRequest", askRequest);
    const route = `${method} ${path}`;
    const gate = paymentMiddleware(
      {
        [route]: {
          accepts: [{ scheme: "exact", network: HEDERA_TESTNET_CAIP2, payTo, price, maxTimeoutSeconds: 60 }],
          description: isAsk ? `Answer from ${record.ens}` : `Feature pack from ${record.ens}`,
          mimeType: "application/json",
        },
      },
      resourceServer,
      undefined,
      undefined,
      false,
    );
    return gate(c, next);
  });

  app.get("/health", (c) => {
    try {
      db.prepare("SELECT 1").get();
      return c.json({ ok: true, ens });
    } catch {
      return c.json({ ok: false, ens }, 503);
    }
  });

  app.get("/listings", async (c) => {
    const records = await loadListings();
    const listings = [];
    for (const record of records) {
      if (!record.featureId) continue;
      const feature = getNodeById(db, record.featureId);
      if (!feature || feature.type !== "feature" || feature.status !== "approved") continue;

      const pack = exportFeaturePack(db, feature.id, { listing: record.ens });
      const tokens = measurePackTokens(pack);
      listings.push({
        ens: record.ens,
        featureId: feature.id,
        title: feature.title,
        summary: record.summary,
        priceUsd: record.priceUsd,
        packPriceUsd: record.packPriceUsd,
        tags: record.tags,
        synthetic: record.synthetic || pack.feature.synthetic,
        tokenEstimate: tokens.jsonEstimatedTokens,
      });
    }
    return c.json(listings);
  });

  app.get("/preview/:featureId", (c) => {
    const featureId = c.req.param("featureId");
    const feature = getNodeById(db, featureId);
    if (!feature || feature.type !== "feature" || feature.status !== "approved") {
      return c.json({ error: "Approved feature not found." }, 404);
    }
    const subgraph = getFeatureSubgraph(db, featureId, { status: "approved" });
    const synthetic = feature.synthetic || subgraph.nodes.some((node) => node.synthetic);
    return c.json({
      feature: { id: feature.id, title: feature.title, synthetic },
      nodes: subgraph.nodes.map(({ id, type, title }) => ({ id, type, title })),
      edges: subgraph.edges,
    });
  });

  app.post("/ask", async (c) => {
    const record = c.get("paidListing");
    const request = c.get("askRequest");
    const feature = record?.featureId ? getNodeById(db, record.featureId) : undefined;
    if (!feature || feature.type !== "feature" || feature.status !== "approved") {
      return c.json({ error: "Approved feature not found." }, 404);
    }
    try {
      const result = await answerFeatureQuestion(db, feature.id, request.question, {
        ...config.answerOptions,
        listing: record.ens,
      });
      const synthetic = record.synthetic || result.synthetic;
      return c.json({
        listing: record.ens,
        answer: synthetic && !/\bsynthetic\b/i.test(result.answer)
          ? `[Synthetic] ${result.answer}`
          : result.answer,
        citations: result.citations,
        tokens: result.tokens,
        synthetic,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/not approved|feature not found/i.test(message)) return c.json({ error: "Approved feature not found." }, 404);
      return c.json({ error: `Unable to answer from this listing: ${message}` }, 502);
    }
  });

  app.get("/pack/:featureId", (c) => {
    const record = c.get("paidListing");
    const featureId = record?.featureId;
    if (!featureId) return c.json({ error: "Listing not found." }, 404);
    try {
      const pack = exportFeaturePack(db, featureId, { listing: record.ens });
      if (record.synthetic && !pack.feature.synthetic) {
        pack.feature = { ...pack.feature, synthetic: true };
        pack.markdown = renderPackMarkdown(pack);
      }
      return c.json(pack);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/not approved|feature not found/i.test(message)) return c.json({ error: "Approved feature not found." }, 404);
      return c.json({ error: `Unable to export this feature pack: ${message}` }, 500);
    }
  });

  return app;
}

export async function startKnowledgeAgentServer(
  config: KnowledgeAgentConfig & { port?: number; hostname?: string } = {},
): Promise<RunningKnowledgeAgent> {
  const ens = resolveAgentName(config);
  if (!ens) throw new Error("KNOWLEDGE_AGENT_ENS must be set to the knowledge agent's ENS name.");
  const ownedDb = config.db ? undefined : openGraphDb(config.dbPath, REPO_ROOT);
  const app = createKnowledgeAgentApp({ ...config, ...(ownedDb ? { db: ownedDb } : {}) });
  const hostname = config.hostname ?? "127.0.0.1";
  const port = config.port ?? 4022;

  return new Promise((resolveServer, rejectServer) => {
    const server = serve({ fetch: app.fetch, port, hostname }, (info) => {
      const host = info.address.includes(":") ? `[${info.address}]` : info.address;
      resolveServer({
        app,
        server,
        url: `http://${host}:${info.port}`,
        ens,
        close: () => new Promise<void>((resolveClose, rejectClose) => {
          server.close((error) => {
            if (error) {
              rejectClose(error);
              return;
            }
            ownedDb?.close();
            resolveClose();
          });
        }),
      });
    });
    server.once("error", rejectServer);
  });
}

function isExecutedDirectly(): boolean {
  const entry = process.argv[1];
  return Boolean(entry && import.meta.url === pathToFileURL(resolve(entry)).href);
}

async function runCli(): Promise<void> {
  const envDefaults = loadEnvDefaultsFromAncestors(import.meta.dirname);
  const getEnv = (key: string) => readEnvSetting(key, envDefaults);
  const portRaw = getEnv("PORT") || "4022";
  const port = Number.parseInt(portRaw, 10);
  if (!Number.isInteger(port) || port < 0) throw new Error(`Invalid PORT: ${portRaw}`);
  const ens = getEnv("KNOWLEDGE_AGENT_ENS") ?? getEnv("AGENT_ENS_NAME");
  const ensParentName = getEnv("ENS_PARENT_NAME");
  const rpcUrl = getEnv("SEPOLIA_RPC_URL");
  const apiKey = getEnv("ANTHROPIC_API_KEY");
  const dbPath = getEnv("KNOWLEDGE_GRAPH_DB_PATH");
  const running = await startKnowledgeAgentServer({
    port,
    payTo: getEnv("CREATOR_ACCOUNT_ID"),
    facilitatorUrl: resolveFacilitatorUrl(getEnv("X402_FACILITATOR_URL")),
    ...(ens ? { ens } : {}),
    ...(ensParentName ? { ensParentName } : {}),
    ...(rpcUrl ? { rpcUrl } : {}),
    ...(dbPath ? { dbPath } : {}),
    ...(apiKey ? { answerOptions: { apiKey } } : {}),
  });
  console.log(JSON.stringify({ status: "listening", url: running.url, ens: running.ens }));
}

if (isExecutedDirectly()) {
  runCli().catch((error: unknown) => {
    console.error(`knowledge agent server failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
