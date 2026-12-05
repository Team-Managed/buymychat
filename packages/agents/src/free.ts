import "server-only";
import type { Sql } from "./db.ts";
import { HttpError } from "./auth.ts";
import { respond, type HandlerResult } from "./publish.ts";
import { readLedger } from "./ledger.ts";
import { getPreview, listListings } from "./store.ts";

// The free routes (Agent context 7.4, 7.13). They return titles only, never node bodies or quotes.

export function handleListings(sql: Sql, project?: string): Promise<HandlerResult> {
  return respond("listings", async () => ({ listings: await listListings(sql, project ? { project } : {}) }));
}

export function handlePreview(sql: Sql, name: string): Promise<HandlerResult> {
  return respond("preview", async () => {
    const preview = await getPreview(sql, name.toLowerCase());
    if (!preview) throw new HttpError(404, `${name} is not published`);
    return preview;
  });
}

export function handleProject(sql: Sql, project: string): Promise<HandlerResult> {
  return respond("project", async () => {
    const name = project.toLowerCase();
    const listings = await listListings(sql, { project: name });
    if (listings.length === 0) throw new HttpError(404, `Nothing is published for ${project}`);
    return { project: name, creators: [...new Set(listings.map((l) => l.owner))], listings };
  });
}

/** GET /api/broker/ledger (7.5): the broker's earn, spend and off-chain cost entries, with totals in HBAR. */
export function handleLedger(sql: Sql): Promise<HandlerResult> {
  return respond("ledger", () => readLedger(sql));
}
