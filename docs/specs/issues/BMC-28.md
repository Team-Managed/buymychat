# BMC-28: Decide on a third sponsor SDK: ParticleCS or Tachi

- **Status:** Done (completed 2026-12-05)
- **Milestone:** Day 2 · Sat Dec 5: Revenue
- **Labels:** Stretch
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-28-decide-on-a-third-sponsor-sdk-particlecs-or`
- **Linear:** https://linear.app/buymychat/issue/BMC-28/decide-on-a-third-sponsor-sdk-particlecs-or-tachi

Teams can use up to three sponsor SDKs. Decide **Saturday night**, and only if Hedera and ENS are done.

* **ParticleCS (Bloxchain), $1k / $500 / $250:** a governed buyer wallet with an on-chain spend cap. The demo needs one allowed purchase and one rejected purchase. Also needs the Bloxchain feedback form.
* **Tachi, $1k / $500 / $250:** an x402 and ERC-8004 agent marketplace on Bitcoin Signet. Closest to our idea, but it adds a second chain.

**Done when** we've picked one or explicitly skipped both, and noted why here.

<details>
<summary>Agent notes</summary>


**Decide by:** Sat Dec 5, around 10 pm IST, and only if [BMC-22](BMC-22.md), [BMC-23](BMC-23.md) and [BMC-24](BMC-24.md) are done or nearly done.

**ParticleCS fit:** the buyer MCP's spend cap moves on-chain into a Bloxchain governed account. The demo shows one purchase allowed and one over-limit purchase rejected on-chain. It needs `@bloxchain/contracts` and `@bloxchain/sdk`, the official deployment addresses, a 2 to 4 minute demo video, and their feedback form. Their workshop is Fri Dec 4, 9:30 pm IST.

**Tachi fit:** a second payment path for the knowledge agent, using x402 on Bitcoin Signet plus ERC-8004 discovery. It needs a Solidity contract deployed on Tachi and a working end-to-end flow.

**Default:** skip both unless someone is free on Saturday night. Two prize targets done well beat three done badly.

</details>

## Comments

**Kunal**, 2026-12-05 03:21 UTC:

> Decided Dec 5 (Kunal): **ParticleCS** is our third partner. Work moves to BMC-55.
>
> Why:
>
> * **Fit:** a Bloxchain governed account holds a creator's ENS name on Sepolia. A device role may update listing records, while a name transfer or a payout-address change is rejected on-chain. That gives the prize its "allowed and rejected action" and protects creator identity in the open market.
> * **Not the buyer spend cap:** Bloxchain isn't deployed on Hedera (Sepolia, Base and other EVM chains are). Its docs say a person or broadcaster submits actions, and it has allowlists and time locks but no per-agent spending caps. Buyer spending limits are handled by Hedera-native pocket wallets instead (BMC-53).
> * **Tachi:** it's EVM on Bitcoin Signet, a second chain outside our Hedera and Sepolia stack.
> * **Uniswap:** no fit; our flow has no swaps.
>
> Prize requirements are copied into BMC-55: official deployment addresses, a governed account on a supported network, a 2 to 4 minute video showing an allowed and a rejected action, and `FEEDBACK.md` plus their feedback form.
