import { closePocket, HASHSCAN_URL, login, pocketStatus, readDevice, refill, retireDevice, revokeThisDevice } from "@buymychat/wallet";

// Device commands (BMC-53, BMC-54, BMC-64): connect this computer as a device of your name, and look after its pocket.
// cli.ts loads this file only for these commands, so the rest of the CLI never loads the Hedera SDK.

// The flags each command takes, and how many plain arguments. Anything else stops with an error, like the rest of
// the vault CLI: a mistyped flag must never fall back to a default name or API.
const USAGE: Record<string, { flags: string[]; positionals: number }> = {
  connect: { flags: ["--name", "--fund", "--api-url"], positionals: 0 },
  status: { flags: [], positionals: 0 },
  topup: { flags: [], positionals: 1 },
  disconnect: { flags: ["--api-url"], positionals: 0 },
};

function parseArgs(argv: string[]): { flags: Record<string, string>; positionals: string[] } {
  const usage = USAGE[argv[0]!]!;
  const flags: Record<string, string> = {};
  const positionals: string[] = [];
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i]!;
    if (usage.flags.includes(arg) && argv[i + 1] !== undefined) flags[arg] = argv[++i]!;
    else if (!arg.startsWith("-") && positionals.length < usage.positionals) positionals.push(arg);
    else throw new Error(`Unknown argument "${arg}". Run buymychat --help.`);
  }
  return { flags, positionals };
}

export async function runDeviceCli(argv: string[], runtime: { fetchFn?: typeof fetch } = {}): Promise<number> {
  const args = parseArgs(argv);
  if (argv[0] === "connect") {
    const name = (args.flags["--name"] ?? process.env.SELLER_ENS_NAME ?? process.env.CREATOR_ENS_NAME)?.trim().toLowerCase();
    const apiUrl = (args.flags["--api-url"] ?? process.env.BUYMYCHAT_API_URL)?.replace(/\/+$/, "");
    if (!name || !apiUrl) {
      throw new Error("Usage: buymychat connect --name <your-name.eth> [--fund <hbar>]. Set BUYMYCHAT_API_URL (and optionally SELLER_ENS_NAME) in .env.");
    }
    const fund = args.flags["--fund"];
    const result = await login({ name, apiUrl, fundHbar: fund ? Number(fund) : undefined, fetchFn: runtime.fetchFn });
    console.log(JSON.stringify({ command: "connect", ...result }, null, 2));
    return 0;
  }

  const device = readDevice();
  if (!device) {
    console.error("This computer has no device key yet. Run: buymychat connect");
    return 1;
  }
  if (argv[0] === "topup") {
    const hbar = Number(args.positionals[0]);
    const result = await refill(device, hbar, { fetchFn: runtime.fetchFn });
    console.log(JSON.stringify({ command: "topup", hbar, ...result, hashscan: `${HASHSCAN_URL}/transaction/${result.txId}` }, null, 2));
    return 0;
  }
  if (argv[0] === "disconnect") {
    // Each step is skipped or repeatable, so after a failure the same command can run again.
    const apiUrl = (args.flags["--api-url"] ?? process.env.BUYMYCHAT_API_URL)?.replace(/\/+$/, "");
    if (device.approval && !apiUrl) throw new Error("Set BUYMYCHAT_API_URL in .env, so the API can stop accepting this device.");
    const closed = await closePocket(device, { fetchFn: runtime.fetchFn });
    const revoked = device.approval ? await revokeThisDevice(device, apiUrl!, runtime.fetchFn) : null;
    const keyFile = retireDevice();
    console.log(
      JSON.stringify(
        { command: "disconnect", device: device.address, returnedHbar: closed.returnedHbar, hashscan: closed.txId ? `${HASHSCAN_URL}/transaction/${closed.txId}` : null, revokedAt: revoked?.revokedAt ?? null, keyFile },
        null,
        2,
      ),
    );
    return 0;
  }
  const status = await pocketStatus(device, { fetchFn: runtime.fetchFn });
  console.log(
    JSON.stringify(
      {
        command: "status",
        name: device.name ?? null,
        approvedUntil: device.approval ? new Date(device.approval.expiresAt * 1000).toISOString() : null,
        ...status,
        hashscan: status.pocket ? `${HASHSCAN_URL}/account/${status.pocket}` : null,
      },
      null,
      2,
    ),
  );
  return 0;
}
