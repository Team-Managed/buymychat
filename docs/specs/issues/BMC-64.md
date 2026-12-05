# BMC-64: CLI: buy and manage from the terminal, and ship it as one installable command

- **Status:** Todo
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** Money
- **Created:** 2026-12-05
- **Branch:** `kunal/bmc-64-cli-buy-and-manage-from-the-terminal-and-ship`
- **Linear:** https://linear.app/buymychat/issue/BMC-64/cli-buy-and-manage-from-the-terminal-and-ship-it-as-one-installable

Kunal, Dec 5: someone who only uses the terminal can do everything: get set up, sell and buy (Agent context §7.16). The CLI on `main` today is `vault`: it connects (`vault login`), tops up a pocket (`vault refill`), imports (`vault ingest`), publishes and disconnects (`vault logout`). This ticket renames it to `buymychat` with the agreed command names, adds the buying and managing commands, and makes it installable by people outside the team.

## Done when

`buymychat --help` lists these, grouped as Setup, Sell and Buy (names from Agent context §9). No help text or output says "feature".

* **Setup:**
  * `connect [--claim <label>]`: one onboarding for buyers and sellers. Connect MetaMask, get a name, connect this device, top up. The name is always a `<label>.buymychat.eth` (Kunal, Dec 6, 02:00): `--claim <label>` claims a free one through [BMC-59](BMC-59.md)'s helper; without `--claim`, `connect` uses the buymychat name this wallet already has, as a returning user on a new device does (given with `--name` or `SELLER_ENS_NAME`, as today). Any other name is refused. Today this is `vault login`.
  * `status` (today `vault device`), `topup` (today `vault refill`) and `disconnect` (today `vault logout`).
* **Sell:**
  * `import --listing <label> --title "<title>"`. Today this is `vault ingest --feature-id <id> --feature-title <title>`. Internally the label still fills `featureId` until [BMC-79](BMC-79.md).
  * `review` ([BMC-57](BMC-57.md))
  * `publish <label> [--project <name>]`. Today this is `vault publish <featureId> --listing <name>`. It publishes `<label>.<your-name>`. `--project` is optional; when it's given, you must be a member of that project, or publish refuses. It also writes the ENS records ([BMC-60](BMC-60.md)).
  * `price <label>` ([BMC-60](BMC-60.md))
  * `chats export` and `chats approve` ([BMC-49](BMC-49.md) renames these from `trajectory export` and `trajectory approve`)
  * `project create <label> [--members alice.buymychat.eth,bob.buymychat.eth]`: creates the project under your name, with you as its first member.
  * `project members <project> [--add <name>] [--remove <name>]`: shows or edits the members.
  * `withdraw <label> [--chat <chatId>]`: takes a listing, or one chat of it, off sale ([BMC-80](BMC-80.md)). It asks to confirm first.
  * `listings`: my listings with status and prices (`GET /api/listings?seller=`, [BMC-61](BMC-61.md))
  * `sales [--listing <name>]`: what sold (`GET /api/sales?seller=`)
* **Buy:**
  * `search <text>`: titles, prices, synthetic flag (`GET /api/listings?q=`)
  * `preview <listing>`: free node titles
  * `ask <listing> "<question>"`: pays x402 from this device's pocket, prints the cited answer and the HashScan link
  * `ask "<question>"` with no listing asks the broker ([BMC-15](BMC-15.md))
  * `buy <listing> pack|chats`: pays, then saves the files. A Pack installs for the buyer's coding agent ([BMC-77](BMC-77.md)), and Chats are saved as JSONL
  * `download <listing> pack|chats`: gets a bought Pack or Chats again, free, from any device of the same wallet, at the seller's newest version ([BMC-76](BMC-76.md))
  * `balance`: pocket balance, budget left, recent spending
  * `purchases`: everything this wallet bought, from any of its devices, from [BMC-76](BMC-76.md)'s wallet-level list. The web, CLI and MCP show the same purchases.
