import "server-only";
import { ChatsRefused, parseChatsJsonl, scanChatsRecords, sha256Text, type ChatsRecord } from "@buymychat/vault";
import type { Sql } from "./db.ts";
import { HttpError, verifyPublish, verifyPublishChat, verifyWithdraw, type VerifyOptions } from "./auth.ts";
import { chatsBytesWithout, countOtherListings, findListing, listingQuotesChat, replaceListing, storeChat, withdrawChat, withdrawListing, type ChatStats } from "./store.ts";

export type PublishLimits = { maxBytes: number; maxListingsPerSeller: number; maxListingsTotal: number };

// Any ENS name can publish, and test-network names are free, so the store needs ceilings.
// shortcut: counts are read before the write, so two parallel publishes of new listings can pass a limit by one each.
export const PUBLISH_LIMITS: PublishLimits = { maxBytes: 512_000, maxListingsPerSeller: 100, maxListingsTotal: 2_000 };

export type HandlerResult = { status: number; body: Record<string, unknown> };

/** A listing's Chats, as the paid reply carries them: under Vercel's 4.5 MB reply limit with room for the rest. */
export const MAX_CHATS_BYTES = 4_000_000;

/** Runs a handler and turns its HttpErrors into JSON responses. Other errors are logged without the request. */
export async function respond(name: string, run: () => Promise<Record<string, unknown>>): Promise<HandlerResult> {
  try {
    return { status: 200, body: await run() };
  } catch (error) {
    if (error instanceof HttpError) return { status: error.status, body: { error: error.message } };
    console.error(`${name} failed:`, error instanceof Error ? error.message : "unknown error");
    return { status: 500, body: { error: "Internal error" } };
  }
}

/** POST /api/publish: a seller replaces one listing's published rows (BMC-47). */
export function handlePublish(
  request: unknown,
  deps: { sql: Sql; verify: VerifyOptions; limits?: PublishLimits },
): Promise<HandlerResult> {
  const limits = deps.limits ?? PUBLISH_LIMITS;
  return respond("publish", async () => {
    if (JSON.stringify(request ?? null).length > limits.maxBytes) {
      throw new HttpError(413, `One listing may be at most ${Math.round(limits.maxBytes / 1000)} KB. Split it and publish again.`);
    }
    const signed = await verifyPublish(request, deps.verify);
    const { seller, label } = signed;
    // The store takes the listing's title from its top node (BMC-72): the node whose id is the label.
    if (!signed.nodes.some((node) => node.id === label && node.type === "listing")) {
      throw new HttpError(400, `The listing's top node is missing from this publish: a node with id ${label} and type listing.`);
    }
    const others = await countOtherListings(deps.sql, seller, label);
    if (others.seller >= limits.maxListingsPerSeller) {
      throw new HttpError(403, `${seller} already has ${others.seller} listings, the most one seller can publish.`);
    }
    if (others.total >= limits.maxListingsTotal) {
      throw new HttpError(503, "The store is full for now. Try again later.");
    }
    const ids = new Set(signed.nodes.map((node) => node.id));
    // The store's foreign keys would reject these too; a clear 400 beats a 500.
    if (signed.edges.some((edge) => !ids.has(edge.src) || !ids.has(edge.dst))) {
      throw new HttpError(400, "Every edge must join two published nodes");
    }
    if (signed.provenance.some((row) => !ids.has(row.nodeId) || (row.quote?.length ?? 0) > 240)) {
      throw new HttpError(400, "Every quote must belong to a published node and be at most 240 characters");
    }
    try {
      await replaceListing(deps.sql, signed);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      // features_listing_key until 006b renames it.
      if (/(listings|features)_listing_key/.test(message)) {
        throw new HttpError(409, `The listing ${signed.listing} is already used by another listing`);
      }
      // A schema rule the body broke, like an unknown node type or a duplicate node ID. Name the rule, not the data.
      const rule = /violates (?:check|unique|foreign key|not-null) constraint "([^"]+)"/.exec(message)?.[1];
      if (rule) throw new HttpError(400, `The listing breaks the store's rule ${rule}`);
      throw error;
    }
    console.log(`publish ok seller=${seller} label=${label} nodes=${signed.nodes.length}`);
    return { ok: true, listing: signed.listing, project: signed.project, nodes: signed.nodes.length, contentHash: signed.contentHash };
  });
}

