# BMC-43: Wallet panel and buying from the browser: the browser is a device

- **Status:** Done (completed 2026-12-05)
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** UI, Face
- **Assignee:** Kunal
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-43-wallet-panel-and-buying-from-the-browser-the`
- **Linear:** https://linear.app/buymychat/issue/BMC-43/wallet-panel-and-buying-from-the-browser-the-browser-is-a-device

> [!IMPORTANT]
> **Dec 6 (Kunal): the wallet panel is the onboarding** for buyers and sellers, the same steps as every client: connect MetaMask, claim your `<label>.buymychat.eth` (or connect with the one you already have), connect this browser, top up. A buyer without a name is walked through claiming a free one, never shown an error. **Dec 6, 02:00:** only `*.buymychat.eth` names. The name's ETH address is set to this wallet at onboarding and locked, and every sale is paid to it. UI words follow Agent context §9: Connect, Disconnect, Top up, pocket, purchases.

> [!IMPORTANT]
> **Dec 5, second update (Kunal with Tyra): no** `/buy` **or** `/wallet` **page.** The web app has three pages: landing, listings and sell (Agent context §7.12). Wallet setup is a **panel**. It opens when someone clicks Ask, Buy Pack, Buy Chats or the Broker box without a ready wallet, and from `/sell`. A small header button shows this browser's balance and opens it. The `/buy` page on Tyra's branch becomes that panel, and its "Connected devices" list goes (see Agent notes).

> [!IMPORTANT]
> **Rewritten Dec 5** for Kunal's rule that every flow works from every client (Agent context §7.16). The browser is a device like the CLI and the MCP (§7.15). It has its own key, its own pocket and one signed connection. That lets a person buy, and sign model calls and publishes, without a MetaMask popup every time. Only the signed `AuthorizeDevice` connects a device. A top-up transaction doesn't.

This lets a person, not just an agent, use BuyMyChat from the website: connect the browser once, top up its pocket, ask a question or buy a Pack or Chats, and see the payment land on HashScan. Judges who don't install the CLI or the MCP use this.

**Done when**

**Onboarding in the wallet panel.** Each step is skipped once it's done.

1. **Connect MetaMask.**
2. **Your ENS name.** Claim your `<label>.buymychat.eth` for free ([BMC-59](BMC-59.md)). Claiming is one MetaMask signature: our server registers the name and pays the gas, so no Sepolia ETH is needed. A returning user on a new device connects with the buymychat name they already have instead (its ETH address must be this wallet). Other ENS names, such as `alice.eth`, aren't accepted. A buyer who has no name lands on this step, never on an error.
   * Say plainly before the claim: the name's address is set to this wallet now and can't be changed later. Every sale of your listings is paid to this name, so to this wallet. A lost wallet means a lost name.
3. **Connect this browser** (`@buymychat/wallet/browser`, from [BMC-58](BMC-58.md)):
   * On first use, the browser makes a device key and keeps it in IndexedDB. It never leaves the browser.
   * The wallet signs `AuthorizeDevice { owner, device, expiresAt }` in MetaMask (`owner` is the wallet; the field name stays).
   * The page sends `{ owner, device, expiresAt, signature, name }` to `POST /api/devices`. The server keeps requiring the name.
   * It handles 403 (the name's ETH address isn't this wallet: go back to step 2), 409 (the device belongs to another wallet) and 410 (the device was disconnected, so make a new key). See §7.15, step 2.
   * After that, the browser signs `ModelCall` and `Publish` and pays x402 itself.
4. **Top up** this browser's pocket: switch MetaMask to Hedera testnet (`wallet_addEthereumChain` with `0x128`) and send HBAR to the device address. Hedera creates the account on that first transfer. Use exactly `eth_gasPrice` with no tip, and `eth_estimateGas` as the gas limit (§7.15 gotcha). Link the Hedera faucet for testnet HBAR.

**The wallet panel** (a panel, not a page)**:**

* A header button shows this browser's pocket balance and opens the panel.
* Set or revoke this browser's spending budget with `hbarApprove`.
* Show **this browser's** device and pocket only: its balance, and its spending from the mirror node and `GET /api/sales?payer=<this pocket>`. Listing every device (CLI, MCP, other browsers) is out of scope, decided Dec 5 by Kunal with Tyra. There's no API to read devices.
* **Purchases:** the wallet's purchases from `GET /api/sales?buyer=<wallet>` ([BMC-76](BMC-76.md)), so Packs and Chats bought from the CLI or the MCP with the same wallet show here too. Each Pack and Chats row has **Download again**. It's free from any device of the same wallet and gives the current version. Withdrawn content is gone ([BMC-80](BMC-80.md)). Asks are not served again.
* **Disconnect** this browser: revoke its budget, sweep the pocket back with the recovery allowance, and send `RevokeDevice`.
* The panel shows the name and says "Sales are paid to this name: <wallet address>".
* UI words: Connect, Disconnect, Top up, pocket, purchases, "Your ENS name" (the buymychat name). Never "approve this browser", fund, refill or "Add HBAR".

**Buying** on listing pages ([BMC-39](BMC-39.md)), and in the Broker box on `/listings` ([BMC-22](BMC-22.md)), which uses the same payment code:

* Ask, Buy Pack and Buy Chats buttons. Each one shows only when its product has a price on ENS. A missing price means that product isn't for sale.
* A click without a ready wallet opens the panel at the first missing step, then returns to the purchase.
* **Ask:** a text box. It shows the exact price, waits for a click, pays x402 from the browser's pocket through Blocky402, then shows the cited answer.
* **Buy Pack:** pays, then downloads the Pack as JSON and Markdown. The Markdown has [BMC-77](BMC-77.md)'s skill header, and the panel says where to put it.
* **Buy Chats:** pays, then downloads the JSONL file and the licence ([BMC-67](BMC-67.md)). The free datasheet shows before the buyer pays.
* Nothing is paid without a click, and `BUYMYCHAT_MAX_SPEND` applies as in the CLI and MCP.
* A HashScan link for each purchase.

<details>
<summary>Agent notes</summary>


**Which wallet:** MetaMask (decided Dec 5). It covers ENS and ParticleCS on Sepolia, and tops up pockets on Hedera's EVM (chain ID 296, relay `https://testnet.hashio.io/api`). HashPack is skipped for the hackathon because no prize scores it.

