# BMC-76: Download again: a purchase belongs to the buyer's wallet, on every device

- **Status:** Todo
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** Money
- **Created:** 2026-12-05
- **Branch:** `kunal/bmc-76-download-again-a-purchase-belongs-to-the-buyers`
- **Linear:** https://linear.app/buymychat/issue/BMC-76/download-again-a-purchase-belongs-to-the-buyers-wallet-on-every-device

Kunal, Dec 5: a buyer who is connected with the same wallet on several devices can use what they bought from any of them, and a download always gives the seller's newest published version (Agent context §7.4). Today a Pack comes once, in the reply to the payment, so a lost file means paying again.

Every buyer who onboards in a client has a name and at least one device: one onboarding for everyone (Kunal, Dec 6; [BMC-59](BMC-59.md)). Plain x402 agents that never onboard have no device, so they pay for every download.

This ticket is the server side. The clients add their purchases lists and "Download again" actions in [BMC-43](BMC-43.md) (web), [BMC-64](BMC-64.md) (CLI), [BMC-23](BMC-23.md) (MCP) and [BMC-67](BMC-67.md) (Chats).

## Done when

* When a sale settles (Ask, Pack or Chats), the sale row stores the buyer's wallet. It comes from the paying pocket: its Hedera account's EVM alias is the device's address, and `devices` maps the device to its owner wallet. A plain x402 buyer with no device gets no wallet.
* `GET /api/l/<name>/pack` and `/chats` with a valid device signature are served free when that device's wallet already bought that product of that listing. They return the current published version.
* Withdrawn content is gone ([BMC-80](BMC-80.md)): a withdrawn listing or chat isn't served again, even to earlier buyers. The Chats licence says the same ([BMC-49](BMC-49.md)).
* A signature from a device of another wallet, from a disconnected device, or an old signature gets the normal 402.
* `GET /api/sales?buyer=<wallet>` lists everything a wallet bought, from all its devices. The web, CLI and MCP all call it, so they show the same purchases. Today's `?payer=` lists only one pocket's payments.
* Asks are never served again: each Ask is a new question.
* A test covers each case above.

<details>
<summary>Agent notes</summary>


**Read first:** Agent context §7.4 (download again), §7.15 (devices and pockets) and §9 (names). Start after [BMC-49](BMC-49.md)'s PR 1 (the rename pass) merges, and use the new names.

**Code:** `sell()` in `@buymychat/agents/paid`, `packages/agents/src/sales.ts`, `packages/agents/src/devices.ts`, and the routes `apps/web/app/api/l/[name]/pack/route.ts`, `apps/web/app/api/l/[name]/chats/route.ts` ([BMC-49](BMC-49.md)'s PR 2) and `apps/web/app/api/sales/route.ts`.

**Migration:** `007`, a nullable `sales.buyer_wallet` column with an index. Migration numbers are fixed per ticket: 006 [BMC-49](BMC-49.md), 007 this ticket, 008 [BMC-59](BMC-59.md), 009 [BMC-60](BMC-60.md), 010 [BMC-80](BMC-80.md), 011 [BMC-79](BMC-79.md). Apply it to production only with Kunal's OK.

**Buyer's wallet:** the mirror node's `GET /api/v1/accounts/<payerAccount>` returns `evm_address`, which is the device address. Look it up in `devices` (not revoked), and store its `owner` (the wallet). If the lookup fails, store nothing and still deliver the paid product.

**Device signature:** headers with the device address and a signature over `{ listing, product, ts }`, signed the way model calls are (a viem `LocalAccount`, see `signModelCall`). Accept `ts` within 5 minutes.

**Withdrawn content:** [BMC-80](BMC-80.md) deletes a withdrawn listing's rows and keeps its `sales` rows. So a free re-download must check that the listing (and, for Chats, each chat) still exists, and answer 404 "withdrawn" otherwise, like [BMC-80](BMC-80.md)'s routes.

**Clients:** web [BMC-43](BMC-43.md), CLI [BMC-64](BMC-64.md) (`download <listing> pack|chats` and `purchases`), MCP [BMC-23](BMC-23.md) (`download`), and Chats in [BMC-67](BMC-67.md).

</details>

## Commit plan

1. `BMC-76: migration 007: store the buyer's wallet on each sale`
2. `BMC-76: serve Pack and Chats again to any device of the buying wallet`
3. `BMC-76: list a wallet's purchases with GET /api/sales?buyer=`
4. `BMC-76: test re-download, other wallets, disconnected devices, old signatures and withdrawn content`

## Comments

**Kunal**, 2026-12-05 20:06 UTC:

> Description updated Dec 6 (coordination session) to match Agent context §9 and the work plan: purchases are listed per wallet (`?buyer=`), so the web, CLI and MCP show the same list; withdrawn content is gone; every onboarded buyer has a name and a device, and plain x402 agents pay per download; migration 007. Older comments are folded in; where they disagree, the description wins.
