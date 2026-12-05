#!/usr/bin/env node
// shortcut: imports the vault's source by path, not its package, so `pnpm buymychat` runs without building the vault;
// the published bin is one esbuild bundle either way. Switch to "@buymychat/vault/cli" if the vault ever ships alone.
import { runCli } from "../../vault/src/cli.ts";

// The buymychat command (BMC-64). `vault` is the same program under its old name.
runCli(process.argv.slice(2)).then(
  (code) => (process.exitCode = code),
  (error: unknown) => {
    console.error(`buymychat: ${error instanceof Error ? error.message : "Unknown error"}`);
    process.exitCode = 1;
  },
);
