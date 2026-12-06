# buymychat

BuyMyChat from the terminal. Sellers turn their coding-agent chats into listings: the decisions, dead ends and fixes, each quoting the chat it came from. Buyers find those listings, preview them free, ask them questions and buy them, paid in HBAR over x402 on Hedera testnet. Names and prices live in ENS on Sepolia.

```sh
npx buymychat
```

With no command, it opens an interactive menu. Every step is also a subcommand for scripts and agents, and read commands take `--json`. It needs Node 22 or later.

## Get set up

```sh
npx buymychat connect                   # to buy; add --claim alice (or --name alice.buymychat.eth) to sell
```

`connect` opens a page on `127.0.0.1` where you use MetaMask to:

1. Claim a free `alice.buymychat.eth`. Its ETH address is set to your wallet and locked, and every sale you make pays it.
2. Connect this computer as a device. It gets its own key in `~/.config/buymychat/cli.json`, readable only by you.
3. Top up its pocket, a small Hedera account the device pays from.

## Buy

```sh
npx buymychat search "x402 hedera"
npx buymychat preview x402-hedera-blocky402.kunal.buymychat.eth
npx buymychat ask x402-hedera-blocky402.kunal.buymychat.eth "Why does a new pocket's first payment fail?"
npx buymychat ask "How do I pay x402 on Hedera?"            # the Broker asks across all listings
npx buymychat buy x402-hedera-blocky402.kunal.buymychat.eth pack
```

Every payment shows its exact HBAR price and asks first, unless you pass `--yes`. `BUYMYCHAT_MAX_SPEND` caps what one run may spend, in USD (default 0.50). Bought Packs and Chats are saved in `.buymychat/`. Something your wallet already bought downloads again for free on any of its devices: `buymychat download <listing> pack|chats`.

## Sell

Run these in the repo whose Claude Code chats you want to sell. Chats are redacted on your computer, and raw chats never leave it.

```sh
npx buymychat import --listing x402-payments --title "x402 payments on Hedera"
npx buymychat review x402-payments
npx buymychat publish x402-payments
```

`buymychat --help` lists every command.

## Older names

Before Dec 6 the command was `vault`, with `ingest`, `login`, `logout`, `refill`, `device` and `trajectory`. Those subcommand names still work here, as `buymychat ingest` and so on. The npm package has no `vault` command, because that name belongs to HashiCorp Vault on many machines. Inside the BuyMyChat repo, `pnpm vault …` still runs this CLI.
