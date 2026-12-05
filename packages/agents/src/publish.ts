import "server-only";
import type { Sql } from "./db.ts";
import { HttpError, verifyPublish, type VerifyOptions } from "./auth.ts";
import { countOtherFeatures, replaceFeature } from "./store.ts";

export type PublishLimits = { maxBytes: number; maxFeaturesPerOwner: number; maxFeaturesTotal: number };

// Any ENS name can publish, and test-network names are free, so the store needs ceilings.
// shortcut: counts are read before the write, so two parallel publishes of new features can pass a limit by one each.
export const PUBLISH_LIMITS: PublishLimits = { maxBytes: 512_000, maxFeaturesPerOwner: 20, maxFeaturesTotal: 500 };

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

/** POST /api/publish: a creator replaces one feature's published rows (BMC-47). */
export function handlePublish(
  request: unknown,
  deps: { sql: Sql; verify: VerifyOptions; limits?: PublishLimits },
): Promise<HandlerResult> {
  const limits = deps.limits ?? PUBLISH_LIMITS;
  return respond("publish", async () => {
    if (JSON.stringify(request ?? null).length > limits.maxBytes) {
      throw new HttpError(413, `One feature may be at most ${Math.round(limits.maxBytes / 1000)} KB. Split it and publish again.`);
    }
    const signed = await verifyPublish(request, deps.verify);
    const others = await countOtherFeatures(deps.sql, signed.owner, signed.featureId);
    if (others.owner >= limits.maxFeaturesPerOwner) {
      throw new HttpError(403, `${signed.owner} already has ${others.owner} features, the most one creator can publish.`);
    }
    if (others.total >= limits.maxFeaturesTotal) {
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
      await replaceFeature(deps.sql, signed);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (message.includes("features_listing_key")) {
        throw new HttpError(409, `The listing ${signed.listing} is already used by another feature`);
      }
      // A schema rule the body broke, like an unknown node type or a duplicate node ID. Name the rule, not the data.
      const rule = /violates (?:check|unique|foreign key|not-null) constraint "([^"]+)"/.exec(message)?.[1];
      if (rule) throw new HttpError(400, `The feature breaks the store's rule ${rule}`);
      throw error;
    }
    console.log(`publish ok owner=${signed.owner} feature=${signed.featureId} nodes=${signed.nodes.length}`);
    return { ok: true, listing: signed.listing, project: signed.project, nodes: signed.nodes.length, contentHash: signed.contentHash };
  });
}
