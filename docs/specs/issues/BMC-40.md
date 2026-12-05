# BMC-40: Creator studio: sessions, redaction review, approve, publish

- **Status:** Canceled (canceled 2026-12-05)
- **Milestone:** Day 2 · Sat Dec 5: Revenue
- **Labels:** UI, Face
- **Assignee:** Tyra
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-40-creator-studio-sessions-redaction-review`
- **Linear:** https://linear.app/buymychat/issue/BMC-40/creator-studio-sessions-redaction-review-approve-publish

> [!IMPORTANT]
> **Dec 5 update: open market.**
>
> * At publish, the creator picks or creates a project: an ENS name, by default `<package>.<owner>`.
> * Show the project's members, from its `eth.buymychat.members` record.
> * A creator who doesn't own the project must be listed in that record, or the publish is refused.
> * Write `eth.buymychat.project` on the listing.
>
> See Agent context §6 and §7.8.

> [!IMPORTANT]
> **Dec 5 update (cloud store,** [BMC-47](BMC-47.md)). Publishing now has two steps: `vault publish <featureId>` uploads the feature's approved nodes, edges and quotes to the cloud store, and then the ENS records are written.
>
> * Preview exactly what will be uploaded, next to the ENS records.
> * Show each node's provenance quotes in the approve step. They get published with the node, and nobody has reviewed them one by one before.
> * If the upload fails, stop before any ENS write.
> * Blocked by [BMC-47](BMC-47.md).

This is demo scene 2. A creator turns this project's chats into a listing in four steps, and sees exactly what was removed before anything leaves the machine.

**Done when** `/studio` (local only, never deployed) has these steps:

1. **Sessions:** lists this project's sessions with title, date, turn count and tokens, each with a checkbox. It reads only this repo's transcript folder.
2. **Redaction review:** shows each session before and after, side by side or inline. Every removed span is highlighted with its reason: email, path, key, account ID or dropped tool result. The creator can select text to add a redaction, or restore a false positive.
3. **Graph review:** shows features with their sessions and nodes. The creator can approve, reject, edit titles and bodies, and merge or split features. This step reuses the [BMC-17](BMC-17.md) graph view.
4. **Price and publish:**
   * Set the Ask price, the pack price and tags.
   * "Synthetic" is read-only, taken from the data.
   * Preview the exact ENS records that will be written.
   * Publish writes them, then shows the ENS name and the transaction link.

Then a done screen with the listing link and a line to share.

<details>
<summary>Agent notes</summary>


**Where:** `apps/web/app/studio/`.

* The route group is guarded by `BUYMYCHAT_LOCAL=1` and returns 404 otherwise, so it can't be deployed by mistake.
* Server actions or route handlers call `packages/vault` functions directly.

**Contract addition:** `redact()` now also returns `RedactionSpan[]` (`{ turnId, start, end, kind, reason }`), so the UI can show the diff. This is added to Agent context section 7.2 and to [BMC-10](BMC-10.md).

**Manual edits:** manual redactions and restores are saved in `data/redactions.json` (gitignored), and the parser applies them on its next run.

**Publish:** uses `publishListing()` from [BMC-16](BMC-16.md). Show progress, and show the error if the ENS write fails.

[BMC-26](BMC-26.md): the human review of the planning chat happens on this screen. Record who reviewed it and when.

**Demo:** scene 2 of the video ([BMC-35](BMC-35.md)) is recorded here. Keep the happy path fast and clear.

</details>

### Commit plan

1. `BMC-40: add studio layout and step navigation`
2. `BMC-40: add sessions step`
3. `BMC-40: add redaction diff view`
4. `BMC-40: save manual redactions and restores`
5. `BMC-40: add graph review step`
6. `BMC-40: add price and publish step`
7. `BMC-40: add done screen`

## Comments

**Kunal**, 2026-12-04 16:58 UTC:

> **Redaction output the studio should show (from BMC-10)**
>
> - **Not-reviewed turns:** `redactWithPii` and `redactSession` return `unreviewedTurnIds` and `reviewError`. Turns the model didn't review keep the rules-only result, so show them as "not AI-checked".
> - **Span positions:**
>   - Text spans' `start` and `end` point into the redacted text.
>   - Spans for `toolInput` and `cwdRel` have `start = end = 0` and name the field in `reason`, for example `toolInput.command: ...`.
>   - The model's findings have reasons that start with `Model: person_name` or `Model: client_detail`.
> - **Names the model never redacts:** the project's own name (from `package.json`) and the names in `data/keep.json`, a gitignored JSON array kept per creator. The studio could let the creator edit both `data/keep.json` and `data/redactions.json`. Rules in `data/redactions.json` remove a name every time.

**Kunal**, 2026-12-05 03:24 UTC:

> **Dec 5: publishing uses device login** (Agent context §7.15, BMC-54; updated after the BMC-53/54/55 session)
>
> **Device key.** The studio's publish step signs with the device key in `~/.config/buymychat/cli.json`. The folder has mode 0700 and the file 0600. This replaces `CREATOR_EVM_PRIVATE_KEY`, and no wallet key goes in `.env`.
>
> **Approving a device.** `vault login` serves the approval page on `127.0.0.1` until BMC-43's dashboard exists.
> - The owner signs `AuthorizeDevice` in MetaMask.
> - The CLI registers it at `POST /api/devices`, where it's stored in Neon.
> - Only that signature counts as approval. The funding transaction doesn't.
>
> **Revoking a device.** Sign `RevokeDevice` and send it to `POST /api/devices/revoke`.
>
> The studio should either link to `vault login` or run the same flow.

**Kunal**, 2026-12-05 08:08 UTC:

> Canceled on Dec 5 (Kunal approved, from Tyra's request). The studio was local-only and never deployed, but Kunal now wants every flow, selling included, to work from the website too. Its job moved into the hosted app:
>
> * **BMC-62:** upload chats at `/sell/new`, with redaction review, graph review, price and publish. It's the same four steps, running in the creator's browser. Raw chats never reach our server.
> * **BMC-63:** `/start` onboarding and the `/sell` dashboard.
> * **CLI and MCP:** BMC-57 (`vault review`), BMC-60 (listing ENS records from the creator's own wallet) and BMC-65 (MCP seller tools).
>
> Everything useful here carries over to BMC-62: the step layout, `RedactionSpan[]`, the project rules, "stop before any ENS write if the upload fails", and the demo scene. The full plan is in Agent context §7.16.
