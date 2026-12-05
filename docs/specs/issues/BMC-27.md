# BMC-27: Write labeled dummy chats for the demo

- **Status:** Todo
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** Graph
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-27-write-labeled-dummy-chats-for-the-demo`
- **Linear:** https://linear.app/buymychat/issue/BMC-27/write-labeled-dummy-chats-for-the-demo

Dummy chats fill gaps the real chats can't, without pretending to be real history. They let Listings show more than our own team, and they give the Review Panel ([BMC-31](BMC-31.md)) its personas.

This is a "could". What the demo video shows freezes at 13:00 IST (E1): if these listings aren't live by then, they don't ship.

**Done when**

* A synthetic seller has one or two dummy chats, imported and published as one listing, so Listings shows more than our own team.
* If [BMC-31](BMC-31.md) goes ahead: two persona listings (for example a system-design reviewer and a product reviewer), each with a small dummy graph. Skip this part if [BMC-31](BMC-31.md) is cut.
* Every dummy chat, node and listing carries `synthetic: true`. It flows into our store ([BMC-47](BMC-47.md)), the listing's ENS records and the badge in the UI.
* Dummy chats use the same JSONL shape as real Claude Code chats, so the same parser and Claude Code source adapter read them.

**ENS names:** no synthetic seller or persona names are left on ENS (`creator-c` is gone from the plan, and `reviewer` and `minal` were removed, [BMC-75](BMC-75.md)). Each new name is an on-chain write that needs Kunal's OK. The synthetic seller's name is a `<label>.buymychat.eth` subname like every other seller's (F1), claimed through [BMC-59](BMC-59.md), with its ETH address locked to the wallet that claims it. Sales pay that address (F2), so the listing has no `hedera_account` record. Prices go in `ask_price` and `pack_price`, never `price`.

<details>
<summary>Agent notes</summary>


**Where:** `packages/vault/fixtures/synthetic/*.jsonl`. These files are committed, since the content is fake.

**Format:** the same JSONL shape as real Claude Code chat files (`type`, `uuid`, `parentUuid`, `sessionId`, `timestamp`, `cwd`, `gitBranch`, `message: { role, content }`), plus `"synthetic": true` on every line. Every line needs a `sessionId`, because the chat id comes from the session id inside the file (E4, E6).

**Parser today:** `synthetic` is set from a parse option (`ParseOptions.synthetic` in `packages/vault/src/parse-core.ts`), not from each line's field. Either import the fixtures with that option, or make the parser also read the line's `"synthetic": true`. Add a test either way. The flag then becomes `Turn.synthetic` and `nodes.synthetic`.

**Content:**

* **Synthetic seller:** one small, believable piece of work, for example "rate limiting an API with Redis", with one decision, one dead end and one fix.
* **Personas** (only with [BMC-31](BMC-31.md)): a system-design reviewer and a product reviewer. Each gets a short graph of what they look for and the red flags they catch.

**Project:** synthetic listings name no project. Our project `buymychat.kunal.buymychat.eth` holds only our own features.

**Money:** any buy from these listings by us is our own test buy, never revenue (D14, E3).

**Never** use real people's names or employers, or claim credentials such as "Meta staff engineer". Persona names describe a role and nothing more.

</details>

## Commit plan

1. `BMC-27: add synthetic chats for a synthetic seller`
2. `BMC-27: add synthetic review personas` (only if [BMC-31](BMC-31.md) goes ahead)
3. `BMC-27: mark imported fixture chats as synthetic, with a test`

## Comments

**Kunal**, 2026-12-05 20:04 UTC:

> Description updated Dec 6 (coordination session) to match Agent context §9 and the work plan: "creator C" and "sessions" are now a synthetic seller and chats. It stays a "could". No synthetic or persona names are left on ENS, so new ones need Kunal's OK and `ask_price`. It also notes that today's parser sets `synthetic` from an option, not from each line. Older comments are folded in; where they disagree, the description wins.

**Kunal**, 2026-12-05 20:14 UTC:

> Updated Dec 6, 02:00: names and payouts follow section F. The synthetic seller's name is a `<label>.buymychat.eth` subname (BMC-59) with its ETH address locked to the claiming wallet, sales pay that address, and there's no `hedera_account` record.
