import "server-only";
import type { Sql } from "./db.ts";
import { HttpError, verifyPublish, type VerifyOptions } from "./auth.ts";
import { replaceFeature } from "./store.ts";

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
export function handlePublish(request: unknown, deps: { sql: Sql; verify: VerifyOptions }): Promise<HandlerResult> {
  return respond("publish", async () => {
    const signed = await verifyPublish(request, deps.verify);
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
      if (error instanceof Error && /unique|duplicate/i.test(error.message)) {
        throw new HttpError(409, `The listing ${signed.listing} is already used by another feature`);
      }
      throw error;
    }
    console.log(`publish ok owner=${signed.owner} feature=${signed.featureId} nodes=${signed.nodes.length}`);
    return { ok: true, listing: signed.listing, project: signed.project, nodes: signed.nodes.length, contentHash: signed.contentHash };
  });
}