**Why the browser pays from a pocket, not MetaMask:** x402 on Hedera through Blocky402 needs a Hedera `cryptoTransfer` signed by the payer, and MetaMask can only sign EVM transactions. The pocket key signs it, which works today in `packages/wallet/src/x402.ts` (PR [BMC-53, BMC-54, BMC-55, BMC-56: pocket wallets, device login, ParticleCS name governance, Agent Accounts](https://linear.app/buymychat/review/bmc-53-bmc-54-bmc-55-bmc-56-pocket-wallets-device-login-particlecs-6ec719d5f324)).

**Reuse:**

* PR [BMC-53, BMC-54, BMC-55, BMC-56: pocket wallets, device login, ParticleCS name governance, Agent Accounts](https://linear.app/buymychat/review/bmc-53-bmc-54-bmc-55-bmc-56-pocket-wallets-device-login-particlecs-6ec719d5f324)'s `packages/wallet`: `pocket.ts`, `owner-calls.ts` (`budgetCall`, `sweepCall`) and `login-page.ts`, which has the top-up and connect page that already works (it's the local page of `vault login` on main today; [BMC-64](BMC-64.md) renames the command `buymychat connect`).
* That page's steps become this panel.
* `hbarApprove` goes to the account service system contract `0x…016a`. MetaMask refuses data sent to the user's own address, so don't use the per-account facade.
* Only `*.buymychat.eth` names are accepted. The claim locks the name's ETH address to the wallet: our registrar sets it, and the user gets text-record roles but not the address role.
* The name claim is [BMC-59](BMC-59.md)'s `POST /api/names`. Resolve the name's ETH address the same way the API does (viem `getEnsAddress` through the Universal Resolver on Sepolia, `packages/agents/src/auth.ts`).

**Checking this browser's connection:** there's no read API for devices, so re-send the saved, signed `AuthorizeDevice` to `POST /api/devices`. That's safe:

* For the same wallet it's idempotent: a 200, and nothing changes unless the new expiry is later.
* 410 means the device was disconnected, so make a new key.
* 409 means another wallet holds it.

Tyra's branch already has this (`confirmBrowserDeviceRegistration`).

**Tyra's branch** (`tyra/bmc-22-bmc-39-bmc-43-bmc-63-web-pages`):

* The `/buy` page and its `listWalletDevices` server action (`handleListDevices`) list every device. Drop the list and the server action, and keep only this browser's device and pocket. The `/buy` route goes, or redirects to `/listings`. The links from `/sell` to `/buy` open the panel instead.
* The branch keeps the browser's approval local, without `/api/devices`, and signs publish with MetaMask. Change both: connect through `POST /api/devices`, and sign `Publish` and `ModelCall` with the device key.
* Buying fails with "Approve this browser with an ENS name on the listing before buying." Replace it with the name step above.

**Device key race** (from the PR [BMC-58: run vault parse, redact, sign and pay from the browser](https://linear.app/buymychat/review/bmc-58-run-vault-parse-redact-sign-and-pay-from-the-browser-d9735d51f467) review): `loadOrCreateBrowserDevice()` in `packages/wallet/src/device-browser.ts` reads, then creates, in two separate IndexedDB transactions. If two tabs open the app for the first time at the same moment, each makes its own key and the last write wins. Do the get and the put inside one `readwrite` transaction. The manual test page is `/kit/browser-check`, local only (`BUYMYCHAT_LOCAL=1`).

**Paid route contract** ([BMC-48](BMC-48.md), PR [BMC-48: paid /ask and /pack behind x402 on Hedera (Blocky402)](https://linear.app/buymychat/review/bmc-48-paid-ask-and-pack-behind-x402-on-hedera-blocky402-03952cd44d58), Agent context §7.4):

* `POST /api/l/<name>/ask` takes `{ question }` (at most 2,000 characters). The listing is in the path. Pack is `GET /api/l/<name>/pack`, and Chats is `GET /api/l/<name>/chats`.
* The paid routes accept only the x402 v2 header `PAYMENT-SIGNATURE`. CORS exposes `PAYMENT-REQUIRED` and `PAYMENT-RESPONSE`, so the browser can read the price and the settlement result.
* The price in the confirm dialog is the HBAR amount from the 402 response: the ENS USD price converted at Hedera's hourly rate, rounded up.
* ENS price keys: `ask_price` (read `price` as a fallback until [BMC-60](BMC-60.md) rewrites the live listing), `pack_price` and `chats_price`.
* Show errors in plain words:
  * 413: too long
  * 404: not published, or withdrawn ([BMC-80](BMC-80.md))
  * 503: try again later; a failed answer isn't charged, and the same payment can be retried.
  * 402 after paying: settlement failed, nothing delivered
  * 409: this payment was already used. Make a new payment and say so plainly.
* Download again sends a device signature over `{ listing, product, ts }` instead of a payment ([BMC-76](BMC-76.md)).
* Packs carry a `synthetic` flag and a per-excerpt hash (`sessionHash` on main today; [BMC-49](BMC-49.md) renames it). Show the synthetic badge in the download screen.

**Gotchas** (alias addresses, gas, mirror delay) are in [BMC-53](BMC-53.md)'s comments.

**Security:**

* We never hold user funds or keys on the server. The browser signs, and the server only relays.
* A browser key in IndexedDB is as safe as the page, so keep the pocket small and say so on the page.

**No revenue in the UI:** we don't track team accounts in code (Kunal dropped `TEAM_ACCOUNT_IDS` on Dec 5), so there's no team/outside split. Revenue wording lives only in the README, the demo video and the submission.

**Components:** `Price`, `TxLink`, `CopyCommand`, `StatTile` from the UI kit.

</details>

## Commit plan

1. `BMC-43: browser device key in IndexedDB, connected through POST /api/devices`
2. `BMC-43: wallet panel onboarding: connect MetaMask, claim your buymychat name, connect this browser, top up`
3. `BMC-43: header balance button and the spending budget`
4. `BMC-43: show this browser's pocket, and the wallet's purchases with download again`
5. `BMC-43: disconnect this browser: revoke, sweep, RevokeDevice`
6. `BMC-43: payment confirmation dialog with the exact price`
7. `BMC-43: ask from the browser`
8. `BMC-43: buy and download a Pack or Chats; HashScan links`

## Comments

**Kunal**, 2026-12-05 06:51 UTC:

> Contract note from PR #12 (Agent context §7.15, "Gotcha: funding from MetaMask").
>
> Funding a pocket from MetaMask failed with "RPC endpoint returned HTTP client error". The Hashio relay answers HTTP 400 to any precheck failure, and MetaMask hides the reason. MetaMask's default fee (about 2× Hedera's fixed gas price) plus its padded gas limit pushed the up-front fee reserve above a 4.5 HBAR balance.
>
> When this page sends HBAR or approves an allowance from MetaMask:
>
> * set the gas price to exactly `eth_gasPrice`, with no priority tip
> * set the gas limit to the relay's `eth_estimateGas`
>
> The `vault login` page in `packages/wallet/src/login-page.ts` already does this. Reuse it when the login page moves into `apps/web`.

**Kunal**, 2026-12-05 07:03 UTC:

> Contract change from the PR #12 review fixes (Agent context §7.15, step 2).
>
> * `POST /api/devices` now takes `{ owner, device, expiresAt, signature, name }`. `name` must be a normalized ENS name whose ETH address is the approving owner, or it's 403.
> * A device keeps its first owner. An approval for the same device address from a different owner gets 409.
> * A removed device gets 410, not 403. Treat 410 as "this key is dead, make a new one".
>
> When the dashboard registers a device, send `name` and handle 409 and 410.

**Kunal**, 2026-12-05 08:37 UTC:

> Paid route contract from BMC-48 (PR #15, Agent context §7.4), for the browser's Ask and Buy pack:
>
> * `POST /api/l/<name>/ask` takes `{ question }` (at most 2,000 characters). The listing is in the path.
> * The price shown in the confirm dialog should be the HBAR amount from the 402 response. It's the ENS USD price converted at Hedera's hourly rate, rounded up.
> * Show errors in plain words:
>   * 413: too long
>   * 404: not published
>   * 503: try again later; a failed answer isn't charged
>   * 402 after paying: settlement failed, nothing delivered
> * Packs now carry `sessionHash` on each excerpt, plus a `synthetic` flag. Show the synthetic badge in the download screen.

**Kunal**, 2026-12-05 08:53 UTC:

> More from the PR #15 review (Agent context §7.4):
>
> * The paid routes accept only the x402 v2 header `PAYMENT-SIGNATURE`. CORS exposes `PAYMENT-REQUIRED` and `PAYMENT-RESPONSE`, so the browser can read the price and the settlement result. The v1 `X-PAYMENT` names are gone.
> * **409** means the payment is already in use or already spent. One payment buys one reply. After a 503 (nothing sold), the same payment can be retried. After a 409, make a new payment and say so plainly.

**Tyra**, 2026-12-05 11:21 UTC:

> **What was implemented:**
> - Added inline buyer wallet setup, browser pocket funding, Ask/Pack payment handling, receipts, and the listing purchase flow; `pnpm --filter @buymychat/web typecheck` passed.
>
> **Additional / changed from the issue:**
> - Browser approval stays local per request, without `/api/devices`; publish signing still uses MetaMask, and the header balance control and device revocation flow remain incomplete.
>
> **PR & adapted commit plan (In Progress; no PR opened):**
> - PR: none. Local branch: `tyra/bmc-22-bmc-39-bmc-43-bmc-63-web-pages`; base commit: `a6af340`; not pushed.
> - Commits: `d766aa4` (browser pocket state), `7dce3a1` (request signing), `840997d` (wallet setup panel), `21570e6` (browser purchases), `92b2c50` (remove buy page), `0f5ce85` (site navigation).

**Kunal**, 2026-12-05 13:52 UTC:

> For purchase history on `/wallet` (BMC-61, Agent context §7.4): `GET /api/sales?payer=<the device's Hedera account>` returns that device's buys, newest first, paged with `?before=`. List all the user's devices and call it once per pocket account. `amount` is tinybars, and each row has a `hashscan` link.

**Kunal**, 2026-12-05 15:33 UTC:

> Dec 5, Kunal and Tyra: **no device read API for the hackathon.**
>
> * **The wallet page shows only this browser's device and pocket**, not a list of every device. Its purchases come from `GET /api/sales?payer=`.
> * **To check this browser's approval,** re-send the saved, signed approval to `POST /api/devices`, as the branch already does. It's idempotent for the same owner (200), returns 410 when the device was removed (make a new key) and 409 when another owner holds it.
> * **If a device list is wanted after the hackathon,** add a small read-only `GET /api/devices?owner=<address>` returning device, approved, expires and revoked dates.
>
> I've updated the description and commit plan to match.

**Kunal**, 2026-12-05 16:51 UTC:

> From the PR #18 (BMC-58) review, for when the wallet page uses the browser device key: `loadOrCreateBrowserDevice()` in `packages/wallet/src/device-browser.ts` reads, then creates, in two separate IndexedDB transactions. If two tabs open the app for the first time at the same moment, each makes its own key and the last write wins. The other tab keeps using a key that is no longer stored, and its approval is lost on reload. The fix is to do the get and the put inside one `readwrite` transaction. It was skipped in #18 because only the local test page calls it today.
>
> Also from #18: the manual test page now lives at `/kit/browser-check`, local only (`BUYMYCHAT_LOCAL=1`), instead of `/studio/browser-check`.

**Kunal**, 2026-12-05 18:08 UTC:

> Dec 5 names and purchases (Kunal approved; Agent context §7.4, §9).
>
> * UI words: **Connect** (approve this browser), **Disconnect** (remove it), **Top up** (not "Add HBAR" or fund), **pocket**, **purchases**.
> * **A purchase belongs to the wallet.** The panel's purchases list shows Packs and Chats with a "Download again" action. It's free from any device of the same wallet and always gets the seller's newest version. The server side is BMC-49.
> * Buttons show only for products that have a price.

**Kunal**, 2026-12-05 18:29 UTC:

> Correction to my earlier comment: the server side of "Download again" is now its own ticket, **BMC-76**, not BMC-49. The client part (a purchases list with "Download again" in the wallet panel) stays here.

**Kunal**, 2026-12-05 20:05 UTC:

> Description updated Dec 6 (coordination session) to match Agent context §9 and the work plan: the wallet panel is now the onboarding (connect MetaMask, your ENS name or a free BMC-59 claim, connect this browser, top up), so a buyer with no name is walked through a claim, not shown an error. Also: Connect / Disconnect / Top up copy, purchases from BMC-76 with Download again, Buy Chats, and buttons only for priced products. Older comments are folded in; where they disagree, the description wins.

**Kunal**, 2026-12-05 20:13 UTC:

> Updated Dec 6, 02:00: names and payouts. The name step now offers only a claim of `<label>.buymychat.eth`, or connecting with the buymychat name you already have; own ENS names such as `alice.eth` are gone. The panel says that sales are paid to this name's address (this wallet), which is locked and can't be changed later. The "paused listing" 503 is removed, because BMC-80 no longer pauses.

**Kunal**, 2026-12-05 20:30 UTC:

> Taking over from Tyra (Kunal's decision, Dec 6). Worktree: `~/.herdr/worktrees/Agentic-Markets/kunal-bmc-43-wallet-panel-and-buying-from-the-browser-the`, branch `kunal/bmc-43-wallet-panel-and-buying-from-the-browser-the`.
>
> Plan, in two PRs:
>
> 1. **Integration PR** "BMC-43: Tyra's web pages (BMC-22, BMC-39, BMC-43, BMC-63) rebuilt on main". Merge `origin/tyra/bmc-22-bmc-39-bmc-43-bmc-63-web-pages` with `--no-ff` so her 29 commits keep her authorship, and resolve the conflicts in favour of main (kit/browser-check, docs, packages). Then small commits: remove the royalty and fork copy (BMC-42's list), remove or redirect `/listing`, `/market` and `/buy` to `/listings`, stop writing `eth.buymychat.feature`, drop `payoutAccount`, and switch the copy to the §9 names (BMC-63's list). Aim: merged by 06:00.
> 2. **BMC-43 PR** on the same branch after that: the wallet panel as everyone's onboarding (claim a buymychat name through BMC-59, connect this browser through `POST /api/devices`, top up), then buying. Purchases with Download again once BMC-76 lands.

**Kunal**, 2026-12-05 20:39 UTC:

> Step 1 PR is open: https://github.com/Team-Managed/buymychat/pull/29 "BMC-43: Tyra's web pages (BMC-22, BMC-39, BMC-43, BMC-63) rebuilt on main".
>
> - Tyra's branch merged with `--no-ff` (her 29 commits keep her authorship). Conflicts resolved in favour of main, except where her pages needed her change.
> - Royalty and fork copy removed (BMC-42's list).
> - The catalog is at `/listings`; `/listing`, `/market` and `/buy` are gone.
> - Publish no longer writes `eth.buymychat.feature`, and `payoutAccount` is gone ("Paid to <your ENS name>").
> - Copy uses the §9 names (BMC-63's list). The dashboard shows no earnings.
> - Typecheck and web build pass; vault 71/71, wallet 17/17, agents 62/62 tests pass.
>
> Known gaps for step 2 and the other sessions are listed in the PR. The main one: until BMC-60 pays sales to the seller name's address, a listing published from the web has no payout record. Back to In Progress for step 2 once #29 merges.