/**
 * POST /api/publish/chat: a seller uploads one approved chat for a listing's Chats (BMC-49, Agent context 7.14).
 * The listing's nodes go first through /api/publish; only a chat they quote can be sold with them.
 * shortcut: the size is checked before the write, so two parallel uploads to one listing can pass 4 MB together.
 */
export function handlePublishChat(request: unknown, deps: { sql: Sql; verify: VerifyOptions; maxChatsBytes?: number }): Promise<HandlerResult> {
  const cap = deps.maxChatsBytes ?? MAX_CHATS_BYTES;
  return respond("publish/chat", async () => {
    const signed = await verifyPublishChat(request, deps.verify);
    if (sha256Text(signed.jsonl) !== signed.sha256) {
      throw new HttpError(409, "The chat changed since it was approved. Export it and approve it again.");
    }
    const listing = await findListing(deps.sql, signed.listing);
    if (!listing || listing.seller !== signed.seller) {
      throw new HttpError(404, `${signed.listing} isn't published by ${signed.seller}. Publish its nodes first.`);
    }
    if (!(await listingQuotesChat(deps.sql, signed.listing, signed.chatHash))) {
      throw new HttpError(403, `No node of ${signed.listing} quotes the chat ${signed.chatHash}, so it can't be sold with it.`);
    }
    let records: ChatsRecord[];
    try {
      records = parseChatsJsonl(signed.jsonl, signed.chatHash);
    } catch (error) {
      if (error instanceof ChatsRefused) throw new HttpError(400, error.message);
      throw error;
    }
    const leaks = scanChatsRecords(records);
    if (leaks.length > 0) {
      throw new HttpError(422, `The leak scanner flagged ${leaks.length} item(s) in this chat. Redact them, export and approve it again.`);
    }
    const bytes = Buffer.byteLength(JSON.stringify(records));
    const others = await chatsBytesWithout(deps.sql, signed.seller, signed.listing, signed.chatHash);
    if (others.largest + bytes > cap) {
      const room = Math.max(0, cap - others.largest);
      throw new HttpError(413, `A listing's Chats can be at most ${cap / 1_000_000} MB. This chat is ${bytes} bytes and only ${room} bytes are left.`);
    }
    const main = records.find((record) => !record.sidechain)!;
    const sum = (pick: (record: ChatsRecord) => number) => records.reduce((total, record) => total + pick(record), 0);
    const stats: ChatStats = {
      source: main.source,
      turns: sum((r) => r.stats.turns),
      toolCalls: sum((r) => r.stats.toolCalls),
      inputTokens: sum((r) => r.stats.inputTokens),
      outputTokens: sum((r) => r.stats.outputTokens),
      redactions: sum((r) => r.redaction.spans),
      bytes,
    };
    await storeChat(deps.sql, { seller: signed.seller, listing: signed.listing, chatHash: signed.chatHash, records, sha256: signed.sha256, stats, synthetic: main.synthetic });
    console.log(`publish/chat ok seller=${signed.seller} listing=${signed.listing} chat=${signed.chatHash} bytes=${bytes}`);
    return { ok: true, listing: signed.listing, chatHash: signed.chatHash, bytes, listingBytes: others.listing + bytes };
  });
}

/**
 * POST /api/withdraw: a seller takes a listing, or one chat of it, off sale (BMC-80). Withdrawing something already
 * gone returns 200 too. ENS records stay: clients offer clearing them as a separate MetaMask step (BMC-60).
 */
export function handleWithdraw(request: unknown, deps: { sql: Sql; verify: VerifyOptions }): Promise<HandlerResult> {
  return respond("withdraw", async () => {
    const { seller, listing, chat } = await verifyWithdraw(request, deps.verify);
    if (chat) await withdrawChat(deps.sql, seller, listing, chat);
    else await withdrawListing(deps.sql, seller, listing);
    console.log(`withdraw ok seller=${seller} listing=${listing}${chat ? ` chat=${chat}` : ""}`);
    return { ok: true, listing, ...(chat ? { chat } : {}) };
  });
}
