# BMC-32: Benchmark: the same task with and without a bought Pack

- **Status:** Todo
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** Graph
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-32-benchmark-the-same-task-with-and-without-a`
- **Linear:** https://linear.app/buymychat/issue/BMC-32/benchmark-the-same-task-with-and-without-a-bought-pack

The pitch claims a bought Pack saves tokens and time. We only say that if we measure it.

The numbers appear in the demo video, so the runs finish by 13:00 IST (E1). If they aren't measured by then, the video and README say nothing about savings.

**Done when**

* One task (for example, set up an x402 paywall on Hedera) is run in two fresh Claude Code chats: one cold, one with our Pack installed.
* For each run we record total tokens, wall-clock time, and errors or dead ends hit.
* The numbers go in the README and the demo video as measured, even if the gain is small.

<details>
<summary>Agent notes</summary>


**Method:**

* **Task:** "Add an x402 paywall to a route on Hedera testnet using Blocky402." It's a real task for us, and it's exactly what our first listing sells.
* **Runs:** two fresh Claude Code chats, same model, same prompt. Run A starts cold. Run B starts with the Pack of `x402-hedera-blocky402.kunal.buymychat.eth` installed as a skill: through [BMC-77](BMC-77.md)'s install path (`.claude/skills/...`) if it has merged, so the run measures what buyers get, otherwise the Pack's Markdown copied into `.claude/skills/` by hand.
* **Buying it:** if we buy the Pack for this, it's our own test buy. Label it as ours wherever revenue is shown (E3).
* **Measure:**
  * tokens, from `message.usage` in the chat files (the [BMC-10](BMC-10.md) parser keeps it). `Turn.usage` is counted once per assistant message, because Claude Code repeats a message's usage on every record of that message. `usage.input` includes cached prompt tokens (`input_tokens + cache_creation_input_tokens + cache_read_input_tokens`). Compare totals on that basis, not on raw `input_tokens`, which with prompt caching covers only the uncached tail (Agent context 7.2)
  * wall-clock time, from timestamps
  * errors and dead ends hit, counting tool errors and reverts

**Report:** a small table in the README and a slide in the video, with the exact numbers. One run each is a sample of one, so say that.

</details>

## Commit plan

None in this ticket. [BMC-34](BMC-34.md) adds the table to the README (`BMC-34: add benchmark results`).

## Comments

**Kunal**, 2026-12-04 16:58 UTC:

> **Usage numbers from the vault (Agent context 7.2, changed in BMC-10)**
>
> `Turn.usage` is counted once per assistant message, because Claude Code repeats a message's usage on every record of that message.
>
> `usage.input` includes cached prompt tokens: `input_tokens + cache_creation_input_tokens + cache_read_input_tokens`. Compare totals on that basis, not on raw `input_tokens`, which with prompt caching covers only the uncached tail.

**Kunal**, 2026-12-05 20:03 UTC:

> Description updated Dec 6 (coordination session) to match Agent context §9 and the work plan: "feature pack" is now Pack (title too), the runs finish by 13:00 IST for the video, the Pack installs as a skill, and the usage-counting note is folded in. Older comments are folded in; where they disagree, the description wins.
