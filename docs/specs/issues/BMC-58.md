# BMC-58: Run the vault's parse, redact, sign and pay code in the browser

- **Status:** Done (completed 2026-12-05)
- **Milestone:** Day 2 · Sat Dec 5: Revenue
- **Labels:** Graph
- **Assignee:** Tyra
- **Created:** 2026-12-05
- **Branch:** `kunal/bmc-58-run-the-vaults-parse-redact-sign-and-pay-code`
- **Linear:** https://linear.app/buymychat/issue/BMC-58/run-the-vaults-parse-redact-sign-and-pay-code-in-the-browser

The web app has to sell and buy end to end, like the CLI and the MCP (Agent context §7.16). The browser can only do that if it runs the same code: parse a transcript, apply the redaction rules, call the model routes, sign requests and pay x402. Right now that code imports `node:fs`, `node:path`, `node:crypto` and `node:sqlite`, so it only runs in Node.

This ticket splits the pure logic from the file and database code. The CLI and the MCP keep working unchanged, and the web app imports the same functions. We don't fork a browser copy.

**Done when**

* `parse`: `parseTranscript(text, { source })` takes the JSONL text and returns turns. `parseSession(path)` stays as a thin file reader around it.
* `redact`: the rule-based pass runs on turns in memory. Keep-list and redaction rules come in as arguments, and file loading moves to a Node-only wrapper.
* Hashing (`sessionId` and the like) uses Web Crypto (`crypto.subtle`) or viem's `sha256`, never `node:crypto`, in the shared path. The hashes must match today's, so existing graphs stay valid.
* `extract`: the step that calls `/api/model/extract` and builds proposed nodes, edges and quotes returns plain objects. Writing them into SQLite is a separate step that only Node runs. The browser keeps the same objects in IndexedDB.
* Model-call signing (`sign.ts`, `api.ts`) and `Publish` signing take a viem account. A key file and a browser key work the same way.
* `@buymychat/wallet` gets a browser entry for the device key (generate it, keep it in IndexedDB as raw bytes, never send it anywhere) and for paying x402 from a pocket. `@hiero-ledger/sdk` runs in browsers.
* Package `exports` give a browser-safe entry (`@buymychat/vault/core`, `@buymychat/wallet/browser`). A test imports it under a non-Node condition, or uses a bundler check, and fails if a `node:` module sneaks in.
* All existing vault and wallet tests pass with no behavior change.

<details>
<summary>Agent notes</summary>


**Why not upload raw files to our server:** raw transcripts hold keys, `.env` contents and names, and we promised they never reach our server. The browser does what the laptop does: rules first, then only rule-redacted text goes to `/api/model/*`.

**Files today (origin/main f11d35a):**

* `parse.ts`, `redact.ts` and `trajectory.ts` import `node:crypto`, `node:fs` and `node:path`.
* `extract.ts` and `publish.ts` import `node:sqlite`.
* `discover.ts` and `cli.ts` are Node only, and stay that way.
* `wallet/src/device.ts` imports `node:fs` and `node:os` for the key file. Split the key logic from the file storage.
* `wallet/src/login.ts` is the local login server. It stays Node only.

**Keep it small:** move code, don't rewrite it. Add a `shortcut:` comment wherever the browser path skips something the CLI does.

**Used by:** the web upload flow (new ticket, linked) and buying from the browser ([BMC-43](BMC-43.md)).

</details>

### Commit plan

1. `BMC-58: parse transcript text without touching the file system`
2. `BMC-58: run rule redaction on in-memory turns`
3. `BMC-58: hash with Web Crypto so the shared path runs in browsers`
4. `BMC-58: return extraction results as objects; SQLite write is a separate step`
5. `BMC-58: device key storage behind an interface; browser entry with IndexedDB`
6. `BMC-58: browser-safe package entries and a test that rejects node: imports`

## Comments

**Kunal**, 2026-12-05 09:45 UTC:

> Dec 5 addition: training data must also be made in the browser (BMC-67). `packages/vault/src/trajectory.ts` imports `node:crypto`, `node:fs` and `node:path` like `parse.ts` and `redact.ts`, so please split its pure parts (allow list, output caps, the review loop, leak scan, sha256) the same way. If that doesn't fit in this PR, leave a note here and BMC-67 will do it.

**Tyra**, 2026-12-05 10:01 UTC (reply):

