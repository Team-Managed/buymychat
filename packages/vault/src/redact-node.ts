import fs from "node:fs";
import path from "node:path";
import type { ManualRedactionRule } from "./types.ts";

/** Reads public names the model must preserve from data/keep.json. */
export function loadKeepList(
  filePath: string = path.resolve(process.cwd(), "data", "keep.json"),
): string[] {
  if (!fs.existsSync(filePath)) return [];
  const parsed: unknown = JSON.parse(fs.readFileSync(filePath, "utf8"));
  if (!Array.isArray(parsed) || !parsed.every((term) => typeof term === "string")) {
    throw new Error(`Invalid keep list at ${filePath}: expected a JSON array of strings`);
  }
  return parsed;
}

/** Reads manual redaction rules from data/redactions.json. */
export function loadManualRedactions(
  filePath: string = path.resolve(process.cwd(), "data", "redactions.json"),
): ManualRedactionRule[] {
  if (!fs.existsSync(filePath)) return [];
  const parsed: unknown = JSON.parse(fs.readFileSync(filePath, "utf8"));
  if (!Array.isArray(parsed)) {
    throw new Error(`Invalid manual redactions file at ${filePath}: expected a JSON array`);
  }
  const rules: ManualRedactionRule[] = [];
  for (const entry of parsed) {
    if (typeof entry !== "object" || entry === null || !("pattern" in entry) || typeof entry.pattern !== "string") {
      continue;
    }
    rules.push({
      ...(typeof (entry as { turnId?: unknown }).turnId === "string"
        ? { turnId: (entry as { turnId: string }).turnId }
        : {}),
      pattern: entry.pattern,
      reason: typeof (entry as { reason?: unknown }).reason === "string"
        ? (entry as { reason: string }).reason
        : "Manual redaction",
    });
  }
  return rules;
}
