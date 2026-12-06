import "server-only";
import { cache } from "react";
import { getSql, handlePreview, liveProject, readRawRecords } from "@buymychat/agents";
import { isMember } from "@/lib/api";
import { graphInput, type GraphInput } from "./graph-data";
import { parseLinks, type LinkCard } from "./links";
import { getRepoCard, parseGithub, type GithubRef, type RepoCard } from "@/lib/github";
import { askPriceFrom, usdPrice } from "@/lib/listing-ens";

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
  /** True when any of the chats is synthetic, so it shows before anyone pays (AGENTS.md rule 1). */
  synthetic?: boolean;
};

/** The listing's or project's repo: its card from GitHub, or null when that read fails (a plain link then). */
export type RepoLink = GithubRef & { scope: "Listing" | "Project"; card: RepoCard | null };

type Preview = {
  listing: { listing: string; label: string; seller: string; project: string; title: string | null; synthetic: boolean; nodeCount: number; agents?: string[] };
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
      /** The coding agents whose chats the listing quotes (BMC-94). */
      agents: string[];
      chats: ChatsDatasheet | null;
      repos: RepoLink[];
      links: LinkCard[];
      /** Null when ENS couldn't be read: the page says so, and nothing is for sale until it can. */
      ens: EnsRecords | null;
    };

/** Cached per request, so the page, its metadata and its Open Graph image read the store and ENS once. */
export const loadListing = cache(readListing);

async function readListing(nameParam: string): Promise<ListingPage> {
  const name = safeDecode(nameParam).trim().toLowerCase();
  const [preview, ens] = await Promise.all([
    // Neon's HTTP driver drops a request now and then ("fetch failed"), so a 500 gets one more try.
    handlePreview(getSql(), name).then((result) => (result.status === 500 ? handlePreview(getSql(), name) : result)),
    readRawRecords(name, RECORD_KEYS).catch(() => null),
  ]);

  if (preview.status === 404) {
    // BMC-80: a withdrawn listing's preview answers 404 "withdrawn".
    // The message also names the listing, which may itself contain the word.
    if (/withdrawn/i.test(String(preview.body.error).replaceAll(name, ""))) return { state: "withdrawn", name };
    const onEns = Boolean(ens && (ens.address || Object.values(ens.texts).some(Boolean)));
    return onEns ? { state: "unpublished", name } : { state: "missing" };
  }
  if (preview.status !== 200) throw new Error(`The listing preview failed (HTTP ${preview.status}).`);

  const { listing: summary, nodes, edges, chats } = preview.body as Preview;
  const seller = summary.seller;
  const [sellerRecords, project, projectRecords] = await Promise.all([
    readRawRecords(seller, []).catch(() => null),
    liveProject(summary.project, seller, isMember),
    summary.project ? readRawRecords(summary.project, LINK_KEYS).catch(() => null) : null,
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
    name: summary.listing,
    title: summary.title ?? text("description") ?? summary.listing,
    description: text("description"),
    seller,
    sellerAddress: sellerRecords?.address ?? null,
    project,
    // Synthetic shows if either ENS or the store says so: the label must never be hidden.
    synthetic: text("eth.buymychat.synthetic")?.toLowerCase() === "true" || summary.synthetic,
    tags: [...new Set((text("eth.buymychat.tags") ?? "").split(",").map((tag) => tag.trim()).filter(Boolean))],
    prices: {
      ask: usdPrice(askPriceFrom(ens?.texts ?? {})),
      pack: usdPrice(text("eth.buymychat.pack_price")),
      // Chats is on sale only with a price and at least one approved chat (7.14).
      chats: chatsDatasheet ? usdPrice(text("eth.buymychat.chats_price")) : null,
    },
    graph: graphInput({ nodes, edges }),
    nodeCount: summary.nodeCount,
    agents: summary.agents ?? [],
    chats: chatsDatasheet,
    repos: await Promise.all(repoRefs.map(async ({ scope, ref }) => ({ ...ref, scope, card: await getRepoCard(`${ref.owner}/${ref.repo}`) }))),
    links,
    ens: ens ? { resolver: ens.resolver, texts: ens.texts } : null,
  };
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
