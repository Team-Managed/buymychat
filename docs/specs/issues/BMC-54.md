# BMC-54: Device login: link CLI and MCP devices to the owner's ENS name, no key files

- **Status:** Done (completed 2026-12-05)
- **Milestone:** Day 2 · Sat Dec 5: Revenue
- **Labels:** Money
- **Assignee:** Kunal
- **Created:** 2026-12-05
- **Branch:** `kunal/bmc-54-device-login-link-cli-and-mcp-devices-to-the`
- **Linear:** https://linear.app/buymychat/issue/BMC-54/device-login-link-cli-and-mcp-devices-to-the-owners-ens-name-no-key

Today `vault publish` and the hosted model calls are signed with `CREATOR_EVM_PRIVATE_KEY` from `.env` ([BMC-47](BMC-47.md)). Kunal ruled that out on Dec 5: in an open market no creator should paste a wallet key into a file. Instead, each device gets its own key (the same one as its pocket in [BMC-53](BMC-53.md)), and the owner approves the device once from MetaMask.

**What the user sees**

1. Run `npx buymychat login` (or add the MCP). It shows a short code and opens the web page.
2. The page asks "Allow this device?" with a starting budget. The user approves in MetaMask.
3. That device can now publish, run hosted model calls and buy, with no key in any file and no more popups. The web dashboard lists devices, and "Remove" cuts one off.

**What it does**

* The device signs every API request with its own key.
* The owner's approval links the device to the owner's ENS name. One of these counts as approval:
  * the MetaMask funding transaction to the device address (one popup, and the ledger is the proof), or
  * an EIP-712 `AuthorizeDevice { owner, device, expiresAt }` signature under domain `{ name: "BuyMyChat", version: "1" }`.
* The API accepts a device request when the owner's approval is valid and unexpired, and the owner controls the ENS name (its ETH address record, the rule already in [BMC-47](BMC-47.md)).
* "Remove device" revokes the approval; the device's next request gets 403.
* Optional, for the ENS prize: write the device as an account of the name (ENSIP-28 linked accounts, with the account's signed consent), so anyone can check it from ENS alone.

**Done when**

* `vault publish` and hosted redaction and extraction work from a device with no private key in `.env`.
* A removed or expired device gets 403. A device approved by someone who doesn't control the name gets 403.
* `CREATOR_EVM_PRIVATE_KEY` is gone from `.env.example`.

<details>
<summary>Agent notes</summary>


**Builds on:** [BMC-47](BMC-47.md)'s verifier (`packages/agents/src/auth.ts`: `verifyPublish`, `verifyModelCall`, pluggable `ControllerCheck`) and signer (`packages/vault/src/sign.ts`). Keep the EIP-712 request signing; only the key changes from a pasted creator key to the device key plus the owner's approval.

**Tested:** MetaMask's `eth_signTypedData_v4` for `AuthorizeDevice` is step 12 of the local popup test page (waiting for Kunal's run). Server-side check: viem `verifyTypedData`.

**Approval storage:** prefer stateless (the approval travels with each request) so the API needs no session table. Revocation then needs either a short expiry or a small revocation list in Neon. Decide here and record it.

**Smart-contract owners:** if the name is held by a ParticleCS governed account (separate issue), the ENS address record still points to the owner's MetaMask address, so this check is unchanged.

</details>

### Commit plan

1. `BMC-54: add device approval type and server-side verification`
2. `BMC-54: add buymychat login with a code and the web approval page`
3. `BMC-54: sign publish and model calls with the device key`
4. `BMC-54: revoke devices and reject removed ones`
5. `BMC-54: drop CREATOR_EVM_PRIVATE_KEY from .env.example`

## Comments

**Kunal**, 2026-12-05 03:57 UTC:

