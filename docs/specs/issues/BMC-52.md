# BMC-52: Project page at /p/<name>

- **Status:** Canceled (canceled 2026-12-05)
- **Milestone:** Day 2 · Sat Dec 5: Revenue
- **Labels:** UI, Face
- **Assignee:** Tyra
- **Created:** 2026-12-04
- **Branch:** `kunal/bmc-52-project-page-at-pname`
- **Linear:** https://linear.app/buymychat/issue/BMC-52/project-page-at-pname

**Why.** BuyMyChat is an open market as of Dec 5. A **project** is an ENS name, for example `buymychat.kunal.buymychat.eth`, and many creators publish listings and datasets into it. A project page shows that whole picture in one place. It's also a strong ENS story: the project name, its members and every listing resolve live.

**Done when** `/p/<project>` shows:

* The project's ENS name and owner.
* Its members, read live from the project's `eth.buymychat.members` record.
* Every listing and dataset in the project. Each one shows its creator, its prices from ENS and a synthetic badge where it applies, and links to `/l/<name>` or the dataset page.
* Links into the project from listing pages ([BMC-39](BMC-39.md)) and from market cards ([BMC-22](BMC-22.md)).
* A friendly 404 for an unknown project, and an empty state for a project with nothing published yet.
* No hard-coded names.

<details>
<summary>Agent notes</summary>


**Read first:** Agent context §6 ("Open market"), §7.4 (`GET /api/p/<project>`), §7.8 (`eth.buymychat.members`, `eth.buymychat.project`) and §7.12.

**Where:** `apps/web/app/p/[name]/page.tsx`.

**Data:**

* The list of listings and datasets comes from the shared free function behind `GET /api/p/<project>` ([BMC-48](BMC-48.md)), which returns titles only. Call the function directly from the server component.
* Prices, payTo, members and synthetic flags are resolved live from ENS with the `ens.ts` helpers. Never take them from the store.

**Components:** use `EnsName`, `Price`, `SyntheticBadge` and `EmptyState` from the UI kit ([BMC-37](BMC-37.md)).

**Caching:** revalidate every 30 seconds.

</details>

## Commit plan

1. `BMC-52: add project page loader (store index, live ENS)`
2. `BMC-52: add project page layout with members and listings`
3. `BMC-52: link projects from listing pages and market cards`
4. `BMC-52: add not-found and empty states`

## Comments

**Kunal**, 2026-12-05 17:21 UTC:

> Canceled Dec 5 (Kunal with Tyra): the web app keeps three pages, landing, listings and sell (Agent context §7.12). A project doesn't get its own page. It shows up as a tag on each listing card, and the tag filters `/listings?project=<project>`, which also shows the project's members. That's now part of BMC-22. The API route `GET /api/p/<project>` stays for the CLI and the MCP.
