# BMC-23: Buyer MCP package with a spend cap

- **Status:** In Progress
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** Face
- **Assignee:** Kunal
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-23-buyer-mcp-package-with-a-spend-cap`
- **Linear:** https://linear.app/buymychat/issue/BMC-23/buyer-mcp-package-with-a-spend-cap

> [!IMPORTANT]
> **Dec 6 (Kunal):** one onboarding for everyone, in every client: connect MetaMask, claim your own `<label>.buymychat.eth` ([BMC-59](BMC-59.md); returning users connect with the one they already have), connect this device, top up. In the MCP that's `connect`. **Dec 6, 02:00:** only `*.buymychat.eth` names, and every sale pays the seller name's address. Tools and products follow Agent context §9: `buy({ listing, product: "pack" | "chats" })` replaces `buy_pack`.

How other teams' agents, and anyone using Claude Code or another MCP client, buy from us. It has to install in one line, with no keys in it.

The MCP is a device ([BMC-54](BMC-54.md)). It has its own key and pays from its own pocket ([BMC-53](BMC-53.md)). Device keys stay on the buyer's machine. Other teams' agents that already have their own Hedera keys can still pay x402 directly, with no device and no name. They pay for every download.

The Broker and every listing are served by one hosted API ([BMC-48](BMC-48.md)). `ask` with no listing finds the Broker through the `url` record of `broker.buymychat.eth` (`https://<host>/api/broker`). `ask`, `buy` and `download` use each listing's own `url` record (`https://<host>/api/l/<name>/...`). Don't hard-code the host.

**Done when**

