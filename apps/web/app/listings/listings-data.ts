import "server-only";
import { getSql, handleListings, sepoliaClient, type ListingSummary } from "@buymychat/agents";
import { normalize } from "viem/ens";
import { isMember, projectMembers } from "@/lib/api";
import { parseGithub, type GithubRef } from "@/lib/github";
import { askPriceFrom, usdPrice } from "@/lib/listing-ens";

// What /listings shows (BMC-22), read on the server: the store's index through the same function as GET /api/listings,
// and each listing's live ENS records. Titles only, never a node body.

/** broker.buymychat.eth: BROKER_ENS in packages/agents/src/broker.ts, not imported so this page skips the Hedera SDK. */
export const BROKER = "broker.buymychat.eth";

const CARD_KEYS = ["eth.buymychat.ask_price", "eth.buymychat.price", "eth.buymychat.pack_price", "eth.buymychat.synthetic", "com.github"];

// shortcut: the page reads ENS for at most this many listings; past that it asks the buyer to search or filter.
export const MAX_CARDS = 60;

export type ListingCard = {
  listing: string;
  title: string;
  seller: string;
  project: string | null;
  nodeCount: number;
  /** The coding agents whose chats the listing quotes (BMC-94). */
  agents: string[];
  synthetic: boolean;
  prices: { ask: number | null; pack: number | null };
  github: GithubRef | null;
  /** False when ENS couldn't be read: the card then shows no prices and says why. */
  ensRead: boolean;
};

export type ListingsPage = {
  cards: ListingCard[];
  total: number;
  error: string | null;
  /** With ?project=, its current members, or null when ENS couldn't be read. */
  members: string[] | null;
  brokerPrice: number | null;
};

const client = sepoliaClient();
const cache = new Map<string, { texts: Record<string, string | null>; until: number }>();

// shortcut: each server instance remembers a name's records for a minute, so a new price shows within a minute.
async function readTexts(name: string, keys: string[]): Promise<Record<string, string | null> | null> {
  const id = `${name}\0${keys.join()}`;
  const hit = cache.get(id);
  if (hit && hit.until > Date.now()) return hit.texts;
  try {
    const normalized = normalize(name);
    const values = await Promise.all(keys.map((key) => client.getEnsText({ name: normalized, key })));
    const texts = Object.fromEntries(keys.map((key, index) => [key, values[index]?.trim() || null]));
    if (cache.size >= 1_000) cache.clear(); // bounded memory per server instance
    cache.set(id, { texts, until: Date.now() + 60_000 });
    return texts;
  } catch {
    return null;
  }
}

async function toCard(summary: ListingSummary): Promise<ListingCard> {
  // handleListings ran with the live membership check, so this is the project only while the seller is a member.
  const project = summary.project;
  const texts = await readTexts(summary.listing, CARD_KEYS);
  // The repo can be the listing's own or, while the project tag shows, the project's (Agent context 7.8).
  const github = parseGithub(texts?.["com.github"]) ?? (project ? parseGithub((await readTexts(project, ["com.github"]))?.["com.github"]) : null);
  return {
    listing: summary.listing,
    title: summary.title ?? summary.listing,
    seller: summary.seller,
    project,
    nodeCount: summary.nodeCount,
    agents: summary.agents ?? [],
    // Synthetic shows if either ENS or the store says so: the label must never be hidden.
    synthetic: summary.synthetic || texts?.["eth.buymychat.synthetic"]?.toLowerCase() === "true",
    prices: { ask: usdPrice(askPriceFrom(texts ?? {})), pack: usdPrice(texts?.["eth.buymychat.pack_price"]) },
    github,
    ensRead: texts !== null,
  };
}

export async function loadListings(filters: { q?: string; seller?: string; project?: string }): Promise<ListingsPage> {
  const sql = getSql();
  const [first, members, broker] = await Promise.all([
    handleListings(sql, filters, isMember),
    filters.project ? projectMembers(filters.project.toLowerCase()).catch(() => null) : null,
    readTexts(BROKER, ["eth.buymychat.ask_price", "eth.buymychat.price"]),
  ]);
  // Neon's HTTP driver drops a request now and then ("fetch failed"), so a 500 gets one more try.
  const result = first.status === 500 ? await handleListings(sql, filters, isMember) : first;
  const brokerPrice = usdPrice(askPriceFrom(broker ?? {}));
  if (result.status !== 200) {
    const error = result.status === 400 ? String(result.body.error) : "Listings are unavailable right now. Try again in a moment.";
    return { cards: [], total: 0, error, members, brokerPrice };
  }
  const summaries = result.body.listings as ListingSummary[];
  return { cards: await Promise.all(summaries.slice(0, MAX_CARDS).map(toCard)), total: summaries.length, error: null, members, brokerPrice };
}
