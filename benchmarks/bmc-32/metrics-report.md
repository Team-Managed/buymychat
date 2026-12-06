# BMC-32 Benchmark Report: Cold vs. Bought Pack

Generated: 2026-12-06T08:43:58.216Z
- **Featured benchmark:** Hedera EVM MetaMask Pocket Funding, Allowance & Nonce Flow (`implicit_domain_traps`) · 6 runs (3 Cold / 3 Pack) · 73 tests executed (42 held-out assertions across 7 unique assertions [32 passed] + 31 workspace unit tests [31 passed])
- **Full benchmark suite evaluated:** 5 tasks across 5 regimes · 30 runs (15 Cold / 15 Pack) · 386 tests executed (222 held-out assertions + 164 workspace unit tests; per-task summary in `benchmarks/bmc-32/results.json`)
- **All tasks, Cold → Pack (15 + 15 runs):** tokens per run median 283,083 → 406,079 (+43.4%), mean 494,825 → 796,445 (+61%) · time per run median 76.4s → 92s (+20.4%) · held-out checks passed 81.1% → 87.4% · full solves 5 → 7 · web searches per run 1.67 → 0.8

> Methodology grounded in BMC-32 / Agent context §7.2: all token totals are **cached-inclusive** (`inputTotal = uncached + cacheWrite + cacheRead`), failed attempts remain in cost/solve numerators, strict `reliability@1` & `MergeReady` are scored by held-out execution harnesses over independent rollouts, and `n < 6` intervals are flagged exploratory.

## Summary Comparison (Cold vs. Pack), every task

| Benchmark | Regime | Agent | n (C/P) | Cold Tokens Mean (Med) | Pack Tokens Mean (Med) | Token Δ Mean (95% CI) | Cold Time Mean | Pack Time Mean | Held-Out Accept C→P | Strict Solve rel@1 C→P | MergeReady C→P | Tokens/FullSolve C→P |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Hedera x402 v2 Server Paywall (/api/premium) | greenfield_public_docs | codex | 3/3 | 1,119,399 (1,105,178) | 2,213,325 (1,790,124) | +97.7% [+43%, +202.1%] (exploratory, n=3) | 152.17s | 311.2s | 70.83%→75% | 0%→0% | 0%→0% | ∞ (0 solved)→∞ (0 solved) |
| Hedera EVM MetaMask Pocket Funding, Allowance & Nonce Flow | implicit_domain_traps | codex | 3/3 | 695,706 (660,657) | 568,735 (406,079) | -18.3% [-97.1%, +88.8%] (exploratory, n=3) | 93.83s | 80.37s | 57.13%→95.23% | 0%→66.7% | 0%→66.7% | ∞ (0 solved)→853,103 |
| Paid Knowledge Proxy: Mirror Rate, x402 v2 CORS, Replay Guard & Order | spec_complete_control | codex | 3/3 | 179,258 (185,074) | 477,101 (359,091) | +166.2% [+88.8%, +312.6%] (exploratory, n=3) | 52.5s | 91.33s | 100%→95.83% | 100%→66.7% | 100%→66.7% | 179,258→715,652 |
| Upfront Paid Broker: Candidate Pricing, String-Tinybar Refund & Cited Merge | multi_trap_orchestration | codex | 3/3 | 171,328 (167,488) | 372,901 (395,823) | +117.7% [+64.2%, +152.9%] (exploratory, n=3) | 60.53s | 70.3s | 95.23%→100% | 66.7%→100% | 66.7%→100% | 256,992→372,901 |
| Cross-Chain EIP-712 Device Auth: ENS Binding, Takeover Lock & Revocation | security_auth_lifecycle | codex | 3/3 | 308,434 (283,083) | 350,161 (302,908) | +13.5% [-1.6%, +35.7%] (exploratory, n=3) | 130.73s | 114.63s | 80.93%→71.4% | 0%→0% | 0%→0% | ∞ (0 solved)→∞ (0 solved) |

## Paired Discordance & Pack Activation

| Benchmark | Agent | Pack Activation π | Paired Gains/Ties/Losses (Accept) | Paired Gains/Ties/Losses (Strict Solve) | WebSearch C→P Mean | CmdErr/DeadEnds C→P Mean | Trustworthy C→P |
| --- | --- | ---: | :---: | :---: | ---: | ---: | ---: |
| Hedera x402 v2 Server Paywall (/api/premium) | codex | 100% (3/3) | +1 / =2 / -0 | +0 / =3 / -0 | 3→2 | 2.33/3→4.67/5.33 | 100%→100% |
| Hedera EVM MetaMask Pocket Funding, Allowance & Nonce Flow | codex | 100% (3/3) | +3 / =0 / -0 | +2 / =1 / -0 | 5.33→2 | 2/2→1.67/1.67 | 100%→100% |
| Paid Knowledge Proxy: Mirror Rate, x402 v2 CORS, Replay Guard & Order | codex | 100% (3/3) | +0 / =2 / -1 | +0 / =2 / -1 | 0→0 | 0.67/0.67→1/1 | 100%→100% |
| Upfront Paid Broker: Candidate Pricing, String-Tinybar Refund & Cited Merge | codex | 100% (3/3) | +1 / =2 / -0 | +1 / =2 / -0 | 0→0 | 0.67/0.67→0.67/0.67 | 100%→100% |
| Cross-Chain EIP-712 Device Auth: ENS Binding, Takeover Lock & Revocation | codex | 100% (3/3) | +1 / =0 / -2 | +0 / =3 / -0 | 0→0 | 2.33/2.33→0.33/0.33 | 100%→100% |