* **Warn before publish replaces nodes.** Publish replaces the whole listing. Before publishing, the CLI reads the listing's published node ids from the free preview. If the server holds nodes the local draft lacks, it warns and asks to confirm. This is one shared helper in `@buymychat/vault/core`, also used by the web ([BMC-63](BMC-63.md)) and the MCP ([BMC-65](BMC-65.md)). Whichever client lands first writes it.
* Every paid command shows the exact price and asks to confirm, unless `--yes` is passed. `BUYMYCHAT_MAX_SPEND` is enforced before paying, the same as in the MCP (Agent context §7.6).
* `--json` on every read command, so agents and scripts can use it.
* `vault` keeps working as an alias of `buymychat`, so the docs and older flows don't break.
* **Install:** the package builds to plain JS with a `buymychat` bin, so `npx buymychat <command>` works on a clean machine with Node 22 or later. Kunal approved publishing to npm (Dec 5). Before running `npm publish`, check the name with `npm view buymychat`, and tell Kunal the name, version and npm account, since it needs his npm login. Until it's on npm, the README and the landing page show the repo command.

<details>
<summary>Agent notes</summary>


**Start after** [BMC-49](BMC-49.md)'s PR 1 (the rename pass) merges. It renames the API parameters and the database this ticket reads. `purchases` and `download` also need [BMC-76](BMC-76.md), `price`, the project commands and the records step of `publish` need [BMC-60](BMC-60.md), `connect --claim` needs [BMC-59](BMC-59.md)'s helper, and `withdraw` needs [BMC-80](BMC-80.md)'s route.

**Command renames:** this ticket owns every CLI command rename (`ingest`, `login`, `logout`, `refill`, `device` become `import`, `connect`, `disconnect`, `topup`, `status`), the `--listing` and `--title` flags, and the `buymychat` bin. The one exception is `chats export` and `chats approve`, which [BMC-49](BMC-49.md) renames.

**Reuse:**

