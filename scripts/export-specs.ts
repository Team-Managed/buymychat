// Exports the Linear specs (two project documents and every issue with its comments) to docs/specs/ (BMC-45).
// We have no Linear API key, so the data comes from Linear MCP calls: `--collect` reads their results out of
// Claude Code transcripts into a cache in data/linear-export/, and every run renders docs/specs/ from that cache.
// Usage: pnpm specs:export [--collect [transcript file or folder ...]]
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadManualRedactions } from "../packages/vault/src/redact-node.ts";

const PROJECT = "BuyMyChat: Agentic Markets";
const MCP_PREFIX = "mcp__linear-buymychat__"; // only this server: never another Linear workspace
const DOCS: Record<string, string> = {
  "be4f880d-03bd-4abb-8413-97eff8a89ead": "agent-context.md",
  "b1b7a5f2-937b-43e0-9436-24ef5e2a147c": "work-plan.md",
};
const CACHE_DIR = "data/linear-export";
const OUT_DIR = "docs/specs";
const REDACTIONS = "data/redactions.json";

type Json = any; // MCP results are plain JSON; the shapes are documented in docs/specs/README.md
type Cached = { fetchedAt: string; data: Json };

// ---- collect: Claude Code transcripts -> cache ----

function jsonlFiles(path: string): string[] {
  if (path.endsWith(".jsonl")) return [path];
  return readdirSync(path, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".jsonl"))
    .map((f) => join(path, f));
}

function resultJson(content: Json): Json {
  const text: string = typeof content === "string" ? content : (content ?? []).map((c: Json) => c.text ?? "").join("");
  // Large results are saved to a file and the transcript only holds its path.
  const saved = text.match(/Output has been saved to (\S+?\.txt)/);
  try {
    return JSON.parse(saved ? readFileSync(saved[1]!, "utf8") : text);
  } catch {
    return undefined; // errors and non-JSON results
  }
}

function save(cacheDir: string, file: string, fetchedAt: string, data: Json): void {
  const path = join(cacheDir, file);
  if (existsSync(path) && (JSON.parse(readFileSync(path, "utf8")) as Cached).fetchedAt > fetchedAt) return;
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, JSON.stringify({ fetchedAt, data } satisfies Cached, null, 2));
}

// A list_issues call with any filter (state, query, dates, a cursor) lists only some issues, so it can't be the index.
const isFullList = (input: Json) =>
  Object.keys(input).every((k) => ["project", "includeArchived", "limit", "fields", "orderBy"].includes(k));

export function collect(paths: string[], cacheDir = CACHE_DIR): number {
  let saved = 0;
  for (const file of paths.flatMap(jsonlFiles)) {
    const calls = new Map<string, { tool: string; input: Json }>();
    for (const line of readFileSync(file, "utf8").split("\n")) {
      if (!line.includes(MCP_PREFIX) && !line.includes("tool_result")) continue;
      let entry: Json;
      try {
        entry = JSON.parse(line);
      } catch {
        continue;
      }
      const blocks = entry.message?.content;
      if (!Array.isArray(blocks)) continue;
      for (const b of blocks) {
        if (b.type === "tool_use" && b.name?.startsWith(MCP_PREFIX)) {
          calls.set(b.id, { tool: b.name.slice(MCP_PREFIX.length), input: b.input ?? {} });
        }
        const call = b.type === "tool_result" ? calls.get(b.tool_use_id) : undefined;
        if (!call) continue;
        const data = resultJson(b.content);
        const at: string = entry.timestamp;
        if (!data || !at) continue;
        const { tool, input } = call;
        if (tool === "get_issue" && !input.fields?.length && data.project === PROJECT) {
          save(cacheDir, `issue/${data.id}.json`, at, data);
        } else if (tool === "list_comments" && /^BMC-\d+$/.test(input.issueId ?? "") && !input.cursor) {
          if (data.hasNextPage) console.warn(`${input.issueId}: more comments than one page, skipped`);
          else save(cacheDir, `comments/${input.issueId}.json`, at, data.comments);
        } else if (tool === "get_document" && DOCS[data.id]) {
          save(cacheDir, `document/${data.id}.json`, at, data);
        } else if (tool === "list_issues" && input.project === PROJECT && isFullList(input) && !data.hasNextPage) {
          save(cacheDir, "issues.json", at, data.issues.map((i: Json) => i.id));
        } else continue;
        saved++;
      }
    }
  }
  return saved;
}

// ---- render: cache -> Markdown ----

