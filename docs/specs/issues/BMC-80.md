# BMC-80: Withdraw a listing or a chat from any client

- **Status:** Todo
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** Graph
- **Created:** 2026-12-05
- **Branch:** `kunal/bmc-80-withdraw-a-listing-or-a-chat-from-any-client`
- **Linear:** https://linear.app/buymychat/issue/BMC-80/withdraw-a-listing-or-a-chat-from-any-client

A seller who finds a leak after publishing needs a way to take it down. Today no client can: publishing again can shrink a listing, but not remove it, and its ENS name still points to it. This ticket adds **withdraw** in every client.

The earlier plan to pause sales when a seller's name changes hands is dropped (Kunal, Dec 6, 02:00). A seller name's ETH address is set once and locked, free names don't expire, and a label is never issued again, so a name can't change hands in a way that redirects sales.

Decided by Kunal on Dec 6. Everything ships before submission, so this merges by 17:00 IST.

## What it does

* **Withdraw a listing.** The seller removes a published listing: its nodes, edges, quotes and its links to chats. Its page and API return "withdrawn". Nobody can buy it, and nobody can download it again, including earlier buyers. The sales history stays.
* **Withdraw one chat.** The seller removes one chat from a listing's Chats. The chat itself is deleted only when no other listing of that seller still links it.
* **Every client:** a "Withdraw" button under My listings on `/sell` ([BMC-63](BMC-63.md)), `buymychat withdraw <label> [--chat <chatId>]` in the CLI ([BMC-64](BMC-64.md)), and a `withdraw` tool in the MCP ([BMC-65](BMC-65.md)). Each one asks the user to confirm first. An agent never withdraws without the user saying yes.

## Done when

* A withdrawn listing returns 404 "withdrawn" from `/api/l/<name>`, its preview, and its paid routes (before any payment), and it's gone from `/api/listings`.
* A withdrawn chat is missing from the listing's Chats download and datasheet.
* Publishing a withdrawn listing again puts it back on sale.
* Tests cover: withdraw by the seller, withdraw refused for anyone else, withdraw twice (the second does nothing), a withdrawn chat, and publishing again after a withdraw.
* Agent context §7.4 documents the route.

<details>
<summary>Agent notes</summary>


**Start after** [BMC-49](BMC-49.md)'s rename PR merges. It renames the tables this ticket touches (`features` becomes `listings`, `transcripts` becomes `chats`, plus the new `listing_chats` link table).

**Route.** `POST /api/withdraw` takes `{ listing, chat? }`. It's signed like a publish: EIP-712 in the same `BuyMyChat` domain, a new type `Withdraw { seller: string, listing: string, chat: string, signedAt: uint256 }` (an empty `chat` means the whole listing). It's signed by the seller's name's ETH address or a connected device of it (the `withDevices` check, §7.15). A `signedAt` older than the publish signature limit gets 401. It's idempotent: withdrawing something already gone returns 200.

**Store.**

* Migration **010**. The numbers are fixed per ticket: 006 [BMC-49](BMC-49.md), 007 [BMC-76](BMC-76.md), 008 [BMC-59](BMC-59.md), 009 [BMC-60](BMC-60.md), 010 this ticket, 011 [BMC-79](BMC-79.md).
* It adds one small table, `withdrawn_listings (listing, seller, withdrawn_at)`, so the routes can answer 404 "withdrawn" instead of "not published" once the listing's rows are gone. That's all 010 holds. Publishing the same name again deletes its row.
* Withdraw deletes the listing's rows in one transaction, the same way a republish replaces them (`replaceFeature` in `packages/agents/src/store.ts`, renamed in [BMC-49](BMC-49.md)). Keep `sales` rows.

**Withdrawn chat:** remove its row from `listing_chats`. Delete the chat from `chats` only when no other listing of that seller still links it. No tombstone is needed: it simply leaves the Chats download and the datasheet.

**ENS records** stay after a withdraw. Clients offer "Also clear the ENS records" as a MetaMask step through [BMC-60](BMC-60.md)'s record writer. A withdrawn listing is already refused by our API either way.

**Download again** ([BMC-76](BMC-76.md)) gives the current version, and withdrawn content is gone. The Chats licence says the same.

</details>

## Commit plan

1. `BMC-80: migration 010: remember withdrawn listings`
2. `BMC-80: POST /api/withdraw for a listing or one chat, signed by the seller`
3. `BMC-80: tests for withdraw`
4. `BMC-80: document withdraw in the Agent context`

## Comments

**Kunal**, 2026-12-05 20:14 UTC:

> Updated Dec 6, 02:00: names and payouts. A seller name's address is now locked and labels are never issued again, so the "pause sales when a seller's name changes hands" part is dropped (title, done-when, `publisher_wallet`, its commit and tests). Withdraw stays. Migration 010 now holds only a small `withdrawn_listings` table, so the routes can answer 404 "withdrawn" instead of "not published".
