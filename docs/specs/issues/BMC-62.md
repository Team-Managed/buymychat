# BMC-62: Web: upload chats and publish a listing at /sell/new

- **Status:** Duplicate (canceled 2026-12-05)
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** UI, Face
- **Assignee:** Tyra
- **Created:** 2026-12-05
- **Branch:** `kunal/bmc-62-web-upload-chats-and-publish-a-listing-at`
- **Linear:** https://linear.app/buymychat/issue/BMC-62/web-upload-chats-and-publish-a-listing-at-sellnew

Kunal, Dec 5: a creator who only uses the website can sell end to end. They upload their chat files, review what we found, and publish, without installing anything. This replaces the local-only creator studio ([BMC-40](BMC-40.md)) and graph explorer ([BMC-17](BMC-17.md)). The flow is the same; it now runs in the hosted app, in the creator's own browser.

The core promise: **raw chats never reach our server.** The browser reads the files, applies the redaction rules, and sends only rule-redacted text to our model routes. Drafts stay in the browser until the creator approves them (Agent context §7.16).

**Done when** `/sell/new` has these steps:

1. **Upload.** Pick or drop `.jsonl` files. On Chrome, a whole folder works too. Show where Claude Code keeps them (`~/.claude/projects/<project-folder>/`, and `Cmd+Shift+.` shows hidden folders in the macOS picker). Every file is read in the browser. Show the session list: title, date, turns, tokens.
2. **Redaction review.** Show each session before and after, with every removed span highlighted with its reason. The creator can add a redaction by selecting text, or restore a false positive. Turns the model couldn't check are marked "not AI-checked" (from [BMC-10](BMC-10.md)'s `unreviewedTurnIds`).
3. **Graph review.** Features with their sessions and their Decision, Dead end and Fix nodes. Each node shows its body and the quotes that will be published. Approve, reject, edit the title and body. A simple graph view is welcome, because judges like seeing the graph, but a list is enough.
4. **Price and publish.**
   * Pick or create the project (default `<package>.<owner>`), the listing label, the Ask and pack prices, and tags.
   * Preview the exact content that will be uploaded and the exact ENS records.
   * Publish signs `POST /api/publish` with the browser's device key (no popup), then writes the ENS records with MetaMask ([BMC-60](BMC-60.md)).
5. **Done.** The listing link, a line to share, and the `vault` and MCP commands that do the same thing.

Drafts live in IndexedDB, so a reload or a closed tab doesn't lose work. A "Delete drafts" button clears them.

<details>
<summary>Agent notes</summary>


**Depends on:**

* the browser-safe vault code ([BMC-58](BMC-58.md)): parse, rules, extraction objects, signing
* the browser device and its approval ([BMC-43](BMC-43.md)): signs model calls and the publish
* listing records ([BMC-60](BMC-60.md))
* a name: claimed ([BMC-59](BMC-59.md)) or the creator's own

Until [BMC-58](BMC-58.md) lands, build the screens against a fixture. Don't copy vault code into `apps/web`.

**Model calls** go to `/api/model/redact` and `/api/model/extract`, signed by the browser device, under the same per-creator and global token caps (Agent context §7.11). Show the 503/422 errors in plain words ("daily limit reached, try tomorrow").

**Reuse from** [BMC-40](BMC-40.md)'s spec: the step layout, the redaction span contract (`RedactionSpan[]`, Agent context §7.2), the open-market project rules, and "if the upload fails, stop before any ENS write".

**Limits to show up front:** 512 KB per publish request, 20 features per creator (Agent context §6). Split a big feature, or say plainly why it was refused.

**Privacy copy** goes on the upload step: "Your files stay in this browser. Only redacted text is sent for review."

**Demo:** this is scene 2 of the video ([BMC-35](BMC-35.md)). Keep the happy path fast.

**Components:** the UI kit ([BMC-37](BMC-37.md): `EnsName`, `Price`, `SyntheticBadge`, `NodeTypeChip`, `CopyCommand`, `EmptyState`).

</details>

### Commit plan

1. `BMC-62: sell flow layout and step navigation`
2. `BMC-62: upload step reads files in the browser`
3. `BMC-62: redaction review with spans, add and restore`
4. `BMC-62: run extraction through the model routes; drafts in IndexedDB`
5. `BMC-62: graph review: approve, reject, edit`
6. `BMC-62: price and publish: store upload, then ENS records`
7. `BMC-62: done screen and error states`

## Comments

**Kunal**, 2026-12-05 14:05 UTC:

> From BMC-57 (PR #21, Agent context §7.16): the feature's own `feature` node has to be approved before publishing, because the store takes the listing title from it. The CLI refuses to publish without it. In `/sell/new`'s graph review, show the feature node (its title is the listing title) and require it to be approved before the publish step unlocks.

**Kunal**, 2026-12-05 14:07 UTC:

> From BMC-69 (Agent context §7.16): a listing's feature node is created at ingest, from a title (`ExtractOptions.featureTitle`). In `/sell/new`, ask for the listing title before extraction and create the feature node from it. Then, in graph review, the creator approves that feature node along with the others.

**Kunal**, 2026-12-05 17:22 UTC:

> Merged into BMC-63 on Dec 5 (Kunal with Tyra). `/sell` is the only creator page, so there's no `/sell/new`. Every step from this ticket (upload, redaction review, graph review, price and publish, done screen) is now in BMC-63's description and commit plan.
