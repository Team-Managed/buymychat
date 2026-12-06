#!/usr/bin/env node
import { runCli } from "@buymychat/vault/cli";
import { pickUpName } from "@buymychat/wallet";
import { BROKER, sepoliaEns } from "buymychat-mcp/buyer";
import { cliWords, createSession, defaultContext } from "./commands.ts";
import { helpText } from "./help.ts";

/**
 * BUYMYCHAT_API_URL from the environment or this folder's .env, else the host of the Broker's ENS url record, the way
 * the MCP finds it. So `npx buymychat` works on a clean machine and no host is hard-coded.
 */
async function apiFromEns(): Promise<void> {
  try {
    process.loadEnvFile(".env"); // never overrides what's already set
  } catch {
    // No .env here.
  }
  if (process.env.BUYMYCHAT_API_URL) return;
  // Best effort: review and chats approve work offline, and commands that need the API say to set it.
  const url = await sepoliaEns().text(BROKER, "url").catch(() => null);
  if (url?.startsWith("https://")) process.env.BUYMYCHAT_API_URL = new URL(url).origin;
}

// The buymychat command (BMC-64). `vault` is the same program under its old name.
async function main(argv: string[]): Promise<number> {
  if (argv[0] === "help" || argv.includes("--help") || argv.includes("-h")) {
    console.log(helpText());
    return 0;
  }
  await apiFromEns();
  // A device connected without a name picks up the name its wallet claimed in any client (BMC-90): one request, only then.
  if (process.env.BUYMYCHAT_API_URL) await pickUpName(process.env.BUYMYCHAT_API_URL).catch(() => null);
  if (argv.length === 0) {
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
      console.log(helpText());
      return 0;
    }
    const { runTui } = await import("./tui.ts");
    return runTui();
  }
  const ours = await createSession(defaultContext()).run(argv);
  if (ours !== null) return ours;
  // The import, review, publish and device commands always print JSON, so --json changes nothing for them.
  return runCli(argv.filter((arg) => arg !== "--json"));
}

main(process.argv.slice(2)).then(
  (code) => (process.exitCode = code),
  (error: unknown) => {
    console.error(`buymychat: ${cliWords(error instanceof Error ? error.message : String(error))}`);
    process.exitCode = 1;
  },
);