> **Decisions (Dec 5, agreed with Kunal)**
>
> **Approvals are stored on the server, in Neon. The issue preferred keeping them on the device; this replaces that.**
> - `vault login` sends the owner's MetaMask-signed `AuthorizeDevice { owner, device, expiresAt }` to `POST /api/devices`. The server checks the signature and stores it in a `devices` table.
> - After that, the device signs requests exactly as today (Publish and ModelCall, EIP-712). The API accepts a request when one of these holds:
>   - the signer is the name's ENS ETH address, or
>   - the signer is a registered device that hasn't expired or been revoked, and its approving owner is the name's ENS ETH address.
> - Why this instead of keeping approvals on the device:
>   - the BMC-43 dashboard has to list devices, and approvals that only live on the device can't be listed;
>   - revocation needs a Neon table either way;
>   - the check wraps the existing `ControllerCheck`, so `auth.ts` and `sign.ts` don't change.
>
> **Revocation.** `POST /api/devices/revoke` takes `RevokeDevice { owner: address, device: address, signedAt: uint256 }`, signed by either the owner or the device, under the same `BuyMyChat` v1 domain. A revoked device key can never be registered again: `vault logout` revokes it, and the next `vault login` makes a new key.
>
> **Approval page.** The CLI serves it on 127.0.0.1, not in apps/web, to avoid clashing with PR #9's layout. The page has you switch to Hedera testnet first, then connect, sign `AuthorizeDevice` and fund the pocket (at least 2 HBAR). The refill budget is optional. The full dashboard stays in BMC-43.
>
> **Skipped for now:**
> - the funding transaction as proof of approval (only the EIP-712 signature counts);
> - ENSIP-28 linked accounts;
> - the `npx buymychat` command name (it's `vault login` for now).

**Kunal**, 2026-12-05 05:50 UTC:

> Progress (Dec 5). On branch `kunal/bmc-53-pocket-wallets-one-small-hedera-account-per`, stacked on PR #11, all pushed:
>
> - `fda6dfb` `AuthorizeDevice` type (`@buymychat/wallet/approval`), the Neon `devices` table (`002_devices.sql`), `withDevices()` wrapping the ENS controller check, and `POST /api/devices`. `auth.ts` is unchanged.
> - `f0a8472` `vault login`: a page on 127.0.0.1 (a random token in the URL; its first six characters are the code), where you switch to Hedera testnet before connecting, sign `AuthorizeDevice` and fund the pocket. The CLI checks the signer against the name's ENS ETH address, then registers the approval. Also `vault device`.
> - `0615264` publish and hosted model calls sign with the device key from `~/.config/buymychat/cli.json`. `CREATOR_ENS_NAME` optionally overrides the name.
> - `96de400` `RevokeDevice` and `POST /api/devices/revoke`, signed by the device or its owner. A revoked key can't come back.
> - `8ebe6bf` `CREATOR_EVM_PRIVATE_KEY` dropped from `.env.example`
>
> **Tested with stubs and PGlite:**
> - An approved device can publish.
> - An unregistered, expired or revoked device gets 403.
> - A device approved by someone who doesn't control the name gets 403.
> - Forged, too-long and malformed approvals are refused.
> - Strangers can't revoke someone else's device.
>
> **Deploy note:** run `pnpm --filter @buymychat/agents db:migrate` after merge. It adds only the `devices` table.
>
> **Next:** the live run (`vault login` with Kunal's MetaMask, then `vault publish` from the device) against a local API, because production doesn't have `/api/devices` yet.

**Kunal**, 2026-12-05 06:47 UTC:

> **Live run, Dec 5.** Local API (`next dev`) on the production Neon database, after Kunal applied migration `002_devices.sql`:
>
> - **Approval and registration.** `vault login --name kunal.buymychat.eth` served the 127.0.0.1 page. Kunal connected on Hedera testnet and signed `AuthorizeDevice` in MetaMask. The CLI checked the signer against the name's ENS ETH address, and `POST /api/devices` registered device `0x4842e0f0edcAc59fd2f54A759C0619203e154b51`, approved until 2027-01-04.
> - **The device is accepted.** A publish signed by that device key, with no key in `.env`, passed authentication. It was sent with a deliberately dangling edge, so the API answered 400 "Every edge must join two published nodes" and stored nothing.
> - **A random key is refused.** The same body signed by a random key got 403: "The signing key does not control kunal.buymychat.eth."
> - **Removal works.** `vault logout` closed the pocket, revoked the device (`revokedAt` 2026-12-05T06:46:41Z) and set the key file aside. The same publish signed with the revoked key then got 403.
>
> **Not run live:** the hosted model calls from the device. OpenAI keys are set only for the Preview and Production environments in Vercel, so the local API can't make them. They use the same verifier as publish, and the stub tests cover the device path.

**Kunal**, 2026-12-05 06:49 UTC:

> PR open: https://github.com/Team-Managed/buymychat/pull/12 (against `main`, together with BMC-53, 55 and 56). Moved to In Review. Migration `002_devices.sql` is already applied to Neon.

**Kunal**, 2026-12-05 07:09 UTC:

> Merged to `main` in PR #12, merge commit `f11d35a`. Production redeploys from `main`, and `002_devices.sql` was already applied to Neon. Moved to Done.
