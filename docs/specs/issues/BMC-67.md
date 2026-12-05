# BMC-67: Chats in every client: sell and buy them from the web, the CLI and the MCP

- **Status:** Todo
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** Graph
- **Created:** 2026-12-05
- **Branch:** `kunal/bmc-67-chats-in-every-client-sell-and-buy-them-from`
- **Linear:** https://linear.app/buymychat/issue/BMC-67/chats-in-every-client-sell-and-buy-them-from-the-web-the-cli-and-the

> [!IMPORTANT]
> **Dec 6 (Kunal):** each approved chat goes up in its own signed request, and a listing's Chats total at most 4 MB. Every client's sell step warns that the whole chat is sold. Download again gives the current version, and withdrawn content is gone ([BMC-80](BMC-80.md)).

> [!IMPORTANT]
> **Rewritten Dec 5 (Kunal).** Chats is now the third product on every listing, next to Ask and Pack, each with its own price (Agent context §7.14). There's no separate dataset listing any more. Names follow Agent context §9: "training data", "dataset" and "trajectory" are now **Chats**.

Kunal, Dec 5: a seller can sell a listing's full chats, and a buyer can buy them, from every client (Agent context §7.16). Buying isn't the hard part, because the API serves every client the same way ([BMC-49](BMC-49.md)). The hard part is **making** Chats. Every turn needs strict redaction, a full model review with no fallback and a clean leak scan. Then the seller approves the exact file by its sha256 (Agent context §4 rule 10, §7.14, [BMC-50](BMC-50.md)). Today that pipeline runs only in the CLI.

**Done when**

**Selling**

* **Web** (`/sell`, [BMC-63](BMC-63.md)): an "Also sell the full chat" option on each chat during review. It warns that the whole chat is sold, including any parts about other work. The browser runs the same Chats pipeline from `@buymychat/vault/core`:
  * keep only the tools on the source's allow list
  * cap long output
  * send every turn for model review
  * run the leak scanner
* The seller sees the final file and its sha256, confirms that everyone in the chat agreed, and approves it with one click. The browser device signs the approval. Nothing is uploaded before approval. Then each approved chat goes up in its own signed request, separate from the publish body (which stays capped at 512 KB). A listing's Chats total at most 4 MB.
* Each chat is stored once per seller and linked to its listings (`listing_chats`, [BMC-49](BMC-49.md)), so it can be sold with several listings without a second copy. A listing's Chats are the chats that some of its nodes came from.
* **CLI:** `buymychat chats export` and `buymychat chats approve` ([BMC-49](BMC-49.md) renames today's `vault trajectory` commands).
* **MCP** (on top of [BMC-65](BMC-65.md)): `chats_prepare({ chat })` runs the pipeline and returns a summary and the sha256. `chats_approve({ chat, sha256 })` approves only if the sha256 matches. Its description says the user must have read the summary and said yes. No silent approval.
* In every client, the step that offers a chat for sale warns that the whole chat is sold, including any parts about other work.

**Buying**

* **Web** (`/l/<name>`, [BMC-39](BMC-39.md) and [BMC-43](BMC-43.md)): the free datasheet and a **Buy Chats** button next to Ask and Buy Pack. It downloads the JSONL file and the licence. Each button shows only when its product has a price.
* **CLI** ([BMC-64](BMC-64.md)): `buymychat buy <listing> chats` saves the file and prints where.
* **MCP** ([BMC-23](BMC-23.md)): `buy({ listing, product: "chats" })` saves the file to disk and returns its path and the datasheet. A full chat is too big for an agent's context.
* **Download again, every client:** purchases (`GET /api/sales?buyer=<wallet>`, [BMC-76](BMC-76.md)) list Packs and Chats with a "Download again" action. It's free from any device of the same wallet and gives the current version. Withdrawn content is gone ([BMC-80](BMC-80.md)).
* Plain x402 buyers with no device pay for every download.
* My listings in every client show which products each listing sells, with their sales.

<details>
<summary>Agent notes</summary>


**Depends on:**

* [BMC-49](BMC-49.md): PR 1 (the rename pass), then PR 2 (Chats on sale: the `chats` and `listing_chats` tables, the per-chat signed upload, `GET /api/l/<name>/chats` and the datasheet)
* [BMC-76](BMC-76.md): downloading again
* [BMC-58](BMC-58.md) (merged): the Chats core is already in `@buymychat/vault/core`

**Same rules everywhere:** the tool allow list (set per source adapter, Agent context §9), the output caps, model review with no fallback, and an empty leak-scanner result before approval. Reuse the shared functions. Never fork a second copy of the rules for the browser.

**Licence:** show `docs/licence/buymychat-chats-v1.md` (renamed in [BMC-49](BMC-49.md)) before approval and before purchase. It says that download again gives the current version, and that withdrawn content is gone.

**Our own data:** our own Chats come only from this project's chats (AGENTS.md rule 1, and the chat folders in the worktree conventions).

</details>

## Commit plan

1. `BMC-67: approve chats for sale in /sell with the shared pipeline and the whole-chat warning`
2. `BMC-67: upload each approved chat in its own signed request`
3. `BMC-67: show the Chats datasheet and a Buy Chats button on the listing page`
4. `BMC-67: MCP chats_prepare and chats_approve`
5. `BMC-67: buy Chats from the CLI and the MCP, saved to disk`
6. `BMC-67: download Packs and Chats again from every client`
7. `BMC-67: show each listing's products in every client's listings and sales`

## Comments

**Kunal**, 2026-12-05 19:29 UTC:

> Dec 6, listing model (Kunal approved; Agent context §7.14, §9):
>
> * Each chat is **stored once** per seller and linked to listings, so it can be sold with several listings without a second copy.
> * A listing's Chats are the chats that some of its nodes came from.
> * The "also sell the full chat" step warns that the whole chat is sold, including any parts about other work.

**Kunal**, 2026-12-05 20:04 UTC:

> Description updated Dec 6 (coordination session) to match Agent context §9 and the work plan: each approved chat goes up in its own signed request, under a 4 MB cap per listing, and every client warns that the whole chat is sold. Each chat is stored once and linked through `listing_chats`. Plain x402 buyers pay for every download, and download again gives the current version while withdrawn content is gone (BMC-80). Older comments are folded in; where they disagree, the description wins.
