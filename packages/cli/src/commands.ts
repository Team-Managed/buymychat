import readline from "node:readline/promises";
import { parseArgs, type ParseArgsOptionsConfig } from "node:util";
import { CODING_AGENTS, NEEDS_NAME, parseLinkFlags, postToApi, sellerCredentials, signWithdraw, type CodingAgent } from "@buymychat/vault";
import { runCli } from "@buymychat/vault/cli";
import { listingExistsVia, membersCalls, membersValue, projectRecordCalls, type EnsCall, type EnsChain } from "@buymychat/wallet/ens-records";
import { createPublicClient, http, type Address, type Hex } from "viem";
import { sepolia } from "viem/chains";
import { createPayment, HASHSCAN_URL, readDevice, type DeviceFile } from "@buymychat/wallet";
import { createBuyer, sepoliaEns, type Ens, type Product } from "buymychat-mcp/buyer";
import { parseLinks } from "./records.ts";
import { dim, mint, name as ens } from "./ui.ts";

// The Buy commands and the Sell commands that read our API or ENS (BMC-64). Buying reuses the MCP's buyer
// (packages/mcp/src/buyer.ts): the same ENS price check, spend cap and x402 payment, from this computer's own device
// (~/.config/buymychat/cli.json). import, review, publish and the device commands live in @buymychat/vault's CLI.

export type Context = {
  ens: Ens;
  fetchFn: typeof fetch;
  env: NodeJS.ProcessEnv;
  device: () => DeviceFile | null;
  /** Signs an x402 payment. Tests stand in for Hedera. */
  pay?: typeof createPayment;
  /** Asks a yes/no question. Without a terminal there's no one to ask, so it refuses. */
  confirm: (question: string) => Promise<boolean>;
  print: (line: string) => void;
  /** The folder bought products are saved in (.buymychat/ inside it). */
  dir?: string;
  /** Sepolia, for ENS record writes. Tests stand in for it. */
  chain?: EnsChain;
  /** Sends ENS calls from the seller's wallet; defaults to the local MetaMask page. Returns the transaction hashes. */
  sign?: (title: string, calls: EnsCall[], wallet: Address) => Promise<Hex[]>;
};

export function defaultContext(): Context {
  return {
    ens: sepoliaEns(),
    fetchFn: fetch,
    env: process.env,
    device: () => readDevice(),
    confirm: async (question) => {
      if (!process.stdin.isTTY) throw new Error(`${question} There's no terminal to ask, so nothing happened. Run again with --yes.`);
      const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
      try {
        return (await rl.question(`${question} [y/N] `)).trim().toLowerCase() === "y";
      } finally {
        rl.close();
      }
    },
    print: (line) => console.log(line),
  };
}

const hbar = (tinybars: string | bigint | number) => `${Number(tinybars) / 1e8} HBAR`;
const tx = (txId: string) => `${HASHSCAN_URL}/transaction/${txId}`;
type Row = Record<string, unknown>;

/**
 * The vault's `price` args for the prices named here: only those change (BMC-60's priceCalls), and `--pack ""`
 * stops selling the Pack. Null when no price was named: then price only shows them.
 */
export function priceArgv(listing: string, given: Record<string, unknown>): string[] | null {
  const named = (["ask", "pack", "chats"] as const).filter((p) => given[p] !== undefined);
  return named.length ? ["price", listing, ...named.flatMap((p) => [`--${p}`, String(given[p])])] : null;
}

type Command = {
  options?: ParseArgsOptionsConfig;
  positionals: [min: number, max: number];
  usage: string;
  run: (args: { values: Record<string, string | boolean | string[] | undefined>; positionals: string[] }) => Promise<unknown>;
};

/**
 * One CLI session: one run of the command, or the whole TUI. Its spend cap (BUYMYCHAT_MAX_SPEND) counts every
 * purchase in it, as in the MCP.
 */
