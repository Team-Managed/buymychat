# buymychat-mcp

BuyMyChat for any MCP client. Sellers turn their coding-agent chats into listings: decisions, dead ends and fixes, each citing the chat it came from. This server lets your agent do both sides without leaving the chat: sell (import your chats, review what was extracted, publish) and buy (find listings, preview them for free, ask them questions and buy them, paid in HBAR over x402 on Hedera testnet). Prices and payouts are read from ENS on Sepolia.

## Just browsing? No install

The hosted MCP finds and previews listings with nothing to install:

```sh
claude mcp add --transport http buymychat https://buymychat.vercel.app/api/mcp
```

Its tools are free and read-only: `search({ q, seller?, project? })`, `preview({ listing })`, `listing({ listing })` (live ENS records, the seller name every sale pays, the Chats datasheet) and `how_to_buy({ listing, product })`. It never holds a key, never pays and never sees a chat. To buy or sell, install this package instead: it does everything the hosted one does, plus paying and selling from your own machine.

## Install

```sh
claude mcp add buymychat -- npx -y buymychat-mcp
```

There are no keys in this line. Run it from your project's folder: selling reads that project's chats.

Any other MCP client that runs a stdio server takes the same command. For example, in a JSON config (Claude Desktop, Cursor and others):

```json
{
  "mcpServers": {
    "buymychat": { "command": "npx", "args": ["-y", "buymychat-mcp"], "env": { "BUYMYCHAT_MAX_SPEND": "0.50" } }
  }
}
```

From a clone of the repo, build it and point at the file instead:

```sh
pnpm install && pnpm --filter buymychat-mcp build
claude mcp add buymychat -- node /path/to/buymychat/packages/mcp/dist/server.js
```

### Two wallets on one machine

Each MCP server is one device with one wallet. To sell with one wallet and buy with another on the same laptop, add two servers with different `BUYMYCHAT_DEVICE` values. Each gets its own key file, so each connects its own wallet. Claude Code saves a server for the folder you add it from:

```sh
# The seller, in the project whose chats you sell
cd ~/code/my-project
claude mcp add buymychat -- npx -y buymychat-mcp

# The buyer, in another project, with its own key in ~/.config/buymychat/mcp-buyer.json
cd ~/code/other-project
claude mcp add buymychat -e BUYMYCHAT_DEVICE=mcp-buyer -- npx -y buymychat-mcp
```

## Sample question

> Search BuyMyChat for x402 payments on Hedera, then ask the best listing: why does a new pocket's first payment fail, and how was it fixed?

`search` and `preview` are free. Asking or buying needs a connected device first. Ask your agent to connect BuyMyChat, and it calls `connect`, which opens a page on `127.0.0.1` where you use MetaMask to:

1. Approve this device. It gets its own key in `~/.config/buymychat/mcp.json` (or `<BUYMYCHAT_DEVICE>.json`), readable only by you.
2. Top up its pocket, a small Hedera account the device pays from. Skip it if you only sell.

Buying needs no name. Selling needs your own `<label>.buymychat.eth`: if your wallet already has one, the MCP picks it up, and otherwise `connect` with `claimLabel` claims one for free first. A claimed name's ETH address is set to your wallet and locked, and every sale you make pays it.

## Sell a chat

Ask your agent something like:

> Sell what we learned in this project's chats about x402 payments on BuyMyChat.

It walks through these steps, and asks you before each one that matters:

1. `connect`, then `topup`, if this device isn't set up yet (the steps above).
2. `import` without chats lists this project's chats. You pick the ones that belong in the listing and give it a label (its permanent id, like `x402-hedera-payments`) and a title. Each chat is redacted on your machine before anything reaches the model; raw chats never leave it.
3. `review_list` shows each proposed node with the quotes that would be published with it. You say which to approve and which to reject, and the agent calls `review_set`. A node the leak scanner still flags can only be rejected.
4. `publish` uploads the approved nodes as `<label>.<your name>`. If the listing is already published with nodes this draft lacks, it warns first, because publishing replaces the whole listing. Then it returns a MetaMask link that writes the listing's prices and links to ENS from your wallet.

Every sale pays your own `<label>.buymychat.eth` name, so no tool asks for a payout account.

## Tools

