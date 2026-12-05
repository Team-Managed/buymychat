import "server-only";
import { ensMembersCheck, getSql, handlePreview, liveProject, readRawRecords } from "@buymychat/agents";
import { graphInput, type GraphInput } from "./graph-data";
import { parseGithub, parseLinks, type GithubRef, type LinkCard } from "./links";

// Everything /l/<name> shows, read live on the server (BMC-39): the store's free preview, called directly rather than
// over HTTP (Agent context 7.12), and the listing's ENS records on Sepolia. Titles only, never a node body.

/**
 * The text records the page reads, and shows raw to judges. ENS can't list a name's records, so these are the keys
 * we use (7.8). Not eth.buymychat.hedera_account: every sale pays the seller name's address (Dec 6).
 */
export const RECORD_KEYS = [
  "description",
  "url",
  "eth.buymychat.ask_price",
  "eth.buymychat.price",
  "eth.buymychat.pack_price",
  "eth.buymychat.chats_price",
  "eth.buymychat.tags",
  "eth.buymychat.synthetic",
  "eth.buymychat.project",
  "eth.buymychat.feature",
  "com.github",
  "eth.buymychat.links",
] as const;

/** The rich-link records a project can carry too (7.8). */
const LINK_KEYS = ["com.github", "eth.buymychat.links"] as const;

/** The free Chats datasheet the preview carries when Chats is on sale (7.14). */
export type ChatsDatasheet = {
  count: number;
  turns: number;
  toolCalls: number;
  inputTokens: number;
  outputTokens: number;
  redactions: number;
  licence: string;
  /** Chats per source agent, such as { "claude-code": 3 } (BMC-49's PR 2). */
  sources?: Record<string, number>;
};

/** A GitHub repo card: the details come from api.github.com, or are null when that call fails (a plain link then). */
export type RepoCard = GithubRef & {
  scope: "Listing" | "Project";
  details: { description: string | null; stars: number; language: string | null; pushedAt: string | null } | null;
};

type Preview = {
  // shortcut: the store still calls the seller `owner`; BMC-49's rename makes it `seller`.
  feature: { listing: string; owner: string; project: string; title: string | null; synthetic: boolean; nodeCount: number };
  nodes: GraphInput["nodes"];
  edges: GraphInput["edges"];
  chats?: ChatsDatasheet;
};

export type EnsRecords = { resolver: string | null; texts: Record<string, string | null> };

export type Prices = { ask: number | null; pack: number | null; chats: number | null };

export type ListingPage =
  | { state: "missing" }
  | { state: "unpublished"; name: string }
  | { state: "withdrawn"; name: string }
  | {
      state: "published";
      name: string;
      title: string;
      description: string | null;
      seller: string;
      sellerAddress: string | null;
      project: string | null;
      synthetic: boolean;
      tags: string[];
      prices: Prices;
      graph: GraphInput;
      nodeCount: number;
      chats: ChatsDatasheet | null;
      repos: RepoCard[];
      links: LinkCard[];
      /** Null when ENS couldn't be read: the page says so, and nothing is for sale until it can. */
      ens: EnsRecords | null;
    };

const isMember = ensMembersCheck();

/** A positive USD price, or null: a missing or malformed price means that product isn't for sale (7.8). */
function usd(raw: string | null | undefined): number | null {
  const value = Number(raw?.trim());
  return raw?.trim() && Number.isFinite(value) && value > 0 ? value : null;
}

