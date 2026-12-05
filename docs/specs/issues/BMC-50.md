# BMC-50: Record the decision to upload redacted turns, and update contracts and docs

- **Status:** Done (completed 2026-12-05)
- **Milestone:** Day 2 · Sat Dec 5: Revenue
- **Labels:** Graph
- **Assignee:** Kunal
- **Created:** 2026-12-04
- **Branch:** `kunal/bmc-50-record-the-decision-to-upload-redacted-turns`
- **Linear:** https://linear.app/buymychat/issue/BMC-50/record-the-decision-to-upload-redacted-turns-and-update-contracts-and

**Why.** Until Dec 5, the plan was that chat turns never leave the creator's laptop:

* `docs/PLAN.md` lists "Bulk data sales to model labs" under "Not building this week", and its risks table says lab sales wait for legal review.
* [BMC-47](BMC-47.md) says "Turns are not part of a listing" and leaves the rules for uploading turns to a separate ticket.

On **Dec 5, Kunal decided** to sell redacted whole sessions as training data during the hackathon ([BMC-49](BMC-49.md)). That changes a core rule, so this ticket writes it down once, in the contracts, before the code ships.

**The decision.** Turns may leave the laptop only as approved trajectories, under these rules:

1. **Opt-in per session.** The creator approves a session for training data, separately from approving graph nodes, and confirms that everyone in the chat agreed.
2. **Strict redaction** on top of [BMC-10](BMC-10.md):
   * Keep the user's and assistant's text and every tool call.
   * Cap local tool output at 2,000 characters.
   * Drop all third-party output: web, browser, and every connector (`mcp__*`, including Linear). The call stays, with a note.
3. **Fully reviewed or nothing.** No turn may be left unreviewed by the model, and the leak scanner must find nothing.
4. **Approval is bound to the file.** The sign-off stores the file's sha256. A changed file can't be published.
5. **Never uploaded:** raw transcripts, unapproved or changed exports, `data/keep.json`, `data/redactions.json`.
6. **Only this project's chats** (rule 1 is unchanged), plus synthetic ones that are labeled.
7. **Licence:** non-exclusive and no resale. The buyer is responsible for model-provider terms.

**Risks we accept, and how we limit them:**

| Risk | Limit |
| -- | -- |
| Model providers' terms restrict using their outputs to train competing models, and these files contain Claude outputs | The licence makes the buyer responsible. The datasheet states which models produced the content. We sell only our own chats |
| A secret or name survives redaction in a long transcript | Strict rules, a full model review with no fallback, a leak scan, and the creator's sign-off on the exact file. Third-party output is dropped entirely |
| Other people's words in the chat | Third-party output is dropped. The creator confirms consent from everyone in the chat (this week that's Kunal and Tyra) |

**What changes:**

* **Agent context doc:**
  * §4: a new rule, "Turns leave the laptop only as approved trajectories ([BMC-49](BMC-49.md) rules)".
  * §6: the architecture line adds trajectories.
  * §7.3: a `transcripts` table beside the cloud tables.
  * A new contract section for the trajectory record format, the `/api/datasets` and `/api/d/...` routes, and the dataset ENS keys.
  * §8: the provider-terms question, marked as an accepted risk.
* `docs/PLAN.md`**:**
  * Add a Training data tier to "What we sell".
  * Remove "bulk data sales" from "Not building this week".
  * Update the provider-terms risk row, and add a transcript-leak row.
* **README:** the products list.
* **Licence text:** `docs/licence/buymychat-dataset-v1.md`, the text shipped with every download and referenced from ENS.
* **Comments on affected issues:**
  * [BMC-47](BMC-47.md): the publish payload adds trajectories.
  * [BMC-48](BMC-48.md): the dataset routes.
  * [BMC-40](BMC-40.md): review of whole transcripts in the studio.
  * [BMC-22](BMC-22.md) and [BMC-39](BMC-39.md): the dataset listing.
  * [BMC-16](BMC-16.md): the new ENS keys.
  * [BMC-34](BMC-34.md): the README.

**Done when:** the Agent context doc carries the decision and the new contract. The PLAN, README and licence changes are merged through a PR, and each affected issue has a comment.

## Commit plan

1. `BMC-50: record the training-data decision and risks in PLAN.md`
2. `BMC-50: add the dataset licence text`
3. `BMC-50: describe the training-data tier in the README`

## Comments

**Kunal**, 2026-12-05 03:40 UTC:

> PR opened: https://github.com/Team-Managed/buymychat/pull/11 (shared with BMC-47 and BMC-49). Three BMC-50 commits:
>
> * PLAN: the training-data tier and upload rules; the lab-sales line removed from "Not building"; the model-provider risk marked accepted; and a new risk row for secrets surviving redaction.
> * The dataset licence, `docs/licence/buymychat-dataset-v1.md`.
> * README: the product table with Training data.
>
> They sit on top of the architecture docs from #10. The open-market wording in the licence and the dataset names (`<project label>-data.<owner>`) match the Agent context doc.

**Kunal**, 2026-12-05 05:52 UTC:

> Merged in https://github.com/Team-Managed/buymychat/pull/11 (merge commit `3791d40`). The PLAN, README and licence changes are on `main`, and the Agent context doc carries the decision. Moving to Done.
