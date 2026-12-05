import "server-only";
import type { Sql } from "./db.ts";
import { HttpError, verifyPublish, verifyWithdraw, type VerifyOptions } from "./auth.ts";
import { countOtherListings, replaceListing, withdrawChat, withdrawListing } from "./store.ts";

export type PublishLimits = { maxBytes: number; maxListingsPerSeller: number; maxListingsTotal: number };

// Any ENS name can publish, and test-network names are free, so the store needs ceilings.
// shortcut: counts are read before the write, so two parallel publishes of new listings can pass a limit by one each.
export const PUBLISH_LIMITS: PublishLimits = { maxBytes: 512_000, maxListingsPerSeller: 20, maxListingsTotal: 500 };

export type HandlerResult = { status: number; body: Record<string, unknown> };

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
    // The signed body keeps the wire names owner and sessionHash until BMC-79 changes the Publish message.
    const seller = signed.owner;
    const others = await countOtherListings(deps.sql, seller, signed.featureId);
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
      await replaceListing(deps.sql, {
        ...signed,
        seller,
        provenance: signed.provenance.map(({ sessionHash, ...row }) => ({ ...row, chatHash: sessionHash })),
      });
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
    console.log(`publish ok seller=${seller} feature=${signed.featureId} nodes=${signed.nodes.length}`);
    return { ok: true, listing: signed.listing, project: signed.project, nodes: signed.nodes.length, contentHash: signed.contentHash };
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
