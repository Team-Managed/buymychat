import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const srcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src");

test("wallet browser entry has no Node built-in imports in its local runtime graph", () => {
  const pending = [path.join(srcDir, "browser.ts")];
  const visited = new Set<string>();
  const nodeImports: string[] = [];
  while (pending.length > 0) {
    const file = pending.pop()!;
    if (visited.has(file)) continue;
    visited.add(file);
    const text = fs.readFileSync(file, "utf8");
    for (const match of text.matchAll(/\b(import|export)\s+([^;]+);/gs)) {
      const statement = match[2] ?? "";
      if (/^\s*type\b/.test(statement)) continue;
      const specifier = statement.match(/\bfrom\s+["']([^"']+)["']/)?.[1] ?? statement.match(/^\s*["']([^"']+)["']/)?.[1];
      if (!specifier) continue;
      if (specifier.startsWith("node:")) nodeImports.push(`${path.basename(file)} -> ${specifier}`);
      if (!specifier.startsWith(".")) continue;
      const resolved = path.resolve(path.dirname(file), specifier);
      const withTs = resolved.endsWith(".ts") ? resolved : `${resolved}.ts`;
      if (fs.existsSync(withTs)) pending.push(withTs);
    }
  }
  assert.deepEqual(nodeImports, []);
});
