import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseEnv } from "node:util";

export function loadEnvDefaultsFromAncestors(startDir: string): Record<string, string | undefined> {
  let currentDir = resolve(startDir);
  while (true) {
    const candidate = resolve(currentDir, ".env");
    if (existsSync(candidate)) return parseEnv(readFileSync(candidate, "utf8"));
    const parent = dirname(currentDir);
    if (parent === currentDir) return {};
    currentDir = parent;
  }
}

export function readEnvSetting(
  key: string,
  defaults: Record<string, string | undefined>,
): string | undefined {
  const value = process.env[key] ?? defaults[key];
  const trimmed = value?.trim();
  return trimmed || undefined;
}

export function resolveFacilitatorUrl(configured?: string): string {
  return configured?.trim() || "https://api.testnet.blocky402.com";
}
