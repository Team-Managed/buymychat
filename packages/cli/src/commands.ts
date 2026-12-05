import fs from "node:fs";
import readline from "node:readline/promises";
import { parseArgs, type ParseArgsOptionsConfig } from "node:util";
import { signDownload } from "@buymychat/vault";
import { createPayment, HASHSCAN_URL, readDevice, type DeviceFile } from "@buymychat/wallet";
import { privateKeyToAccount } from "viem/accounts";
import { createBuyer, PRICE_KEYS, sepoliaEns, type Ens, type Product } from "buymychat-mcp/buyer";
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

/** Why a command can't run yet: the API it needs is another ticket's, not merged. */
const notYet = (what: string, ticket: string) => new Error(`${what} isn't available yet: it needs ${ticket} on our API.`);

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
  let downloadOnly = false;
  /**
   * Every Pack or Chats request from a connected device carries its download signature (BMC-76), so something this
   * wallet already bought, on any of its devices, comes back free at its newest version instead of being paid twice.
   */
  const fetchFn: typeof fetch = async (input, init) => {
    const product = /\/api\/l\/([^/]+)\/(pack|chats)$/.exec(new URL(String(input)).pathname);
    const file = ctx.device();
    if (product && (init?.method ?? "GET") === "GET" && file?.approval) {
      const headers = await signDownload(decodeURIComponent(product[1]!), product[2] as "pack" | "chats", privateKeyToAccount(file.privateKey));
      init = { ...init, headers: { ...(init?.headers as Record<string, string>), ...headers } };
    }
    const response = await ctx.fetchFn(input, init);
    // download never pays: a 402 here means this wallet has no purchase to download, so stop before any price check.
    if (downloadOnly && product && response.status === 402) {
      throw new Error(`This wallet hasn't bought ${paying}, or the seller withdrew it, so there's nothing to download. Nothing was paid. Purchases from before Dec 6 aren't tied to a wallet: buy it again to download it later.`);
    }
    return response;
  };
  const buyer = createBuyer({
    ens: ctx.ens,
    fetchFn,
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

  const api = () => {
    const url = ctx.env.BUYMYCHAT_API_URL?.replace(/\/+$/, "");
    if (!url) throw new Error("Set BUYMYCHAT_API_URL to reach the BuyMyChat API.");
    return url;
  };
  async function getJson<T = Row>(route: string): Promise<T> {
    const response = await ctx.fetchFn(`${api()}${route}`, { signal: AbortSignal.timeout(30_000) });
    const body = (await response.json().catch(() => ({}))) as Row;
    if (!response.ok) throw new Error(`${route} answered HTTP ${response.status}${body.error ? `: ${String(body.error)}` : ""}`);
    return body as T;
  }
  /** This device's name, the seller in the Sell commands. */
  function me(): string {
    const name = (ctx.env.SELLER_ENS_NAME ?? ctx.device()?.name)?.trim().toLowerCase();
    if (!name) throw new Error("Not connected yet. Run: buymychat connect");
    return name;
  }
  const underMe = (label: string) => (label.includes(".") ? label.toLowerCase() : `${label.toLowerCase()}.${me()}`);
  async function pricesUsd(name: string): Promise<Partial<Record<Product, string>>> {
    const entries = await Promise.all(
      (Object.keys(PRICE_KEYS) as Product[]).map(async (product) => {
        for (const key of PRICE_KEYS[product]) {
          const value = await ctx.ens.text(name, key);
          if (value) return [product, value] as const;
        }
        return [product, null] as const;
      }),
    );
    return Object.fromEntries(entries.filter(([, usd]) => usd));
  }

  /** Buys a Pack or Chats, or downloads it again free when this wallet already has it. */
  async function buy([listing, product]: [string, string]) {
    if (product !== "pack" && product !== "chats") throw new Error(`Usage: buymychat ${downloadOnly ? "download" : "buy"} <listing> pack|chats`);
    paying = `${product === "pack" ? "the Pack" : "the Chats"} of ${listing}`;
    const bought = await buyer.buy(listing, product);
    // Chats arrive as JSON with one record per chat (Agent context §7.14): saved as JSONL, with the licence beside it.
    if (product === "chats" && bought.saved.endsWith(".json")) {
      const body = JSON.parse(fs.readFileSync(bought.saved, "utf8")) as Row;
      if (Array.isArray(body.records)) {
        const jsonl = bought.saved.replace(/\.json$/, ".jsonl");
        const licence = bought.saved.replace(/\.json$/, ".licence.md");
        fs.writeFileSync(jsonl, body.records.map((record) => JSON.stringify(record)).join("\n") + "\n");
        fs.writeFileSync(licence, String(body.licenceText ?? body.licence ?? ""));
        fs.rmSync(bought.saved);
        return { ...bought, saved: jsonl, licence };
      }
    }
    return bought;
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
      usage: 'ask [<listing>] "<question>"',
      run: async ({ positionals }) => {
        const [listing, question] = positionals.length === 2 ? positionals : [undefined, positionals[0]!];
        paying = listing ? `an Ask of ${listing}` : `the Broker's answer across all listings`;
        try {
          return await buyer.ask(question!, listing);
        } catch (error) {
          // The Broker's refund names its Hedera transaction: link it.
          const message = error instanceof Error ? error.message : String(error);
          const refund = /\b0\.0\.\d+@\d+\.\d+\b/.exec(message);
          throw new Error(refund ? `${message} Refund: ${tx(refund[0])}` : message);
        }
      },
    },
    buy: {
      positionals: [2, 2],
      usage: "buy <listing> pack|chats",
      run: ({ positionals }) => {
        downloadOnly = false;
        return buy(positionals as [string, string]);
      },
    },
    download: {
      positionals: [2, 2],
      usage: "download <listing> pack|chats",
      run: async ({ positionals }) => {
        downloadOnly = true;
        try {
          return await buy(positionals as [string, string]);
        } finally {
          downloadOnly = false;
        }
      },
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
        if (values.ask || values.pack || values.chats) throw notYet("Changing prices", "BMC-60's ENS records writer");
        const listing = underMe(positionals[0]!);
        return { listing, pricesUsd: await pricesUsd(listing) };
      },
    },
    project: {
      options: { members: { type: "string" }, add: { type: "string" }, remove: { type: "string" }, github: { type: "string" }, link: { type: "string", multiple: true } },
      positionals: [2, 2],
      usage: "project create <label> | project members <project> [--add <name>] [--remove <name>]",
      run: async ({ values, positionals }) => {
        const [sub, label] = positionals as [string, string];
        if (sub === "create") throw notYet("project create", "BMC-60's ENS records writer");
        if (sub !== "members") throw new Error("Usage: buymychat project create <label> | project members <project>");
        if (values.add || values.remove) throw notYet("Changing members", "BMC-60's ENS records writer");
        const project = underMe(label);
        const record = await ctx.ens.text(project, "eth.buymychat.members");
        return { project, members: record ? record.split(",").map((m) => m.trim()).filter(Boolean) : [] };
      },
    },
    withdraw: {
      options: { chat: { type: "string" } },
      positionals: [1, 1],
      usage: "withdraw <label> [--chat <chatHash>]",
      run: async () => {
        throw notYet("Withdraw", "BMC-80");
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
    const result = (await command.run({ values, positionals })) as Row;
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
      return [...(r.paid ? [] : [mint(command === "buy" ? "Your wallet already bought this, so it came again for free, at its newest version." : "Downloaded again for free, at its newest version.")]), `Saved ${r.saved}`, ...(r.licence ? [`Licence ${r.licence}`] : []), dim(String(r.note ?? "")), ...paidLines(r.paid as Row)];
    case "balance":
      return [`${ens(String(r.name))}  pocket ${r.pocket ?? "none yet"}`, `Balance ${ens(`${r.balanceHbar ?? 0} HBAR`)}, budget left ${r.budgetHbar ?? 0} HBAR`, dim(`This run spent $${(r.session as Row).spentUsd} of its $${(r.session as Row).maxSpendUsd} cap.`), dim(String(r.hashscan))];
    case "listings":
      return rows("listings").length
        ? rows("listings").flatMap((l) => [`${ens(String(l.listing))}  ${l.synthetic ? "[Synthetic] " : ""}${l.title ?? ""}`, `  ${dim(`${l.nodeCount} nodes · published ${String(l.publishedAt).slice(0, 10)}`)}  ${priceLine(l.pricesUsd as Partial<Record<Product, string>>)}`])
        : [dim(`${r.seller} has no published listings yet.`)];
    case "purchases":
    case "sales":
      return [
        ...(rows("sales").length ? rows("sales").map((s) => `${String(s.createdAt).slice(0, 16).replace("T", " ")}  ${ens(String(s.listing))}  ${s.kind}  ${ens(hbar(String(s.amount)))}  ${dim(String(s.hashscan))}`) : [dim("No sales yet.")]),
        ...(r.next ? [dim(`More: --before ${r.next}`)] : []),
      ];
    case "price":
      return [`${ens(String(r.listing))}  ${priceLine(r.pricesUsd as Partial<Record<Product, string>>)}`];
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
    .replace("This MCP isn't connected yet. Run the connect tool first: it opens MetaMask to get your name, connect this device and top it up.", "Not connected yet. Run: buymychat connect")
    .replace("Restart the MCP with a higher BUYMYCHAT_MAX_SPEND", "Run again with a higher BUYMYCHAT_MAX_SPEND")
    .replace("use search to find one", "use buymychat search to find one");
}