* `claude mcp add buymychat -- npx -y buymychat-mcp` (or the free npm name we pick) works on a clean machine.
* These tools exist (names in Agent context §9):
  * `connect({ name?, claimLabel? })`: onboarding. It needs one of the two. `name` must be an existing `*.buymychat.eth` name whose ETH address is this wallet (a returning user on a new device). Other ENS names are refused. `claimLabel` claims a new `<label>.buymychat.eth` for free first ([BMC-59](BMC-59.md): one MetaMask signature, no Sepolia ETH; the name's address is set to this wallet and locked, and the tool says so before claiming). With neither, it asks the user which they want. It never just fails. It returns the local link where the user connects this device and tops up its pocket with MetaMask. The server keeps requiring a name at `POST /api/devices`. [BMC-65](BMC-65.md) lists `connect` too: whichever ticket starts first builds it.
  * `search({ query, project? })`: listings from `/api/listings`. Each result shows its title, its seller, its project (only when it has one) and only the products that have a price.
  * `preview({ listing })`: the free preview. Node titles and edges, the prices on sale, and the free Chats datasheet when Chats is on sale.
  * `ask({ question, listing? })`: asks one listing, or the Broker when no listing is given.
  * `buy({ listing, product: "pack" | "chats" })`: pays and saves the product (see below).
  * `download({ listing, product })`: download again, free from any device of the same wallet ([BMC-76](BMC-76.md)). It gets the current version. Withdrawn content is gone ([BMC-80](BMC-80.md)).
  * `purchases()`: the wallet's purchases from `GET /api/sales?buyer=<wallet>` ([BMC-76](BMC-76.md)), including those made from other devices of the same wallet. Each Pack and Chats row can be downloaded again. Asks are never served again.
  * `run_panel({ spec })`, only if [BMC-31](BMC-31.md) ships.
* **A bought Pack** installs into the buyer's coding agent through [BMC-77](BMC-77.md)'s shared install function. The Pack says it's third-party reference notes, not instructions. Its skill header grants no tool permissions. Its folder name includes the seller, so two sellers' Packs with the same label don't collide. The tool result says where it was installed.
* **Bought Chats** are saved to disk. The tool returns the path and the datasheet, because a full chat is too big for an agent's context.
* Before paying, the MCP checks the price against ENS and that payTo is the seller name's address, and shows the exact price. A hard spend cap per session (`BUYMYCHAT_MAX_SPEND`, one run of the MCP) is enforced before any payment. When the pocket runs low, the tool says so and gives the top-up link (`topup` in [BMC-65](BMC-65.md)).
* The README shows the install line and a sample question.

<details>
<summary>Agent notes</summary>


**Read first:** Agent context §7.4 (paid routes, download again), §7.6 (spend cap), §7.15 (devices and pockets) and §9 (names).

**Where:** `packages/mcp`, using `@modelcontextprotocol/sdk` over stdio. It holds only `package.json` today. Whichever of this ticket and [BMC-65](BMC-65.md) starts first scaffolds the server, and comments on the other so it isn't done twice.

**Paid route contract** ([BMC-48](BMC-48.md), PR [BMC-48: paid /ask and /pack behind x402 on Hedera (Blocky402)](https://linear.app/buymychat/review/bmc-48-paid-ask-and-pack-behind-x402-on-hedera-blocky402-03952cd44d58)):

* `ask` → `POST /api/l/<name>/ask` with `{ question }`, at most 2,000 characters.
* `buy` with Pack → `GET /api/l/<name>/pack`. With Chats → `GET /api/l/<name>/chats` ([BMC-49](BMC-49.md)).
* Prices are in HBAR tinybars, converted from the ENS USD record at Hedera's hourly rate. Check `BUYMYCHAT_MAX_SPEND` against that amount before paying.
* ENS price keys: `ask_price` (read `price` as a fallback until [BMC-60](BMC-60.md) rewrites the live listing), `pack_price` and `chats_price`. A missing price means that product isn't for sale.
* The paid routes accept only the x402 v2 header `PAYMENT-SIGNATURE`. One payment buys one reply.
* 503 means nothing was sold: retry with the same payment. 409 means the payment is already used: pay again. 402 after a payment means settlement failed, and nothing was delivered. A withdrawn listing returns 404 ([BMC-80](BMC-80.md)), before any payment.

**Download again:** `download` signs `{ listing, product, ts }` with the device key, the way model calls are signed ([BMC-76](BMC-76.md)).

**Search:** `GET /api/listings?q=&project=` ([BMC-61](BMC-61.md)). With `project`, the server returns only listings whose seller is a member right now. A listing's project comes from our store, never from its own `eth.buymychat.project` record. Show what the API returns.

**Payment:** from the MCP device's pocket with `@buymychat/wallet/x402`, the same code the CLI uses (`packages/wallet/src/x402.ts` already pays on testnet). Track the total spent in the process, and refuse any payment that would take it over `BUYMYCHAT_MAX_SPEND`.

**Publish:** to npm under a free name. Check whether `buymychat-mcp` is taken. The install line looks like `claude mcp add buymychat -- npx -y buymychat-mcp`, with no keys in it. When it's published, put the line on the landing page's MCP card and in the "Use it from your agent" box on `/listings` ([BMC-22](BMC-22.md)).

**Safety note for buyers:** the pocket is a small hot wallet on this machine. Top up only what you plan to spend.

</details>

## Commit plan

1. `BMC-23: add MCP server skeleton (if BMC-65 hasn't)`
2. `BMC-23: add search and preview tools`
3. `BMC-23: add connect with the name step, and ask a listing or the Broker`
4. `BMC-23: add buy and download for Packs and Chats`
5. `BMC-23: add purchases with download again`
6. `BMC-23: enforce the spend cap, with tests`
7. `BMC-23: prepare the npm package and README`

## Comments

**Kunal**, 2026-12-05 08:08 UTC:

> Dec 5: every flow now has to work from every client (Agent context §7.16). This issue keeps the **buyer** tools: `search`, `preview`, `ask`, `buy_pack`, `balance`, `purchases`, with the spend cap. The **setup and seller** tools (`login`, `status`, `ingest`, `review_list` / `review_set`, `publish`, `my_listings`, `sales`) are in BMC-65 and go in the same MCP server.
>
> * `packages/mcp` is still empty. Whichever of the two starts first scaffolds the server (stdio, official MCP SDK). Comment on the other issue so it isn't done twice.
> * Search and purchase history use BMC-61's routes (`GET /api/listings?q=`, `GET /api/sales?payer=`).
> * Payment comes from the MCP device's own pocket (§7.15). `packages/wallet/src/x402.ts` already pays on testnet.

**Kunal**, 2026-12-05 08:37 UTC:

> Paid route contract from BMC-48 (PR #15, Agent context §7.4):
>
> * `ask` → `POST /api/l/<name>/ask` with `{ question }`, at most 2,000 characters.
> * `buy_pack` → `GET /api/l/<name>/pack`.
> * Prices are in HBAR tinybars, converted from the ENS USD record at Hedera's hourly rate. Check `BUYMYCHAT_MAX_SPEND` against that amount before paying.
> * 503 from a failed answer means the buyer isn't charged. 402 after a payment means settlement failed, and nothing was delivered.

**Kunal**, 2026-12-05 08:53 UTC:

> More from the PR #15 review: the paid routes accept only the x402 v2 header `PAYMENT-SIGNATURE`. **409** means the payment is already in use or spent. One payment buys one reply. After a 503 retry with the same payment; after a 409, pay again.

**Kunal**, 2026-12-05 18:08 UTC:

> Dec 5 names and products (Kunal approved; Agent context §7.4, §7.14, §9). Buyer tools: `connect`, `search`, `preview`, `ask`, `buy({ listing, product: "pack" | "chats" })` (replaces `buy_pack`), `download({ listing, product })` and `purchases`.
>
> * `buy` and `download` save Chats to disk and return the path and the datasheet, because full chats are too big for the context.
> * For a Pack, `buy` and `download` also save the file into the project, in the format the agent reads (§9, pluggable agents).
> * A purchase belongs to the wallet, so `download` is free from any device of the same wallet.

**Kunal**, 2026-12-05 20:03 UTC:

> Description updated Dec 6 (coordination session) to match Agent context §9 and the work plan: `connect` now carries the onboarding with a name (own Sepolia name or a free BMC-59 claim). The other changes: `buy_pack` is gone in favor of `buy({ listing, product })`, `preview` returns the Chats datasheet, and `purchases` and `download` use BMC-76's wallet-level purchases. A Pack installs safely (BMC-77), and search shows only priced products. Older comments are folded in; where they disagree, the description wins.

**Kunal**, 2026-12-05 20:13 UTC:

> Updated Dec 6, 02:00: names and payouts. In `connect({ name?, claimLabel? })`, `name` must now be an existing `*.buymychat.eth` name, and other ENS names are refused. A claim locks the name's address to the wallet. Before paying, the MCP checks that payTo is the seller name's address. The "paused listing" 503 is removed, because BMC-80 no longer pauses.

**Kunal**, 2026-12-05 20:33 UTC:

> Started Dec 6, 02:05 IST. Worktree: `~/.herdr/worktrees/Agentic-Markets/kunal-bmc-23-buyer-mcp-package-with-a-spend-cap`, branch `kunal/bmc-23-buyer-mcp-package-with-a-spend-cap`.
>
> Plan, following the commit plan:
>
> 1. Scaffold the stdio server in `packages/mcp` with `@modelcontextprotocol/sdk`. The MCP is the device `mcp` (its own key file and pocket).
> 2. `search` and `preview`. Prices per product come from each listing's ENS records, so only priced products show.
> 3. `connect({ name?, claimLabel? })` on top of the wallet's local MetaMask page (`login()`), plus a claim step for BMC-59, behind one function until BMC-59's helper lands. Then `ask`, for a listing or the Broker.
> 4. `buy` and `download` for Pack and Chats. A Pack installs as a Claude Code skill with no tool permissions, in a folder named after the seller, behind one function until BMC-77 lands. Chats go to disk, and the tool returns the path and the datasheet.
> 5. `purchases` from `GET /api/sales?buyer=` (BMC-76).
> 6. The spend cap (`BUYMYCHAT_MAX_SPEND`, in USD, per run), the ENS price check and the payTo check, with tests.
> 7. npm package `buymychat-mcp` (the name is free) and the README.
>
> I'm scaffolding the server here, so BMC-65 adds its tools to the same one.