> Done in the BMC-58 worktree. The pure trajectory logic now lives in `trajectory-core.ts` and is available through `@buymychat/vault/core`: allow-list filtering, output caps, in-memory redaction/review and export, leak scanning, review markdown, and SHA-256. Browser callers can inject the existing browser model caller. The Node `trajectory.ts` wrapper still provides the CLI file writes and approval-file operations.
>
> Validation: vault typecheck and build pass; trajectory and browser import-graph tests pass (8/8); the core import graph contains no Node built-ins. No commit or merge made.

**Tyra**, 2026-12-05 11:12 UTC:

> **What was implemented:**
> - Split browser-safe vault parse, redact, extract and trajectory logic; added wallet browser support and the manual workbench. Vault tests: 66/66; wallet tests: 17/17.
>
> **Additional / changed from the issue:**
> - Added trajectory support per the Dec 5 note and ordered commits by build dependencies; PR range also contains 12 BMC-37/BMC-38 commits. Workbench route follow-up is in BMC-43.
>
> **PR & adapted commit plan (In Review, merge with a merge commit):**
> - PR #18: https://github.com/Team-Managed/buymychat/pull/18 (tyra/bmc-58-run-the-vaults-parse-redact-sign-and-pay-from-the-browser -> main)
> - Commits: 45e9546 (BMC-37 design tokens), 0634809 (BMC-37 brand assets), 427e201 (BMC-37 base components), 9c0e28a (BMC-37 domain components), 1ec8c1c (BMC-37 utility components), 5a04ffe (BMC-37 UI kit), 7134a37 (BMC-38 hero), 5bfc020 (BMC-38 illustrations), 4109cdd (BMC-38 how-it-works), 7b32111 (BMC-38 FAQ/footer), efe09bf (BMC-38 build setup), fd79e4c (BMC-38 access bento), 3c0055c (parse transcript text), 02fd97c (in-memory redaction), ee67481 (extraction/CLI split), 2f757b7 (trajectory core), 9ffb3f8 (wallet browser entry), 4ffd16e (manual workbench).

**Kunal**, 2026-12-05 16:58 UTC:

> **PR #18 reviewed and brought up to date (Kunal's review session, Claude Code, Dec 5)**
>
> * **Merged `main` into the branch** (`8a98b80`, a merge commit, no force-push). Main was 99 commits ahead, and four files conflicted:
>   * `extract.ts` keeps the split. BMC-69's `featureTitle` moved into `extract-core.ts` and `extract-node.ts`, and BMC-69's test passes against `extract-node.ts`.
>   * `wallet/package.json` keeps both sides' exports.
>   * `x402.ts`: main's broker refund would have pulled Node modules into `@buymychat/wallet/browser`, so `deviceClient` now lives in `x402.ts` and `pocket.ts` re-exports it.
>   * `pnpm-lock.yaml` was rebuilt from main's version.
> * `838f1f4`: 17 agents tests had been failing since this branch changed `signPublish` and `signModelCall` to take a viem account. They now pass accounts.
> * `fdb02b3`: the workbench moved from `/studio/browser-check` to `/kit/browser-check` and is local only (`BUYMYCHAT_LOCAL=1`). Before, it shipped publicly.
> * `cb1888d`: viem's `hexToBytes` for the device key. `a481e6c`: `createBrowserModelCaller` calls `callModelRoute` directly.
> * **Skipped**, noted on BMC-43: creating the device key in one IndexedDB transaction.
>
> **Checks on the merged tree:** wallet 17/17, vault 71/71, agents 62/62, every typecheck, and `next build` pass. Vercel is green at `a481e6c`, and GitHub shows the PR as mergeable and clean. Waiting for Kunal's merge OK.

**Kunal**, 2026-12-05 17:23 UTC:

> **Merged:** PR #18 → `main` as `954bdeb`, with a merge commit, on Dec 5, after Kunal's OK.
>
> * Two more cleanups went in first: `ad35f77` (one shared `normalizeRepoRoot` for the redact and trajectory wrappers) and `4fcd9d8` (dropped the unused `allowImportingTsExtensions` from the web tsconfig).
> * Main had moved to `7982af8` (#25), so I merged #18 onto it in a throwaway worktree first. No file is changed on both sides. Wallet 17/17, vault 71/71, agents 62/62, every typecheck and `next build` passed.
> * **Production:** Vercel deployed `954bdeb`. `/`, `/api/health`, `/api/broker` and `/api/listings` return 200. `/kit/browser-check` returns 404 in production, as intended (local only), and `/studio/browser-check` is gone.
>
> The browser entries `@buymychat/vault/core` and `@buymychat/wallet/browser` are now on main for BMC-43, BMC-62 and BMC-67. One open note for BMC-43: create the device key in one IndexedDB transaction.
