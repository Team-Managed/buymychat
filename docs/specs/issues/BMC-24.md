# BMC-24: Publish the first listing and recruit other teams

- **Status:** In Progress
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** Face
- **Assignee:** Kunal
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-24-publish-the-first-listing-and-recruit-other`
- **Linear:** https://linear.app/buymychat/issue/BMC-24/publish-the-first-listing-and-recruit-other-teams

Each of our features becomes its own listing in the project `buymychat.kunal.buymychat.eth`, built only from the chats behind it. Then we get other teams to buy.

The Hedera prize only counts revenue from people outside the team. Without outside buyers, we can't win it.

**Where it stands (Dec 6)**

* The first listing is live: `x402-hedera-blocky402.kunal.buymychat.eth`, "x402 on Hedera with Blocky402: what broke and how we fixed it". It has 231 nodes from 3 of our chats, an Ask at $0.01 and a Pack at $0.25. Today it pays `0.0.11712677` through its `eth.buymychat.hedera_account` record. Once the payout switch deploys, sales pay the address of its seller's name, `kunal.buymychat.eth` (F2). Kunal reviewed it by hand on Dec 5. It sells from the hosted API ([BMC-47](BMC-47.md), [BMC-48](BMC-48.md)), so it stays buyable when the laptop is off.
* The only payments so far are our own two test buys from `0.0.11712777`, the [BMC-11](BMC-11.md) test buyer. They prove the route. They are not outside revenue.
* The search bug that made paid answers miss nodes ([BMC-71](BMC-71.md)) is fixed.

**Done when**

* Each of our features is its own listing in `buymychat.kunal.buymychat.eth`, built only from this project's chats. Don't publish the whole project as one listing. A small piece built in one chat can be a single listing.
* The post is out in the hackathon channels by 10:00 IST Sunday. Send it as soon as buying works from the MCP ([BMC-23](BMC-23.md)) or the web (the broker box on `/listings`, [BMC-22](BMC-22.md)).
* At least three payments from other teams' accounts show in the ledger, with HashScan links commented here.

Never pay, fund, airdrop to or reimburse anyone for buying from us. Payments we arranged ourselves don't count, and they would look like wash trading. Revenue is shown only in the README, the video and the submission, and our own test buys are labeled as ours there (E3).

<details>
<summary>Agent notes</summary>


**Read first:** Agent context, section 4 (rule 7), section 5 (Hedera outside revenue) and section 9 (names).

**Before publishing more listings**

1. **Worktree chats.** Most of our chats sit in the Claude Code folders of the repo's git worktrees (`~/.herdr/worktrees/Agentic-Markets/*`). `buymychat import` finds them only once [BMC-78](BMC-78.md) part 1 lands (E5). Until then, the Dec 5 workaround works: one import per chat, with `--repo` set to that chat's original worktree path, recreated as a folder of links to this checkout's `package.json`, `.env` and `data/`, then removed. Only this project's chats, never another repo's.
2. **Project members.** Publishing into a project checks that the seller is a member, owners included. Our project needs `eth.buymychat.members = kunal.buymychat.eth,tyra.buymychat.eth` first. That's an on-chain write in [BMC-60](BMC-60.md), and each transaction needs Kunal's OK.
3. **Price keys.** New listings write `ask_price` and `pack_price`, plus `chats_price` if Chats is for sale, and never `eth.buymychat.feature`. [BMC-60](BMC-60.md) moves the live listing from `price` to `ask_price`: write `ask_price` first, the code reads `price` as a fallback, and `price` is removed after the deploy.
4. **Payouts (F2).** Every sale pays the address its seller's name resolves to. Keep writing `hedera_account` on new listings only until the code that pays the name's address (with `hedera_account` as a fallback) is deployed and one sale has been checked. After that, don't write it.
5. **Chat ids (E4).** Once [BMC-49](BMC-49.md)'s rename PR merges, re-import and republish the live listing once, so its chats get the new ids.

**Flow for each listing**

1. `buymychat import --listing <label> --title <title>` with the chats behind that feature.
2. `buymychat review`: a human approves every node, the same way as [BMC-26](BMC-26.md).
3. `buymychat publish <label> --project buymychat.kunal.buymychat.eth`.
4. The listing's ENS records (`description`, `url`, `ask_price`, `pack_price`, `tags`, `synthetic` false, `project`; `hedera_account` only until the payout switch, see above) through [BMC-60](BMC-60.md)'s MetaMask flow or the admin script (`ENS_OWNER_PRIVATE_KEY`), each transaction with Kunal's OK. Then add the listing to `kunal.buymychat.eth`'s `eth.buymychat.listings`. The project name already exists in ENS ([BMC-16](BMC-16.md)).

Until [BMC-64](BMC-64.md) lands, the CLI is still called `vault`: `vault ingest --feature-id <label> --feature-title <title>` and `vault publish <label> --listing <name> --project <project>`.

**Point outside buyers at the broker.** The broker finds the right listing and buys the Ask for them. In the MCP, that's `ask` with no listing named. On the web, it's the broker box on `/listings`. A listing's page `/l/<name>` and the plain x402 route are other ways in. There's no project page; to show only our project, link `/listings?project=buymychat.kunal.buymychat.eth`.

**New buyers onboard with a buymychat name (F1).** They connect MetaMask and claim a free `<label>.buymychat.eth` ([BMC-59](BMC-59.md)). It takes one MetaMask signature and no Sepolia ETH. The name's ETH address is set to their wallet and locked. Then they connect the device and top up. Other ENS names (such as `alice.eth`) aren't accepted. Returning buyers on a new device connect with the buymychat name they already have. Plain x402 agents that never onboard buy without a name and pay per download.

**Where to post:** the ETHGlobal Agentic Markets Discord or dashboard channels, and the Hedera sponsor channel if that's allowed. Kunal posts it himself.

**Draft post (edit freely; keep it to one Discord message):**

> Building x402 on Hedera with Blocky402? We hit the walls already, and we sell the fixes: 231 reviewed nodes from our own build chats. Paid over x402 on Hedera testnet (testnet HBAR; Blocky402 pays the gas).
>
> For example:
> • Only x402 v2 headers (PAYMENT-SIGNATURE) work; v1 X-PAYMENT doesn't
> • Settle only after the paid reply is built, so a failed answer never charges
> • Stop one signed payment from being replayed into many paid calls
> • Hbar.fromTinybars rejects bigint: use decimal strings
> • A brand-new account's first payment can fail: wait first
> • Return 503 when the facilitator is down
>
> From your coding agent: `<MCP install line>`, then just ask. Our broker finds the right listing and buys the Ask for you.
> In the browser: [https://buymychat.vercel.app/listings](<https://buymychat.vercel.app/listings>). Connect MetaMask, claim a free `<you>.buymychat.eth` name, top up, and ask the broker.
> The listing (Ask $0.01, Pack $0.25): [https://buymychat.vercel.app/l/x402-hedera-blocky402.kunal.buymychat.eth](<https://buymychat.vercel.app/l/x402-hedera-blocky402.kunal.buymychat.eth>)
> Plain x402 agent? POST [https://buymychat.vercel.app/api/l/x402-hedera-blocky402.kunal.buymychat.eth/ask](<https://buymychat.vercel.app/api/l/x402-hedera-blocky402.kunal.buymychat.eth/ask>) with `{"question"}` and pay the 402 with any x402 v2 client.

The plain x402 code snippet from the Dec 5 draft (comment below) still works, for anyone who asks for one. Local copy of the old draft: `data/bmc-24-post.md` in the [BMC-24](BMC-24.md) worktree.

**Track:** count the distinct outside payer accounts in the ledger, and comment HashScan links here as payments arrive. Payments from `0.0.11712777` or any other team account don't count.

</details>

## Commit plan

None. This ticket publishes listings and posts. The code it needs is in [BMC-78](BMC-78.md), [BMC-60](BMC-60.md), [BMC-64](BMC-64.md), [BMC-23](BMC-23.md) and [BMC-22](BMC-22.md).

## Comments

**Kunal**, 2026-12-05 08:09 UTC:

> Dec 5: here's the path to the first listing now that the studio is canceled.
>
> 1. `vault ingest` this repo's sessions. Our chats are now spread across the repo root and the `~/.herdr/worktrees/Agentic-Markets/*` session folders, and all of them are this project's chats.
> 2. `vault review` (BMC-57) approves the nodes, which is also BMC-26's human review.
> 3. `vault publish <featureId> --listing <name>` uploads to the store.
> 4. The ENS records: our names are owned by the shared team wallet, so seed them with the admin script (`ENS_OWNER_PRIVATE_KEY`, BMC-60's notes), or through BMC-60's MetaMask flow once it lands.
> 5. Buyable once BMC-48's paid routes are live.
>
> Post it to other teams as soon as step 5 works. Hedera needs revenue from outside the team, and teams stop building on Sunday.

**Kunal**, 2026-12-05 14:12 UTC:

> Started. Worktree: `~/.herdr/worktrees/Agentic-Markets/kunal-bmc-24-publish-the-first-listing-and-recruit-other` on `kunal/bmc-24-publish-the-first-listing-and-recruit-other`, from `origin/main` at `5c7a4b6`. I'm working it from the BMC-57 session (Herdr space BMC-57).
>
> It depends on PR #21 (BMC-57, `vault review`) and PR #22 (BMC-69, `vault ingest --feature-title`, which creates the feature node). Both are open, and Kunal is holding the merges. Meanwhile I'm doing the steps that don't need them: finding the x402/Blocky402 sessions in our own transcript folders only, checking the ENS names, checking the device login, and reading PR #7's record keys.

**Kunal**, 2026-12-05 14:20 UTC:

> **Dec 5, progress and decisions (Kunal)**
>
> - **Sources:** our own sessions only. BMC-48 (paid routes on Blocky402), BMC-15 (broker buying slices) and BMC-53 (pocket wallets paying x402), from their worktree transcript folders. No other folder is read.
> - **Listing:** `x402-hedera-blocky402.kunal.buymychat.eth`, feature ID `x402-hedera-blocky402`, title "x402 on Hedera with Blocky402: what broke and how we fixed it", $0.01 per question, $0.25 per pack, payTo `0.0.11712677`.
> - **Project:** `buymychat.kunal.buymychat.eth` **doesn't exist in ENS yet**, and neither does the listing name. I checked the ENSv2 registry: `kunal.buymychat.eth` exists, owned by the team wallet `0x64a5…`, and both subnames are missing. Publish doesn't need the project name (it sits under the creator's own name), but the paid routes need the listing name and its records.
> - **ENS writes are prepared, not sent.** There are 5 single-transaction steps from the team wallet: register the listing, the listing's records, register the project, the project's records, and add the listing to `kunal.buymychat.eth`'s `eth.buymychat.listings`. All 5 simulate cleanly (about 4.2M gas in total; the wallet has 0.0063 ETH). Each needs Kunal's OK before it's sent. The ABI fragments and role bits come from PR #7.
> - **Device login needed:** this laptop has no device key, so `vault publish` can't sign yet. Kunal runs `vault login --name kunal.buymychat.eth` once and approves it with the wallet in that name's ETH record (`0x9923…2ECb`).
> - **Finding (vault):** `vault ingest --file` only reads files in the Claude Code folder that matches `--repo`. Our sessions sit in per-worktree folders whose worktrees have been removed. For this listing I ran one ingest per session, with `--repo` set to that session's original worktree path, recreated for the run as a folder of links to this worktree's `package.json`, `.env` and `data/`, then removed. That way paths come out repo-relative instead of masked. It's worth a small vault issue so the CLI accepts this repo's worktree folders directly.
> - **Ingest:** running now from PR #22's branch into this worktree's `data/graph.sqlite`.

**Kunal**, 2026-12-05 14:24 UTC:

> **ENS: the listing and project names are live on Sepolia (Kunal approved each transaction).** All four were sent from the team wallet `0x64a5…`, and all succeeded:
>
> 1. Register `x402-hedera-blocky402.kunal.buymychat.eth`: https://sepolia.etherscan.io/tx/0xce1e5d8c0d2ff481957e47094dae1a5a95550daddd392835fa41dd82233faf54
> 2. The listing's records (description, url `https://buymychat.vercel.app/api/l/x402-hedera-blocky402.kunal.buymychat.eth`, feature `x402-hedera-blocky402`, price 0.01, pack_price 0.25, tags, synthetic false, project, hedera_account `0.0.11712677`): https://sepolia.etherscan.io/tx/0xcf99a5d627336fcacc76ec6b73e4255526d2e3c9baa2b3e858d18f06a0330215
> 3. Register `buymychat.kunal.buymychat.eth`: https://sepolia.etherscan.io/tx/0x732f006b3c3505e26e9424e5b3403ff1666897b3587c17f2bb2d7a7001f638e9
> 4. The project's records (description, url `https://buymychat.vercel.app/api/p/buymychat.kunal.buymychat.eth`): https://sepolia.etherscan.io/tx/0xc3d00ad361b602a078c76f6e5cb4783f279b6c2f5aeae5b6ceb5391555b9d1b1
>
> I read them back from the registry and the resolver, and all values match. Still to do: transaction 5, adding the listing to `kunal.buymychat.eth`'s `eth.buymychat.listings`, which I'll ask about after publish. This also covers BMC-48's open item, setting the listing's `url` record.

**Kunal**, 2026-12-05 14:33 UTC:

> **Device login done (Kunal, Dec 5, ~20:00 IST).** `vault login --name kunal.buymychat.eth` approved CLI device `0x581ca86fa4D9f12D599e818fC3875472EC52eF62`, signed by the owner `0x99230d725DaEFb3571917661755feBB309822ECb` and valid until 2027-01-04. Its pocket is `0.0.11746995` (recovery allowance: https://hashscan.io/testnet/transaction/0.0.11746995@1796481060.957766810). `vault publish` can now sign from this laptop.
>
> Next: Kunal reviews the 436 proposed nodes himself with `vault review` (BMC-26's human review). I proposed rejecting 205 off-topic nodes (git and deploy housekeeping, the Bloxchain governance demo, Alchemy setup, and file nodes unrelated to payments). He decides.

**Kunal**, 2026-12-05 14:38 UTC:

> **Human review done, and the listing is live (Dec 5).**
>
> - **Who reviewed and when:** Kunal, with `vault review` (PR #21's branch), on his laptop, finishing at about 20:06 IST (14:36 UTC). He applied all 205 proposed rejections (housekeeping, the Bloxchain governance demo, Alchemy setup, unrelated file nodes) and approved the other 231, the feature node included. None were rejected outside the proposal, and none from it were approved. This is BMC-26's human-review step for this listing.
> - **Published:** Kunal ran `vault publish x402-hedera-blocky402 --listing x402-hedera-blocky402.kunal.buymychat.eth --project buymychat.kunal.buymychat.eth`, signed by the device he approved. Result: 231 nodes, contentHash `0x4d7d270a…48ea1c`, publishedAt 2026-12-05T14:37:37Z.
> - **Live checks on production:**
>   - `/api/listings` shows it (title, project, 231 nodes, synthetic false).
>   - `/api/l/x402-hedera-blocky402.kunal.buymychat.eth/preview` returns 231 titles and 260 edges.
>   - `/api/p/buymychat.kunal.buymychat.eth` lists it.
>   - `POST /ask` returns **402**: 23,540,675 tinybars (0.2354 HBAR = $0.01 at Hedera's rate), payTo `0.0.11712677`.
>   - `GET /pack` returns 402.
>
> Next: ENS transaction 5 (the listings index), one test payment to `/ask` for BMC-48, and the post draft.

**Kunal**, 2026-12-05 14:41 UTC:

> **First real production payment (team test buy, Kunal approved), plus a bug it exposed.**
>
> - **ENS transaction 5** (the listings index on `kunal.buymychat.eth`) succeeded: https://sepolia.etherscan.io/tx/0x8efa0e7c3ecfd55d447e4c086b5bf21e95dd3f996ae69f231dc08b38116ab535
> - **Payment:** the BMC-11 test buyer `0.0.11712777` paid 0.23540675 HBAR ($0.01) through x402 to `POST /api/l/x402-hedera-blocky402.kunal.buymychat.eth/ask`. The server answered 200, Blocky402 (`0.0.7162784`) settled it, and the mirror node shows SUCCESS with +0.2354 HBAR to the ENS payTo `0.0.11712677`: https://hashscan.io/testnet/transaction/0.0.7162784@1796481589.669566554. This is a team account paying a team account. It proves the route and **is not outside revenue**.
>   - My first try was refused before settlement (`invalid_exact_hedera_payload_signature_invalid`, nothing charged). My script read the buyer key as Ed25519, but the account's key is ECDSA secp256k1. I fixed the script and sent it once more.
> - **Bug, now BMC-71:** the paid answer said the graph doesn't cover payment replay, with no citations, although the listing has approved nodes on exactly that. Cause, checked read-only on production: `searchNodes` (`packages/agents/src/store.ts`) uses `websearch_to_tsquery`, which ANDs every word, so a natural question matches 0 nodes. `askListing` then falls back to the 30 oldest of the listing's 231 nodes. With OR-of-terms (the query `rankListings` already uses), the replay nodes come 4th and 8th. This is the first listing with more than 30 nodes, which is why nobody hit it before. It needs fixing before the post goes out.

**Kunal**, 2026-12-05 15:16 UTC:

> **Draft post for other teams (Kunal posts it himself).** It's 1,970 characters, so it fits one Discord message. Every fix it names is an approved node in the listing, and the code snippet uses the same calls as the script that made the paid, cited answer on production. There's no "one-line MCP install" yet, because the buyer MCP (BMC-23) isn't built, so the post shows the plain x402 call. Local copy: `data/bmc-24-post.md` in the BMC-24 worktree.
>
> <details>
> <summary>Post text</summary>
>
> Building x402 on Hedera with Blocky402? We hit the walls already. Our agent sells the fixes at $0.01 a question, paid over x402 (testnet HBAR; Blocky402 pays the gas).
>
> From our own build sessions (231 reviewed notes), for example:
> • Only x402 v2 headers (PAYMENT-SIGNATURE) work; v1 X-PAYMENT doesn't
> • Settle only after the paid reply is built, so a failed answer never charges
> • Stop one signed payment from being replayed into many paid calls
> • Hbar.fromTinybars rejects bigint: use decimal strings
> • A brand-new account's first payment can fail: wait first
> • Return 503 when the facilitator is down
>
> Free preview (titles only): https://buymychat.vercel.app/api/l/x402-hedera-blocky402.kunal.buymychat.eth
> Price and payTo live in its ENS records (Sepolia).
>
> Ask: POST …/ask with {"question"}, get a 402, then pay with any x402 v2 client:
>
> ```ts
> import { PrivateKey } from "@hiero-ledger/sdk";
> import { decodePaymentRequiredHeader, encodePaymentSignatureHeader } from "@x402/core/http";
> import { createClientHederaSigner } from "@x402/hedera";
> import { ExactHederaScheme } from "@x402/hedera/exact/client";
>
> const url = "https://buymychat.vercel.app/api/l/x402-hedera-blocky402.kunal.buymychat.eth/ask";
> const ask = (h = {}) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...h }, body: JSON.stringify({ question: "Why does Blocky402 reject my payment?" }) });
> const req = decodePaymentRequiredHeader((await ask()).headers.get("PAYMENT-REQUIRED")!);
> const accepted = req.accepts[0];
> const signer = createClientHederaSigner("0.0.YOUR_ACCOUNT", PrivateKey.fromStringECDSA(YOUR_KEY), { network: "hedera:testnet" });
> const { payload } = await new ExactHederaScheme(signer).createPaymentPayload(2, accepted);
> const res = await ask({ "PAYMENT-SIGNATURE": encodePaymentSignatureHeader({ x402Version: 2, resource: req.resource, accepted, payload }) });
> console.log(await res.json());
> ```
>
> (If your account key is Ed25519, use fromStringED25519.)
> </details>
>
> **Still open for Done:** the post goes out (Kunal), then at least three payments from other teams' accounts to `0.0.11712677`. Our two test payments from `0.0.11712777` don't count. Never fund or reimburse anyone for buying.

**Kunal**, 2026-12-05 17:23 UTC:

> Dec 5 page map (Kunal with Tyra): there's no project page. Where this ticket says to link the project page, link `/listings?project=buymychat.kunal.buymychat.eth` once BMC-22 ships, or the listing's own page `/l/<name>`. The web app has three pages: landing, listings and sell (Agent context §7.12).

**Kunal**, 2026-12-05 19:28 UTC:

> Dec 6, listing model (Kunal approved; Agent context §9): each of our features becomes **its own listing** in `buymychat.kunal.buymychat.eth`, with only the chats behind it. The live x402 listing is already built this way, from 3 chats. Don't publish the whole project as one listing. A small project built in one chat can be a single listing, though.

**Kunal**, 2026-12-05 20:05 UTC:

> Description updated Dec 6 (coordination session) to match Agent context §9 and the work plan: one listing per feature in our project, worktree chats need BMC-78 part 1, the `members` record comes first (BMC-60), outside buyers go to the broker, the post goes out by 10:00 IST and is written in the new names, and new buyers claim a free name. Older comments are folded in; where they disagree, the description wins.

**Kunal**, 2026-12-05 20:13 UTC:

> Updated Dec 6, 02:00: names and payouts follow section F. Buyers onboard only with a free `<label>.buymychat.eth`, its ETH address locked to their wallet, in both the notes and the draft post. Every sale pays the seller name's address. New listings write `hedera_account` only until the payout switch is deployed and one sale is checked.

**Kunal**, 2026-12-05 20:34 UTC:

> **Importing chats from a removed worktree** (from BMC-78 part 1, once its PR merges).
>
> Import now finds chats from the repo root, its live git worktrees and folders inside them. It trusts only what `git worktree list` shows. Six worktrees were already removed, so their chats are skipped: nothing in git proves those folders were this repo's. The coordination session decided discovery stays strict.
>
> To import one of them, put the worktree back at its old path for the import, then remove it again. From the main checkout:
>
> ```sh
> cd ~/Kunal/Agentic-Markets
> W=~/.herdr/worktrees/Agentic-Markets
> git worktree add --detach "$W/kunal-bmc-15-broker-agent-find-listings-and-buy-slices" e41c253
> # import here (`vault ingest` today, `buymychat import` from BMC-64)
> git worktree remove "$W/kunal-bmc-15-broker-agent-find-listings-and-buy-slices"
> ```
>
> | Worktree folder | Merge commit to check out |
> | -- | -- |
> | `kunal-bmc-15-broker-agent-find-listings-and-buy-slices` | `e41c253` (PR #17) |
> | `kunal-bmc-20-hcs-ledger-topic-for-every-earn-and-spend` | `f3b2f3b` (PR #19) |
> | `kunal-bmc-48-public-api-in-appsweb-knowledge-routes-behind` | `1841df5` (PR #15) |
> | `kunal-bmc-53-pocket-wallets-one-small-hedera-account-per` | `f11d35a` (PR #12) |
> | `kunal-bmc-61-api-for-every-client-search-my-listings-and` | `5c7a4b6` (PR #20) |
> | `tyra-bmc-37-visual-identity-and-ui-kit-updated-at-main` | `a5f3cec` (PR #13) |
>
> The path must be exactly the old one, because each chat records the folder it started in. Which commit is checked out doesn't matter to import. Several can be re-added at once and removed together afterwards.
