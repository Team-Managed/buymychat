# BMC-71: Paid answers miss relevant nodes: node search ANDs every word of the question

- **Status:** Done (completed 2026-12-05)
- **Milestone:** Day 2 · Sat Dec 5: Revenue
- **Labels:** Money
- **Assignee:** Kunal
- **Created:** 2026-12-05
- **Branch:** `kunal/bmc-71-paid-answers-miss-relevant-nodes-node-search`
- **Linear:** https://linear.app/buymychat/issue/BMC-71/paid-answers-miss-relevant-nodes-node-search-ands-every-word-of-the

The first real paid question to the first live listing got a wrong answer. We asked `x402-hedera-blocky402.kunal.buymychat.eth`: "How do I stop one x402 payment on Hedera with Blocky402 from being replayed into several paid requests?" The answer said the graph doesn't cover this, with no citations. The listing has approved nodes on exactly that ("Prevent reuse of a signed payment", "Prevent repeated concurrent use of one payment").

**Why**

* `searchNodes` in `packages/agents/src/store.ts` builds its query with `websearch_to_tsquery('english', question)`. That ANDs every word, so a natural-language question matches **0** nodes.
* With no hits, `askListing` (`knowledge.ts`) loads the whole listing and keeps the first 30 (`MAX_ANSWER_NODES`). `getNodes` returns them oldest first, so the model sees only the 30 oldest nodes.
* This is the first listing with more than 30 nodes (231), so nobody hit it before.

I checked on production, read-only. The current query gets 0 hits. OR-of-terms (the query `rankListings` already uses) puts the two replay nodes 4th and 8th of the top 30.

**Done when**

* `searchNodes` matches nodes containing any of the question's words and ranks nodes with more matches first, using the same tsquery as `rankListings`.
* A test in `packages/agents/tests/store.test.ts` shows that a full-sentence question finds the relevant node.
* After deploy, a paid `/ask` with the question above cites the replay nodes. Paid with Kunal's OK, it also finishes [BMC-48](BMC-48.md)'s "cited answer" item.

<details>
<summary>Agent notes</summary>


**Where:** one line in `searchNodes`: swap `websearch_to_tsquery('english', $1)` for `to_tsquery('simple', replace(plainto_tsquery('english', $1)::text, '&', '|'))`, as in `rankListings`. Stemming still comes from `plainto_tsquery('english')`. Ranking stays `ts_rank`, and the limit stays 30.

**Callers:** only `askListing`, which is paid, plus `tests/store.test.ts`. No free route uses `searchNodes` (§7.4: it matches bodies, so it stays paid-only).

**Edge:** a question with only stop words gives an empty tsquery and 0 hits, so the existing fallback (the whole listing, capped) still applies.

**Not in scope:** smarter retrieval (embeddings, title weights) and the fallback order.

</details>

### Commit plan

1. `BMC-71: match any word of the question when searching nodes`
2. `BMC-71: test a full-sentence question finds its node`

## Comments

**Kunal**, 2026-12-05 14:44 UTC:

> Started. Worktree: `~/.herdr/worktrees/Agentic-Markets/kunal-bmc-71-paid-answers-miss-relevant-nodes-node-search` on `kunal/bmc-71-paid-answers-miss-relevant-nodes-node-search`, from `origin/main` at `a89b4d9`, worked from the BMC-57 session.
>
> The fix is ready, not yet committed: `searchNodes` now uses `rankListings`' OR-of-terms tsquery. The existing store test now expects `x1` as well, ranked below `d1`. A new test asks a full sentence that matches no node word for word: it fails on the old query (0 hits) and passes with the fix. Agents tests: 58/58.

**Kunal**, 2026-12-05 14:49 UTC:

> PR open: https://github.com/Team-Managed/buymychat/pull/23 (2 commits: `52a3606` the fix plus the updated existing assertion, `09f09ac` the full-sentence test). 58/58 agents tests pass. After merge, one paid `/ask` on production (with Kunal's OK) should cite the replay nodes; that also finishes BMC-48's "cited answer" item.

**Kunal**, 2026-12-05 15:10 UTC:

> **Second review of PR #23, with an independent reviewer (Dec 5). One must-fix pushed, Kunal approved it:** `0ff42c4` With OR search, one shared common word made `askListing` send only the matching nodes. A listing of 30 nodes or fewer, which used to reach the model whole, could lose the right node; for example, "Why does my USDC transfer bounce?" sent only the wrong node. Now the answer is narrowed to the matches only when they fill the 30-node budget. Otherwise the whole listing goes, best matches first, then the rest oldest first. The new test in `paid.test.ts` fails without the fix. The reviewer also fuzzed 6,000 odd questions (operators, quotes, `&`, URLs) through the query: no syntax errors, so no 500 after payment. Agents 59/59, CI green.

**Kunal**, 2026-12-05 15:13 UTC:

> **Merged and deployed (Dec 5).** Kunal approved the merge. PR #23 was merged to `main` as `c92902e`, as a merge commit (3 commits), and production deployed from `170f620`. It stays In Review until the last "Done when" item: one paid `/ask` on production with the replay question should cite the replay nodes. That payment needs Kunal's OK.

**Kunal**, 2026-12-05 15:14 UTC:

> **Verified on production (Dec 5). Done.** With Kunal's OK, the BMC-11 test buyer `0.0.11712777` paid 0.22601595 HBAR ($0.01) to `/api/l/x402-hedera-blocky402.kunal.buymychat.eth/ask` with the same replay question. The mirror node shows SUCCESS, +0.2260 HBAR to `0.0.11712677`: https://hashscan.io/testnet/transaction/0.0.7162784@1796483605.762414824. This is a team test buy, not outside revenue.
>
> The answer now explains the replay guard (claim the payment header, return 409 for concurrent or sold claims, hold a sold claim for 3 minutes, release unsold claims, per server instance). It cites `f9a350a0e22f` "Prevent reuse of a signed payment", `730b0a3b81b1` "Guard against payment replays within a server instance", `8d1fb5de058b` "Prevent repeated concurrent use of one payment" and `8bf504e583bb` "@x402/core". Before the fix it said "not covered", with no citations.