* `packages/wallet/src/x402.ts` (x402 payment from a pocket, live on testnet in PR [BMC-53, BMC-54, BMC-55, BMC-56: pocket wallets, device login, ParticleCS name governance, Agent Accounts](https://linear.app/buymychat/review/bmc-53-bmc-54-bmc-55-bmc-56-pocket-wallets-device-login-particlecs-6ec719d5f324)) and `pocket.ts` for the balance
* `packages/vault/src/api.ts` for API calls
* [BMC-60](BMC-60.md)'s `projectRecordCalls` and `membersCalls`, and its local MetaMask signing page, for the project commands
* Don't add an HTTP client

**Paid routes** come from [BMC-48](BMC-48.md). Build against its contract (Agent context §7.4) and test with a stubbed server, as `packages/vault/tests/api.test.ts` does.

* `POST /api/l/<name>/ask` takes `{ question }` (at most 2,000 characters). The listing is in the path. It returns `{ listing, answer, citations, tokens: { input, output }, synthetic }`.
* `GET /api/l/<name>/pack` returns the Pack. [BMC-49](BMC-49.md) renames its fields and drops `parent`, so read the field names from its merged code. `GET /api/l/<name>/chats` returns the listing's Chats as JSONL plus the licence.
* The price is the ENS USD record converted to HBAR tinybars at Hedera's hourly rate, rounded up. Show that HBAR amount in the confirm prompt.
* The paid routes accept only the x402 v2 header `PAYMENT-SIGNATURE`, which `@x402/fetch` v2 sends. One payment buys one reply. A 409 means the payment is already used: pay again. After a 503 the same payment can be retried.
* Errors to show in plain words: 413, too long; 404, not published or not for sale; 503, try later (when the answer model fails, you weren't charged); 402 after paying, settlement failed and the body is withheld.
* Save `<listing>.pack.json` and `.md` only after a 200.

**Broker** ([BMC-15](BMC-15.md), Agent context §7.5): `ask "<question>"` calls `POST /api/broker/ask` with `{ question, maxAsks? }` (1 to 3). The response has `spent: [{ listing, amount, txId }]`, with `amount` in HBAR, and `synthetic`. Print what each Ask cost, with HashScan links, and keep the "\[Synthetic\]" prefix visible. The broker's 402 asks for x402's upfront flow (`extra.paymentFlow: "upfront"`); the wallet's `createPayment` handles it unchanged. Show both broker 503s in plain words: "No listing can answer this right now. You were not charged", and "...your payment was refunded in <txId>", with a HashScan link to the refund.

**Lists** ([BMC-61](BMC-61.md), Agent context §7.4): `listings` calls `GET /api/listings?seller=<ens>`; `sales` calls `GET /api/sales?seller=<ens>` or `?listing=<name>`; `purchases` calls [BMC-76](BMC-76.md)'s `GET /api/sales?buyer=<wallet>`, not today's `?payer=`, which lists only one pocket. `amount` is tinybars, so show it as HBAR. Each row has a `hashscan` link. Paging: newest first, 50 per page; pass `next` back as `?before=`.

**Unknown flags fail** (commit 40bdaaa). Keep that behavior for the new commands.

**No team/outside split:** Kunal dropped `TEAM_ACCOUNT_IDS` on Dec 5, so `purchases` and `sales` just list payments.

**Landing page:** once `npx buymychat` works, update the CLI card in `apps/web/app/page.tsx` (the "Use it from anywhere" section, from PR [Team-Managed/buymychat#14](https://github.com/Team-Managed/buymychat/pull/14)). It shows `git clone https://github.com/Team-Managed/buymychat` until then.

</details>

## Commit plan

 1. `BMC-64: rename the CLI to buymychat and its commands to the agreed names (vault stays an alias)`
 2. `BMC-64: import --listing and publish <label> --project, with no "feature" in help or output`
 3. `BMC-64: group the help output into Setup, Sell and Buy`
 4. `BMC-64: connect --claim through the shared claim helper`
 5. `BMC-64: warn before publish replaces nodes the local draft lacks`
 6. `BMC-64: project create and project members`
 7. `BMC-64: withdraw a listing or one chat`
 8. `BMC-64: search and preview`
 9. `BMC-64: ask and buy with confirmation and spend cap`
10. `BMC-64: download again, balance and purchases`
11. `BMC-64: listings and sales for sellers`
12. `BMC-64: --json on read commands`
13. `BMC-64: build to JS with a buymychat bin`

## Comments

**Kunal**, 2026-12-05 08:37 UTC:

> Paid route contract from BMC-48 (PR #15, Agent context §7.4):
>
> * `POST /api/l/<name>/ask` takes `{ question }` (at most 2,000 characters). The listing is in the path. It returns `{ listing, answer, citations, tokens: { input, output }, synthetic }`.
> * `GET /api/l/<name>/pack` returns `feature`, `nodes`, `edges`, `excerpts` (now with `sessionHash`), `markdown`, `parent` and `synthetic`.
> * The price is the ENS USD record converted to HBAR tinybars at Hedera's hourly rate, rounded up. Show that HBAR amount in the confirm prompt.
> * Errors to show in plain words:
>   * 413: too long
>   * 404: not published
>   * 503: try later; when the answer model fails, you weren't charged
>   * 402 after paying: settlement failed, and the body is withheld
>
> Save `<listing>.pack.json` and `.md` only after a 200.

**Kunal**, 2026-12-05 08:53 UTC:

> More from the PR #15 review: the paid routes accept only the x402 v2 header `PAYMENT-SIGNATURE`, which `@x402/fetch` v2 sends. **409** means the payment is already in use or spent. One payment buys one reply. After a 503 the same payment can be retried; after a 409, pay again. The same applies to the MCP (BMC-23) and the broker (BMC-15).

**Kunal**, 2026-12-05 09:45 UTC:

> Kunal approved publishing the CLI to npm (Dec 5). When the package builds and works with `npx` on a clean machine, the publish can go ahead. Check the package name on npm first (`npm view buymychat`), and tell Kunal the name, version and npm account before running `npm publish`, since it needs his npm login. Also add `buy-dataset` for training data (BMC-67).

**Kunal**, 2026-12-05 10:12 UTC:

> From BMC-15 (Agent context §7.5): `broker "<question>"` calls `POST /api/broker/ask` with `{ question, maxSlices? }` (1 to 3). The response has `spent: [{ listing, amount, txId }]`, with `amount` in HBAR, and `synthetic`. Print what the broker spent per slice with HashScan links, and keep the "[Synthetic]" prefix visible. The MCP's `ask` (BMC-23) gets the same response.

**Kunal**, 2026-12-05 10:23 UTC:

> From PR #17's review fixes (Agent context §7.5): the broker's 402 asks for x402's upfront flow (`extra.paymentFlow: "upfront"`). The wallet's `createPayment` handles it unchanged, so the CLI doesn't need anything special. Show both broker 503s in plain words: "No listing can sell an answer right now. You were not charged", and "...your payment was refunded in <txId>", with a HashScan link to the refund. The MCP's broker `ask` (BMC-23) shows the same messages.

**Kunal**, 2026-12-05 13:52 UTC:

> BMC-61's routes for the CLI (Agent context §7.4). The MCP (BMC-23, BMC-65) uses the same ones:
> * `search` → `GET /api/listings?q=<text>`. Titles only, at most 200 characters, best match first.
> * `listings` → `GET /api/listings?owner=<ens>`.
> * `sales` → `GET /api/sales?owner=<ens>` or `?listing=<name>`.
> * `purchases` → `GET /api/sales?payer=<this device's Hedera account>`.
> * `amount` is tinybars, so show it as HBAR. Each row has a `hashscan` link.
> * Paging: newest first, 50 per page. Pass `next` back as `?before=`.
>
> (Edited Dec 5: there's no `team` flag. Kunal dropped `TEAM_ACCOUNT_IDS`.)

**Kunal**, 2026-12-05 13:59 UTC:

> When the installable CLI ships, update the landing page's CLI card in `apps/web/app/page.tsx` (the "Use it from anywhere" section, from PR #14). It shows `git clone https://github.com/Team-Managed/buymychat` until `npx buymychat` works.

**Kunal**, 2026-12-05 18:08 UTC:

> Dec 5 names (Kunal approved; Agent context §9). The command is **`buymychat`**, not `vault`. Commands:
>
> * **Seller:** `connect`, `disconnect`, `status`, `topup`, `import`, `review`, `publish`, `chats export`, `chats approve`, `listings`, `sales`
> * **Buyer:** `search`, `preview`, `ask`, `buy <listing> pack|chats`, `download <listing> pack|chats`, `purchases`
>
> These replace `login`, `logout`, `device`, `refill`, `ingest` and `trajectory`. `download` gets a Pack or Chats again for free, from any device of the same wallet, at the newest version (§7.4, server side in BMC-49). The package stays `@buymychat/vault`.

**Kunal**, 2026-12-05 18:47 UTC:

> Dec 6, projects and members (Kunal approved; Agent context §6). Add two commands under Sell:
>
> * `buymychat project create <label> [--members a.eth,b.eth]`: creates the project under your name, with you as its first member.
> * `buymychat project members <project> [--add <name>] [--remove <name>]`: shows or edits the members.
>
> Both use BMC-60's `projectRecordCalls` and `membersCalls`, and the local MetaMask signing page. `publish --project` refuses a project that doesn't list you.

**Kunal**, 2026-12-05 19:28 UTC:

> Dec 6, listing model (Kunal approved; Agent context §9):
>
> * `buymychat import --listing <label> --title "<title>"` replaces `vault ingest --feature-id <id> --feature-title <title>`.
> * `buymychat publish <label> [--project <name>]` replaces `vault publish <featureId> --listing <name>`. It publishes `<label>.<your-name>`.
> * `--project` is optional. When it's given, you must be a member of that project.
> * No "feature" in help text or output. Internally the label still fills `featureId` until BMC-79.

**Kunal**, 2026-12-05 20:05 UTC:

> Description updated Dec 6 (coordination session) to match Agent context §9 and the work plan: added `import --listing/--title`, `publish <label> [--project]`, `project create` / `project members`, `withdraw`, `connect --claim`, the shared publish warning, wallet-level `purchases`, and the broker's `maxAsks`. This ticket owns every CLI command rename except `chats export` / `chats approve`, and starts after BMC-49's PR 1. Older comments are folded in; where they disagree, the description wins.

**Kunal**, 2026-12-05 20:14 UTC:

> Updated Dec 6, 02:00: names and payouts. `connect` now either claims a free name (`--claim <label>`) or uses the `<label>.buymychat.eth` name this wallet already has (returning user on a new device). Own ENS names from elsewhere are refused. The `project create --members` example now uses buymychat names.
