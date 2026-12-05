# BMC-36: Submit to ETHGlobal by 6 pm IST

- **Status:** Todo
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-36-submit-to-ethglobal-by-6-pm-ist`
- **Linear:** https://linear.app/buymychat/issue/BMC-36/submit-to-ethglobal-by-6-pm-ist

> [!IMPORTANT]
> **Dec 5 update (hosted store and API,** [BMC-47](BMC-47.md) **and** [BMC-48](BMC-48.md)). There are no laptops or tunnels to keep up anymore. Keep the Vercel deployment and the Neon database running until prizes are paid (Dec 10), and confirm that neither plan's limits will pause them.

**Schedule, Sun Dec 6 (IST, E1):** what the demo video shows freezes at 13:00. Everything else merges by 17:00. Submit at 18:00. The hard deadline is 22:30, and nothing ships after submission.

**Checklist**

* The GitHub repo is public.
* Live demo URL works from a logged-out browser (ENS requirement). Link `/` and `/listings` (each listing's page is `/l/<name>`).
* The video is 2 to 4 minutes long and at least 720p. ETHGlobal rejects anything outside that.
* README links to HashScan, the HCS ledger topic and the ENS names. Not the unused lineage topic.
* Sponsor prizes selected: Hedera Most Profitable Agent, ENS Best AI Agents with ENSv2, plus the third SDK if we chose one.
* Any required feedback forms are filled in for the prizes we enter.
* We enter the Classic "From Scratch" track. All work started after Thu Dec 3, 10:30 pm IST.
* We pick at most 3 partner prizes. All of a partner's tracks count as one. For each prize, we explain how we integrated the partner, give feedback, and add comments.
* The commit history shows steady progress, with no large single commits ([BMC-44](BMC-44.md)).
* `docs/specs/` holds the final spec export ([BMC-45](BMC-45.md)). The README lists where AI was used and what was reused ([BMC-34](BMC-34.md)).
* The submission text uses the agreed names (Agent context §9): seller, buyer, chat and listing, and the products Ask, Pack and Chats. Not creator, session, training data or dataset. Forks and royalties were dropped ([BMC-30](BMC-30.md)), so it doesn't describe them.
* Revenue wording appears only in the README, the video and the submission (E3). Our own test buys are labeled as ours, never as outside revenue (D14).
* It says that our own listings come only from this project's chats, and that dummy data is labeled `synthetic: true` everywhere.
* No commits after 10:30 pm IST on Sunday, until prizes are paid.

<details>
<summary>Agent notes</summary>


**Where:** the ETHGlobal dashboard for Agentic Markets, under the Project tab.

**Fields to prepare:**

* a short description
* how it's made: the stack, the Hedera and ENS details, and any hacky parts
* the GitHub URL
* the live demo URL
* the video URL
* the sponsor prizes we're entering
* for the ENS prize: every user's identity and payout address is their `<label>.buymychat.eth` subname, claimed free at onboarding, with its ETH address locked to their wallet. Every sale pays the seller's name. Listings and projects are names under the seller (`<label>.<seller>.buymychat.eth`), and their prices are text records (F1, F2).

**Rules:**

* At most three sponsor SDKs.
* AI usage must be documented, using the README section from [BMC-34](BMC-34.md).

**Final checks:**

* Open the live demo while logged out.
* Confirm the repo is public and the README links work.
* Confirm the ENS names resolve and the HashScan links load.

**After submitting:** keep the Vercel deployment and the Neon database running through judging (post-event, Thu Dec 10), since judges may try the live demo. Comment here who watches Vercel and Neon until then.

</details>

## Commit plan

None. This is not code.

## Comments

**Kunal**, 2026-12-05 17:23 UTC:

> Dec 5 page map (Kunal with Tyra), for the submission links: the web app has three pages, landing (`/`), listings (`/listings`, plus each listing's page `/l/<name>`) and sell (`/sell`). Use `/listings` wherever this ticket says `/market`. Forks and royalties are dropped (BMC-30), so don't describe them. Agent context §7.12 and §7.9.

**Kunal**, 2026-12-05 18:08 UTC:

> Dec 5 names (Kunal approved; Agent context §9). The submission text uses seller, buyer and chat, and the products Ask, Pack and Chats. Not creator, session, training data or dataset.

**Kunal**, 2026-12-05 20:06 UTC:

> Description updated Dec 6 (coordination session) to match Agent context §9 and the work plan: the 13:00 / 17:00 / 18:00 IST schedule is added, along with D14 and E3 for the submission text, the agreed names, a synthetic-data note, and no lineage topic. The tunnel line now asks who watches Vercel and Neon through Dec 10. Older comments are folded in; where they disagree, the description wins.

**Kunal**, 2026-12-05 20:14 UTC:

> Updated Dec 6, 02:00: names and payouts follow section F. The ENS prize answer can say that every user's identity and payout address is their `<label>.buymychat.eth` subname, with its ETH address locked to their wallet, and that every sale pays the seller's name.
