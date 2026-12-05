# BMC-21: Adaptive pricing and a balance floor for the broker

- **Status:** Todo
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** Money
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-21-adaptive-pricing-and-a-balance-floor-for-the`
- **Linear:** https://linear.app/buymychat/issue/BMC-21/adaptive-pricing-and-a-balance-floor-for-the-broker

> [!IMPORTANT]
> **Dec 5 architecture update.** The broker runs on Vercel serverless functions ([BMC-48](BMC-48.md)), and their instances don't share memory. Don't keep the request-rate window or the 24-hour Ask cache in process variables. Store them in Neon, as small tables next to [BMC-47](BMC-47.md)'s, or derive the rate from the HCS ledger.

Hedera's prize text describes an "adaptive agent" that changes prices or spending as its balance changes.

The broker buys Asks from listings. It merges by 17:00 IST (E1). If it's cut, it doesn't ship, and the README ([BMC-34](BMC-34.md)) leaves adaptive pricing out of the economic model.

**Done when**

* The broker raises its margin when demand is high and lowers it when it's idle, within fixed limits.
* Below a balance floor, the broker stops buying new Asks and answers only from Asks it has cached.
* Every price change is written to the HCS ledger.

<details>
<summary>Agent notes</summary>


**Where:** `packages/agents/src/broker/pricing.ts`.

**Rule (v0):**

* The margin starts at 30%.
* It goes up 10 points when the request count over the last hour is above a threshold, and down 10 points when the broker is idle. It always stays between 10% and 60%.
* Below `BROKER_BALANCE_FLOOR`, the broker stops buying new Asks. It answers from Asks cached in the last 24 hours, or declines politely.
* Never answer from a cached Ask whose listing has been withdrawn ([BMC-80](BMC-80.md)). Withdrawn content is gone.

**Names:** the broker's request field is `maxAsks` ([BMC-49](BMC-49.md) renames `maxSlices`).

**Logging:** record every margin change on HCS as a `price_change` entry.

**Keep it small:** about 20 lines, plus a unit test that covers the clamp and the floor.

</details>

## Commit plan

1. `BMC-21: add pricing function with tests`
2. `BMC-21: use adaptive pricing in the broker`
3. `BMC-21: log price changes to HCS`

## Comments

**Kunal**, 2026-12-05 18:08 UTC:

> Dec 5 names (Kunal approved; Agent context §9). The broker buys **Asks** from listings, not "slices". The request field is `maxAsks` (BMC-49 renames `maxSlices`), and the 24-hour cache is an Ask cache.

**Kunal**, 2026-12-05 20:02 UTC:

> Description updated Dec 6 (coordination session) to match Agent context §9 and the work plan: slices are now Asks (`maxAsks`), it merges by 17:00 IST or the README drops adaptive pricing, and withdrawn listings' cached Asks aren't served. Older comments are folded in; where they disagree, the description wins.
