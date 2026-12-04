import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseEnv } from "node:util";
import { ENS_TEXT_KEYS, setRecord } from "../ens.ts";

function loadEnvDefaults(startDir: string): Record<string, string | undefined> {
  let currentDir = resolve(startDir);
  while (true) {
    const candidate = resolve(currentDir, ".env");
    if (existsSync(candidate)) return parseEnv(readFileSync(candidate, "utf8"));
    const parent = dirname(currentDir);
    if (parent === currentDir) return {};
    currentDir = parent;
  }
}

function isExecutedDirectly(): boolean {
  const entry = process.argv[1];
  return Boolean(entry && import.meta.url === pathToFileURL(resolve(entry)).href);
}

async function runCli(): Promise<void> {
  const [name, url] = process.argv.slice(2);
  if (!name || !url) throw new Error("Usage: node src/knowledge/update-listing-url.ts <listing.ens> <https-url>");
  const normalizedUrl = new URL(url);
  if (normalizedUrl.protocol !== "https:") throw new Error("Listing URL must use HTTPS.");

  const defaults = loadEnvDefaults(import.meta.dirname);
  const getEnv = (key: string) => process.env[key]?.trim() || defaults[key]?.trim() || undefined;
  const privateKey = getEnv("ENS_OWNER_PRIVATE_KEY");
  if (!privateKey) throw new Error("ENS_OWNER_PRIVATE_KEY must be set in the environment or .env.");
  const result = await setRecord(name, ENS_TEXT_KEYS.url, normalizedUrl.toString(), {
    privateKey,
    ...(getEnv("SEPOLIA_RPC_URL") ? { rpcUrl: getEnv("SEPOLIA_RPC_URL") } : {}),
  });
  console.log(JSON.stringify({ name: result.name, key: result.key, url: result.value, txHash: result.txHash }));
}

if (isExecutedDirectly()) {
  runCli().catch((error: unknown) => {
    console.error(`listing URL update failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