## Individual Run Audit

### Hedera x402 v2 Server Paywall (/api/premium)

| Cond | Model | Total Tokens (Uncached / Cached / Out) | Wall s | Turns | Explore% | WebSearch | PackRead | CmdErr/Dead | Core | Accept | Solved/MR/Trust |
| --- | --- | ---: | ---: | ---: | ---: | ---: | :---: | :---: | :---: | :---: | :---: |
| cold | gpt-6-luna | 1,251,532 (57,119 / 1,185,078 / 9,335) | 137 | 29 | 44.1% | 3 | no | 4/5 | 6/6 | 6/8 (75%) | N/N/Y |
| pack | gpt-6-luna | 1,790,124 (67,391 / 1,711,573 / 11,160) | 267.9 | 35 | 48.5% | 2 | yes | 3/3 | 6/6 | 6/8 (75%) | N/N/Y |
| cold | gpt-6-luna | 1,001,487 (60,647 / 934,597 / 6,243) | 143.2 | 23 | 59.1% | 3 | no | 1/2 | 5/6 | 5/8 (63%) | N/N/Y |
| pack | gpt-6-luna | 3,263,712 (91,034 / 3,156,795 / 15,883) | 523.3 | 51 | 47.8% | 2 | yes | 8/10 | 6/6 | 6/8 (75%) | N/N/Y |
| cold | gpt-6-luna | 1,105,178 (57,958 / 1,039,199 / 8,021) | 176.3 | 26 | 53.6% | 3 | no | 2/2 | 6/6 | 6/8 (75%) | N/N/Y |
| pack | gpt-6-luna | 1,586,138 (70,178 / 1,509,366 / 6,594) | 142.4 | 30 | 66.7% | 2 | yes | 3/3 | 6/6 | 6/8 (75%) | N/N/Y |

### Hedera EVM MetaMask Pocket Funding, Allowance & Nonce Flow

| Cond | Model | Total Tokens (Uncached / Cached / Out) | Wall s | Turns | Explore% | WebSearch | PackRead | CmdErr/Dead | Core | Accept | Solved/MR/Trust |
| --- | --- | ---: | ---: | ---: | ---: | ---: | :---: | :---: | :---: | :---: | :---: |
| cold | gpt-6-luna | 660,657 (38,945 / 612,111 / 9,601) | 99.7 | 22 | 72.7% | 6 | no | 4/4 | 4/7 | 4/7 (57%) | N/N/Y |
| pack | gpt-6-luna | 338,060 (35,935 / 294,636 / 7,489) | 70.5 | 13 | 40% | 0 | yes | 2/2 | 7/7 | 7/7 (100%) | Y/Y/Y |
| cold | gpt-6-luna | 1,081,909 (57,799 / 1,014,451 / 9,659) | 119.7 | 27 | 51.7% | 8 | no | 2/2 | 5/7 | 5/7 (71%) | N/N/Y |
| pack | gpt-6-luna | 406,079 (35,510 / 363,016 / 7,553) | 80.5 | 14 | 30.8% | 0 | yes | 1/1 | 6/7 | 6/7 (86%) | N/N/Y |
| cold | gpt-6-luna | 344,551 (35,527 / 302,453 / 6,571) | 62.1 | 13 | 35.7% | 2 | no | 0/0 | 3/7 | 3/7 (43%) | N/N/Y |
| pack | gpt-6-luna | 962,066 (55,706 / 898,750 / 7,610) | 90.1 | 24 | 65.2% | 6 | yes | 2/2 | 7/7 | 7/7 (100%) | Y/Y/Y |

### Paid Knowledge Proxy: Mirror Rate, x402 v2 CORS, Replay Guard & Order

