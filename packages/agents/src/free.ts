import "server-only";
import { isAddress } from "viem";
import type { Sql } from "./db.ts";
import { HttpError, type MembershipCheck } from "./auth.ts";
import { PUBLISH_LIMITS, respond, type HandlerResult } from "./publish.ts";
import { readLedger } from "./ledger.ts";
import { listSales } from "./sales.ts";
import { getChatsDatasheet, getPreview, isWithdrawn, listListings, rankListings, type ListingSummary } from "./store.ts";

// The free routes (Agent context 7.4, 7.13). They return titles only, never node bodies or quotes.

const MAX_QUERY_CHARS = 200;

/** ?seller=, or ?owner=, its other name: the seeded names' ENS url records still link to ?owner= (BMC-60). */
export const sellerParam = (params: URLSearchParams): string | undefined => params.get("seller") ?? params.get("owner") ?? undefined;

/**
 * GET /api/listings: every listing, narrowed by ?project=, ?seller= (one seller) and ?q=. A search ranks by node
 * titles only (the broker's rankListings), best match first, so it never reveals what a paid body says. With
 * isMember, a project shows only its current members' listings (Agent context 6): a removed member's listings leave
 * it, and stay on sale.
 */
export function handleListings(
  sql: Sql,
  filters: { project?: string; seller?: string; q?: string } = {},
  isMember?: MembershipCheck,
): Promise<HandlerResult> {
  return respond("listings", async () => {
    const q = filters.q?.trim();
    if (q && q.length > MAX_QUERY_CHARS) throw new HttpError(400, `A search may be at most ${MAX_QUERY_CHARS} characters`);
    // Every listing the store can hold, so the seller and project filters below never miss a match.
    const ranked = q ? await rankListings(sql, q, PUBLISH_LIMITS.maxListingsTotal) : undefined;
    const listings = await listListings(sql, {
      ...(filters.project ? { project: filters.project.toLowerCase() } : {}),
      ...(filters.seller ? { seller: filters.seller.toLowerCase() } : {}),
      ...(ranked ? { listings: ranked } : {}),
    });
    if (ranked) listings.sort((a, b) => ranked.indexOf(a.listing) - ranked.indexOf(b.listing));
    return { listings: await withLiveProjects(listings, isMember, Boolean(filters.project)) };
  });
}

/** The 404 for a name the store doesn't hold: "withdrawn" once its seller withdrew it (BMC-80), else "not published". */
export async function notPublished(sql: Sql, name: string): Promise<HttpError> {
  return new HttpError(404, (await isWithdrawn(sql, name.toLowerCase())) ? `${name} is withdrawn` : `${name} is not published`);
}

export function handlePreview(sql: Sql, name: string): Promise<HandlerResult> {
  return respond("preview", async () => {
    // With a free Chats datasheet when the listing has chats on sale (Agent context 7.14): counts, never records.
    const [preview, chats] = await Promise.all([getPreview(sql, name.toLowerCase()), getChatsDatasheet(sql, name.toLowerCase())]);
    if (!preview) throw await notPublished(sql, name);
    return chats ? { ...preview, chats } : preview;
  });
}

/**
 * The project a page shows for a listing (Agent context 6): the one our store checked at publish, and only while the
 * seller is still in the project's eth.buymychat.members. Never the listing's own eth.buymychat.project record, which
 * the seller writes freely. Shared by /l/<name> and /listings (BMC-22). An ENS failure hides the tag rather than guess.
 */
export async function liveProject(project: string | null, seller: string, isMember: MembershipCheck): Promise<string | null> {
  if (!project) return null;
  return (await isMember(project, seller).catch(() => false)) ? project : null;
}

/**
 * Each listing's project tag, live: a seller removed from a project's members leaves its view (and its filter) but
 * stays on sale. Without a members check the store's tags pass through as they are.
 */
async function withLiveProjects(listings: ListingSummary[], isMember: MembershipCheck | undefined, dropOthers: boolean): Promise<ListingSummary[]> {
  if (!isMember) return listings;
  const live = await Promise.all(listings.map(async (l) => ({ ...l, project: await liveProject(l.project, l.seller, isMember) })));
  return dropOthers ? live.filter((l) => l.project) : live;
}

export function handleProject(sql: Sql, project: string, isMember?: MembershipCheck): Promise<HandlerResult> {
  return respond("project", async () => {
    const name = project.toLowerCase();
    const listings = await withLiveProjects(await listListings(sql, { project: name }), isMember, true);
    if (listings.length === 0) throw new HttpError(404, `Nothing is published for ${project}`);
    return { project: name, sellers: [...new Set(listings.map((l) => l.seller))], listings };
  });
}

/**
 * GET /api/sales: settled sales, newest first, narrowed by ?listing=, ?seller= (a seller's sales), ?buyer= (a wallet's
 * purchases, from all its devices) or ?payer= (one pocket's payments). Every field is already public on Hedera, so it
 * stays free.
 */
export function handleSales(sql: Sql, filters: { listing?: string; seller?: string; payer?: string; buyer?: string; before?: string } = {}): Promise<HandlerResult> {
  return respond("sales", async () => {
    if (filters.before && !/^\d{1,18}$/.test(filters.before)) throw new HttpError(400, "before must be a sale id from the previous page's next");
    if (filters.buyer && !isAddress(filters.buyer.trim(), { strict: false })) throw new HttpError(400, "buyer must be a wallet address (0x...)");
    const scope = {
      ...(filters.listing ? { listing: filters.listing.toLowerCase() } : {}),
      ...(filters.seller ? { seller: filters.seller.toLowerCase() } : {}),
      ...(filters.payer ? { payer: filters.payer.trim() } : {}),
      ...(filters.buyer ? { buyer: filters.buyer.trim().toLowerCase() } : {}),
      ...(filters.before ? { before: filters.before } : {}),
    };
    return listSales(sql, scope);
  });
}

/** GET /api/broker/ledger (7.5): the broker's earn, spend and off-chain cost entries, with totals in HBAR. */
export function handleLedger(sql: Sql): Promise<HandlerResult> {
  return respond("ledger", () => readLedger(sql));
}