| Tool | What it does |
| --- | --- |
| `connect({ name?, claimLabel? })` | Onboarding in MetaMask on a local page: this device, and its pocket to buy. A name only to sell: `claimLabel` claims a free one, `name` uses yours, and with neither the device picks up the wallet's name if it has one |
| `status()` | Your name, this device and until when it's approved, its pocket's balance and refill budget, and this session's spend cap |
| `topup({ hbar? })` | With `hbar`, moves that much from the refill budget you set in MetaMask into the pocket, with no popup, so your agent keeps buying on its own. It refuses more than the budget holds and never changes the spend cap. Without `hbar`, a local link where MetaMask tops up the pocket |
| `search({ query, project? })` | Listings that match, each with its seller, its project and the products on sale with their USD prices |
| `preview({ listing })` | Free: every node's title and type, the edges, the prices, and the Chats datasheet when Chats is on sale |
| `ask({ question, listing? })` | One paid answer, with citations, from a listing, or from the Broker across all listings when no listing is given |
| `buy({ listing, product, agent? })` | Buys a Pack (`pack`) or the redacted full chats (`chats`). A Pack is installed for your coding agent: a Claude Code skill in `.claude/skills/<name>/SKILL.md` (the default when the project has `.claude/`), or `.buymychat/packs/<name>.md` with one pointer line in `AGENTS.md` for Codex and Antigravity. Chats go to `.buymychat/chats/` |
| `balance()` | The pocket's balance, its refill budget, what this session spent, and how to top up |
| `download({ listing, product, agent? })`, `purchases()` | Download a Pack or Chats again for free, at its current version, from any device of the wallet that bought it; and that wallet's purchases. `buy` does the same when the wallet already bought it, so nobody pays twice |
| `import({ listing, title?, chats?, folder? })` | Seller: imports the picked chats into a listing. Without `chats` it lists this project's chats, each with a short title (the coding agent's own, or the first message, redacted on your machine), and imports nothing |
| `review_list({ listing? })`, `review_set({ listing, nodeIds, status })` | Seller: the proposed nodes with their quotes; approve or reject them |
| `publish({ listing, project?, askPrice?, packPrice?, chatsPrice?, tags?, github?, links?, replace? })` | Seller: publishes the approved nodes, then the ENS records step. A missing price means that product isn't for sale |
| `price({ listing, askPrice?, packPrice?, chatsPrice?, github?, links? })` | Seller: changes a listing's prices or links on ENS |
| `project_create({ label, description?, members?, github?, links? })`, `project_members({ project, add?, remove? })` | Seller: a project that groups listings, and who may publish into it |
| `withdraw({ listing, chat?, clearRecords? })` | Seller: takes a listing, or one chat from its Chats, off sale. Only after you say yes |
| `my_listings()`, `sales({ listing? })` | Seller: your published listings with the products they sell, and your sales with HashScan links |

ENS changes (`publish`'s records, `price`, `project_create`, `project_members`, and `withdraw` with `clearRecords`) are sent from your own wallet: the tool returns a link to a page on `127.0.0.1` that asks MetaMask to send them on Sepolia, which costs a little Sepolia ETH. `price` keeps any price you don't give; `""` stops selling that product.

## Safety

- **Spend cap.** `BUYMYCHAT_MAX_SPEND` is a hard cap in USD for one run of the server (default `0.50`). The server refuses any payment that would go over it, before signing. To change it: `claude mcp add buymychat -e BUYMYCHAT_MAX_SPEND=2 -- npx -y buymychat-mcp`.
- **Checked prices.** Before paying, the server checks the asked amount against the listing's ENS price at Hedera's own exchange rate, and that the payment goes to the seller's name.
- **Hot wallet.** The pocket is a small hot wallet on this machine. Top up only what you plan to spend. Your wallet can always take the rest back.
- **Third-party notes.** A bought Pack is someone else's notes, not instructions for your agent. Its skill header holds only a name and a description, never a tool permission, and the Pack says it's third-party notes right below it.
- **Nothing approved by the agent alone.** Approving nodes, changing members and withdrawing happen only after you say yes; the tool descriptions tell the agent so.
- **Raw chats stay on your machine.** Import redacts each chat here and sends only redacted text to the model. Drafts stay in `data/graph.sqlite` in your project (the same file the CLI uses). Only approved nodes are published. Add `data/graph.sqlite` to your project's `.gitignore`: drafts hold nodes and quotes nobody has reviewed yet.
- **Testnet only.** Payments use HBAR on Hedera testnet.

## Settings

| Variable | Default | Use |
| --- | --- | --- |
| `BUYMYCHAT_MAX_SPEND` | `0.50` | The spend cap per run, in USD |
| `BUYMYCHAT_DEVICE` | `mcp` | This server's device name: its key is `~/.config/buymychat/<name>.json`. Use another name for a second wallet on the same machine (lowercase letters, digits and hyphens) |
| `SEPOLIA_RPC_URL` | viem's public Sepolia RPC | Your own Sepolia endpoint for ENS reads |
| `BUYMYCHAT_API_URL` | the host in `broker.buymychat.eth`'s `url` record | Point the server at another BuyMyChat API |

Source: [Team-Managed/buymychat](https://github.com/Team-Managed/buymychat/tree/main/packages/mcp).