export async function loadListing(nameParam: string): Promise<ListingPage> {
  const name = safeDecode(nameParam).trim().toLowerCase();
  const [preview, ens] = await Promise.all([
    // Neon's HTTP driver drops a request now and then ("fetch failed"), so a 500 gets one more try.
    handlePreview(getSql(), name).then((result) => (result.status === 500 ? handlePreview(getSql(), name) : result)),
    readRawRecords(name, RECORD_KEYS).catch(() => null),
  ]);

  if (preview.status === 404) {
    // BMC-80: a withdrawn listing's preview answers 404 "withdrawn".
    if (/withdrawn/i.test(String(preview.body.error))) return { state: "withdrawn", name };
    const onEns = Boolean(ens && (ens.address || Object.values(ens.texts).some(Boolean)));
    return onEns ? { state: "unpublished", name } : { state: "missing" };
  }
  if (preview.status !== 200) throw new Error(`The listing preview failed (HTTP ${preview.status}).`);

  const { feature, nodes, edges, chats } = preview.body as Preview;
  const seller = feature.owner;
  const [sellerRecords, project, projectRecords] = await Promise.all([
    readRawRecords(seller, []).catch(() => null),
    liveProject(feature.project, seller, isMember),
    feature.project ? readRawRecords(feature.project, LINK_KEYS).catch(() => null) : null,
  ]);
  const text = (key: (typeof RECORD_KEYS)[number]) => ens?.texts[key]?.trim() || null;
  // The project's repo and links show only while its tag does (the seller is still a member).
  const projectText = (key: (typeof LINK_KEYS)[number]) => (project && projectRecords?.texts[key]?.trim()) || null;
  const repoRefs = [
    { scope: "Listing" as const, ref: parseGithub(text("com.github")) },
    { scope: "Project" as const, ref: parseGithub(projectText("com.github")) },
  ].filter((entry, index, all): entry is { scope: "Listing" | "Project"; ref: GithubRef } =>
    entry.ref !== null && all.findIndex((other) => other.ref?.url === entry.ref?.url) === index);
  const links = [...parseLinks(text("eth.buymychat.links")), ...parseLinks(projectText("eth.buymychat.links"))]
    .filter((link, index, all) => all.findIndex((other) => other.url === link.url) === index);
  const chatsDatasheet = chats && chats.count > 0 ? chats : null;
  return {
    state: "published",
    name: feature.listing,
    title: feature.title ?? text("description") ?? feature.listing,
    description: text("description"),
    seller,
    sellerAddress: sellerRecords?.address ?? null,
    project,
    // Synthetic shows if either ENS or the store says so: the label must never be hidden.
    synthetic: text("eth.buymychat.synthetic")?.toLowerCase() === "true" || feature.synthetic,
    tags: (text("eth.buymychat.tags") ?? "").split(",").map((tag) => tag.trim()).filter(Boolean),
    prices: {
      // ask_price, with the old price key as the fallback until BMC-60 rewrites the live listing.
      ask: usd(text("eth.buymychat.ask_price") ?? text("eth.buymychat.price")),
      pack: usd(text("eth.buymychat.pack_price")),
      // Chats is on sale only with a price and at least one approved chat (7.14).
      chats: chatsDatasheet ? usd(text("eth.buymychat.chats_price")) : null,
    },
    graph: graphInput({ nodes, edges }),
    nodeCount: feature.nodeCount,
    chats: chatsDatasheet,
    repos: await Promise.all(repoRefs.map(({ scope, ref }) => readRepo(ref, scope))),
    links,
    ens: ens ? { resolver: ens.resolver, texts: ens.texts } : null,
  };
}

/** A repo's card details from GitHub's API: a fixed host, cached for an hour (7.12). Any failure gives a plain link. */
async function readRepo(ref: GithubRef, scope: RepoCard["scope"]): Promise<RepoCard> {
  try {
    const response = await fetch(`https://api.github.com/repos/${ref.owner}/${ref.repo}`, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "buymychat" },
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return { ...ref, scope, details: null };
    const body = (await response.json()) as Record<string, unknown>;
    const textOrNull = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);
    return {
      ...ref,
      scope,
      details: {
        description: textOrNull(body.description),
        stars: Number.isFinite(Number(body.stargazers_count)) ? Number(body.stargazers_count) : 0,
        language: textOrNull(body.language),
        pushedAt: textOrNull(body.pushed_at),
      },
    };
  } catch {
    return { ...ref, scope, details: null };
  }
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
