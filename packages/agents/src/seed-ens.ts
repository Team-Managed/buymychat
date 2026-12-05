import fs from "node:fs";
import path from "node:path";
import { listNodes, openGraphDb, type GraphNode } from "@buymychat/vault";
import { getAddress, type Address } from "viem";
import {
  buildSeedTreePlan,
  delegateSubtreeAccess,
  ownerOptionsFromFlags,
  readAgent,
  readListing,
  seedBuymychatEnsTree,
  verifySubtreePermissions,
  type SeedTreePlanOptions,
} from "./ens.ts";

type CliFlags = {
  dbPath?: string;
  priceUsd?: string;
  packPriceUsd?: string;
  tags?: string[];
  parentName?: string;
  brokerUrl?: string;
  kunalUrl?: string;
  tyraUrl?: string;
  minalUrl?: string;
  mcpEndpoint?: string;
  delegations: Array<{ ens: string; account: Address }>;
  owners: Array<{ ens: string; account: Address }>;
  dryRun: boolean;
  force: boolean;
  verify: boolean;
};

function loadRepoEnvIfNeeded(): void {
  if (typeof process.loadEnvFile !== "function") return;
  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), "..", "..", ".env"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      process.loadEnvFile(candidate);
      return;
    }
  }
}

function parseArgs(argv: string[]): CliFlags {
  const flags: CliFlags = {
    delegations: [],
    owners: [],
    dryRun: false,
    force: false,
    verify: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    switch (arg) {
      case "--db":
        if (!next) throw new Error("--db requires a path argument.");
        flags.dbPath = next;
        i++;
        break;
      case "--price":
        if (!next) throw new Error("--price requires a USD decimal value.");
        flags.priceUsd = next;
        i++;
        break;
      case "--pack-price":
        if (!next) throw new Error("--pack-price requires a USD decimal value.");
        flags.packPriceUsd = next;
        i++;
        break;
      case "--tags":
        if (!next) throw new Error("--tags requires a comma-separated value.");
        flags.tags = next
          .split(/[\s,]+/)
          .map((t) => t.trim())
          .filter(Boolean);
        i++;
        break;
      case "--parent":
        if (!next) throw new Error("--parent requires an ENS domain.");
        flags.parentName = next;
        i++;
        break;
      case "--broker-url":
        if (!next) throw new Error("--broker-url requires a URL.");
        flags.brokerUrl = next;
        i++;
        break;
      case "--kunal-url":
        if (!next) throw new Error("--kunal-url requires a URL.");
        flags.kunalUrl = next;
        i++;
        break;
      case "--tyra-url":
        if (!next) throw new Error("--tyra-url requires a URL.");
        flags.tyraUrl = next;
        i++;
        break;
      case "--minal-url":
        if (!next) throw new Error("--minal-url requires a URL.");
        flags.minalUrl = next;
        i++;
        break;
      case "--mcp-endpoint":
        if (!next) throw new Error("--mcp-endpoint requires a URL.");
        flags.mcpEndpoint = next;
        i++;
        break;
      case "--delegate":
      case "--owner": {
        if (!next) throw new Error(`${arg} requires <ens>=<evmAddress>.`);
        const eq = next.indexOf("=");
        if (eq <= 0 || eq === next.length - 1) {
          throw new Error(`Invalid ${arg} format "${next}"; expected <ens>=<evmAddress>.`);
        }
        (arg === "--owner" ? flags.owners : flags.delegations).push({
          ens: next.slice(0, eq).trim(),
          account: getAddress(next.slice(eq + 1).trim()),
        });
        i++;
        break;
      }
      case "--dry-run":
        flags.dryRun = true;
        break;
      case "--force":
        flags.force = true;
        break;
      case "--verify":
        flags.verify = true;
        break;
      default:
        throw new Error(`Unknown flag: ${arg}`);
    }
  }

  return flags;
}

function loadApprovedFeatures(dbPath: string): GraphNode[] {
  const resolved = path.resolve(process.cwd(), dbPath);
  const db = openGraphDb(resolved);
  try {
    return listNodes(db, { type: "feature", status: "approved" });
  } finally {
    db.close();
  }
}

async function main(): Promise<void> {
  loadRepoEnvIfNeeded();
  const flags = parseArgs(process.argv.slice(2));
  const listings = flags.dbPath ? loadApprovedFeatures(flags.dbPath) : [];

  const planOptions: SeedTreePlanOptions = {
    parentName: flags.parentName,
    brokerUrl: flags.brokerUrl,
    kunalUrl: flags.kunalUrl,
    tyraUrl: flags.tyraUrl,
    minalUrl: flags.minalUrl,
    mcpEndpoint: flags.mcpEndpoint,
    ...ownerOptionsFromFlags(flags.owners, flags.parentName),
    listings,
    listingOverrides: {
      priceUsd: flags.priceUsd,
      packPriceUsd: flags.packPriceUsd,
      tags: flags.tags,
    },
  };

  if (flags.dryRun) {
    const plan = buildSeedTreePlan(planOptions);
    console.log(JSON.stringify(plan, null, 2));
    return;
  }

  const result = await seedBuymychatEnsTree({
    ...planOptions,
    forceRecords: flags.force,
  });

  const delegations = [];
  for (const item of flags.delegations) {
    const res = await delegateSubtreeAccess(item.ens, item.account, {
      parentName: result.parentName,
    });
    const verified = flags.verify
      ? await verifySubtreePermissions(item.ens, item.account)
      : undefined;
    delegations.push({ ...res, verified });
  }

  console.log(
    JSON.stringify(
      {
        parentName: result.parentName,
        parentSubregistry: result.parentSubregistry,
        txCount: result.txHashes.length,
        txHashes: result.txHashes,
        agents: result.agents.map((a) => ({
          ens: a.ens,
          created: a.created,
          resolver: a.resolver,
          subregistry: a.subregistry,
          updatedTexts: a.updatedTexts,
          updatedDatas: a.updatedDatas,
          updatedAddress: a.updatedAddress,
          txCount: a.txHashes.length,
        })),
        listings: result.listings.map((l) => ({
          ens: l.ens,
          created: l.subname.created,
          resolver: l.subname.resolver,
          recordsTxHash: l.recordsTxHash,
          txCount: l.txHashes.length,
        })),
        delegations,
      },
      null,
      2,
    ),
  );

  if (flags.verify) {
    const verifiedAgents = await Promise.all(
      result.agents.map((a) => readAgent(a.ens, { useCache: false })),
    );
    // Read back exactly the listings this run seeded; the store, not an ENS scan, is the index of listings.
    const verifiedListings = await Promise.all(
      result.listings.map((l) => readListing(l.ens, { useCache: false })),
    );
    console.log(
      JSON.stringify(
        {
          verifiedAgents: verifiedAgents.map((a) =>
            a
              ? {
                  ens: a.ens,
                  synthetic: a.synthetic,
                  url: a.url,
                  hederaAccountId: a.hederaAccountId,
                  address: a.address, // the owner the API trusts; check it after an --owner run
                  resolver: a.resolver,
                }
              : null,
          ),
          verifiedListings,
        },
        null,
        2,
      ),
    );
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`seed-ens failed: ${message}`);
  process.exitCode = 1;
});