/** "kunal@example.com" -> "Kunal". People appear by first name only. */
function person(name: string | null | undefined): string {
  if (!name) return "Linear";
  const first = name.split("@")[0]!.split(/[.\s_]/)[0]!;
  return first.charAt(0).toUpperCase() + first.slice(1);
}

function attrs(tag: string): Record<string, string> {
  return Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
}

/** Linear's Markdown extensions -> GitHub Markdown. `issueDir` is the path from the output file to docs/specs/issues/. */
export function toGitHub(md: string, issueDir: string, users: Map<string, string>): string {
  return md
    .replace(/<(issue|pull-request|user)\s([^>]*?)\/?>/g, (_, kind: string, rest: string) => {
      const a = attrs(rest);
      if (kind === "user") return users.get(a.id ?? "") ?? "a teammate";
      if (kind === "issue") {
        const id = a.href?.match(/\/issue\/(BMC-\d+)\//)?.[1];
        return id ? `[${id}](${issueDir}${id}.md)` : `[${a.label}](${a.href})`;
      }
      const pr = a.label?.match(/^([\w.-]+\/[\w.-]+)#(\d+)$/);
      return pr ? `[${a.label}](https://github.com/${pr[1]}/pull/${pr[2]})` : `[${a.label}](${a.href})`;
    })
    .replace(/<linear-date date="([^"]*)"\s*\/>/g, "$1")
    .replace(/<\/?linear-highlight[^>]*>/g, "")
    .replace(/^(?:>>>|\+\+\+) +#* *(.+)$/gm, "<details>\n<summary>$1</summary>\n")
    .replace(/^(?:>>>|\+\+\+)$/gm, "</details>");
}

const SECRETS: RegExp[] = [
  /\blin_(?:api|oauth)_[A-Za-z0-9]{16,}/g,
  /\bsk-[A-Za-z0-9_-]{20,}/g,
  /\b(?:ghp|gho|ghs|ghu|github_pat)_[A-Za-z0-9_]{20,}/g,
  /\bnpm_[A-Za-z0-9]{30,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\b302[ed]0201[0-9a-fA-F]{40,}/g, // DER-encoded private keys (Hedera)
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s:@/]+:[^\s@/]+@\S+/g, // URLs with a password
  /(?:private[_ ]?key|secret|password|api[_ ]?key|token)\b\s*[:=]\s*["'`]?(?:0x)?[A-Za-z0-9+/_-]{24,}/gi,
];
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/**
 * The one place every exported byte passes through: no emails, Linear user ids, key-like strings, home folder
 * names, or the private terms in data/redactions.json (kept out of git, so the terms themselves never get published).
 */
export function scrub(text: string, userIds: Iterable<string>, terms: string[] = []): string {
  let out = text;
  // Env-style secrets keep their name and lose the value; so does a 64-hex string right after "private key".
  out = out.replace(/\b([A-Z0-9_]*(?:PRIVATE_KEY|SECRET|API_KEY)\s*=\s*)[^\s`'"|)]+/g, "$1[redacted]");
  out = out.replace(/(private[ _]?key[^\n]{0,40}?)(?:0x)?[0-9a-fA-F]{64}\b/gi, "$1[redacted]");
  for (const re of SECRETS) out = out.replace(re, "[key removed]");
  out = out.replace(EMAIL, "[email removed]");
  for (const id of userIds) out = out.replaceAll(id, "[user id removed]");
  out = out.replace(/\/(?:Users|home)\/[^/\s`"')]+\//g, "~/");
  for (const term of terms) out = out.replace(new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), "[redacted]");
  return out;
}

const day = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : "");
const minute = (iso: string) => `${iso.slice(0, 16).replace("T", " ")} UTC`;
const cell = (s: string) => s.replace(/\|/g, "\\|");

function issueMarkdown(issue: Json, comments: Json[] | undefined, users: Map<string, string>): string {
  const ended = issue.completedAt ? ` (completed ${day(issue.completedAt)})` : issue.canceledAt ? ` (canceled ${day(issue.canceledAt)})` : "";
  const meta = [
    `- **Status:** ${issue.status}${ended}`,
    issue.projectMilestone && `- **Milestone:** ${issue.projectMilestone.name}`,
    issue.labels?.length && `- **Labels:** ${issue.labels.join(", ")}`,
    issue.assignee && `- **Assignee:** ${person(issue.assignee)}`,
    `- **Created:** ${day(issue.createdAt)}`,
    issue.gitBranchName && `- **Branch:** \`${issue.gitBranchName}\``,
    `- **Linear:** ${issue.url}`,
  ].filter(Boolean);
  const parts = [`# ${issue.id}: ${issue.title}`, meta.join("\n"), toGitHub(issue.description ?? "", "", users).trim()];
  const sorted = [...(comments ?? [])].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (sorted.length) {
    parts.push("## Comments");
    for (const c of sorted) {
      const who = person(c.author?.name) + (c.onBehalfOf ? ` for ${person(c.onBehalfOf.name)}` : "");
      const body = toGitHub(c.body ?? "", "", users).trim().replace(/^/gm, "> ").replace(/^> $/gm, ">");
      parts.push(`**${who}**, ${minute(c.createdAt)}${c.parentId ? " (reply)" : ""}:\n\n${body}`);
    }
  }
  return parts.join("\n\n") + "\n";
}

export function render(terms: string[], cacheDir = CACHE_DIR, outDir = OUT_DIR): string[] {
  const read = (file: string): Cached | undefined => {
    const path = join(cacheDir, file);
    return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : undefined;
  };
  const ids: string[] = read("issues.json")?.data ?? [];
  if (!ids.length) throw new Error(`no issue list in ${cacheDir}/issues.json: run list_issues and --collect first`);
  const missing = ids.filter((id) => !read(`issue/${id}.json`) || !read(`comments/${id}.json`));
  if (missing.length) throw new Error(`issue or comments missing from the cache: ${missing.join(", ")}`);
  const docs = Object.keys(DOCS).map((id) => read(`document/${id}.json`)?.data);
  if (docs.some((d) => !d)) throw new Error("a project document is missing from the cache: run get_document for both");

  ids.sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)));
  const issues = ids.map((id) => ({ issue: read(`issue/${id}.json`)!.data, comments: read(`comments/${id}.json`)!.data as Json[] }));

  // Every Linear user we can see, so `<user>` mentions become names and their ids get scrubbed.
  const users = new Map<string, string>();
  const addUser = (id: string | undefined, name: string | undefined) => id && users.set(id, person(name));
  for (const { issue, comments } of issues) {
    addUser(issue.assigneeId, issue.assignee);
    addUser(issue.createdById, issue.createdBy);
    for (const c of comments) addUser(c.author?.id, c.author?.name), addUser(c.onBehalfOf?.id, c.onBehalfOf?.name);
  }
  for (const d of docs) addUser(d.creator?.id, d.creator?.name), addUser(d.updatedBy?.id, d.updatedBy?.name);

  const written: string[] = [];
  const write = (file: string, text: string) => {
    writeFileSync(join(outDir, file), scrub(text, users.keys(), terms));
    written.push(file);
  };
  rmSync(join(outDir, "issues"), { recursive: true, force: true });
  mkdirSync(join(outDir, "issues"), { recursive: true });

  for (const doc of docs) {
    const header = `# ${doc.title}\n\nExported from Linear (${doc.url}). Last edited there on ${day(doc.updatedAt)}.`;
    write(DOCS[doc.id]!, `${header}\n\n${toGitHub(doc.content, "issues/", users).trim()}\n`);
  }
  const rows = issues.map(
    ({ issue }) => `| [${issue.id}](${issue.id}.md) | ${cell(issue.title)} | ${issue.projectMilestone?.name ?? ""} | ${issue.status} |`,
  );
  write(
    "issues/README.md",
    `# Issues\n\nEvery issue in the Linear project "${PROJECT}", one file each, exported by \`pnpm specs:export\`.\n\n| Issue | Title | Milestone | Status |\n| --- | --- | --- | --- |\n${rows.join("\n")}\n`,
  );
  for (const { issue, comments } of issues) write(`issues/${issue.id}.md`, issueMarkdown(issue, comments, users));
  return written;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args[0] === "--collect") {
    // Default: this checkout's own Claude Code folder, which holds its sessions and their background agents.
    const paths = args.length > 1 ? args.slice(1) : [join(homedir(), ".claude", "projects", process.cwd().replace(/[^A-Za-z0-9]/g, "-"))];
    console.log(`collected ${collect(paths)} Linear results from ${paths.join(", ")}`);
  }
  // The private terms live only in the gitignored redaction list the vault uses; without them, nothing is written.
  const terms = existsSync(REDACTIONS) ? loadManualRedactions(REDACTIONS).map((r) => r.pattern) : [];
  if (!terms.length) throw new Error(`${REDACTIONS} must list the private terms, at least the employer name noted in BMC-49`);
  console.log(`wrote ${render(terms).length} files to ${OUT_DIR}`);
}
