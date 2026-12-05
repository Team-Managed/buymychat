# BMC-37: Visual identity and UI kit

- **Status:** Done (completed 2026-12-05)
- **Milestone:** Day 1 · Fri Dec 4: Graph and agents
- **Labels:** UI, Face
- **Assignee:** Tyra
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-37-visual-identity-and-ui-kit`
- **Linear:** https://linear.app/buymychat/issue/BMC-37/visual-identity-and-ui-kit

Everything a judge sees should look like one product. Build the identity and the shared components once, so every agent (Claude, Codex or any other) building a page uses the same pieces.

**Done when**

* BuyMyChat has a wordmark (SVG, for light and dark), a favicon and an app icon.
* Design tokens exist in `apps/web` for color (light and dark), type scale, spacing, radius and shadow, and Tailwind uses them.
* These shared components exist, each shown on a local-only demo page at `/kit`: `EnsName`, `TxLink`, `Price`, `SyntheticBadge`, `NodeTypeChip`, `CopyCommand`, `StatTile`, `EmptyState`, `Button`, `Card`, `Tabs`, `Table`.
* A one-page `apps/web/DESIGN.md` explains the visual direction, the tokens, and when to use each component.

<details>
<summary>Agent notes</summary>


**Read first:** Agent context, section 7.12 (UI map and shared components).

**Where:**

* Tokens as CSS variables in `apps/web/app/globals.css`, exposed to Tailwind (v4 `@theme`, or the config file if the generated app uses one).
* Components in `apps/web/components/ui/`. Brand files in `apps/web/public/brand/`.
* If `apps/web` doesn't exist yet, create it first, as described in [BMC-17](BMC-17.md).

**Direction.** This is a proposal; the team can change it. The product turns chat transcripts into receipts that agents pay for, so borrow from that world:

* Monospace for anything machine-made: ENS names, transaction IDs, prices, node IDs.
* A readable sans-serif for prose.
* Receipt and ledger details: tabular numbers, dividers, timestamps.
* Avoid the generic AI-startup look: purple-to-blue gradient heroes, everything centered, emoji as section markers, or a single acid-green accent on black.

**Both themes from day one:** every color is a token with a light and a dark value. No hard-coded colors in components.

**Accessibility:** WCAG AA contrast, visible focus rings, and respect for `prefers-reduced-motion`.

**Component contracts:**

* `EnsName({ name, href? })`: monospace, with a copy button. Links to `/a/<name>` or `/l/<name>`.
* `TxLink({ txId, network })`: a shortened ID that links to HashScan.
* `Price({ usd, token? })`: tabular numbers, always with the unit.
* `SyntheticBadge()`: required wherever `synthetic` is true. Never hide it.
* `NodeTypeChip({ type })`: one color each for decision, dead_end, fix, file, library and commit. Each also needs an icon or label, so it's readable without color.
* `CopyCommand({ command })`: for the MCP install line. If the clipboard fails, select the text instead.
* `StatTile({ label, value, source })`: always shows where the number comes from (ENS or HCS). Use `EmptyState` when there's no data, never a zero someone typed in.

**Time box:** aim for half a day. Pages can start with placeholders and switch to these components later.

</details>

### Commit plan

1. `BMC-37: add design tokens and fonts`
2. `BMC-37: add wordmark, favicon and app icon`
3. `BMC-37: add base components (Button, Card, Tabs, Table)`
4. `BMC-37: add domain components (EnsName, TxLink, Price, SyntheticBadge, NodeTypeChip)`
5. `BMC-37: add CopyCommand, StatTile and EmptyState`
6. `BMC-37: add kit page and DESIGN.md`

If you add generated components (for example shadcn), put them in their own commit marked `(generated)`.

## Comments

**Kunal**, 2026-12-04 18:58 UTC:

> **What to update in PR #9 (Dec 5 architecture decisions)**
>
> `apps/web` will also host the public API: Route Handlers under `/api` from BMC-47 and BMC-48 (publish, model calls, knowledge routes, broker).
>
> 1. **Keep the app server-rendered on the Node runtime.**
>    - No `output: "export"`.
>    - Don't set the Edge runtime globally.
>    - Leave `app/api/` free for those issues.
> 2. **Keep secrets out of the browser.**
>    - Server secrets (`DATABASE_URL`, `OPENAI_API_KEY`, `BROKER_PRIVATE_KEY`) are never `NEXT_PUBLIC_`.
>    - Server-only modules use `import "server-only"`.
> 3. **Rebuild the branch on `main`.** PR #9 is stacked on Tyra's agents branches (it includes `packages/agents/*`) and now conflicts with `main`. Rebuild it on `main`, or merge it only after #4 to #8, so the UI kit doesn't drag in old agents code.
> 4. **Coordinate the `apps/web` scaffold with BMC-47 and BMC-48** (in progress in another session), so only one scaffold lands.

**Tyra**, 2026-12-05 08:14 UTC:

> **What was implemented:**
>
> * Added shared visual tokens, fonts, brand assets, 12 UI components and `/kit`; workspace tests: governed 1/1 passed, wallet 13/16 passed (three Windows permission-mode failures).
>
> **Additional / changed from the issue:**
>
> * Rebuilt the six-commit UI kit branch on current `main` to exclude the old agents history, as requested in the issue discussion.
>
> **PR & adapted commit plan (In Review, merge with a merge commit):**
>
> * [Team-Managed/buymychat#13](https://linear.app/buymychat/review/bmc-37-add-visual-identity-and-ui-kit-f7abe86006ef): `tyra/bmc-37-visual-identity-and-ui-kit-updated-at-main` -> `main`
> * Commits: `45e9546` (tokens and fonts), `0634809` (brand assets), `427e201` (base components), `9c0e28a` (domain components), `1ec8c1c` (utility components), `5a04ffe` (kit page and guide).

**Kunal**, 2026-12-05 13:51 UTC:

> **Review of PR #13 (Kunal's review session, Claude Code)**
>
> The Vercel build failed because `globals.css` imported Tailwind, which isn't installed in `apps/web`. No component uses Tailwind classes. I pushed three small fixes to Tyra's branch:
>
> * `313883f` drops the Tailwind import and `@theme` block. It's the same CSS change as Tyra's `efe09bf` in #14, without the `gsap` dependency.
> * `823c85b` fixes the kit swatch font: `--font-sans` existed only in Tailwind's `@theme`. It also raises the dark Destructive button text from 2.9:1 to 6.8:1, which passes WCAG AA.
> * `688e473` removes `app/icon.svg`. `metadata.icons` already serves `/brand/favicon.svg`.
>
> **Change from the issue:** Tailwind doesn't use the tokens. The tokens are plain CSS variables in `app/globals.css`, and `DESIGN.md` now says so.
>
> **Checks:** `next build` and `tsc` pass. The Vercel preview is green: `/api/health` and `/api/listings` return 200, and `/kit` returns 404 because it's local-only. A test merge of #13 and then #14 into `main` has no conflicts.
>
> **Left for later (small):** the `TxLink` ternary builds the same URL in both branches. `Tabs` ids are global, so two tab sets on one page would clash; a `useId()` prefix fixes that. The wordmark SVGs and the hex values in `DESIGN.md` still use the earlier mint palette.
>
> Waiting on Kunal's go-ahead to merge.

**Kunal**, 2026-12-05 14:14 UTC:

> **Merged:** PR #13 → `main` as `a5f3cec`, with a merge commit, on Dec 5, after Kunal checked the preview.
>
> Two more review fixes went in before the merge:
> * `2ff209d`: `Tabs` ids now use a `useId()` prefix, so two tab sets on one page don't clash. Inactive panels stay in the page with `hidden`, so every `aria-controls` points at a real element and Lighthouse's accessibility audit won't flag it.
> * `2eac6ec`: `TxLink` builds its HashScan URL in one line.
>
> Production deployed from `a5f3cec`. The tokens are plain CSS variables in `apps/web/app/globals.css`, with no Tailwind. The shared components in `apps/web/components/ui/` are ready for page work (BMC-22, BMC-39, BMC-43, BMC-62, BMC-63, BMC-68).
