# BMC-35: Record the demo video (2 to 4 minutes)

- **Status:** Todo
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** Face
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-35-record-the-demo-video-2-to-4-minutes`
- **Linear:** https://linear.app/buymychat/issue/BMC-35/record-the-demo-video-2-to-4-minutes

ETHGlobal requires a demo video of **2 to 4 minutes**, and the upload fails outside that range. Hedera also wants to see the broker earning and spending. Partners judge from this video without us present, and it appears on the ETHGlobal showcase.

**When:** what the video shows freezes at 13:00 IST (E1). Record after that, against the live deployment, and show only what has merged. Upload by 17:00, so the README ([BMC-34](BMC-34.md)) and the submission ([BMC-36](BMC-36.md)) can link it.

**Script (4:00 at most)**

1. **0:00** Hook, 20 seconds at most: "Claude Code deletes your chats in 30 days. Buy our chat and win your next hackathon."
2. **0:20** The landing page ([BMC-38](BMC-38.md)), then onboarding in the wallet panel ([BMC-43](BMC-43.md)): connect MetaMask, claim a free `<label>.buymychat.eth` ([BMC-59](BMC-59.md)). Its ETH address is set to this wallet and locked. Then connect this browser as a device and top up.
3. **0:55** `/sell` ([BMC-63](BMC-63.md)): import two chats into one listing, show what was redacted, review the nodes, publish, and sign the ENS records. The listing appears as an ENS name, and its page `/l/<name>` ([BMC-39](BMC-39.md)) reads the prices live from ENS. Point out that every sale pays the seller's name: the address `<seller>.buymychat.eth` resolves to, locked at onboarding.
4. **1:40** Close the seller's laptop, or say that it's off. Listings sell from the hosted API ([BMC-48](BMC-48.md)), so the product doesn't depend on anyone's machine. A fresh Claude Code chat asks how to set up x402 on Hedera with Blocky402. Through the MCP ([BMC-23](BMC-23.md)), the broker finds `x402-hedera-blocky402.kunal.buymychat.eth` through ENS, pays on Hedera, and returns a cited Ask that includes the dead ends. If the MCP hasn't merged by 13:00, show the same thing from the CLI ([BMC-64](BMC-64.md)).
5. **2:30** The other two products. Buy the Pack on `/l/<name>`, then download it again from the CLI with the same wallet, for free ([BMC-76](BMC-76.md)). Show Chats ([BMC-49](BMC-49.md)): the free datasheet in the preview, then a Chats purchase. If [BMC-77](BMC-77.md) ships, show the Pack installed as a skill.
6. **3:05** The broker's books: earning and spending on the HCS ledger and HashScan. Payments from other teams are called out only if they're real. Our own test buys are labeled as ours (E3).
7. **3:30** The benchmark numbers, exactly as measured ([BMC-32](BMC-32.md)), only if it was run. If the Review Panel ([BMC-31](BMC-31.md)) shipped by 13:00, it can use this slot instead. Close by 3:55.

**Not in the video:** the creator studio ([BMC-40](BMC-40.md), canceled), the fork tree and royalties ([BMC-41](BMC-41.md), canceled), and the Review Panel unless [BMC-31](BMC-31.md) ships.

**Voiceover names:** say seller, buyer, chat and listing, and call the products Ask, Pack and Chats. Not creator, session, transcript, training data or dataset. Revenue wording is allowed here (E3), with our own test buys labeled as ours.

**Done when** the video runs between 2:00 and 4:00, is at least 720p, is uploaded, and is linked in the README and the submission.

<details>
<summary>Agent notes</summary>


**ETHGlobal video rules** (Agent context, section 4a). Breaking any of these means a resubmit or a rejected upload.

* Between 2 and 4 minutes, at least 720p, recorded on a computer, not a phone.
* Don't speed it up to fit. Cutting out waiting time is allowed.
* Use a real human voice. No text-to-speech or AI voiceover, so no ElevenLabs narration.
* No music with captions in place of talking.
* Keep the intro to 20 seconds or less, and slides to 4 bullets or fewer.

**Partners:** Hedera wants to see earning and spending. If we enter ParticleCS, it also asks for 2 to 4 minutes.

**Recording:** rehearse each scene once, have the HashScan tabs open beforehand, record each scene separately, then cut them together.

**Live finals:** finalist judging is a 4-minute live demo plus 3 minutes of Q&A. Keep a live version of this script ready.

**Upload:** YouTube (unlisted) or Loom. [BMC-34](BMC-34.md) adds the link to the README.

</details>

## Commit plan

None. This is not code.

## Comments

**Kunal**, 2026-12-05 08:09 UTC:

> Dec 5: scene 2 (a creator turns chats into a listing) moves from the canceled studio to the web upload flow at `/sell/new` (BMC-62). Suggested flow for the video, to show that one client does it all:
>
> 1. `/start`: connect, claim a name, approve the browser.
> 2. `/sell/new`: upload, see what was redacted, approve, publish, sign the ENS records.
> 3. `/l/<name>`: the graph and the price come live from ENS. Buy with an Ask, and the payment shows on HashScan.
> 4. Ten seconds each of the same thing in the CLI and in Claude Code through the MCP.
>
> The video still has to be 2 to 4 minutes, at least 720p, with a real human voice.

**Kunal**, 2026-12-05 17:23 UTC:

> Dec 5 page map (Kunal with Tyra): the web app has three pages, landing (`/`), listings (`/listings`, plus each listing's page `/l/<name>`) and sell (`/sell`). Read `/market` as `/listings` and `/start` or `/sell/new` as `/sell`. Wallet setup is a panel, not a page. **Scene 5 (fork tree and royalties) is cut,** because forks and royalties are dropped (BMC-30, BMC-41). Use that time for buying from the MCP or the broker box on `/listings`. Agent context §7.12 and §7.9 have the details.

**Kunal**, 2026-12-05 18:08 UTC:

> Dec 5 names (Kunal approved; Agent context §9). In the voiceover, say seller, buyer and chat, and call the products Ask, Pack and Chats. Not creator, session, transcript, training data or dataset. Worth one beat: a Pack bought on the web can be downloaded again from the CLI with the same wallet (§7.4).

**Kunal**, 2026-12-05 20:06 UTC:

> Description updated Dec 6 (coordination session) to match Agent context §9 and the work plan: the script is rewritten to what ships. That's onboarding in the wallet panel with a free name, `/sell` import to publish, an MCP Ask about x402 on Hedera (CLI fallback), Pack, Chats and download again, then the broker's books with our test buys labeled. The studio and fork tree are gone, and recording happens after the 13:00 IST freeze. Older comments are folded in; where they disagree, the description wins.

**Kunal**, 2026-12-05 20:13 UTC:

> Updated Dec 6, 02:00: names and payouts follow section F. In onboarding, the user claims a `<label>.buymychat.eth` whose ETH address is locked to their wallet. The `/sell` scene points out that every sale pays the seller's name.
