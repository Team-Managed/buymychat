import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const srcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src");

function runtimeImports(file: string): string[] {
  const text = fs.readFileSync(file, "utf8");
  const imports: string[] = [];
  for (const match of text.matchAll(/\b(import|export)\s+([^;]+);/gs)) {
    const statement = match[2] ?? "";
    if (/^\s*type\b/.test(statement)) continue;
    const specifier = statement.match(/\bfrom\s+["']([^"']+)["']/)?.[1] ?? statement.match(/^\s*["']([^"']+)["']/)?.[1];
    if (specifier) imports.push(specifier);
  }
  return imports;
}

test("vault core runtime imports do not reach Node built-ins", () => {
  const pending = [path.join(srcDir, "core.ts")];
  const visited = new Set<string>();
  const nodeImports: string[] = [];
  while (pending.length > 0) {
    const file = pending.pop()!;
    if (visited.has(file)) continue;
    visited.add(file);
    for (const specifier of runtimeImports(file)) {
      if (specifier.startsWith("node:")) nodeImports.push(`${path.basename(file)} -> ${specifier}`);
      if (!specifier.startsWith(".")) continue;
      const resolved = path.resolve(path.dirname(file), specifier);
      const withTs = resolved.endsWith(".ts") ? resolved : `${resolved}.ts`;
      if (fs.existsSync(withTs)) pending.push(withTs);
    }
  }
  assert.deepEqual(nodeImports, []);
});
