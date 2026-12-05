# Governed ENS records with Bloxchain (BMC-55)

A seller's ENS name holds their identity and their listing records. Its ETH address record names the wallet that controls the name: that wallet connects devices and signs publishes. On BuyMyChat, CLIs and agents (devices) update listing records by themselves, so a stolen or misbehaving device must not be able to change that ETH address and take over the name.

Here, a [Bloxchain](https://bloxchain.app/) governed account (ParticleCS) holds every record of `governed.buymychat.eth` on Sepolia. A device has one narrow role: it may update text records such as the price, and nothing else. When it tries to change the ETH address record, the account rejects it on-chain.

This demo does not protect payouts. A listing is paid to its `eth.buymychat.hedera_account` text record, and the guard allows every `setText`, so the device could change where payouts go. Once BMC-60 makes paid routes pay the seller name's ETH address instead, this guard protects payouts too.

`governed.buymychat.eth` is a demo name. Its `eth.buymychat.synthetic` record is `true`.

## Live on Sepolia

| What | Where |
| --- | --- |
| Governed account (`BasicAccount` clone from the official `BasicFactory`, catalog `createx-v1.1.0`) | [`0x66B758f93C7119F7D13E413f1dB77240A252FFc5`](https://sepolia.etherscan.io/address/0x66B758f93C7119F7D13E413f1dB77240A252FFc5) |
| The name's ENSv2 `PermissionedResolver`, held only by the account | [`0x2959CF8c8fF7435347De701C8398104101Aa5707`](https://sepolia.etherscan.io/address/0x2959CF8c8fF7435347De701C8398104101Aa5707) |
| Demo device (signs only, holds no ETH and no ENS roles) | [`0xB5D0ed9E2fA168a545e00e68728263481123Eeb8`](https://sepolia.etherscan.io/address/0xB5D0ed9E2fA168a545e00e68728263481123Eeb8) |
| Owner (the ENS admin key) | `0x64a5e52b3e0412f5A094a1A810f83491fC743c5b` |
| Broadcaster (submits signed requests) | `0xa36A972e770F308D3E8c1408a06e7C4153440C92` |
| Recovery | `0xc689D55806689Fcf633D671E9f7eb8ee143FBBB0` |

| Step | Transaction |
| --- | --- |
| Mint the governed account | [0xf96496b5…](https://sepolia.etherscan.io/tx/0xf96496b596081d028bb949807addfa9bc86c9272ad813b44087eb774a4b7d7a9) |
| Deploy the name's resolver | [0xa6d926ef…](https://sepolia.etherscan.io/tx/0xa6d926efb5b91dfd61520799537b67d4114ba49dba5d7b478c162279c45b5632) |
| First records (ETH address = Kunal's MetaMask, price 0.05, synthetic) | [0x4ff2bc5f…](https://sepolia.etherscan.io/tx/0x4ff2bc5fc08f9a39f2094c06ea378676f057f50f60cc509bc045aa46123e57d0) |
| Register `governed.buymychat.eth` | [0xf3b21ed9…](https://sepolia.etherscan.io/tx/0xf3b21ed9267ba657be6d0ca1943b3515e877fa976216d890beed2291aae83b66) |
| Hand over: the admin gives up its resolver roles | [0xaeca0d51…](https://sepolia.etherscan.io/tx/0xaeca0d51b8c1fc774c03cf25a25cfcd08ce74759b6a6cd668bcf9046858676e7) |
| Guard: register `setText` and `setAddress`, whitelist the resolver | [0x8922023d…](https://sepolia.etherscan.io/tx/0x8922023dbe5b6828ee326069aafd4e4ace3cf39c85577089328aa005b9102fa2) |
| `DEVICE` role, allowed to sign `setText` only | [0xcd66249d…](https://sepolia.etherscan.io/tx/0xcd66249db86032cd14b361bbbf2abc2cbb06f4936723a1e936db3b2a23cff203) |
| **Allowed:** the device sets the price to 0.04 | [0xcf3ec673…](https://sepolia.etherscan.io/tx/0xcf3ec6737d8f527b8af961ee75f403e4a7e50da19d8b2efb0210cb819cc6409b) |
| **Rejected:** the device tries to set the ETH address to itself, `SignerNotAuthorized` | [0xca9020b8…](https://sepolia.etherscan.io/tx/0xca9020b8c342c8ec68bfb62e7ee4007893188ab0e48eff4eef81c33cc1da085a) |

Check it from ENS alone: `governed.buymychat.eth` still resolves to `0x99230d725DaEFb3571917661755feBB309822ECb`, and its `eth.buymychat.price` is `0.04`.

## How it works

```
device ──signs EIP-712 request──▶ broadcaster ──requestAndApproveExecution──▶ governed account ──▶ resolver
                                                         │
                                  guard: setText and setAddress, resolver only
                                  DEVICE may sign setText; nobody else signs for it
```

* **The account holds the records.** The name's `PermissionedResolver` grants every role to the governed account. The admin set the first records, then revoked its own roles.
* **The device can only sign.** Every device action is a Bloxchain meta-transaction ("request and approve"). The device signs it, and the broadcaster submits it. It executes at once, with no time lock.
* **The guard decides.** It knows two resolver functions, `setText` and `setAddress`, both limited to this resolver. `DEVICE` holds the sign permission for `setText` only. The broadcaster may submit either, so a device's `setAddress` request reaches the account, and the account reverts it with `SignerNotAuthorized(device)`.
* **The name's token stays with the admin.** ENSv2 names are ERC-1155 tokens, and a `BasicAccount` reverts every call it doesn't define, including `onERC1155Received`, so it can't hold the token itself. The account controls the records, which is where the listing data, the payout account and the ETH address all live. See `FEEDBACK.md`.

The permissions live in `src/permissions.ts`, and `tests/permissions.test.ts` checks the device can't touch `setAddress`.

## Run it again

On the admin laptop, from the repo root, with `ENS_OWNER_PRIVATE_KEY` (and optionally `SEPOLIA_RPC_URL`) in `.env`:

```sh
pnpm install
node packages/governed/src/deploy.ts   # mint the account, fund the broadcaster
node packages/governed/src/name.ts     # resolver, first records, register, hand over
node packages/governed/src/roles.ts    # guard and DEVICE role
node packages/governed/src/demo.ts     # allowed price update, rejected payout change
```

Each script skips work that's already done. Generated keys and results go to `data/governed/`, which is gitignored. Every transaction is capped at 3× the current base fee (at least 0.002 gwei), and the scripts stop if Sepolia gas is unusually high. The whole setup cost about 0.0002 Sepolia ETH.

Built with `@bloxchain/sdk` 2.0.2 and `@bloxchain/contracts` 2.0.0 (official deployment addresses), and viem.
