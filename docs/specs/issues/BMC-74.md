# BMC-74: Docs: the three-page web app, and no forks or royalties

- **Status:** Duplicate (canceled 2026-12-05)
- **Milestone:** Day 2 · Sat Dec 5: Revenue
- **Labels:** Face
- **Assignee:** Kunal
- **Created:** 2026-12-05
- **Branch:** `kunal/bmc-74-docs-the-three-page-web-app-and-no-forks-or`
- **Linear:** https://linear.app/buymychat/issue/BMC-74/docs-the-three-page-web-app-and-no-forks-or-royalties

Kunal and Tyra decided two things on Dec 5. The Agent context doc (§7.9, §7.12, §7.16, §8) and the tickets already say so. This brings the repo docs in line.

1. **Three pages.** The web app has landing (`/`), listings (`/listings`, plus each listing's page `/l/<name>`) and sell (`/sell`). Wallet setup is a panel, not a page. `/market`, `/p/<project>`, `/a/<name>`, `/start`, `/sell/new`, `/wallet`, `/buy` and the fork tree are dropped or folded in. Tickets: [BMC-22](BMC-22.md), [BMC-39](BMC-39.md), [BMC-43](BMC-43.md), [BMC-63](BMC-63.md) ([BMC-62](BMC-62.md) merged in, [BMC-52](BMC-52.md) canceled).
2. **No forks or royalties.** Forking is voluntary and can't be detected, so royalties would only reach creators whose buyers choose to share. Every sale pays the listing's creator in full. [BMC-30](BMC-30.md) and [BMC-41](BMC-41.md) are canceled.

**Done when** `docs/PLAN.md`, `README.md` and `AGENTS.md` describe the three pages and the wallet panel, and say nothing about forks, lineage royalties or the fork tree.

### Commit plan

1. `BMC-74: describe the three-page web app and the wallet panel`
2. `BMC-74: drop forks and lineage royalties from the plan and README`

## Comments

**Kunal**, 2026-12-05 17:39 UTC:

> Folded into BMC-34 (Kunal, Dec 5: update an existing ticket that isn't Done rather than opening a new one). The same edits become BMC-34's first two commits, on its branch `kunal/bmc-34-readme-setup-architecture-and-economic-model`.
