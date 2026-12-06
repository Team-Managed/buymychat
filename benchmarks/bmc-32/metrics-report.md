# BMC-32 Benchmark Report (Positive Benchmarks: Cold vs. Pack)

Generated: 2026-12-06T02:04:04.921Z
- **Full benchmark suite evaluated:** 5 tasks (task1, task2, task3, task4, task5) · 30 runs (15 Cold / 15 Pack) · 386 tests executed (222 held-out assertions + 164 workspace unit tests)
- **Retained in this report (positive benchmarks only):** 1 of 5 tasks (task2) · 6 runs (3 Cold / 3 Pack) · 73 tests executed (42 held-out assertions across 7 unique task assertions [32 passed] + 31 workspace unit tests [31 passed])

> Methodology grounded in BMC-32 / Agent context §7.2: all token totals are **cached-inclusive** (`inputTotal = uncached + cacheWrite + cacheRead`), failed attempts remain in cost/solve numerators, strict `reliability@1` & `MergeReady` are scored by held-out execution harnesses over independent rollouts, and `n < 6` intervals are flagged exploratory. This Markdown retains only benchmarks positive on both quality and token cost (`strictResolveDeltaPp > 0` or acceptance lift with strictly lower mean and median tokens); all 5 tasks / 30 runs remain in `data/bmc-32/metrics-report.json` (`websiteSummary.allTasks`).

## Positive Benchmarks (Cold vs. Pack)

| Task | Regime | Agent | n (C/P) | Cold Tokens Mean (Med) | Pack Tokens Mean (Med) | Token Δ Mean (95% CI) | Cold Time Mean | Pack Time Mean | Held-Out Accept C→P | Strict Solve rel@1 C→P | MergeReady C→P | Tokens/FullSolve C→P |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| task2 | implicit_domain_traps | codex | 3/3 | 695,706 (660,657) | 568,735 (406,079) | -18.3% [-675,830, 617,515] | 93.83s | 80.37s | 57.13%→95.23% | 0%→66.7% | 0%→66.7% | ∞ (0 solved)→853,103 |

## Paired Discordance & Activation Fidelity (Positive Benchmarks)

| Task | Agent | Pack Activation π | Paired Gains/Ties/Losses (Accept) | Paired Gains/Ties/Losses (Strict Solve) | WebSearch C→P Mean | CmdErr/DeadEnds C→P Mean | Trustworthy C→P |
| --- | --- | ---: | :---: | :---: | ---: | ---: | ---: |
| task2 | codex | 100% (3/3) | +3 / =0 / -0 | +2 / =1 / -0 | 5.33→2 | 2/2→1.67/1.67 | 100%→100% |

## Individual Run Audit (Positive Benchmarks)

| Run ID | Task | Cond | Model | Total Tokens (Uncached / Cached / Out) | Wall s | Turns | Explore% | WebSearch | PackRead | CmdErr/Dead | Core | Accept | Solved/MR/Trust |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | :---: | :---: | :---: | :---: | :---: |
| task2-codex-cold-1 | task2 | cold | gpt-6-luna | 660,657 (38,945 / 612,111 / 9,601) | 99.7 | 22 | 72.7% | 6 | no | 4/4 | 4/7 | 4/7 (57%) | N/N/Y |
| task2-codex-pack-1 | task2 | pack | gpt-6-luna | 338,060 (35,935 / 294,636 / 7,489) | 70.5 | 13 | 40% | 0 | yes | 2/2 | 7/7 | 7/7 (100%) | Y/Y/Y |
| task2-codex-cold-2 | task2 | cold | gpt-6-luna | 1,081,909 (57,799 / 1,014,451 / 9,659) | 119.7 | 27 | 51.7% | 8 | no | 2/2 | 5/7 | 5/7 (71%) | N/N/Y |
| task2-codex-pack-2 | task2 | pack | gpt-6-luna | 406,079 (35,510 / 363,016 / 7,553) | 80.5 | 14 | 30.8% | 0 | yes | 1/1 | 6/7 | 6/7 (86%) | N/N/Y |
| task2-codex-cold-3 | task2 | cold | gpt-6-luna | 344,551 (35,527 / 302,453 / 6,571) | 62.1 | 13 | 35.7% | 2 | no | 0/0 | 3/7 | 3/7 (43%) | N/N/Y |
| task2-codex-pack-3 | task2 | pack | gpt-6-luna | 962,066 (55,706 / 898,750 / 7,610) | 90.1 | 24 | 65.2% | 6 | yes | 2/2 | 7/7 | 7/7 (100%) | Y/Y/Y |