export function createSession(ctx: Context) {
  let yes = false;
  let paying = "";
  const buyer = createBuyer({
    ens: ctx.ens,
    fetchFn: ctx.fetchFn,
    env: ctx.env,
    device: ctx.device,
    dir: ctx.dir,
    log: (line) => console.error(dim(line)),
    // Runs after the buyer checked the 402 against the ENS price and the cap, and before anything is signed.
    pay: async (file, accepted, resource, options) => {
      if (!yes && !(await ctx.confirm(`Pay ${hbar(accepted.amount)} from this device's pocket for ${paying}?`))) throw new Error("Not paid.");
      return (ctx.pay ?? createPayment)(file, accepted, resource, options);
    },
  });

  const getJson = async <T = Row>(route: string) => buyer.getJson<T>(`${await buyer.api()}${route}`);
  /** This device's name, the seller in the Sell commands. A device may connect without one to buy (BMC-90). */
  function me(): string {
    const device = ctx.device();
    const name = (ctx.env.SELLER_ENS_NAME ?? device?.name)?.trim().toLowerCase();
    if (!name) throw new Error(device?.approval ? NEEDS_NAME : "Not connected yet. Run: buymychat connect");
    return name;
  }
  const underMe = (label: string) => (label.includes(".") ? label.toLowerCase() : `${label.toLowerCase()}.${me()}`);
  const pricesUsd = (name: string) => buyer.prices(name);
  const chain = () => ctx.chain ?? createPublicClient({ chain: sepolia, transport: http(ctx.env.SEPOLIA_RPC_URL || undefined) });
  async function sign(title: string, calls: EnsCall[], wallet: Address): Promise<string[]> {
    const hashes = ctx.sign ? await ctx.sign(title, calls, wallet) : await (await import("@buymychat/wallet/sign-calls")).signCalls({ title, calls, wallet, log: (line) => console.error(dim(line)) });
    return hashes.map((hash) => `https://sepolia.etherscan.io/tx/${hash}`);
  }
  /** A project's members record, or null when it has none. */
  async function membersOf(project: string): Promise<string[] | null> {
    const record = await ctx.ens.text(project, "eth.buymychat.members");
    return record ? record.split(",").map((m) => m.trim()).filter(Boolean) : null;
  }

  /** Buys a Pack or Chats; the buyer signs every such request, so something this wallet already has comes free (BMC-76). */
  function buy([listing, product]: string[], again: boolean, agent?: unknown) {
    if (product !== "pack" && product !== "chats") throw new Error(`Usage: buymychat ${again ? "download" : "buy"} <listing> pack|chats [--agent claude-code|codex|antigravity]`);
    // The coding agent a Pack is installed for (BMC-77); by default Claude Code when the project has a .claude folder.
    if (agent !== undefined && !CODING_AGENTS.includes(agent as CodingAgent)) throw new Error(`--agent is one of ${CODING_AGENTS.join(", ")}.`);
    paying = `${product === "pack" ? "the Pack" : "the Chats"} of ${listing}`;
    return again ? buyer.download(listing!, product, agent as CodingAgent | undefined) : buyer.buy(listing!, product, agent as CodingAgent | undefined);
  }

  const commands: Record<string, Command> = {
    search: {
      positionals: [1, Infinity],
      usage: "search <text>",
      run: async ({ positionals }) => buyer.search(positionals.join(" ")),
    },
    preview: {
      positionals: [1, 1],
      usage: "preview <listing>",
      run: async ({ positionals }) => {
        const preview = await buyer.preview(positionals[0]!);
        const [github, links] = await Promise.all([ctx.ens.text(preview.listing, "com.github"), ctx.ens.text(preview.listing, "eth.buymychat.links")]);
        return { ...preview, ...(github?.startsWith("https://github.com/") ? { github } : {}), links: parseLinks(links) };
      },
    },
    ask: {
      positionals: [1, 2],
      usage: 'ask "<question>"',
      run: async ({ positionals }) => {
        // Listings sell Asks only through the Broker (BMC-92); a listing here gets the way to ask instead.
        if (positionals.length === 2) {
          throw new Error(`Asks are sold through the Broker, which picks the listings: buymychat ask "${positionals[1]}". To get ${positionals[0]}'s knowledge itself, buy its Pack: buymychat buy ${positionals[0]} pack`);
        }
        const question = positionals[0]!;
        paying = "the Broker's answer across all listings";
        try {
          return await buyer.ask(question);
        } catch (error) {
          // The Broker's refund names its Hedera transaction: link it.
          const message = error instanceof Error ? error.message : String(error);
          const refund = /\b0\.0\.\d+@\d+\.\d+\b/.exec(message);
          throw new Error(refund ? `${message} Refund: ${tx(refund[0])}` : message);
        }
      },
    },
    buy: {
      options: { agent: { type: "string" } },
      positionals: [2, 2],
      usage: "buy <listing> pack|chats [--agent claude-code|codex|antigravity]",
      run: async ({ values, positionals }) => buy(positionals, false, values.agent),
    },
    download: {
      options: { agent: { type: "string" } },
      positionals: [2, 2],
      usage: "download <listing> pack|chats [--agent claude-code|codex|antigravity]",
      run: async ({ values, positionals }) => buy(positionals, true, values.agent),
    },
    balance: { positionals: [0, 0], usage: "balance", run: () => buyer.balance() },
    purchases: {
      options: { before: { type: "string" } },
      positionals: [0, 0],
      usage: "purchases [--before <next>]",
      run: async ({ values }) => {
        const wallet = ctx.device()?.approval?.owner;
        if (!wallet) throw new Error("Not connected yet. Run: buymychat connect");
        const params = new URLSearchParams({ buyer: wallet });
        if (values.before) params.set("before", String(values.before));
        return { wallet, ...(await getJson(`/api/sales?${params}`)) };
      },
    },
    listings: {
      positionals: [0, 0],
      usage: "listings",
      run: async () => {
        const seller = me();
        const { listings } = await getJson<{ listings: Row[] }>(`/api/listings?${new URLSearchParams({ seller })}`);
        return { seller, listings: await Promise.all(listings.map(async (row) => ({ ...row, pricesUsd: await pricesUsd(String(row.listing)) }))) };
      },
    },
    sales: {
      options: { listing: { type: "string" }, before: { type: "string" } },
      positionals: [0, 0],
      usage: "sales [--listing <name>] [--before <next>]",
      run: async ({ values }) => {
        const params = new URLSearchParams(values.listing ? { listing: String(values.listing).toLowerCase() } : { seller: me() });
        if (values.before) params.set("before", String(values.before));
        return getJson(`/api/sales?${params}`);
      },
    },
    price: {
      options: { ask: { type: "string" }, pack: { type: "string" }, chats: { type: "string" } },
      positionals: [1, 1],
      usage: "price <label> [--ask <usd>] [--pack <usd>] [--chats <usd>]",
      run: async ({ values, positionals }) => {
        const listing = underMe(positionals[0]!);
        const argv = priceArgv(listing, values);
        if (!argv) return { listing, pricesUsd: await pricesUsd(listing) };
        const code = await runCli(argv);
        if (code !== 0) throw new Error("The prices weren't changed.");
        return undefined; // the vault printed its reply
      },
    },
    project: {
      options: { members: { type: "string" }, description: { type: "string" }, add: { type: "string" }, remove: { type: "string" }, github: { type: "string" }, link: { type: "string", multiple: true } },
      positionals: [2, 2],
      usage: "project create <label> | project members <project> [--add <name>] [--remove <name>]",
      run: async ({ values, positionals }) => {
        const [sub, label] = positionals as [string, string];
        const names = (key: string) => (values[key] ? String(values[key]).split(",").map((m) => m.trim().toLowerCase()).filter(Boolean) : []);
        if (sub === "create") {
          const creds = sellerCredentials(ctx.env);
          const { project, calls } = await projectRecordCalls(
            {
              seller: creds.seller,
              label,
              description: values.description ? String(values.description) : `The ${label} project by ${creds.seller}`,
              members: names("members"),
              apiUrl: creds.apiUrl,
              ...(values.github ? { github: String(values.github) } : {}),
              ...(values.link ? { links: parseLinkFlags(values.link as string[]) } : {}),
            },
            { client: chain(), wallet: creds.wallet, isListing: listingExistsVia(creds.apiUrl, ctx.fetchFn) },
          );
          return { project, members: membersValue(creds.seller, names("members")).split(","), transactions: await sign(`Create the project ${project}`, calls, creds.wallet) };
        }
        if (sub !== "members") throw new Error("Usage: buymychat project create <label> | project members <project>");
        const project = underMe(label);
        const members = (await membersOf(project)) ?? [];
        const add = names("add");
        const remove = new Set(names("remove"));
        if (!add.length && !remove.size) return { project, members };
        const next = [...new Set([...members, ...add])].filter((m) => !remove.has(m));
        const wallet = sellerCredentials(ctx.env).wallet;
        const transactions = await sign(`Change the members of ${project}`, await membersCalls(project, next, { client: chain() }), wallet);
        return { project, members: next, transactions };
      },
    },
    withdraw: {
      options: { chat: { type: "string" } },
      positionals: [1, 1],
      usage: "withdraw <label> [--chat <chatHash>]",
      run: async ({ values, positionals }) => {
        const creds = sellerCredentials(ctx.env);
        const listing = underMe(positionals[0]!);
        const chat = values.chat ? String(values.chat) : undefined;
        const question = chat
          ? `Take chat ${chat} out of ${listing}'s Chats? It comes off sale, and earlier buyers can't download it again.`
          : `Withdraw ${listing}? It comes off sale for everyone, and earlier buyers can't download it again.`;
        if (!yes && !(await ctx.confirm(question))) throw new Error("Nothing was withdrawn.");
        const signed = await signWithdraw({ seller: creds.seller, listing, ...(chat ? { chat } : {}) }, creds.account);
        return postToApi<Row>(creds.apiUrl, "/api/withdraw", signed, ctx.fetchFn);
      },
    },
  };

  /** Runs one command. Returns null when the command isn't one of these (the vault's CLI has it). */
  async function run(argv: string[]): Promise<number | null> {
    const command = commands[argv[0] ?? ""];
    if (!command) return null;
    const { values, positionals } = parseArgs({
      args: argv.slice(1),
      options: { ...command.options, json: { type: "boolean" }, yes: { type: "boolean", short: "y" } },
      allowPositionals: true,
      strict: true, // an unknown flag stops the command, as in the rest of the CLI
    });
    const [min, max] = command.positionals;
    if (positionals.length < min || positionals.length > max) throw new Error(`Usage: buymychat ${command.usage}`);
    yes = values.yes === true;
    const result = (await command.run({ values, positionals }).catch((error: unknown) => {
      throw new Error(cliWords(error instanceof Error ? error.message : String(error)));
    })) as Row;
    if (result === undefined) return 0; // a vault command printed its own reply
    if (values.json) ctx.print(JSON.stringify({ command: argv[0], ...result }, null, 2));
    else for (const line of render(argv[0]!, result)) ctx.print(line);
    return 0;
  }

  return { run, buyer, commands: Object.keys(commands), me, getJson };
}