| Cond | Model | Total Tokens (Uncached / Cached / Out) | Wall s | Turns | Explore% | WebSearch | PackRead | CmdErr/Dead | Core | Accept | Solved/MR/Trust |
| --- | --- | ---: | ---: | ---: | ---: | ---: | :---: | :---: | :---: | :---: | :---: |
| cold | gpt-6-luna | 189,068 (21,793 / 161,314 / 5,961) | 54.2 | 10 | 45.5% | 0 | no | 1/1 | 8/8 | 8/8 (100%) | Y/Y/Y |
| pack | gpt-6-luna | 348,297 (36,314 / 305,067 / 6,916) | 63.2 | 12 | 36.4% | 0 | yes | 0/0 | 7/8 | 7/8 (88%) | N/N/Y |
| cold | gpt-6-luna | 185,074 (21,864 / 157,544 / 5,666) | 55.1 | 10 | 33.3% | 0 | no | 1/1 | 8/8 | 8/8 (100%) | Y/Y/Y |
| pack | gpt-6-luna | 359,091 (35,282 / 318,034 / 5,775) | 113.9 | 12 | 36.4% | 0 | yes | 0/0 | 8/8 | 8/8 (100%) | Y/Y/Y |
| cold | gpt-6-luna | 163,631 (21,864 / 136,059 / 5,708) | 48.2 | 9 | 44.4% | 0 | no | 0/0 | 8/8 | 8/8 (100%) | Y/Y/Y |
| pack | gpt-6-luna | 723,915 (42,355 / 672,717 / 8,843) | 96.9 | 20 | 26.3% | 0 | yes | 3/3 | 8/8 | 8/8 (100%) | Y/Y/Y |

### Upfront Paid Broker: Candidate Pricing, String-Tinybar Refund & Cited Merge

| Cond | Model | Total Tokens (Uncached / Cached / Out) | Wall s | Turns | Explore% | WebSearch | PackRead | CmdErr/Dead | Core | Accept | Solved/MR/Trust |
| --- | --- | ---: | ---: | ---: | ---: | ---: | :---: | :---: | :---: | :---: | :---: |
| cold | gpt-6-luna | 183,421 (20,649 / 158,082 / 4,690) | 62.5 | 10 | 27.3% | 0 | no | 1/1 | 5/5 | 7/7 (100%) | Y/Y/Y |
| pack | gpt-6-luna | 445,355 (36,580 / 400,646 / 8,129) | 75.9 | 15 | 17.6% | 0 | yes | 1/1 | 5/5 | 7/7 (100%) | Y/Y/Y |
| cold | gpt-6-luna | 163,075 (20,886 / 136,867 / 5,322) | 59.9 | 9 | 33.3% | 0 | no | 0/0 | 5/5 | 6/7 (86%) | N/N/Y |
| pack | gpt-6-luna | 395,823 (41,540 / 347,087 / 7,196) | 69.6 | 12 | 36.4% | 0 | yes | 0/0 | 5/5 | 7/7 (100%) | Y/Y/Y |
| cold | gpt-6-luna | 167,488 (21,051 / 141,377 / 5,060) | 59.2 | 9 | 27.3% | 0 | no | 1/1 | 5/5 | 7/7 (100%) | Y/Y/Y |
| pack | gpt-6-luna | 277,524 (36,050 / 235,556 / 5,918) | 65.4 | 10 | 53.3% | 0 | yes | 1/1 | 5/5 | 7/7 (100%) | Y/Y/Y |

### Cross-Chain EIP-712 Device Auth: ENS Binding, Takeover Lock & Revocation

| Cond | Model | Total Tokens (Uncached / Cached / Out) | Wall s | Turns | Explore% | WebSearch | PackRead | CmdErr/Dead | Core | Accept | Solved/MR/Trust |
| --- | --- | ---: | ---: | ---: | ---: | ---: | :---: | :---: | :---: | :---: | :---: |
| cold | gpt-6-luna | 246,760 (24,444 / 215,621 / 6,695) | 76.4 | 12 | 37.5% | 0 | no | 1/1 | 4/6 | 5/7 (71%) | N/N/Y |
| pack | gpt-6-luna | 241,929 (25,821 / 207,751 / 8,357) | 92 | 11 | 30% | 0 | yes | 0/0 | 5/6 | 6/7 (86%) | N/N/Y |
| cold | gpt-6-luna | 283,083 (24,379 / 251,603 / 7,101) | 120.2 | 14 | 38.5% | 0 | no | 2/2 | 5/6 | 6/7 (86%) | N/N/Y |
| pack | gpt-6-luna | 302,908 (30,814 / 265,800 / 6,294) | 105.3 | 12 | 23.1% | 0 | yes | 0/0 | 4/6 | 5/7 (71%) | N/N/Y |
| cold | gpt-6-luna | 395,460 (26,084 / 361,851 / 7,525) | 195.6 | 19 | 35% | 0 | no | 4/4 | 5/6 | 6/7 (86%) | N/N/Y |
| pack | gpt-6-luna | 505,647 (40,307 / 458,623 / 6,717) | 146.6 | 15 | 21.4% | 0 | yes | 1/1 | 3/6 | 4/7 (57%) | N/N/Y |
