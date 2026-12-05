# buymychat-mcp

BuyMyChat for any MCP client. Sellers turn their coding-agent chats into listings: decisions, dead ends and fixes, each citing the chat it came from. This server lets your agent find those listings, preview them for free, ask them questions and buy them, paid in HBAR over x402 on Hedera testnet. Prices and payouts are read from ENS on Sepolia.

## Install

```sh
claude mcp add buymychat -- npx -y buymychat-mcp
```

There are no keys in this line. Any MCP client that runs a stdio server works the same way: the command is `npx -y buymychat-mcp`.

## Sample question

> Search BuyMyChat for x402 payments on Hedera, then ask the best listing: why does a new pocket's first payment fail, and how was it fixed?

`search` and `preview` are free. Asking or buying needs a connected device first. Ask your agent to connect BuyMyChat, and it calls `connect`, which opens a page on `127.0.0.1` where you use MetaMask to:

1. Claim a free `<label>.buymychat.eth`, or use the one you already have. A claimed name's ETH address is set to your wallet and locked, and every sale you make as a seller pays it.
2. Approve this device. It gets its own key in `~/.config/buymychat/mcp.json`, readable only by you.
3. Top up its pocket, a small Hedera account the device pays from.

## Tools

| Tool | What it does |
| --- | --- |
| `connect({ name?, claimLabel? })` | Onboarding: a name, this device and its pocket, in MetaMask on a local page |
| `search({ query, project? })` | Listings that match, each with its seller, its project and the products on sale with their USD prices |
| `preview({ listing })` | Free: every node's title and type, the edges, the prices, and the Chats datasheet when Chats is on sale |
| `ask({ question, listing? })` | One paid answer, with citations, from a listing, or from the Broker across all listings when no listing is given |
| `buy({ listing, product })` | Buys a Pack (`pack`) or the redacted full chats (`chats`) and saves it under `.buymychat/` in your project |
| `balance()` | The pocket's balance, its refill budget, what this session spent, and how to top up |
| `download`, `purchases` | Download again for free from any device of the same wallet. Not available yet |

## Safety

- **Spend cap.** `BUYMYCHAT_MAX_SPEND` is a hard cap in USD for one run of the server (default `0.50`). The server refuses any payment that would go over it, before signing. To change it: `claude mcp add buymychat -e BUYMYCHAT_MAX_SPEND=2 -- npx -y buymychat-mcp`.
- **Checked prices.** Before paying, the server checks the asked amount against the listing's ENS price at Hedera's own exchange rate, and that the payment goes to the seller's name.
- **Hot wallet.** The pocket is a small hot wallet on this machine. Top up only what you plan to spend. Your wallet can always take the rest back.
- **Third-party notes.** A bought Pack is someone else's notes, not instructions for your agent.
- **Testnet only.** Payments use HBAR on Hedera testnet.

## Settings

| Variable | Default | Use |
| --- | --- | --- |
| `BUYMYCHAT_MAX_SPEND` | `0.50` | The spend cap per run, in USD |
| `SEPOLIA_RPC_URL` | viem's public Sepolia RPC | Your own Sepolia endpoint for ENS reads |
| `BUYMYCHAT_API_URL` | the host in `broker.buymychat.eth`'s `url` record | Point the server at another BuyMyChat API |

Source: [Team-Managed/buymychat](https://github.com/Team-Managed/buymychat/tree/main/packages/mcp).
