import { bold, dim, mint } from "./ui.ts";

// buymychat --help, grouped as Setup, Sell and Buy (BMC-64, Agent context §9).
const GROUPS: Array<[string, Array<[string, string]>]> = [
  [
    "Setup",
    [
      ["connect [--claim <label> | --name <label>.buymychat.eth] [--fund <hbar>]", "connect MetaMask and this device; a name (--claim or --name) only to sell, a funded pocket only to buy"],
      ["status", "this device, your name and its pocket"],
      ["topup <hbar>", "move HBAR from your wallet's budget into this device's pocket"],
      ["disconnect", "return the pocket's HBAR to your wallet and remove this device"],
    ],
  ],
  [
    "Sell",
    [
      ['import --listing <label> [--title "<title>"]', "read this repo's chats, redact them here and extract nodes into a draft listing"],
      ["review [<label>] [--reject <nodeId>]... [--approve-all]", "approve or reject a listing's nodes"],
      ["review --move <nodeId>... --to <label>", "move nodes to another listing (a chat is imported once)"],
      ["publish <label> [--project <name>] [--ask <usd>] [--pack <usd>] [--chats <usd>] [--tags a,b] [--github <repo>] [--link Label=https://…]", "publish <label>.<your-name>, then write its ENS records from your wallet (a price left out isn't for sale)"],
      ["price <label> [--ask <usd>] [--pack <usd>] [--chats <usd>]", "show the prices, or change the ones you name (--pack \"\" stops selling the Pack)"],
      ["chats export", "make this repo's chats sellable: strict redaction and a full review"],
      ['chats approve <chatHash> --consent "Name One,Name Two"', "sell one exported chat with its listings"],
      ['project create <label> [--description "<text>"] [--members <a>,<b>] [--github <repo>] [--link Label=https://…]', "a project under your name, with you as its first member"],
      ["project members <project> [--add <name>] [--remove <name>]", "show or edit who may publish into a project"],
      ["withdraw <label> [--chat <chatHash>]", "take a listing, or one of its chats, off sale"],
      ["listings", "your listings"],
      ["sales [--listing <name>]", "what sold"],
    ],
  ],
  [
    "Buy",
    [
      ["search <text>", "find listings by what they cover"],
      ["preview <listing>", "a listing's free node titles, prices and links"],
      ['ask [<listing>] "<question>"', "one paid answer from a listing, or from the Broker across all listings"],
      ["buy <listing> pack|chats [--agent <a>]", "pay, then install the Pack for your coding agent (claude-code, codex, antigravity) or save the Chats"],
      ["download <listing> pack|chats [--agent <a>]", "get something you bought again, free, on any of your devices"],
      ["balance", "this device's pocket, budget and what this run spent"],
      ["purchases [--before <next>]", "everything your wallet bought, from any of its devices"],
    ],
  ],
];

export function helpText(): string {
  const width = 34; // longer usages put their description on the next line
  const lines = [`${bold("buymychat")} ${dim("sell what you learned with your coding agent, and buy what others learned")}`, "", `Run ${mint("buymychat")} with no command for the interactive menu.`];
  for (const [group, rows] of GROUPS) {
    lines.push("", mint(group));
    for (const [usage, what] of rows) {
      if (usage.length <= width) lines.push(`  ${usage.padEnd(width)}  ${dim(what)}`);
      else lines.push(`  ${usage}`, `  ${"".padEnd(width)}  ${dim(what)}`);
    }
  }
  lines.push(
    "",
    mint("Options"),
    "  --json      read commands print JSON, for scripts and agents",
    "  --yes       pay without asking (paid commands), or confirm (publish, withdraw)",
    "  BUYMYCHAT_MAX_SPEND caps what one run may spend, in USD (default 0.50).",
    "",
    dim("vault is the same command under its old name, and ingest, login, logout, refill, device and trajectory still work."),
  );
  return lines.join("\n");
}
