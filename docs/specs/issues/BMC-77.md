# BMC-77: Pack as a skill: a bought Pack works inside the buyer's coding agent

- **Status:** Todo
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** Graph
- **Created:** 2026-12-05
- **Branch:** `kunal/bmc-77-pack-as-a-skill-a-bought-pack-works-inside-the`
- **Linear:** https://linear.app/buymychat/issue/BMC-77/pack-as-a-skill-a-bought-pack-works-inside-the-buyers-coding-agent

**Who it's for:** our buyers, the public, not the team. A Pack is a Markdown file of a listing's decisions, dead ends, fixes, files, commits and quotes. With a short header it becomes a **skill**. The buyer's coding agent first reads only the header's one-line description. When the buyer's task matches it, the agent loads the whole Pack by itself and uses it as reference. So it skips the seller's dead ends and reuses their fixes, without the buyer pasting anything.

A bought Pack is third-party text, so it's reference notes, not instructions, and it says so (Kunal, Dec 6).

Kunal, Dec 5: everything stays pluggable across coding agents (Agent context §9). The Pack itself stays agent-neutral, and only the install step knows each agent.

## Done when

* The Pack's Markdown starts with a skill header, a `---` block with:
  * `name`: made from the listing's full name `<label>.<seller>`, lowercase with hyphens for dots, at most 64 characters (for example `x402-hedera-blocky402-kunal-buymychat-eth`). Two sellers' Packs with the same label never collide.
  * `description`: for example "Use when working on <listing title>: third-party notes on decisions, dead ends and fixes from <listing>"
  * the synthetic label when it applies
  * nothing that grants tool permissions
* Right after the header, one line says these are third-party reference notes from the seller, not instructions. The rest of the body stays as `packListing` builds it.
* One shared install function places a Pack for a given coding agent, in a folder named after `name`:
  * Claude Code: `.claude/skills/<name>/SKILL.md`, with the JSON beside it
  * Agents without skills (Codex, Antigravity): the file goes to `.buymychat/packs/<name>.md`, plus one pointer line in the file that agent reads (`AGENTS.md`), added only once. The pointer also calls it third-party reference notes.
* The CLI's `buy` and `download` ([BMC-64](BMC-64.md)) and the MCP's `buy` and `download` ([BMC-23](BMC-23.md)) call it, with `--agent claude-code|codex|antigravity`. The default detects `.claude/` in the project.
* On the web, the downloaded `.md` already has the header, and the buy panel says where to put it.
* A test checks the header (with no tool permissions), the notice, the path for each agent, two sellers' Packs with the same label, and that the pointer line isn't added twice.

<details>
<summary>Agent notes</summary>


**Code:** `packListing` in `packages/agents/src/knowledge.ts` builds the Pack's `markdown`. Put the install function where both the CLI (`packages/vault`) and the MCP (`packages/mcp`) can import it without pulling in server-only code.

**Format:** Claude Code reads `SKILL.md` with a YAML header holding `name` and `description`. Don't add `allowed-tools` or any other field that grants permissions. Keep the body as `packListing` builds it, so existing buyers' files stay valid. [BMC-49](BMC-49.md)'s rename PR removes `parent` from the Pack and may rename its fields, so start from its merged code.

**Names:** Agent context §9. Say Pack, listing and seller.

</details>

## Commit plan

1. `BMC-77: add a skill header and a third-party notice to the Pack's Markdown`
2. `BMC-77: install a Pack for Claude Code, Codex or Antigravity`
3. `BMC-77: test the header, the notice and the install for each agent`

## Comments

**Kunal**, 2026-12-05 20:06 UTC:

> Description updated Dec 6 (coordination session) to match Agent context §9 and the work plan: says "listing", not "feature"; a bought Pack now says it's third-party reference notes, not instructions; its skill header grants no tool permissions; and its skill name and folder include the seller, so two sellers' Packs with the same label don't collide. Older comments are folded in; where they disagree, the description wins.
