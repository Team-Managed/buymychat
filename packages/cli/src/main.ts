#!/usr/bin/env node
import { runCli } from "@buymychat/vault/cli";
import { helpText } from "./help.ts";

// The buymychat command (BMC-64). `vault` is the same program under its old name.
async function main(argv: string[]): Promise<number> {
  if (argv[0] === "help" || argv.includes("--help") || argv.includes("-h")) {
    console.log(helpText());
    return 0;
  }
  // The import, review, publish and device commands always print JSON, so --json changes nothing for them.
  return runCli(argv.filter((arg) => arg !== "--json"));
}

main(process.argv.slice(2)).then(
  (code) => (process.exitCode = code),
  (error: unknown) => {
    console.error(`buymychat: ${error instanceof Error ? error.message : "Unknown error"}`);
    process.exitCode = 1;
  },
);
