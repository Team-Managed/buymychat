# BMC-34: README: setup, architecture and economic model

- **Status:** In Progress
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Assignee:** Kunal
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-34-readme-setup-architecture-and-economic-model`
- **Linear:** https://linear.app/buymychat/issue/BMC-34/readme-setup-architecture-and-economic-model

The Hedera prize requires a README covering setup, architecture and the economic model. ETHGlobal also needs credits, AI usage, specs and the video link in it.

The README uses the agreed names now (Agent context §9). Don't wait for [BMC-49](BMC-49.md). Say seller, buyer, wallet, device, pocket, chat, node, listing, project and member, and call the products Ask, Pack and Chats. Not creator, session, transcript, knowledge agent, slice, training data or dataset. Write commands as they will ship. Where today's name still differs, say so once, for example: "the CLI is `buymychat`; until [BMC-64](BMC-64.md) lands it's `vault`."

Everything here merges by 17:00 IST (E1). Submission is at 18:00.

**Done when** the README has:

* The pitch and the 30-day deletion hook.
* **What we sell.** It's an open market: any seller can sell chats from their own work. Every buyer and seller is a `<label>.buymychat.eth` name (F1). A listing may name a project, and then its seller must be a member, listed in the project's `eth.buymychat.members` (owners too). Each listing sells up to three products, each priced in USD on ENS: Ask (`ask_price`), Pack (`pack_price`) and Chats (`chats_price`, the redacted full chats behind the listing). A missing price means that product isn't for sale. A purchase belongs to the buyer's wallet, so any of its devices downloads a Pack or Chats again, free, at the newest version. Withdrawn content is gone ([BMC-80](BMC-80.md)). Our own listings come only from this project's chats, and dummy data carries `synthetic: true` everywhere.
* **Setup, two paths.** Judges get the live URL and the MCP or CLI install, with nothing to run. Everyone else onboards the same way, buyer or seller: connect MetaMask, claim a free `<label>.buymychat.eth` ([BMC-59](BMC-59.md)). Its ETH address is set to their wallet and locked. Then they connect the device and top up. Other ENS names aren't accepted, and a returning user connects a new device with the buymychat name they already have. Sellers then run `buymychat import --listing <label> --title <title>`, `buymychat review` and `buymychat publish <label> [--project <name>]`, or do it all in the browser at `/sell`, or from the MCP. Plain x402 agents buy without a name and pay per download.
* **Use it from anywhere.** One flow table with a column each for web, CLI and MCP: connect, top up, import, review, publish, price, my listings and sales, withdraw, search, preview, ask and buy, purchases, and Chats. Add a row for "any x402 agent" with a `curl` example. Raw chats never reach our server. Take it from Agent context §7.16.
* **Architecture** with a diagram: import and review on the seller's device, publish, Neon, then `/api` on Vercel. The web app has three pages: landing `/`, listings `/listings` (each listing's page is `/l/<name>`) and sell `/sell`, plus the wallet panel. One source adapter per coding agent reads its chats.
* **ENS:** every user's identity and payout address is their `buymychat.eth` subname, and its ETH address is locked to their wallet at onboarding. Listings and projects are names under the seller (`<label>.<seller>.buymychat.eth`), with prices and details in text records.
* **Economic model.** Who pays whom: every sale pays the seller's name in full, meaning the address `<seller>.buymychat.eth` resolves to, set at onboarding and locked (F2). There's no per-listing payout record, no shared team payout, and no forks or royalties ([BMC-30](BMC-30.md) canceled, Agent context §7.9). Also the broker's margin (the broker is paid the same way, at `broker.buymychat.eth`'s address), and adaptive pricing only if [BMC-21](BMC-21.md) ships. This is one of the three places revenue wording appears (E3), with the video and the submission. Our own test buys are labeled as ours, never as outside revenue.
* **Live links:** the demo, the HashScan accounts and the HCS ledger topic, and the ENS names. Don't link the unused lineage topic.
* The benchmark results from [BMC-32](BMC-32.md), exactly as measured. If it wasn't run, say nothing about savings.
* **Credits:** what's reused (libraries, starter kits, the generated Next.js scaffold) and what's new, kept separate.
* **AI usage:** which files and sections each AI tool helped with, and what people reviewed or changed. Build it from each PR's AI usage section and the planning chats. ETHGlobal requires it.
* **Specs:** a link to `docs/specs/` ([BMC-45](BMC-45.md)), showing how we directed the agents.
* **Video:** the demo video link ([BMC-35](BMC-35.md)).
* README, `docs/PLAN.md` and `AGENTS.md` match the decisions of Dec 5 and Dec 6: three pages and the wallet panel; no forks or royalties; the §9 names; "feature" is plain English, and a listing is the unit for sale, with a label; optional projects with members; three products; a purchase belongs to the wallet; one onboarding with a `<label>.buymychat.eth` name; every sale pays the seller's name; one source adapter per coding agent; withdraw. This absorbs [BMC-74](BMC-74.md).

<details>
<summary>Agent notes</summary>


**Already in place:** `README.md` has the pitch, the architecture diagram and the repo layout. Extend it; don't rewrite it. PR [BMC-51: Update PLAN, README and AGENTS for the hosted architecture](https://linear.app/buymychat/review/bmc-51-update-plan-readme-and-agents-for-the-hosted-architecture-9ed9d2587968) ([BMC-51](BMC-51.md)) added the base open-market wording, and [BMC-47](BMC-47.md)'s first commit updated the diagram. PR [BMC-34: three-page web app, no forks or royalties, and the agreed names](https://linear.app/buymychat/review/bmc-34-three-page-web-app-no-forks-or-royalties-and-the-agreed-names-f8bdc12e5d00) (merged Dec 5 as `064770e`) added the three-page app, dropped forks and royalties, and added a Names section to AGENTS.md. That section points to §9, keeps the package name `@buymychat/vault`, and says each coding agent gets its own source adapter. [BMC-75](BMC-75.md) (PR [BMC-75: Remove reviewer.buymychat.eth](https://linear.app/buymychat/review/bmc-75-remove-reviewerbuymychateth-f81ba59dd53d), `fbe3f1a`) cleaned `docs/PLAN.md`'s ENS tree: the teammate fork, `creator-c` and `reviewer` are gone. PR [BMC-34: align the docs with the Dec 6 decisions](https://linear.app/buymychat/review/bmc-34-align-the-docs-with-the-dec-6-decisions-8f5e5453351b) (Dec 6) aligns AGENTS, README and PLAN with the 01:30 decisions. Its fifth commit (`bd436b2`) added section F (one onboarding with a claimed `<label>.buymychat.eth`, every sale paid to the seller name's locked address). It merged as `c138859`.

**Economic model sources:** Agent context §7.9 and the money flow in `docs/PLAN.md`, with all three prices.

**Live links:** the HashScan accounts that sales land in (today `0.0.11712677`; once the payout switch deploys, the accounts of `kunal.buymychat.eth` and `broker.buymychat.eth`), the HCS ledger topic, and the ENS names `kunal.buymychat.eth`, `buymychat.kunal.buymychat.eth` and `x402-hedera-blocky402.kunal.buymychat.eth`.

**Keep in sync:** [BMC-64](BMC-64.md) (CLI install), [BMC-65](BMC-65.md) (MCP config), [BMC-66](BMC-66.md) (architecture and diagram) and Agent context §7.16 (the per-client table).

**Several PRs:** Linear closes this ticket when its first PR merges. Reopen it until the last README section is in.

**Hedera requirement:** setup, architecture and the economic model must all be there.

</details>

## Commit plan

One commit per README section, added as each part becomes true, not all at the end. 1 and 2 merged in PR [Team-Managed/buymychat#26](https://github.com/Team-Managed/buymychat/pull/26).

 1. `BMC-34: describe the three-page web app and the wallet panel` (README, PLAN, AGENTS)
 2. `BMC-34: drop forks and lineage royalties from the plan and README`
 3. `BMC-34: use the agreed names in README, PLAN and AGENTS`
 4. `BMC-34: describe what we sell: Ask, Pack and Chats, and downloading again`
 5. `BMC-34: add setup for judges, sellers and buyers`
 6. `BMC-34: add the use-it-from-anywhere table`
 7. `BMC-34: add economic model`
 8. `BMC-34: add live links (demo, HashScan, ENS)`
 9. `BMC-34: add benchmark results`
10. `BMC-34: add credits for reused code`
11. `BMC-34: add AI usage section`
12. `BMC-34: link specs and demo video`

## Comments

**Kunal**, 2026-12-05 08:09 UTC:

> Dec 5: the README needs a short **"Use it from anywhere"** section. One flow table (onboard, sell, buy) with a column each for web, CLI and MCP, plus "any x402 agent" with a `curl` example. Take it from Agent context §7.16, and keep it in sync with BMC-64 (CLI install) and BMC-65 (MCP config). The architecture and diagram changes are in BMC-66.

**Kunal**, 2026-12-05 17:23 UTC:

> Dec 5 (Kunal with Tyra): forks and royalties are dropped (BMC-30, Agent context §7.9), so the README's economic model and "What we sell" lose the 30% upstream split. Every sale pays the listing's creator in full. The web app has three pages: landing (`/`), listings (`/listings`, plus each listing's page `/l/<name>`) and sell (`/sell`), with wallet setup as a panel (§7.12). The repo docs are being updated to match.

**Kunal**, 2026-12-05 18:08 UTC:

> Dec 5 names (Kunal approved; Agent context §9). README, PLAN and AGENTS move to the §9 names once BMC-49's rename pass merges, so the docs and the code agree. AGENTS.md also lists the one kept name: the package `@buymychat/vault`. The products are Ask, Pack and Chats, and the economic model shows all three prices.

**Kunal**, 2026-12-05 18:10 UTC:

> PR #26 is open: https://github.com/Team-Managed/buymychat/pull/26. It's the first three commits:
>
> 1. The three-page web app and the wallet panel, in README, PLAN and AGENTS.
> 2. No forks or royalties, in the README diagram and the plan.
> 3. A Names section in AGENTS.md: it points to Agent context §9, keeps the package name `@buymychat/vault`, and says each coding agent gets its own source adapter.
>
> This issue stays In Progress for the remaining README sections. The rest of the docs move to the §9 names after BMC-49's rename pass merges.

**Kunal**, 2026-12-05 18:25 UTC:

> PR #26 merged Dec 5 as `064770e` after a ponytail review. Its fixes (commit `c35a9c4`): the new lines use the agreed names, and AGENTS.md says the CLI is still `vault` until BMC-64. GitHub moved this issue to Done on merge, so I moved it back to In Progress: the README sections in the commit plan (setup for judges, economic model, live links, benchmark, credits, AI usage, specs and video) are still open. Keep adding them to the same branch and open a new PR.

**Kunal**, 2026-12-05 18:29 UTC:

> For the docs rename after BMC-49: `docs/PLAN.md`'s ENS tree still shows a fork, `<feature>.teammate.buymychat.eth   DERIVED_FROM a kunal pack`. That should go, because forks are dropped. `creator-c` and `reviewer` are there too (BMC-75 removes reviewer from Sepolia). "What we sell" also needs the three products Ask, Pack and Chats, with their own prices, and downloading again.

**Kunal**, 2026-12-05 18:39 UTC:

> Update: BMC-75 (PR #27, merged as `fbe3f1a`) already cleaned `docs/PLAN.md`'s ENS tree. The teammate fork, `creator-c` and `reviewer` are gone. Still to do in the docs rename: "What we sell" with Ask, Pack and Chats, and downloading again.

**Kunal**, 2026-12-05 20:05 UTC:

> Description updated Dec 6 (coordination session) to match Agent context §9 and the work plan: the README uses the new names now instead of waiting for BMC-49, commands appear as they will ship with today's names marked, the economic model follows E3, there's no lineage topic link, the Dec 6 decisions are in the done-when, and everything merges by 17:00 IST. Older comments are folded in; where they disagree, the description wins.

**Kunal**, 2026-12-05 20:09 UTC:

> PR #28 (https://github.com/Team-Managed/buymychat/pull/28) aligns the repo docs with Kunal's Dec 6 decisions. Four commits, pushed with Kunal's OK:
> - `AGENTS.md`: the core words drop "feature" and add "member". One line each covers the listing and its label, projects (optional, members only), the chat id, Sunday's schedule, one onboarding with a name, and where revenue wording may appear.
> - `README.md` and `docs/PLAN.md`: royalties and the fork edge are gone. They cover Ask, Pack and Chats with their three ENS prices, how project, listing, chat and node relate, purchases per wallet, and withdraw. Today's command names are marked.
> - `.env.example`: seller instead of creator, and the lineage topic marked unused.
> - `packages/governed/README.md`: the guard protects the name's ETH address record, not payouts. Kunal chose to keep this honest wording.
>
> The ticket stays In Progress, because the README's setup and economic-model sections still go on this branch in a later PR. Linear will close it when #28 merges; reopen it then. Merging #28 needs Kunal's OK.

**Kunal**, 2026-12-05 20:13 UTC:

> Updated Dec 6, 02:00: names and payouts follow section F. Setup onboards only with a free `<label>.buymychat.eth` (ETH address locked to the wallet). A new ENS bullet says every user's identity and payout address is their subname. The economic model says every sale pays the seller's name, with no per-listing payout record or shared team payout, and the broker is paid at `broker.buymychat.eth`. PR #28 predates F, so check its onboarding and payout lines.

**Kunal**, 2026-12-05 20:16 UTC:

> PR #28 merged with Kunal's OK as `c138859` (merge commit), with a fifth commit for the 02:00 names-and-payouts decision (`bd436b2`). New agent sessions now read the updated `AGENTS.md` from `main`. Moved back to In Progress: the README's setup and economic-model sections are still to come on this branch.