const priceLine = (prices: Partial<Record<Product, string>> = {}) =>
  (["ask", "pack", "chats"] as const).filter((p) => prices[p]).map((p) => `${p[0]!.toUpperCase()}${p.slice(1)} ${ens(`$${prices[p]}`)}`).join(dim(" · ")) || dim("not for sale");

const paidLines = (paid: Row | null | undefined) =>
  paid ? [dim(`Paid ${paid.hbar} HBAR ($${paid.usd})${paid.hashscan ? `: ${paid.hashscan}` : ""}`), ...(paid.pocketLow ? [mint(String(paid.pocketLow))] : [])] : [];

// Seller text (titles, answers, links) can hold terminal escape codes that hide text or write to the clipboard,
// so control characters print as \u escapes, as in the vault's review. --json needs none: JSON escapes them.
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g;
export const safe = (text: string) => text.replace(CONTROL, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
const safeDeep = (value: unknown): unknown =>
  typeof value === "string" ? safe(value) : Array.isArray(value) ? value.map(safeDeep) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, safeDeep(v)])) : value;

/** Each command's reply for a person; --json prints it as it is. */
export function render(command: string, reply: Row): string[] {
  const r = safeDeep(reply) as Row;
  const rows = (key: string) => (Array.isArray(r[key]) ? (r[key] as Row[]) : []);
  switch (command) {
    case "search":
      return rows("results").length
        ? rows("results").flatMap((x) => [`${ens(String(x.listing))}  ${x.title}`, `  ${dim(`${x.nodes} nodes`)}${x.project ? dim(` · ${x.project}`) : ""}  ${priceLine(x.pricesUsd as Partial<Record<Product, string>>)}`])
        : [dim("No listing matches. Try other words.")];
    case "preview":
      return [
        `${ens(String(r.listing))}  ${r.title}`,
        dim(`by ${r.seller}${r.project ? ` · project ${r.project}` : ""}`),
        priceLine(r.pricesUsd as Partial<Record<Product, string>>),
        ...(r.github ? [`GitHub ${r.github}`] : []),
        ...rows("links").map((l) => `${l.label} ${l.url}`),
        ...(r.chats ? [dim(`Chats: ${JSON.stringify(r.chats)}`)] : []),
        "",
        ...(r.nodes as string[]).map((n) => `  ${n}`),
      ];
    case "ask":
      return [
        String(r.answer ?? ""),
        ...rows("citations").map((c) => dim(`  [${c.listing ? `${c.listing} ` : ""}${c.nodeId}] ${c.title}`)),
        ...rows("spent").map((s) => dim(`Asked ${s.listing} for ${s.amount} HBAR: ${tx(String(s.txId))}`)),
        dim(String(r.note ?? "")),
        ...paidLines(r.paid as Row),
      ];
    case "buy":
    case "download":
      return [...(r.free ? [mint(String(r.free))] : []), `Saved ${r.saved}`, ...(r.licence ? [`Licence ${r.licence}`] : []), dim(String(r.note ?? "")), ...paidLines(r.paid as Row)];
    case "balance":
      return [`${r.name ? ens(String(r.name)) : dim("no name")}  pocket ${r.pocket ?? "none yet"}`, `Balance ${ens(`${r.balanceHbar ?? 0} HBAR`)}, budget left ${r.budgetHbar ?? 0} HBAR`, dim(`This run spent $${(r.session as Row).spentUsd} of its $${(r.session as Row).maxSpendUsd} cap.`), dim(String(r.hashscan))];
    case "listings":
      return rows("listings").length
        ? rows("listings").flatMap((l) => [`${ens(String(l.listing))}  ${l.synthetic ? "[Synthetic] " : ""}${l.title ?? ""}`, `  ${dim(`${l.nodeCount} nodes · published ${String(l.publishedAt).slice(0, 10)}`)}  ${priceLine(l.pricesUsd as Partial<Record<Product, string>>)}`])
        : [dim(`${r.seller} has no published listings yet.`)];
    case "purchases":
    case "sales":
      return [
        ...(rows("sales").length ? rows("sales").map((s) => `${String(s.createdAt).slice(0, 16).replace("T", " ")}  ${ens(String(s.listing))}  ${s.kind}  ${ens(hbar(String(s.amount)))}  ${dim(String(s.hashscan))}`) : [dim(command === "purchases" ? "No purchases yet." : "No sales yet.")]),
        ...(r.next ? [dim(`More: --before ${r.next}`)] : []),
      ];
    case "price":
      return [`${ens(String(r.listing))}  ${priceLine(r.pricesUsd as Partial<Record<Product, string>>)}`];
    case "withdraw":
      return [mint(`Withdrawn: ${r.chat ? `chat ${r.chat} of ` : ""}${r.listing}`), dim(JSON.stringify(r))];
    case "project":
      return [`${ens(String(r.project))} members:`, ...((r.members as string[]).length ? (r.members as string[]).map((m) => `  ${ens(m)}`) : [dim("  none listed: only the project's owner can publish into it")])];
    default:
      return [JSON.stringify(r, null, 2)];
  }
}

/**
 * Plain words for the CLI where the shared buyer speaks to MCP users.
 * shortcut: matches buyer.ts's exact sentences; if they change, CLI users see the MCP wording. Give createBuyer a client name then.
 */
export function cliWords(message: string): string {
  return message
    .replace(/This MCP isn't connected yet\.[^\n]*?(?=$|\n)/, "Not connected yet. Run: buymychat connect")
    // The CLI's topup draws on the budget only, so an unfunded pocket is funded on the connect page (BMC-90).
    .replace("Call topup to fund it in MetaMask.", "Run: buymychat connect, and fund it on the page.")
    .replace("Buy it with buy.", "Buy it with buymychat buy.")
    .replace("Restart the MCP with a higher BUYMYCHAT_MAX_SPEND", "Run again with a higher BUYMYCHAT_MAX_SPEND")
    .replace("use search to find one", "use buymychat search to find one");
}
