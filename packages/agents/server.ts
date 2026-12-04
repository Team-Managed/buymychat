import type { DatabaseSync } from "node:sqlite";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { serve, type ServerType } from "@hono/node-server";
import { Hono } from "hono";
import { exportFeaturePack, getFeatureSubgraph, getNodeById, measurePackTokens, openGraphDb } from "@buymychat/vault";
import { loadEnvDefaultsFromAncestors, readEnvSetting } from "./src/env.ts";
import { DEFAULT_ENS_PARENT_NAME, listListings as readEnsListings, type EnsListingRecord } from "./src/ens.ts";

type PublicListingRecord = Pick<EnsListingRecord, "ens" | "featureId" | "summary" | "priceUsd" | "packPriceUsd" | "tags" | "synthetic">;

export type KnowledgeAgentConfig = {
  db?: DatabaseSync;
  dbPath?: string;
  ens?: string;
  ensParentName?: string;
  rpcUrl?: string;
  loadListings?: () => Promise<PublicListingRecord[]>;
};

export type RunningKnowledgeAgent = {
  app: Hono;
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
    ...(config.rpcUrl ? { rpcUrl: config.rpcUrl } : {}),
    useCache: true,
  });
}

export function createKnowledgeAgentApp(config: KnowledgeAgentConfig = {}): Hono {
  const ens = resolveAgentName(config);
  if (!ens) throw new Error("KNOWLEDGE_AGENT_ENS must be set to the knowledge agent's ENS name.");
  const db = config.db ?? openGraphDb(config.dbPath);
  const loadListings = resolveListingsLoader(config);
  const app = new Hono();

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

  return app;
}

export async function startKnowledgeAgentServer(
  config: KnowledgeAgentConfig & { port?: number; hostname?: string } = {},
): Promise<RunningKnowledgeAgent> {
  const ens = resolveAgentName(config);
  if (!ens) throw new Error("KNOWLEDGE_AGENT_ENS must be set to the knowledge agent's ENS name.");
  const ownedDb = config.db ? undefined : openGraphDb(config.dbPath);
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
  const dbPath = getEnv("KNOWLEDGE_GRAPH_DB_PATH");
  const running = await startKnowledgeAgentServer({
    port,
    ...(ens ? { ens } : {}),
    ...(ensParentName ? { ensParentName } : {}),
    ...(rpcUrl ? { rpcUrl } : {}),
    ...(dbPath ? { dbPath } : {}),
  });
  console.log(JSON.stringify({ status: "listening", url: running.url, ens: running.ens }));
}

if (isExecutedDirectly()) {
  runCli().catch((error: unknown) => {
    console.error(`knowledge agent server failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
