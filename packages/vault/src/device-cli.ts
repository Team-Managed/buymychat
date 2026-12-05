import { HASHSCAN_URL, login, pocketStatus, readDevice, refill } from "@buymychat/wallet";

// Device commands (BMC-53, BMC-54): approve this computer as a device of your ENS name, and look after its pocket.
// cli.ts loads this file only for these commands, so the rest of the vault never loads the Hedera SDK.

const flag = (argv: string[], name: string) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};

export async function runDeviceCli(argv: string[], runtime: { fetchFn?: typeof fetch } = {}): Promise<number> {
  if (argv[0] === "login") {
    const name = (flag(argv, "--name") ?? process.env.CREATOR_ENS_NAME)?.trim().toLowerCase();
    const apiUrl = (flag(argv, "--api-url") ?? process.env.BUYMYCHAT_API_URL)?.replace(/\/+$/, "");
    if (!name || !apiUrl) {
      throw new Error("Usage: vault login --name <your-name.eth> [--fund <hbar>]. Set BUYMYCHAT_API_URL (and optionally CREATOR_ENS_NAME) in .env.");
    }
    const fund = flag(argv, "--fund");
    const result = await login({ name, apiUrl, fundHbar: fund ? Number(fund) : undefined, fetchFn: runtime.fetchFn });
    console.log(JSON.stringify({ command: "login", ...result }, null, 2));
    return 0;
  }

  const device = readDevice();
  if (!device) {
    console.error("This computer has no device key yet. Run: vault login --name <your-name.eth>");
    return 1;
  }
  if (argv[0] === "refill") {
    const hbar = Number(argv[1]);
    const result = await refill(device, hbar, { fetchFn: runtime.fetchFn });
    console.log(JSON.stringify({ command: "refill", hbar, ...result, hashscan: `${HASHSCAN_URL}/transaction/${result.txId}` }, null, 2));
    return 0;
  }
  const status = await pocketStatus(device, { fetchFn: runtime.fetchFn });
  console.log(
    JSON.stringify(
      {
        command: "device",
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
